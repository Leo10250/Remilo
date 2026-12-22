package com.remilo.alarm.engine

import com.remilo.alarm.core.Recurrence
import com.remilo.alarm.data.*
import com.remilo.alarm.system.AlarmRegistrar
import java.time.LocalDateTime
import java.time.ZoneId
import org.json.JSONObject

/** Runs on the engine queue. A group owns original rules and dates until Restore or Purge. */
internal class SeriesRemoval(
  private val content: () -> ContentDatabase,
  private val operational: OperationalDatabase,
  private val series: SeriesCoordinator,
  private val scheduler: AlarmRegistrar,
  private val now: () -> Long,
  private val stopDelivery: (AlertRecord) -> Unit,
) {
  private val dao
    get() = content().records()

  private val alerts
    get() = operational.records()

  fun rows(): List<Pair<ReminderRecord, Map<String, Any?>>> {
    val groups = dao.seriesTrash()
    if (groups.isEmpty()) return emptyList()
    val counts = dao.all().groupingBy { it.seriesTrashId }.eachCount()
    return groups.map { group ->
      val segment = requireNotNull(dao.series(group.segmentId))
      val row =
        series
          .template(segment)
          .copy(
            id = group.id,
            deleted = true,
            revision = dao.familyRevision(group.id),
            createdAtMs = group.atMs,
          )
      row to
        mapOf(
          "segmentId" to group.segmentId,
          "fromDate" to group.fromSlot?.substringBefore('T'),
          "zoneId" to RuleCodec.decode(segment.rule).zoneId,
          "count" to (counts[group.id] ?: 0),
          "trashedAtMs" to group.atMs,
        )
    }
  }

  fun apply(operation: String, command: Map<String, Any?>): Map<String, Any?> {
    fun reject(code: String) = mapOf("status" to "Rejected", "errorCode" to code)
    val kind = command["kind"] as String
    val identity = commandIdentity(command)
    dao.receipt(operation)?.let {
      if (it.kind != kind || it.sourceId != identity) return reject("OPERATION_REUSED")
      series.recover()
      return mapOf("status" to "Applied")
    }
    val selected = dao.series(command["segmentId"] as? String ?: "") ?: return reject("NOT_FOUND")
    val family = selected.seriesId
    val members = dao.series().filter { it.seriesId == family }
    if (members.any { series.template(it).routineId != null })
      return reject("ROUTINE_ACTION_REQUIRED")
    if (
      (command["expectedRevision"] as? Number)?.toDouble() != dao.familyRevision(family).toDouble()
    )
      return reject("STALE_REVISION")
    val saved = dao.seriesTrash(family)
    val restoring = kind == "RestoreSeries"
    val purging = kind == "PurgeSeries"
    val ending = kind == "EndSeries"
    if ((restoring || purging) != (saved != null)) return reject("NOT_ELIGIBLE")
    val source = command["sourceOccurrenceId"]
    val origin =
      if (source != null) {
        val row = dao.find(source as? String ?: "") ?: return reject("NOT_FOUND")
        if (
          row.segmentId != selected.id ||
            row.deleted ||
            row.seriesTrashId != null ||
            row.revision.toDouble() !=
              (command["expectedOccurrenceRevision"] as? Number)?.toDouble()
        )
          return reject("STALE_REVISION")
        row
      } else null
    val from =
      if (kind == "TrashFollowing")
        origin?.nominalSlot?.let(LocalDateTime::parse) ?: return reject("NOT_ELIGIBLE")
      else saved?.fromSlot?.let(LocalDateTime::parse)
    val at = now()
    val ids = members.map { it.id }.toSet()
    val wholePurge = purging && from == null
    val previous = if (saved != null) JSONObject(saved.rules) else JSONObject()
    val boundaries = members.associate { member ->
      val rule = RuleCodec.decode(member.rule)
      member.id to
        if (ending)
          Recurrence.future(rule, at, ZoneId.systemDefault(), series.template(member).mode)
            .firstOrNull()
            ?.nominal
        else from ?: rule.anchor
    }
    val rows = dao.all().filter { it.segmentId in ids }
    val pastSilent =
      rows.filter { it.mode == "None" && it.eventStartMs <= at }.map { it.id }.toSet()
    fun included(slot: String?) =
      from == null || (slot != null && LocalDateTime.parse(slot) >= from)
    // Fence the full affected set atomically before cancelling OS work. Changing plans
    // allow recovery to finish the committed CE transition or roll back an interrupted one.
    val affected =
      if (saved != null) emptyList()
      else
        alerts.all().filter { alert ->
          alert.segmentId in ids &&
            alert.nominalSlot != null &&
            if (ending) {
              val boundary = boundaries[alert.segmentId]
              boundary != null &&
                LocalDateTime.parse(alert.nominalSlot) >= boundary &&
                alert.state in setOf("Pending", "Scheduled", "Blocked", "Paused", "NoAlert")
            } else included(alert.nominalSlot)
        }
    operational.runInTransaction {
      members.forEach { member ->
        alerts.plan(member.id)?.let {
          alerts.plan(
            it.copy(state = if (restoring || it.state == "Paused") "ChangingPaused" else "Changing")
          )
        }
      }
      affected.forEach { alert ->
        val state =
          when {
            ending -> "SeriesChanging"
            alert.state == "NoAlert" && alert.occurrenceId in pastSilent -> "Held:PastNoAlert"
            else -> "Held:" + alert.state
          }
        alerts.put(
          alert.copy(
            state = state,
            sessionId = null,
            generation = alert.generation + 1,
            previousState = if (ending) alert.state else alert.previousState,
          )
        )
      }
    }
    affected.forEach {
      runCatching { scheduler.cancel(it) }
      stopDelivery(it)
    }
    content().runInTransaction {
      members.forEach { member ->
        val rule = RuleCodec.decode(member.rule)
        val boundary = boundaries[member.id]
        val nextRule =
          when {
            restoring -> previous.getString(member.id)
            purging || boundary == null -> member.rule
            else ->
              RuleCodec.encode(
                rule.copy(endExclusive = minOf(rule.endExclusive ?: boundary, boundary))
              )
          }
        if (saved == null) previous.put(member.id, member.rule)
        if (!wholePurge) dao.series(member.copy(rule = nextRule, revision = member.revision + 1))
        dao.pendingSeries(PendingSeries("$operation:${member.id}", member.id))
      }
      if (!ending) {
        rows
          .filter { if (saved != null) it.seriesTrashId == family else included(it.nominalSlot) }
          .forEach { row ->
            dao.purgePending(row.id)
            if (purging) {
              if (dao.purged(row.id) == null)
                dao.purge(PurgedOccurrence(row.id, row.segmentId, row.nominalSlot))
              dao.purgeHistory(row.id)
              dao.purgeReminder(row.id)
            } else
              dao.update(
                row.copy(
                  seriesTrashId = if (restoring) null else family,
                  revision = row.revision + 1,
                )
              )
          }
        when {
          wholePurge -> {
            dao.purgeSeriesFamily(family)
            dao.seriesTrash(SeriesTrash(family, "", null, 0, "{}"))
          }
          saved != null -> dao.clearSeriesTrash(family)
          else ->
            dao.seriesTrash(
              SeriesTrash(family, selected.id, from?.toString(), at, previous.toString())
            )
        }
      }
      dao.receipt(CreationReceipt(operation, family, kind, identity))
    }
    series.recover()
    return if (restoring) series.response(selected.id) else mapOf("status" to "Applied")
  }
}
