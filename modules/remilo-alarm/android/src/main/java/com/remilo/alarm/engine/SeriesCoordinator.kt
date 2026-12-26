package com.remilo.alarm.engine

import android.content.Context
import android.os.UserManager
import com.remilo.alarm.core.*
import com.remilo.alarm.data.*
import com.remilo.alarm.system.AlarmRegistrar
import java.time.*
import java.util.UUID
import org.json.JSONObject

/** Called only on AlarmEngine's serialized worker; never starts another state owner. */
internal class SeriesCoordinator(
  private val context: Context,
  private val db: () -> ContentDatabase,
  private val operational: OperationalDatabase,
  private val scheduler: AlarmRegistrar,
  private val now: () -> Long,
  private val register: (AlertRecord) -> AlertRecord,
  private val onRename: (String, String) -> Unit,
) {
  private val alerts
    get() = operational.records()

  private fun unlocked() = context.getSystemService(UserManager::class.java).isUserUnlocked

  private fun zone() = ZoneId.systemDefault()

  private fun routineDateEligible(
    routineId: String?,
    occurrenceId: String,
    nominal: String,
  ): Boolean {
    if (routineId == null) return true
    if (
      db().routines().plan(routineId)?.state == "Trashed" ||
        db().routines().purged(routineId) != null
    )
      return false
    if (alerts.find(occurrenceId)?.dayEnded == true) return false
    val saved = db().routines().dated(routineId, nominal.substringBefore('T')) ?: return true
    return saved.occurrenceId == occurrenceId && !saved.ended
  }

  private fun scheduledAt(slot: ResolvedSlot, mode: String): Long =
    if (mode == "None") slot.eventStartMs else slot.alarmAtMs

  private fun scheduledAt(alert: AlertRecord, rule: RecurrenceRule): Long {
    if (alert.mode != "None") return alert.targetMs
    val resolved =
      Recurrence.resolve(
        if (alert.resolvedZone.isEmpty()) rule else rule.copy(zoneId = alert.resolvedZone),
        LocalDateTime.parse(alert.nominalSlot),
        zone(),
      )
    return resolved.eventStartMs
  }

  /** A label edit can mark a date as an exception without moving its alert. */
  fun followsPausedSchedule(
    record: ReminderRecord,
    segment: SeriesRecord,
    target: Long,
    history: List<HistoryRecord> = db().records().history(record.id),
  ): Boolean {
    if (
      record.mode != template(segment).mode ||
        history.none { it.kind == "Edit" } ||
        history.any { it.kind in setOf("Snooze", "Postpone", "Create") }
    )
      return false
    val slot =
      Recurrence.resolve(
        RuleCodec.decode(segment.rule),
        LocalDateTime.parse(record.nominalSlot),
        ZoneId.of(record.zoneId),
      )
    return (if (record.mode == "None") record.eventStartMs else target) ==
      scheduledAt(slot, record.mode)
  }

  fun template(series: SeriesRecord): ReminderRecord =
    BackupCodec.decodeRecord(JSONObject(series.template)).let { record ->
      record.copy(listName = record.listId?.let { db().records().list(it)?.name }.orEmpty())
    }

  private fun encodeTemplate(record: ReminderRecord) =
    JSONObject(BackupCodec.record(record)).toString()

  private fun JSONObject.toMap(): Map<String, Any?> =
    keys().asSequence().associateWith { key ->
      val value = get(key)
      if (value == JSONObject.NULL) null else value
    }

  fun rule(record: ReminderRecord, spec: Map<String, Any?>): RecurrenceRule {
    val recordZone = ZoneId.of(record.zoneId)
    val anchor = Instant.ofEpochMilli(record.eventStartMs).atZone(recordZone).toLocalDateTime()
    fun integer(key: String, fallback: Int): Int {
      val number = spec[key] ?: return fallback
      require(
        number is Number &&
          number.toDouble().isFinite() &&
          number.toDouble() % 1 == 0.0 &&
          number.toDouble() in -1.0..100_000.0
      ) {
        "Enter a valid recurrence number."
      }
      return number.toInt()
    }
    fun local(at: Long) = Instant.ofEpochMilli(at).atZone(recordZone).toLocalDateTime()
    val weekdays =
      (spec["weekdays"] as? List<*>)?.map { number ->
        require(number is Number && number.toDouble() % 1 == 0.0 && number.toDouble() in 1.0..7.0)
        number.toInt()
      } ?: listOf(anchor.dayOfWeek.value)
    require(spec["zoneMode"] == null || spec["zoneMode"] in setOf("floating", "pinned"))
    return RecurrenceRule(
      anchor,
      spec["frequency"] as? String ?: error("Choose a repeat rule."),
      integer("interval", 1),
      weekdays,
      integer("day", anchor.dayOfMonth),
      integer("ordinal", 1),
      integer("weekday", anchor.dayOfWeek.value),
      integer("month", anchor.monthValue),
      if (spec["count"] == null) null else integer("count", 1),
      (spec["until"] as? String)?.let { LocalDate.parse(it) },
      if (spec["zoneMode"] == "pinned") recordZone.id else null,
      allDay = record.allDay,
      endOffsetMs = if (record.allDay) 86_400_000 else record.eventEndMs - record.eventStartMs,
      dueOffsetMs =
        if (record.allDay && record.dueLinked) 86_400_000
        else Duration.between(anchor, local(record.dueAtMs)).toMillis(),
      alarmOffsetMs =
        if (record.allDay && record.alarmLinked) 9 * 3_600_000
        else
          Duration.between(anchor, local(record.definedAlarmAtMs ?: record.eventStartMs))
            .toMillis(),
    )
  }

  fun preview(
    record: ReminderRecord,
    spec: Map<String, Any?>,
    editingSeries: Boolean,
  ): List<Map<String, Any?>> {
    val rule = rule(record, spec)
    return Recurrence.future(
        rule,
        now(),
        zone(),
        record.mode,
        includeCurrentAllDay = !editingSeries,
      )
      .take(3)
      .map { slot ->
        mapOf(
          "nominalSlot" to slot.nominal.toString(),
          "eventStartMs" to slot.eventStartMs,
          "dueAtMs" to slot.dueAtMs,
          "alarmAtMs" to slot.alarmAtMs,
          "adjusted" to slot.adjusted,
          "zoneId" to slot.zoneId,
        )
      }
      .toList()
  }

  private fun occurrenceId(segment: String, nominal: String) =
    UUID.nameUUIDFromBytes("remilo:$segment:$nominal".toByteArray()).toString()

  fun resolveOccurrence(segmentId: String, nominal: String): ReminderRecord =
    resolveRecord(
      requireNotNull(db().records().series(segmentId)),
      nominal,
      occurrenceId(segmentId, nominal),
    )

  private fun resolveRecord(
    segment: SeriesRecord,
    nominal: String,
    id: String,
    resolvedZone: String = "",
  ): ReminderRecord {
    val original = template(segment)
    val rule = RuleCodec.decode(segment.rule)
    val slot =
      Recurrence.resolve(
        if (resolvedZone.isEmpty()) rule else rule.copy(zoneId = resolvedZone),
        LocalDateTime.parse(nominal),
        zone(),
      )
    val date = LocalDateTime.parse(nominal)
    var value =
      original.copy(
        details =
          PrivateDetails.shift(original.details, rule.anchor, date, ZoneId.of(original.zoneId))
      )
    segment.changes?.let {
      val changes = JSONObject(it)
      changes
        .keys()
        .asSequence()
        .map { LocalDateTime.parse(it) }
        .filter { it <= date }
        .sorted()
        .forEach { start ->
          val change = changes.getJSONObject(start.toString())
          val listId = if (change.has("listId")) (change.opt("listId") as? String) else value.listId
          value =
            value.copy(
              title = change.optString("title", value.title),
              notes = change.optString("notes", value.notes),
              listId = listId,
              listName = listId?.let { db().records().list(it)?.name }.orEmpty(),
              details =
                change.optJSONObject("details")?.let {
                  PrivateDetails.shift(it.toString(), start, date, ZoneId.of(original.zoneId))
                } ?: value.details,
            )
        }
    }
    return value.copy(
      id = id,
      eventStartMs = slot.eventStartMs,
      eventEndMs = slot.eventEndMs,
      dueAtMs = slot.dueAtMs,
      definedAlarmAtMs = slot.alarmAtMs,
      zoneId = slot.zoneId,
      segmentId = segment.id,
      nominalSlot = nominal,
      completed = false,
      deleted = false,
      revision = 1,
    )
  }

  fun materialize() {
    if (!unlocked()) return
    val dao = db().records()
    alerts
      .all()
      .filter { it.segmentId != null && it.nominalSlot != null }
      .forEach { alert ->
        if (dao.purged(alert.occurrenceId) != null) return@forEach
        if (
          alert.state.startsWith("Held:") ||
            (alert.profile != RoutinePolicy.PROFILE && alert.state == "PauseSkipped")
        )
          return@forEach
        val segment = dao.series(alert.segmentId!!) ?: return@forEach
        val existing = dao.find(alert.occurrenceId)
        val resolved =
          resolveRecord(segment, alert.nominalSlot!!, alert.occurrenceId, alert.resolvedZone)
        if (existing == null)
          dao.insert(
            resolved.copy(
              exception = alert.exception,
              skipped = alert.state in setOf("Skipped", "Replaced"),
            )
          )
        else if (alert.exception && !existing.exception) dao.update(existing.copy(exception = true))
        else if (
          alert.exception &&
            existing.exception &&
            existing.routineId == null &&
            alert.resolvedZone.isNotEmpty() &&
            existing.zoneId != alert.resolvedZone &&
            alert.state in setOf("Scheduled", "Pending", "Blocked", "NoAlert") &&
            alert.targetMs == resolved.definedAlarmAtMs
        ) {
          dao.update(
            existing.copy(
              eventStartMs = resolved.eventStartMs,
              eventEndMs = resolved.eventEndMs,
              dueAtMs = resolved.dueAtMs,
              definedAlarmAtMs = resolved.definedAlarmAtMs,
              zoneId = resolved.zoneId,
            )
          )
        }
        // Eligibility uses the retained private schedule. Travel can move a future
        // No alert slot into the past; its newly resolved DP zone must still project.
        else if (
          !existing.exception &&
            !alert.exception &&
            ((if (alert.mode == "None") existing.eventStartMs else alert.targetMs) > now() &&
              alert.state in setOf("Scheduled", "Pending", "Blocked", "Paused", "NoAlert") ||
              alert.state == "Missed" &&
                alert.resolvedZone.isNotEmpty() &&
                existing.zoneId != alert.resolvedZone)
        )
          dao.update(
            resolved.copy(
              revision = existing.revision,
              createdAtMs = existing.createdAtMs,
              completed = existing.completed,
              deleted = existing.deleted,
              retentionSinceMs = existing.retentionSinceMs,
              skipped = existing.skipped,
            )
          )
        if (
          alert.state == "Replaced" &&
            existing != null &&
            !existing.skipped &&
            (existing.routineId == null || db().routines().session(existing.id) == null)
        )
          dao.update(existing.copy(skipped = true, revision = existing.revision + 1))
      }
  }

  /**
   * Repeats can show today's open date without changing the scheduler's cursor. A silent routine's
   * retained prompt time has no bearing on its availability.
   */
  private fun upcomingSlots(
    segmentId: String,
    rule: RecurrenceRule,
    original: ReminderRecord,
    at: Long,
    delivery: (String) -> AlertRecord?,
  ): Sequence<ResolvedSlot> {
    val deviceZone = zone()
    val dateOnly = original.mode == "None" && (rule.allDay || original.routineId != null)
    val local = rule.zone(deviceZone)
    val today = if (dateOnly) Instant.ofEpochMilli(at).atZone(local).toLocalDate() else null
    val after = if (today == null) at else today.atStartOfDay(local).toInstant().toEpochMilli() - 1
    return Recurrence.future(rule, after, deviceZone, original.mode).filter { slot ->
      val nominal = slot.nominal.toString()
      val id = occurrenceId(segmentId, nominal)
      (today == null || slot.nominal.toLocalDate() != today || delivery(id)?.state == "NoAlert") &&
        routineDateEligible(original.routineId, id, nominal)
    }
  }

  fun get(id: String): Map<String, Any?>? =
    db().records().series(id)?.let { series ->
      val trash = db().records().seriesTrash(series.seriesId)
      if (trash != null && trash.fromSlot == null) return null
      val rule = RuleCodec.decode(series.rule)
      val rows = alerts.all().filter { it.segmentId == id }
      val original = template(series)
      val future = upcomingSlots(id, rule, original, now(), alerts::find).take(3).toList()
      mapOf(
        "id" to series.id,
        "seriesId" to series.seriesId,
        "familyRevision" to db().records().familyRevision(series.seriesId),
        "followingInTrash" to (trash != null),
        "revision" to series.revision,
        "state" to series.state,
        "exhausted" to future.isEmpty(),
        "template" to BackupCodec.record(original),
        "rule" to RuleCodec.map(rule),
        "registered" to
          rows.count { !it.exception && it.state == "Scheduled" && it.targetMs > now() },
        "pending" to rows.count { !it.exception && it.state == "Blocked" && it.targetMs > now() },
        "upcoming" to
          future.map {
            mapOf(
              "nominalSlot" to it.nominal.toString(),
              "eventStartMs" to it.eventStartMs,
              "alarmAtMs" to it.alarmAtMs,
            )
          },
      )
    }

  fun list(): List<Map<String, Any?>> =
    db()
      .records()
      .series()
      .filter { it.state != "Archived" && db().routines().plan(it.seriesId)?.state != "Trashed" }
      .mapNotNull { get(it.id) }

  /** Family identity survives splits and replacement; this projection never registers an alert. */
  fun families(): List<Map<String, Any?>> {
    val dao = db().records()
    val records = dao.all().associateBy { it.id }
    val deliveries = alerts.all().associateBy { it.occurrenceId }
    val at = now()
    return dao
      .series()
      .filter { db().routines().plan(it.seriesId)?.state != "Trashed" }
      .groupBy { it.seriesId }
      .filterKeys { id -> dao.seriesTrash(id)?.let { it.fromSlot != null } ?: true }
      .map { (familyId, segments) ->
        val ordinary = segments.filter { it.state != "Archived" }
        val representative =
          (ordinary.ifEmpty { segments })
            .sortedWith(compareByDescending<SeriesRecord> { it.createdAtMs }.thenBy { it.id })
            .first()
        val candidates =
          ordinary
            .flatMap { segment ->
              val original = template(segment)
              val rule = RuleCodec.decode(segment.rule)
              upcomingSlots(segment.id, rule, original, at, deliveries::get)
                .filter { slot ->
                  val id = occurrenceId(segment.id, slot.nominal.toString())
                  val record = records[id]
                  val delivery = deliveries[id]
                  record?.completed != true &&
                    record?.deleted != true &&
                    record?.skipped != true &&
                    ((record?.exception != true && delivery?.exception != true) ||
                      (segment.state == "Paused" &&
                        delivery?.state == "Paused" &&
                        original.routineId == null &&
                        scheduledAt(delivery, rule) > at)) &&
                    delivery?.state !in
                      setOf("Completed", "Deleted", "Skipped", "Replaced", "PauseSkipped")
                }
                .take(3)
                .map { slot -> segment to slot }
                .toList()
            }
            .sortedWith(
              compareBy<Pair<SeriesRecord, ResolvedSlot>> { it.second.eventStartMs }
                .thenBy { it.first.id }
                .thenBy { it.second.nominal }
            )
        val ids = segments.map { it.id }.toSet()
        mapOf(
          "seriesId" to familyId,
          "current" to requireNotNull(get(representative.id)),
          "state" to
            when {
              candidates.isEmpty() -> "Ended"
              candidates.all { it.first.state == "Paused" } -> "Paused"
              else -> "Active"
            },
          "upcoming" to
            candidates.take(3).map { (segment, slot) ->
              mapOf(
                "segmentId" to segment.id,
                "nominalSlot" to slot.nominal.toString(),
                "eventStartMs" to slot.eventStartMs,
                "alarmAtMs" to slot.alarmAtMs,
                "zoneId" to slot.zoneId,
                "mode" to template(segment).mode,
                "allDay" to RuleCodec.decode(segment.rule).allDay,
                "state" to segment.state,
              )
            },
          "unfinishedCount" to
            records.values.count {
              it.segmentId in ids &&
                it.seriesTrashId == null &&
                !it.completed &&
                !it.deleted &&
                !it.skipped &&
                deliveries[it.id]?.state !in setOf("Replaced", "PauseSkipped") &&
                !(deliveries[it.id]?.state == "Paused" &&
                  (if (it.mode == "None") it.eventStartMs else deliveries[it.id]!!.targetMs) <=
                    at) &&
                (it.routineId == null ||
                  it.nominalSlot!!.substringBefore('T') >=
                    RoutinePolicy.date(at, zone()).toString() &&
                    routineDateEligible(it.routineId, it.id, it.nominalSlot!!))
            },
        )
      }
      .sortedBy { it["seriesId"] as String }
  }

  fun editTemplate(id: String, nominal: String?): ReminderRecord {
    val series = requireNotNull(db().records().series(id))
    return if (nominal == null) template(series) else resolveRecord(series, nominal, "editor")
  }

  fun editDraft(id: String, nominal: String): Map<String, Any?> {
    val segment = requireNotNull(db().records().series(id))
    val rule = RuleCodec.decode(segment.rule)
    val selected =
      Recurrence.future(rule, -367L * 86_400_000, zone(), template(segment).mode)
        .takeWhile { it.nominal <= LocalDateTime.parse(nominal) }
        .lastOrNull()
    require(selected?.nominal.toString() == nominal) { "Choose an original series slot." }
    return mapOf(
      "template" to BackupCodec.record(editTemplate(id, nominal)),
      "remainingCount" to rule.count?.let { it - selected!!.index + 1 },
    )
  }

  fun create(
    operation: String,
    record: ReminderRecord,
    spec: Map<String, Any?>,
    allocatedId: String? = null,
    identity: String? = null,
    checkpoint: () -> Unit = {},
    afterCommit: () -> Unit = {},
  ): Map<String, Any?> {
    val dao = db().records()
    dao.receipt(operation)?.let {
      require(it.kind == "CreateSeries")
      recover()
      return mapOf("status" to "Applied", "segmentId" to it.occurrenceId)
    }
    val rule = rule(record, spec)
    val created = now()
    require(
      Recurrence.future(rule, created, zone(), record.mode, includeCurrentAllDay = true).any()
    ) {
      "No future occurrences. Change the rule or its ending."
    }
    val id = allocatedId ?: UUID.randomUUID().toString()
    val series =
      SeriesRecord(id, id, encodeTemplate(record), RuleCodec.encode(rule), createdAtMs = created)
    db().runInTransaction {
      dao.series(series)
      dao.pendingSeries(PendingSeries(operation, id))
      dao.receipt(CreationReceipt(operation, id, "CreateSeries", identity))
      checkpoint()
    }
    afterCommit()
    recover()
    return response(id)
  }

  fun response(id: String) =
    mapOf(
      "status" to
        when {
          alerts.all().any { it.segmentId == id && it.state == "Blocked" } -> "Blocked"
          alerts.all().any { it.segmentId == id && it.state == "Scheduled" } -> "Scheduled"
          else -> "Applied"
        },
      "segmentId" to id,
    )

  private fun fence(series: SeriesRecord, from: LocalDateTime? = null, pausing: Boolean = false) {
    alerts.plan(series.id)?.let {
      alerts.plan(it.copy(state = if (it.state == "Paused") "ChangingPaused" else "Changing"))
    }
    val rule = RuleCodec.decode(series.rule)
    fun followsSeries(alert: AlertRecord): Boolean {
      if (!pausing || alert.nominalSlot == null || alert.profile == RoutinePolicy.PROFILE)
        return false
      val record = db().records().find(alert.occurrenceId) ?: return false
      return followsPausedSchedule(record, series, alert.targetMs)
    }
    alerts
      .all()
      .filter {
        it.segmentId == series.id &&
          (!it.exception || it.state == "Paused" || followsSeries(it)) &&
          (scheduledAt(it, rule) > now() ||
            it.state == "Paused" && it.profile != RoutinePolicy.PROFILE) &&
          it.state in setOf("Scheduled", "Pending", "Blocked", "NoAlert", "Paused") &&
          (from == null || LocalDateTime.parse(it.nominalSlot) >= from)
      }
      .forEach { alert ->
        alerts.put(
          alert.copy(
            state = "SeriesChanging",
            previousState = alert.state,
            generation = alert.generation + 1,
          )
        )
        try {
          scheduler.cancel(alert)
        } catch (_: Exception) {
          /* fenced */
        }
      }
  }

  fun mutate(
    operation: String,
    command: Map<String, Any?>,
    record: ReminderRecord? = null,
    checkpoint: () -> Unit = {},
    afterCommit: () -> Unit = {},
  ): Map<String, Any?> {
    val dao = db().records()
    val kind = command["kind"] as String
    val id = command["segmentId"] as? String ?: error("Choose a series.")
    dao.receipt(operation)?.let {
      require(it.kind == kind && (it.sourceId == id || it.sourceId == commandIdentity(command)))
      recover()
      return response(it.occurrenceId)
    }
    val old = dao.series(id) ?: return mapOf("status" to "Rejected", "errorCode" to "NOT_FOUND")
    if (dao.seriesTrash(old.seriesId) != null)
      return mapOf("status" to "Rejected", "errorCode" to "IN_TRASH")
    if ((command["expectedRevision"] as? Number)?.toDouble() != old.revision.toDouble())
      return mapOf(
        "status" to "Rejected",
        "errorCode" to "STALE_REVISION",
        "errorMessage" to "This series changed. Reload before saving.",
      )
    require(old.state != "Archived") {
      "This series segment was replaced. Open its current series."
    }
    val priorRule = RuleCodec.decode(old.rule)
    val following =
      if (kind == "EditFollowing") LocalDateTime.parse(command["nominalSlot"] as String) else null
    if (following != null) {
      require(
        following >= priorRule.anchor &&
          (priorRule.endExclusive == null || following < priorRule.endExclusive)
      )
      editDraft(id, following.toString()) // Only an actual original slot can split a series.
    }
    val preserve = command["scheduleIntent"] == "preserve"
    val nextRule =
      if (record != null && !preserve) rule(record, command["recurrence"] as Map<String, Any?>)
      else priorRule
    val original = if (following != null) editTemplate(id, following.toString()) else template(old)
    if (
      record != null &&
        (preserve ||
          kind == "EditSeries" &&
            nextRule.copy(endExclusive = priorRule.endExclusive) == priorRule &&
            record.mode == original.mode &&
            record.sound == original.sound &&
            record.vibration == original.vibration &&
            record.dueLinked == original.dueLinked &&
            record.alarmLinked == original.alarmLinked)
    ) {
      val from = following ?: priorRule.anchor
      val fields = JSONObject()
      if (record.title != original.title) fields.put("title", record.title)
      if (record.notes != original.notes) fields.put("notes", record.notes)
      if (record.listId != original.listId) fields.put("listId", record.listId ?: JSONObject.NULL)
      if (record.details != original.details && record.details != null)
        fields.put("details", JSONObject(record.details))
      fun updateMetadata(value: ReminderRecord, date: LocalDateTime) =
        value.copy(
          title = if (fields.has("title")) record.title else value.title,
          notes = if (fields.has("notes")) record.notes else value.notes,
          listId = if (fields.has("listId")) record.listId else value.listId,
          listName = if (fields.has("listId")) record.listName else value.listName,
          details =
            if (fields.has("details"))
              PrivateDetails.shift(record.details, from, date, ZoneId.of(record.zoneId))
            else value.details,
        )
      val family =
        dao.series().filter {
          it.seriesId == old.seriesId &&
            it.state != "Archived" &&
            (following == null || it.id == id || RuleCodec.decode(it.rule).anchor >= following)
        }
      val segments = family.map { it.id }.toSet()
      val renamed = mutableListOf<String>()
      db().runInTransaction {
        family.forEach { segment ->
          val before = template(segment)
          val anchor = RuleCodec.decode(segment.rule).anchor
          val partial = following != null && segment.id == id && following > anchor
          val after = if (partial) before else updateMetadata(before, anchor)
          val changes = segment.changes?.let { JSONObject(it) } ?: JSONObject()
          changes.keys().asSequence().toList().forEach { key ->
            if (!partial || LocalDateTime.parse(key) >= from) {
              val entry = changes.getJSONObject(key)
              fields.keys().forEach { entry.remove(it) }
              if (entry.length() == 0) changes.remove(key)
            }
          }
          if (partial && fields.length() > 0) {
            val entry = changes.optJSONObject(from.toString()) ?: JSONObject()
            fields.keys().forEach { entry.put(it, fields.get(it)) }
            changes.put(from.toString(), entry)
          }
          val updates = changes.takeIf { it.length() > 0 }?.toString()
          if (before != after || updates != segment.changes)
            dao.series(
              segment.copy(
                template = encodeTemplate(after),
                changes = updates,
                revision = segment.revision + 1,
              )
            )
        }
        dao
          .all()
          .filter {
            it.segmentId in segments &&
              (following == null || LocalDateTime.parse(it.nominalSlot!!) >= following) &&
              !it.completed &&
              !it.deleted &&
              !it.skipped &&
              (!it.exception ||
                dao.history(it.id).let { history ->
                  history.any { action -> action.kind in setOf("Snooze", "Postpone") } &&
                    history.none { action -> action.kind in setOf("Edit", "Create") }
                })
          }
          .forEach { value ->
            val updated = updateMetadata(value, LocalDateTime.parse(value.nominalSlot!!))
            if (updated.title != value.title) renamed.add(value.id)
            if (updated != value) dao.update(updated.copy(revision = value.revision + 1))
          }
        dao.receipt(CreationReceipt(operation, id, kind, commandIdentity(command)))
        checkpoint()
      }
      afterCommit()
      renamed.forEach { onRename(it, record.title) }
      return response(id)
    }
    if (record != null)
      require(Recurrence.future(nextRule, now(), zone(), record.mode).any()) {
        "No future occurrences. Change the rule or its ending."
      }
    // Keep future private changes when an explicit rule edit replaces this segment.
    // A field the user actually replaced across the scope supersedes its old overrides.
    val futureChanges =
      if (record == null) null
      else
        old.changes?.let { source ->
          val changes = JSONObject(source)
          val retained = JSONObject()
          changes.keys().forEach { key ->
            val date = LocalDateTime.parse(key)
            if (date > (following ?: priorRule.anchor)) {
              val entry = changes.getJSONObject(key)
              if (record.title != original.title) entry.remove("title")
              if (record.notes != original.notes) entry.remove("notes")
              if (record.listId != original.listId) entry.remove("listId")
              if (record.details != original.details) entry.remove("details")
              if (entry.length() > 0) retained.put(key, entry)
            }
          }
          retained.takeIf { it.length() > 0 }?.toString()
        }
    val nextId = if (record == null) id else UUID.randomUUID().toString()
    val related =
      dao.series().filter {
        it.seriesId == old.seriesId &&
          it.state != "Archived" &&
          (following == null || it.id == old.id || RuleCodec.decode(it.rule).anchor >= following)
      }
    if (kind == "PauseSeries") replenish()
    related.forEach {
      fence(it, if (it.id == old.id) following else null, pausing = kind == "PauseSeries")
    }
    db().runInTransaction {
      if (record == null)
        related.forEach {
          dao.series(
            it.copy(
              state = if (kind == "PauseSeries") "Paused" else "Active",
              revision = it.revision + 1,
            )
          )
        }
      else {
        related.forEach { segment ->
          dao.series(
            segment.copy(
              state = if (following == null || segment.id != old.id) "Archived" else old.state,
              rule =
                if (following != null && segment.id == old.id)
                  RuleCodec.encode(priorRule.copy(endExclusive = following))
                else segment.rule,
              revision = segment.revision + 1,
            )
          )
        }
        dao.series(
          SeriesRecord(
            nextId,
            old.seriesId,
            encodeTemplate(record),
            RuleCodec.encode(nextRule),
            changes = futureChanges,
            state = old.state,
            createdAtMs = now(),
          )
        )
        dao.pendingSeries(PendingSeries("$operation:new", nextId))
      }
      related.forEach { dao.pendingSeries(PendingSeries("$operation:${it.id}", it.id)) }
      dao.receipt(CreationReceipt(operation, nextId, kind, commandIdentity(command)))
      checkpoint()
    }
    afterCommit()
    recover()
    return response(nextId)
  }

  /** Recover CE intents when unlocked; protected rules remain sufficient when locked. */
  fun replaceRoutine(
    operation: String,
    family: String,
    record: ReminderRecord,
    spec: Map<String, Any?>,
    boundary: LocalDateTime,
    checkpoint: () -> Unit,
  ) {
    val dao = db().records()
    dao.receipt(operation)?.let {
      recover()
      return
    }
    val old = dao.series().filter { it.seriesId == family && it.state != "Archived" }
    require(old.isNotEmpty())
    val nextRule = rule(record, spec)
    val nextId = UUID.nameUUIDFromBytes(operation.toByteArray()).toString()
    old.forEach { fence(it, boundary) }
    db().runInTransaction {
      old.forEach { segment ->
        val prior = RuleCodec.decode(segment.rule)
        dao.series(
          segment.copy(
            state = if (prior.anchor >= boundary) "Archived" else segment.state,
            rule =
              RuleCodec.encode(
                prior.copy(endExclusive = minOf(prior.endExclusive ?: boundary, boundary))
              ),
            revision = segment.revision + 1,
          )
        )
        dao.pendingSeries(PendingSeries("$operation:${segment.id}", segment.id))
      }
      dao.series(
        SeriesRecord(
          nextId,
          family,
          encodeTemplate(record),
          RuleCodec.encode(nextRule),
          state = old.last().state,
          createdAtMs = now(),
        )
      )
      dao.pendingSeries(PendingSeries(operation, nextId))
      dao.receipt(CreationReceipt(operation, nextId, "RoutineReplace", family))
      checkpoint()
    }
    recover()
  }

  /** Recover CE intents when unlocked; protected rules remain sufficient when locked. */
  fun recover() {
    if (unlocked()) {
      val dao = db().records()
      // Restore identity exclusions before any replenishment, including Direct Boot.
      dao
        .purged()
        .filter { it.segmentId != null }
        .forEach { exclusion ->
          val old = alerts.find(exclusion.id)
          if (old?.state != "Deleted") {
            old?.let {
              try {
                scheduler.cancel(it)
              } catch (_: Exception) {
                /* generation fenced below */
              }
            }
            alerts.put(
              AlertRecord(
                exclusion.id,
                0,
                (old?.generation ?: 0) + 1,
                "Deleted",
                segmentId = exclusion.segmentId,
                nominalSlot = exclusion.nominalSlot,
                exception = true,
              )
            )
          }
        }
      val pending = dao.pendingSeries()
      val ids =
        (pending.map { it.segmentId } +
            alerts.plans().filter { it.state in setOf("Changing", "ChangingPaused") }.map { it.id })
          .distinct()
      ids.forEach { id ->
        val series = dao.series(id)
        if (series == null) {
          operational.runInTransaction {
            alerts
              .all()
              .filter { it.segmentId == id && it.state.startsWith("Held:") }
              .forEach {
                alerts.put(it.copy(state = "Deleted", previousState = null, targetMs = 0))
              }
            alerts.removePlan(id)
          }
          return@forEach
        }
        val private = template(series)
        val rule = RuleCodec.decode(series.rule)
        operational.runInTransaction {
          if (private.routineId != null) {
            // Fence already-owned dates before publishing a replacement's DP
            // rule. A crash before registration must not let Direct Boot revive
            // a different occurrence for an existing dated session.
            db()
              .routines()
              .sessions()
              .filter { it.routineId == private.routineId }
              .forEach { saved ->
                val nominal = LocalDate.parse(saved.date).atTime(rule.anchor.toLocalTime())
                if (
                  nominal >= rule.anchor &&
                    (rule.endExclusive == null || nominal < rule.endExclusive) &&
                    nominal.dayOfWeek.value in rule.weekdays
                ) {
                  val occurrence = occurrenceId(id, nominal.toString())
                  if (occurrence != saved.occurrenceId) {
                    val prior = alerts.find(occurrence)
                    val slot = Recurrence.resolve(rule, nominal, zone())
                    if (prior == null)
                      alerts.put(
                        AlertRecord(
                          occurrence,
                          slot.alarmAtMs,
                          1,
                          "Expired",
                          mode = private.mode,
                          sound = private.sound,
                          vibration = private.vibration,
                          segmentId = id,
                          nominalSlot = nominal.toString(),
                          resolvedZone = slot.zoneId,
                          profile = RoutinePolicy.PROFILE,
                          expiresAtMs = RoutinePolicy.end(nominal.toLocalDate(), zone()),
                          dayEnded = true,
                        )
                      )
                    else if (!prior.dayEnded) {
                      alerts.put(
                        prior.copy(
                          state = "Expired",
                          dayEnded = true,
                          generation = prior.generation + 1,
                        )
                      )
                      try {
                        scheduler.cancel(prior)
                      } catch (_: Exception) {}
                    }
                  }
                }
              }
          }
          val previousPlan = alerts.plan(id)
          val trash = dao.seriesTrash(series.seriesId)
          if (trash == null) {
            alerts
              .all()
              .filter { it.segmentId == id && it.state.startsWith("Held:") }
              .forEach { held ->
                val prior = held.state.removePrefix("Held:")
                val restored =
                  when {
                    dao.purged(held.occurrenceId) != null -> "Deleted"
                    prior == "PastNoAlert" -> "NoAlert"
                    prior in setOf("Alerting", "Starting", "Notified") -> "Interrupted"
                    prior !in setOf("Pending", "Scheduled", "Blocked", "NoAlert", "Paused") -> prior
                    scheduledAt(held, rule) <= now() ->
                      if (held.exception) "Elapsed" else "PauseSkipped"
                    prior == "Paused" -> "Paused"
                    else -> "Pending"
                  }
                alerts.put(held.copy(state = restored, generation = held.generation + 1))
              }
          }
          val resumingPaused =
            private.routineId == null &&
              series.state == "Active" &&
              previousPlan?.state == "ChangingPaused"
          val resumeAt = now()
          val resumeCursor =
            if (resumingPaused) {
              val previousCursor = previousPlan?.materializedThrough?.let(LocalDateTime::parse)
              val lower =
                previousCursor?.let {
                  scheduledAt(Recurrence.resolve(rule, it, zone()), private.mode) - 1
                } ?: -367L * 86_400_000
              Recurrence.future(rule, lower, zone(), private.mode)
                .takeWhile { scheduledAt(it, private.mode) <= resumeAt }
                .lastOrNull()
                ?.nominal
                ?.toString()
            } else null
          val plan =
            SeriesPlan(
              id,
              RuleCodec.encode(rule),
              if (trash != null && trash.fromSlot == null) "Paused" else series.state,
              private.mode,
              private.sound,
              private.vibration,
              (dao.settings() ?: SettingsRecord()).snoozeMinutes,
              rule.zone(zone()).id,
              listOfNotNull(previousPlan?.materializedThrough, resumeCursor).maxOrNull(),
              if (private.routineId != null) RoutinePolicy.PROFILE else "Reminder",
            )
          alerts.plan(plan)
          // Materialize a new silent series' still-open day once, in the same
          // protected transaction as its plan. Never backfill a pause, import
          // or replacement, or use up either of the two future registrations.
          if (
            previousPlan == null &&
              private.routineId == null &&
              private.mode == "None" &&
              rule.allDay &&
              pending.any {
                it.segmentId == id && dao.receipt(it.operationId)?.kind == "CreateSeries"
              }
          ) {
            val created = series.createdAtMs
            Recurrence.future(
                rule,
                created,
                ZoneId.of(private.zoneId),
                private.mode,
                includeCurrentAllDay = true,
              )
              .firstOrNull()
              ?.takeIf { it.eventStartMs <= created }
              ?.let { retainElapsedSlot(plan, it) }
          }
          alerts
            .all()
            .filter { it.segmentId == id && it.state == "SeriesChanging" }
            .forEach { alert ->
              val nominal = LocalDateTime.parse(alert.nominalSlot)
              val slot = Recurrence.resolve(rule, nominal, zone())
              val wasPaused = alert.previousState == "Paused" && private.routineId == null
              val expiredWhilePaused =
                wasPaused &&
                  series.state == "Active" &&
                  (scheduledAt(alert, rule) <= resumeAt ||
                    scheduledAt(slot, private.mode) <= resumeAt)
              val belongs =
                Recurrence.future(rule, resumeAt, zone(), private.mode)
                  .takeWhile { it.nominal <= nominal }
                  .any { it.nominal == nominal }
              val replaced =
                series.state == "Archived" ||
                  !belongs ||
                  (rule.endExclusive != null && nominal >= rule.endExclusive)
              alerts.put(
                alert.copy(
                  state =
                    when {
                      series.state == "Archived" -> "Replaced"
                      rule.endExclusive != null && nominal >= rule.endExclusive -> "Replaced"
                      expiredWhilePaused -> "PauseSkipped"
                      series.state == "Paused" && wasPaused -> "Paused"
                      replaced -> "Replaced"
                      series.state == "Paused" -> "Paused"
                      else -> "Pending"
                    },
                  targetMs =
                    if (wasPaused && belongs && !expiredWhilePaused) slot.alarmAtMs
                    else alert.targetMs,
                  resolvedZone =
                    if (wasPaused && belongs && !expiredWhilePaused) slot.zoneId
                    else alert.resolvedZone,
                  previousState = null,
                )
              )
            }
        }
        if (private.routineId == null)
          alerts
            .all()
            .filter {
              it.segmentId == id &&
                it.state == "Pending" &&
                (it.exception || series.state == "Active")
            }
            .forEach { register(it) }
      }
      dao.pendingSeries().forEach { dao.acknowledgeSeries(it.operationId) }
    }
    replenish()
    materialize()
  }

  private fun retainElapsedSlot(plan: SeriesPlan, slot: ResolvedSlot) {
    val id = occurrenceId(plan.id, slot.nominal.toString())
    if (alerts.find(id) == null)
      alerts.put(
        AlertRecord(
          id,
          slot.alarmAtMs,
          1,
          if (plan.mode == "None") "NoAlert"
          else if (plan.profile == RoutinePolicy.PROFILE) "Available" else "Missed",
          mode = plan.mode,
          sound = plan.sound,
          vibration = plan.vibration,
          snoozeMinutes = plan.snoozeMinutes,
          segmentId = plan.id,
          nominalSlot = slot.nominal.toString(),
          resolvedZone = slot.zoneId,
          profile = plan.profile,
          expiresAtMs =
            if (plan.profile == RoutinePolicy.PROFILE)
              RoutinePolicy.end(slot.nominal.toLocalDate(), ZoneId.of(slot.zoneId))
            else 0,
        )
      )
  }

  /** Two independent normal future slots per segment, in addition to exceptions. */
  fun replenish() {
    for (plan in alerts.plans().filter { it.state == "Active" }) {
      val rule = RuleCodec.decode(plan.rule)
      val resolvedZone = rule.zone(zone()).id
      // Retain elapsed slots beyond the two-registration window after a long
      // outage. These rows are silent; they never dispatch presentation.
      plan.materializedThrough?.let { cursor ->
        val nominal = LocalDateTime.parse(cursor)
        val boundary = scheduledAt(Recurrence.resolve(rule, nominal, zone()), plan.mode)
        val elapsedSlots =
          Recurrence.future(rule, boundary - 1, zone(), plan.mode)
            .filter { it.nominal > nominal }
            .takeWhile { scheduledAt(it, plan.mode) <= now() }
            .toList()
        operational.runInTransaction {
          elapsedSlots.forEach { retainElapsedSlot(plan, it) }
        }
      }
      val rows = alerts.all().filter { it.segmentId == plan.id }
      // Elapsed delivery is never revived by travel/recovery. The receiver itself
      // may still handle its ordinary callback within the lateness window.
      rows
        .filter { !it.exception && scheduledAt(it, rule) <= now() && it.state in setOf("Paused") }
        .forEach {
          alerts.put(
            it.copy(
              state =
                when {
                  it.profile != RoutinePolicy.PROFILE -> "PauseSkipped"
                  it.mode == "None" -> "NoAlert"
                  else -> "Available"
                },
              generation = it.generation + 1,
            )
          )
        }
      if (plan.resolvedZone != resolvedZone) {
        rows
          .filter {
            !it.exception &&
              (scheduledAt(it, rule) > now() ||
                it.profile == RoutinePolicy.PROFILE &&
                  !it.dayEnded &&
                  it.nominalSlot!!.substringBefore('T') >
                    RoutinePolicy.date(now(), zone()).toString()) &&
              it.state in setOf("Scheduled", "Pending", "Blocked", "NoAlert")
          }
          .forEach { old ->
            val slot = Recurrence.resolve(rule, LocalDateTime.parse(old.nominalSlot), zone())
            alerts.put(
              old.copy(
                targetMs = slot.alarmAtMs,
                resolvedZone = resolvedZone,
                generation = old.generation + 1,
                state = "Pending",
                expiresAtMs =
                  if (plan.profile == RoutinePolicy.PROFILE)
                    RoutinePolicy.end(slot.nominal.toLocalDate(), ZoneId.of(resolvedZone))
                  else 0,
              )
            )
            try {
              scheduler.cancel(old)
            } catch (_: Exception) {
              /* old callback fenced */
            }
          }
        alerts.plan(plan.copy(resolvedZone = resolvedZone))
      }
      val eligible = setOf("Scheduled", "Pending", "Blocked", "Paused", "NoAlert")
      val candidates =
        Recurrence.future(rule, now(), zone(), plan.mode)
          .filter { slot ->
            val existing = alerts.find(occurrenceId(plan.id, slot.nominal.toString()))
            existing == null ||
              (!existing.exception &&
                scheduledAt(existing, rule) > now() &&
                existing.state in eligible)
          }
          .take(2)
          .toList()
      candidates.forEach { slot ->
        val nominal = slot.nominal.toString()
        val id = occurrenceId(plan.id, nominal)
        val old = alerts.find(id)
        val desired =
          old
            ?: AlertRecord(
              id,
              slot.alarmAtMs,
              1,
              "Pending",
              mode = plan.mode,
              sound = plan.sound,
              vibration = plan.vibration,
              snoozeMinutes = plan.snoozeMinutes,
              segmentId = plan.id,
              nominalSlot = nominal,
              resolvedZone = slot.zoneId,
              profile = plan.profile,
              expiresAtMs =
                if (plan.profile == RoutinePolicy.PROFILE)
                  RoutinePolicy.end(slot.nominal.toLocalDate(), ZoneId.of(slot.zoneId))
                else 0,
            )
        if (desired.state != "Scheduled" && desired.state != "NoAlert")
          register(desired.copy(state = "Pending"))
      }
      val latest =
        alerts.all().filter { it.segmentId == plan.id }.mapNotNull { it.nominalSlot }.maxOrNull()
      alerts.plan(
        (alerts.plan(plan.id) ?: plan).copy(
          materializedThrough = listOfNotNull(latest, plan.materializedThrough).maxOrNull()
        )
      )
    }
  }
}
