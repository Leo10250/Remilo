package com.remilo.alarm.engine

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.SystemClock
import android.os.UserManager
import android.util.Log
import com.remilo.alarm.core.AlarmPolicy
import com.remilo.alarm.core.AlarmSounds
import com.remilo.alarm.core.AppearancePolicy
import com.remilo.alarm.core.CivilTime
import com.remilo.alarm.core.DeliverySnapshot
import com.remilo.alarm.core.OverduePolicy
import com.remilo.alarm.core.PostponeTimePolicy
import com.remilo.alarm.core.Recurrence
import com.remilo.alarm.core.RoutinePolicy
import com.remilo.alarm.core.StorageFailureDiagnostics
import com.remilo.alarm.data.*
import com.remilo.alarm.presentation.L10n
import com.remilo.alarm.presentation.NativeMessages
import com.remilo.alarm.system.*
import java.time.Instant
import java.time.ZoneId
import java.util.UUID
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.TimeUnit

/** The process-lifetime serialized owner. This class has no Expo/React imports. */
class AlarmEngine
internal constructor(
  private val context: Context,
  private val scheduler: AlarmRegistrar = AlarmScheduler(context),
  private val now: () -> Long = System::currentTimeMillis,
  private val elapsed: () -> Long = SystemClock::elapsedRealtime,
  private val appearanceZone: () -> ZoneId = ZoneId::systemDefault,
  private val systemDark: () -> Boolean = {
    (context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
      Configuration.UI_MODE_NIGHT_YES
  },
  private val beforeAppearanceWrite: () -> Unit = {},
  private val completionCheckpoint: (String) -> Unit = {},
  private val bulkSnoozeCheckpoint: (String) -> Unit = {},
  private val purgeCheckpoint: (String) -> Unit = {},
  private val beforeLanguageProjection: () -> Unit = {},
  private val routineCheckpoint: (String) -> Unit = {},
  private val routineAlertCheckpoint: (String) -> Unit = {},
) {
  private val worker = Executors.newSingleThreadExecutor { task -> Thread(task, "Remilo-state") }
  private var lastMediaSweep = -3_600_000L
  private val retainedImports = mutableSetOf<String>()
  private val deletingImports = mutableSetOf<String>()
  private val operational = OperationalDatabase.open(context)
  private val alerts = operational.records()
  private val languages =
    LanguageCoordinator(context, alerts, beforeProjection = beforeLanguageProjection)
  @Volatile private var presentationRevision: Long = 0
  @Volatile
  private var presentation: Map<String, Any> =
    mapOf(
      "languagePreference" to "en",
      "resolvedLanguage" to "en",
      "localeTag" to "en",
      "uses24HourClock" to false,
    )

  fun presentationSnapshot(): Map<String, Any> = presentation

  private fun defaultSettings() = SettingsRecord(language = languages.reconcile().preference)

  private fun reconcileLanguage() {
    val language = languages.reconcile()
    if (unlocked()) {
      val dao = content().records()
      val saved = dao.settings()
      if (language.externalPending || saved == null) {
        val next =
          (saved ?: defaultSettings()).let {
            if (it.language == language.preference) it
            else
              it.copy(
                language = language.preference,
                revision = it.revision + 1,
                lastOperationId = "",
              )
          }
        dao.settings(next)
        languages.imported(next.revision)
      } else if (saved.language != language.preference)
        languages.commit(saved.language, saved.revision)
    }
    val nextPresentation = languages.snapshot()
    if (nextPresentation != presentation) presentationRevision++
    presentation = nextPresentation
  }

  private fun reconcileDeliveryPresentation() {
    try {
      reconcileLanguage()
    } catch (error: Exception) {
      // Locale projection is retryable presentation work. It cannot fence an
      // already durable alarm or prevent protected completion/recovery.
      Log.w("Remilo", "Language projection deferred: ${error.javaClass.simpleName}")
      val cached = languages.cachedSnapshot()
      if (cached != presentation) presentationRevision++
      presentation = cached
    }
  }

  fun presentationChanged(finished: () -> Unit = {}) = submit {
    com.remilo.alarm.widget.WidgetWork.request(context, includePreview = true)
    try {
      reconcileLanguage()
      val notifications = AlarmNotifications(context)
      val active = context.getSystemService(NotificationManager::class.java).activeNotifications
      for (posted in active) {
        if (posted.id == AlarmNotifications.FOREGROUND_ID) continue
        val record = posted.tag?.let { alerts.find(it) } ?: continue
        if (record.profile == RoutinePolicy.PROFILE) {
          if (record.state == "Notified" && record.expiresAtMs > now())
            notifications.routine(
              record,
              if (unlocked()) content().records().find(record.occurrenceId)?.title else null,
              resolveAppearance(),
              now(),
              true,
            )
          else notifications.clearAttention(record.occurrenceId)
          continue
        }
        if (record.state in setOf("Stopped", "TimedOut", "Missed", "Interrupted", "Blocked"))
          notifications.unresolved(record)
        else if (record.mode == "Notification")
          notifications.regular(
            record,
            if (unlocked())
              content().records().find(record.occurrenceId)?.title
                ?: com.remilo.alarm.presentation.L10n.text(context, NativeMessages.m_31757bbfa17e())
            else com.remilo.alarm.presentation.L10n.text(context, NativeMessages.m_31757bbfa17e()),
            resolveAppearance(),
            true,
          )
      }
      // Text-only refresh: never enters the audio-start path.
      alerts.activeSession()?.let { session ->
        val members =
          alerts.members(session.id).map {
            it to
              if (unlocked())
                content().records().find(it.occurrenceId)?.title
                  ?: com.remilo.alarm.presentation.L10n.text(
                    context,
                    NativeMessages.m_31757bbfa17e(),
                  )
              else com.remilo.alarm.presentation.L10n.text(context, NativeMessages.m_31757bbfa17e())
          }
        if (members.isNotEmpty())
          notifications.update(
            session.id,
            members,
            AppearancePolicy.captured(session.resolvedAtmosphere, session.resolvedBrightness),
          )
      }
      listeners.forEach {
        try {
          it()
        } catch (_: Exception) {}
      }
    } finally {
      finished()
    }
  }

  private var content: ContentDatabase? = null
  private val listeners = CopyOnWriteArrayList<() -> Unit>()
  private val previewListeners = CopyOnWriteArrayList<(Map<String, Any>) -> Unit>()
  private val preview =
    SoundPreviewController(
      context,
      { task -> submit(task = task) },
      { snapshot ->
        previewListeners.forEach {
          try {
            it(snapshot)
          } catch (_: Exception) {
            /* detached bridge */
          }
        }
      },
    )
  private val series =
    SeriesCoordinator(context, ::content, operational, scheduler, now, ::register) { id, title ->
      val alert = alerts.find(id)
      if (alert?.state == "Notified")
        AlarmNotifications(context).renamePosted(alert, title, resolveAppearance())
      alert?.sessionId?.let { RingingService.refresh(context, it) }
    }
  private val seriesRemoval =
    SeriesRemoval(::content, operational, series, scheduler, now) { alert ->
      AlarmNotifications(context).clearAttention(alert.occurrenceId)
      alert.sessionId?.let(::refreshOrEndSession)
    }
  private val routines =
    RoutineCoordinator(
      context,
      ::content,
      operational,
      series,
      scheduler,
      now,
      ::register,
      routineCheckpoint,
      ::refreshOrEndSession,
    )

  private class InputError(val field: String, message: String) : IllegalArgumentException(message)

  private fun validate(valid: Boolean, field: String, message: String) {
    if (!valid) throw InputError(field, message)
  }

  init {
    AlarmNotifications(context)
    submit {
      reconcileDeliveryPresentation()
      // A surviving row from a prior process is evidence of interruption, not a
      // request to restart playback. Monotonic values never cross process recovery.
      alerts.activeSession()?.let { endSession(it.id, "Interrupted") }
      alerts.pendingBulkSnoozes().forEach { resumeBulkSnooze(it) }
      alerts.pendingRoutineAlerts().forEach { settleRoutineAlert(it) }
      if (unlocked())
        try {
          syncProtectedSettings(prepareContentActions().records().settings() ?: defaultSettings())
        } catch (_: Exception) {
          /* Presentation recovery must not block autonomous delivery. */
        }
    }
  }

  private fun unlocked() = context.getSystemService(UserManager::class.java).isUserUnlocked

  private fun content(): ContentDatabase {
    check(unlocked()) { "User must unlock first" }
    return content ?: ContentDatabase.open(context).also { content = it }
  }

  /** Called on the existing worker before CE reads and revision validation. */
  private fun prepareContentActions(): ContentDatabase {
    val db = content()
    // Reserve protected delivery operation IDs before any content command can reuse them.
    // Identity mirrors contain no authored content and never enter portable backups.
    alerts.routineAlertReceipts().forEach { receipt ->
      if (db.records().receipt(receipt.operationId) == null)
        db
          .records()
          .receipt(
            CreationReceipt(
              receipt.operationId,
              receipt.occurrenceId,
              "RoutineAlarmDelivery",
              receipt.fingerprint,
            )
          )
    }
    closeProtectedRoutineDays()
    routines.recoverOperations()
    if (
      db.routines().plans().isNotEmpty() ||
        db.records().pendingSeries().isNotEmpty() ||
        alerts.plans().any { it.state == "Changing" || it.state == "ChangingPaused" }
    )
      series.recover()
    series.materialize()
    routines.reconcile()
    if (elapsed() - lastMediaSweep >= 3_600_000L) {
      lastMediaSweep = elapsed()
      runCatching { ExerciseImages(context).clean(db) }
    }
    for (completion in alerts.completions()) {
      if (db.records().purged(completion.occurrenceId) != null) {
        alerts.acknowledgeCompletion(completion.operationId)
        continue
      }
      db.runInTransaction {
        // The history key proves CE commit, including a lost DP acknowledgement.
        // A later Reopen must never be overwritten by replay of that commit.
        val committed = db.records().historyOperation(completion.operationId)
        if (committed == null) {
          val record =
            checkNotNull(db.records().find(completion.occurrenceId)) {
              "Completion content not materialized"
            }
          db.records().update(record.copy(completed = true, revision = record.revision + 1))
          db
            .records()
            .history(
              HistoryRecord(
                completion.operationId,
                record.id,
                "Done",
                completion.occurredAtMs,
                completion.generation,
              )
            )
          completionCheckpoint("content-before-commit")
        } else
          check(
            committed.kind == "Done" &&
              committed.occurrenceId == completion.occurrenceId &&
              committed.generation == completion.generation
          ) {
            "Completion operation was reused"
          }
      }
      completionCheckpoint("content-committed")
      alerts.acknowledgeCompletion(completion.operationId)
    }
    replayHistory(db)
    return db
  }

  private fun submit(finished: () -> Unit = {}, task: () -> Unit) {
    try {
      worker.execute {
        try {
          task()
        } catch (error: Exception) {
          Log.e("Remilo", "Native operation failed: ${StorageFailureDiagnostics.summary(error)}")
        } finally {
          finished()
        }
      }
    } catch (_: RejectedExecutionException) {
      finished() /* detached native callback after close */
    }
  }

  private fun changed() {
    com.remilo.alarm.widget.WidgetWork.request(context)
    listeners.forEach {
      try {
        it()
      } catch (_: Exception) {
        /* detached bridge */
      }
    }
  }

  fun observe(listener: () -> Unit): AutoCloseable {
    listeners.add(listener)
    return AutoCloseable { listeners.remove(listener) }
  }

  fun observeSoundPreview(listener: (Map<String, Any>) -> Unit): AutoCloseable {
    previewListeners.add(listener)
    return AutoCloseable { previewListeners.remove(listener) }
  }

  fun request(block: () -> Any?, resolve: (Any?) -> Unit, reject: (String) -> Unit) {
    submit {
      try {
        resolve(block())
      } catch (_: BackupLimitException) {
        reject("BACKUP_TOO_LARGE")
      } catch (_: IllegalArgumentException) {
        reject("INVALID_INPUT")
      } catch (error: IllegalStateException) {
        Log.e("Remilo", "Native request failed: ${StorageFailureDiagnostics.summary(error)}")
        reject("NOT_AVAILABLE")
      } catch (error: Exception) {
        Log.e("Remilo", "Native request failed: ${StorageFailureDiagnostics.summary(error)}")
        reject("STORAGE_ERROR")
      }
    }
  }

  fun capabilities(): Map<String, Any?> {
    val active = alerts.activeSession()
    val members = active?.let { alerts.members(it.id) }.orEmpty()
    return deliveryCapabilities() +
      mapOf(
        "unlocked" to unlocked(),
        "activeSessionId" to (active?.id ?: ""),
        "activeSessionActions" to
          if (
            active != null &&
              members.isNotEmpty() &&
              members.none { it.profile == RoutinePolicy.PROFILE }
          )
            mapOf(
              "sessionId" to active.id,
              "members" to
                DeliverySnapshot.maps(
                  members.map { DeliverySnapshot.Member(it.occurrenceId, it.generation) }
                ),
              "snoozeMinutes" to members.first().snoozeMinutes,
            )
          else null,
        "observedAtMs" to now(),
      )
  }

  private fun deliveryCapabilities(): Map<String, Boolean> {
    AlarmNotifications(context) // Create channels before presenting their actual system settings.
    val manager = context.getSystemService(NotificationManager::class.java)
    val channel = manager.getNotificationChannel(AlarmNotifications.RINGING_CHANNEL)
    val notificationChannel =
      manager.getNotificationChannel(AlarmNotifications.NOTIFICATION_CHANNEL)
    val routineChannel = manager.getNotificationChannel(AlarmNotifications.ROUTINE_CHANNEL)
    return mapOf(
      "exactAlarms" to scheduler.canSchedule(),
      "notifications" to manager.areNotificationsEnabled(),
      "channelEnabled" to
        (channel == null || channel.importance != NotificationManager.IMPORTANCE_NONE),
      "notificationChannelEnabled" to
        (notificationChannel == null ||
          notificationChannel.importance != NotificationManager.IMPORTANCE_NONE),
      "routineChannelEnabled" to
        (routineChannel == null ||
          routineChannel.importance != NotificationManager.IMPORTANCE_NONE),
      "routineChannelQuiet" to
        (routineChannel == null ||
          routineChannel.importance <= NotificationManager.IMPORTANCE_LOW &&
            routineChannel.sound == null &&
            !routineChannel.shouldVibrate()),
      "fullScreen" to manager.canUseFullScreenIntent(),
    )
  }

  private fun ready(
    mode: String = "Alarm",
    routine: Boolean = false,
    capabilities: Map<String, Boolean> = deliveryCapabilities(),
  ): Boolean =
    (mode != "Alarm" || capabilities["exactAlarms"] == true) &&
      capabilities["notifications"] == true &&
      capabilities[
        when {
          mode != "Notification" -> "channelEnabled"
          routine -> "routineChannelEnabled"
          else -> "notificationChannelEnabled"
        }] == true

  private fun routineReady(mode: String = "Notification"): Boolean = ready(mode, routine = true)

  fun queryRoutines(): List<Map<String, Any?>> {
    prepareContentActions()
    return routines.plans()
  }

  fun stageExerciseImage(image: ExerciseImage, lease: String): Map<String, Any> {
    val db = content()
    val media = ExerciseImages(context)
    require(media.file(image.id).isFile)
    db.routines().image(image)
    media.lease(image.id, lease)
    return mapOf(
      "id" to image.id,
      "uri" to android.net.Uri.fromFile(media.file(image.id)).toString(),
      "width" to image.width,
      "height" to image.height,
      "lease" to lease,
    )
  }

  fun exerciseImage(id: String, lease: String?): Map<String, Any>? {
    val db = content()
    val media = ExerciseImages(context)
    val image = db.routines().image(id) ?: return null
    if (!media.file(id).isFile) return null
    lease?.let { media.lease(id, it) }
    return mapOf(
      "id" to id,
      "uri" to android.net.Uri.fromFile(media.file(id)).toString(),
      "width" to image.width,
      "height" to image.height,
    )
  }

  fun releaseExerciseImage(lease: String) {
    val images = ExerciseImages(context)
    images.release(lease)
    images.clean(content())
  }

  fun captureBackupFile(lease: String): Pair<String, List<ExerciseImage>> {
    val json = exportBackup()
    val bundle = BackupCodec.decode(json)
    bundle.images.forEach { ExerciseImages(context).lease(it.id, "$lease:${it.id}") }
    return json to bundle.images
  }

  fun releaseBackupFile(lease: String, images: List<ExerciseImage>) {
    images.forEach { ExerciseImages(context).release("$lease:${it.id}") }
  }

  fun preparedImportReplay(operation: String, fingerprint: String): Map<String, Any?>? {
    val receipt = content().records().receipt(operation) ?: return null
    if (receipt.kind != "Import" || receipt.sourceId != fingerprint)
      return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
    return importBackup("", emptyList(), operation, fingerprint)
  }

  fun retainPreparedImport(handle: String) {
    check(unlocked())
    require(PortableFiles.isImportHandle(handle) && handle !in deletingImports)
    retainedImports.add(handle)
  }

  fun releasePreparedImport(handle: String) {
    retainedImports.remove(handle)
  }

  internal fun protectedPreparedImports() = retainedImports + deletingImports

  internal fun claimAbandonedImports(candidates: List<String>): List<String> =
    if (unlocked()) candidates.filter { it !in retainedImports && deletingImports.add(it) }
    else emptyList()

  internal fun finishAbandonedImports(handles: List<String>) {
    deletingImports.removeAll(handles.toSet())
  }

  private val widgets by lazy {
    com.remilo.alarm.widget.WidgetCoordinator(
      context,
      now,
      ::resolveAppearance,
      { routineSession(it, null) },
      { query(mapOf("view" to "widget"), null) },
      ::liveWidgetRoutine,
      ::apply,
      { content().routines().operation(it)?.applied == true },
    )
  }

  private fun liveWidgetRoutine(id: String): Boolean =
    !routines.trashed(id) &&
      content().records().series().any {
        it.seriesId == id &&
          it.state != "Deleted" &&
          org.json.JSONObject(it.template).optString("routineId") == id &&
          !org.json.JSONObject(it.template).optBoolean("deleted")
      }

  fun widgetPlans(): List<Map<String, Any?>> {
    prepareContentActions()
    return routines.plans().filter { liveWidgetRoutine(it["id"] as String) }
  }

  fun widgetConfiguration(id: Int) = widgets.state.configuration(widgets.state.read(id))

  private var widgetProjectionEpoch = 0L

  fun configureWidget(id: Int, mode: String, routineId: String?, expected: Long) =
    widgets.configure(id, mode, routineId, expected)

  fun widgetSnapshot(
    id: Int,
    supportedHost: Boolean = true,
  ): com.remilo.alarm.widget.WidgetSnapshot {
    if (!unlocked() || !supportedHost)
      return com.remilo.alarm.widget.WidgetSnapshot(
        id,
        locked = true,
        appearance = resolveAppearance(),
      )
    reconcileLanguage()
    prepareContentActions()
    return widgets
      .snapshot(id)
      .copy(
        localeTag = presentation["localeTag"] as? String ?: "en",
        uses24HourClock = presentation["uses24HourClock"] == true,
        projectionEpoch = ++widgetProjectionEpoch,
      )
  }

  fun widgetPreview(mode: String, routineId: String?): com.remilo.alarm.widget.WidgetSnapshot {
    prepareContentActions()
    widgets.validate(mode, routineId)
    return widgets.snapshot(-1, com.remilo.alarm.widget.WidgetConfiguration(mode, routineId))
  }

  fun refreshWidget(id: Int, supportedHost: Boolean): com.remilo.alarm.widget.WidgetSnapshot {
    val current = widgetSnapshot(id, supportedHost)
    if (current.locked || !current.configured) return current
    widgets.acknowledgeRefresh(id)
    return current.copy(notice = null)
  }

  fun widgetAction(id: Int, token: String, supportedHost: Boolean = true): Map<String, Any?> {
    if (
      !unlocked() ||
        !supportedHost ||
        context.getSystemService(android.app.KeyguardManager::class.java).isDeviceLocked
    )
      return mapOf("status" to "Rejected", "errorCode" to "LOCKED")
    prepareContentActions()
    return widgets.act(id, token)
  }

  fun removeWidget(id: Int) = widgets.state.remove(id)

  fun restoreWidget(oldId: Int, newId: Int) = widgets.state.restore(oldId, newId)

  fun pruneWidgets(active: Set<Int>) = widgets.state.prune(active)

  fun captureWidgetPin(mode: String, routineId: String?): String {
    prepareContentActions()
    widgets.validate(mode, routineId)
    return widgets.state.capturePin(mode, routineId, now())
  }

  fun finishWidgetPin(token: String, id: Int) = widgets.state.finishPin(token, id, now())

  fun previewRoutine(input: Map<String, Any?>): Map<String, Any?> {
    prepareContentActions()
    return routines.preview(input)
  }

  fun routineSession(id: String, date: String?): Map<String, Any?>? {
    prepareContentActions()
    return routines.session(id, date)
  }

  fun routineHistory(id: String, cursor: String?): Map<String, Any?> {
    prepareContentActions()
    return routines.history(id, cursor)
  }

  fun query(filter: String, cursor: String?): Map<String, Any?> =
    query(mapOf("view" to filter), cursor)

  fun historyTargets(filter: Map<String, Any?>): Any {
    require(filter["view"] in setOf("completed", "deleted"))
    return query(filter, null, true).getValue("items")!!
  }

  fun query(
    filter: Map<String, Any?>,
    cursor: String?,
    targetsOnly: Boolean = false,
  ): Map<String, Any?> {
    val db = prepareContentActions()
    val queryNow = now()
    val zone = ZoneId.systemDefault()
    val day = Instant.ofEpochMilli(queryNow).atZone(zone).toLocalDate()
    val start = day.atStartOfDay(zone).toInstant().toEpochMilli()
    val end = day.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
    val search = (filter["search"] as? String)?.trim().orEmpty()
    val familySegments =
      (filter["seriesId"] as? String)
        ?.takeIf { it.isNotEmpty() }
        ?.let { family ->
          db.records().series().filter { it.seriesId == family }.map { it.id }.toSet()
        }
    val projectedAlerts = alerts.all().associateBy { it.occurrenceId }
    fun matches(record: ReminderRecord, alert: AlertRecord?) =
      (search.isEmpty() ||
        record.title.contains(search, true) ||
        record.notes.contains(search, true)) &&
        ((filter["segmentId"] as? String).isNullOrEmpty() ||
          record.segmentId == filter["segmentId"]) &&
        (familySegments == null || record.segmentId in familySegments) &&
        (if (filter.containsKey("listId")) record.listId == filter["listId"]
        else
          (filter["listName"] as? String).isNullOrEmpty() ||
            (record.listId?.let { db.records().list(it)?.name } ?: record.listName) ==
              filter["listName"]) &&
        (filter["deliveryIssuesOnly"] != true ||
          (record.mode != "None" &&
            alert?.state in setOf("Missed", "TimedOut", "Interrupted", "Blocked", "Failed"))) &&
        (filter["overdueOnly"] != true || overdue(record, queryNow, alert))
    val historical = filter["view"] in setOf("completed", "history", "deleted")
    val familyRows = if (filter["view"] == "deleted") routines.trashRows().toMap() else emptyMap()
    val repeatRows = if (filter["view"] == "deleted") seriesRemoval.rows().toMap() else emptyMap()
    val candidates =
      db.records().all().filter { it.seriesTrashId == null && !routines.trashed(it.routineId) }
    val delivery by lazy { deliveryCapabilities() }
    fun confirmedFuture(record: ReminderRecord, alert: AlertRecord): Boolean =
      !record.deleted &&
        !record.completed &&
        !record.skipped &&
        record.mode != "None" &&
        alert.state == "Scheduled" &&
        alert.targetMs > queryNow &&
        (alert.profile != RoutinePolicy.PROFILE || routinePromptEligible(alert, zone)) &&
        ready(alert.mode, routine = alert.profile == RoutinePolicy.PROFILE, capabilities = delivery)

    var earliestScheduledAlertMs: Long? = null
    var nextProjectionChangeAtMs = end
    val records =
      (candidates + familyRows.keys + repeatRows.keys).filter { record ->
        val alert = projectedAlerts[record.id]
        if (hiddenSeriesDate(record, alert, queryNow)) return@filter false
        val visible by lazy { routines.visible(record) }
        if (
          !historical &&
            record.routineId == null &&
            !record.deleted &&
            !record.completed &&
            !record.skipped
        ) {
          val boundary =
            if (alert?.state == "Paused") agendaAt(record, alert) else overdueAt(record, alert) + 1
          if (boundary > queryNow)
            nextProjectionChangeAtMs = minOf(nextProjectionChangeAtMs, boundary)
        }
        if (
          !historical &&
            alert != null &&
            alert.targetMs < (earliestScheduledAlertMs ?: Long.MAX_VALUE) &&
            confirmedFuture(record, alert) &&
            visible
        )
          earliestScheduledAlertMs = alert.targetMs
        val selected =
          when (filter["view"]) {
            "deleted" -> record.deleted
            "series" -> filter["seriesId"] is String && !record.deleted
            "history" -> !record.deleted && (record.completed || record.skipped)
            "completed" ->
              !record.deleted &&
                (record.completed || (filter["includeSkipped"] == true && record.skipped))
            "overdue" -> overdue(record, queryNow, alert)
            "attention" ->
              !record.deleted &&
                !record.completed &&
                !record.skipped &&
                (overdue(record, queryNow, alert) ||
                  alert?.state in
                    setOf(
                      "Missed",
                      "Stopped",
                      "TimedOut",
                      "Interrupted",
                      "Blocked",
                      "Failed",
                      "Notified",
                      "Changing",
                    ))
            "widget" ->
              record.routineId == null &&
                alert?.state != "Paused" &&
                !record.deleted &&
                !record.completed &&
                !record.skipped &&
                (overdue(record, queryNow, alert) || agendaAt(record, alert) in start until end)
            "today" ->
              !record.deleted &&
                !record.completed &&
                !record.skipped &&
                agendaAt(record, alert) in start until end
            "upcoming" ->
              !record.deleted &&
                !record.completed &&
                !record.skipped &&
                agendaAt(record, alert) >= end
            else -> !record.deleted && !record.completed && !record.skipped
          }
        selected && matches(record, alert) && (historical || visible)
      }
    if (targetsOnly)
      return mapOf(
        "items" to
          records.map { row ->
            val routine = familyRows[row]
            mapOf(
              "id" to row.id,
              "revision" to row.revision,
              "title" to row.title,
              "completed" to row.completed,
              "skipped" to row.skipped,
              "deleted" to row.deleted,
              "segmentId" to row.segmentId,
              "routine" to (row.routineId != null),
              "routineFamily" to
                routine?.filterKeys { it in setOf("id", "revision", "recordedDays") },
              "seriesFamily" to repeatRows[row],
            )
          }
      )
    val groupsById = records.associate {
      it.id to agendaGroup(it, queryNow, zone, projectedAlerts[it.id])
    }
    val recordedActions =
      if (historical) {
        val activity =
          db
            .records()
            .collectionHistory()
            .groupBy { it.occurrenceId to it.kind }
            .mapValues { (_, entries) -> entries.maxOf { it.occurredAtMs } }
        records.associate {
          it.id to
            (((familyRows[it] ?: repeatRows[it])?.get("trashedAtMs") as? Number)?.toLong()
              ?: activity[it.id to collectionKind(it)])
        }
      } else emptyMap()
    val ordered =
      if (filter["view"] in setOf("agenda", "overdue", "today", "upcoming", "attention", "widget"))
        records.sortedWith(
          compareBy<ReminderRecord> {
              com.remilo.alarm.core.Agenda.rank(groupsById.getValue(it.id))
            }
            .thenBy {
              val alert = projectedAlerts[it.id]
              if (overdue(it, queryNow, alert)) overdueAt(it, alert) else agendaAt(it, alert)
            }
            .thenBy { it.id }
        )
      else if (historical)
        records.sortedWith(
          compareByDescending<ReminderRecord> { recordedActions[it.id] ?: it.eventStartMs }
            .thenByDescending { it.eventStartMs }
            .thenBy { it.id }
        )
      else records.sortedWith(compareBy<ReminderRecord> { it.eventStartMs }.thenBy { it.id })
    val offset = cursor?.toIntOrNull()?.coerceAtLeast(0) ?: 0
    val page = ordered.drop(offset).take(50)
    val groups = ordered.groupingBy { groupsById.getValue(it.id) }.eachCount()
    val completedCount = candidates.count {
      !it.deleted && it.completed && matches(it, projectedAlerts[it.id])
    }
    return mapOf(
      "items" to
        page.map { record ->
          val alert = projectedAlerts[record.id]
          (if (historical) view(record, queryNow, zone, alert, recordedActions[record.id])
          else
            view(
              record,
              queryNow,
              zone,
              alert,
              exactAccess = { delivery["exactAlarms"] == true },
            )) +
            ("isNext" to
              (alert != null &&
                alert.targetMs == earliestScheduledAlertMs &&
                confirmedFuture(record, alert))) +
            (repeatRows[record]?.let {
              mapOf<String, Any?>(
                "kind" to "SeriesFamily",
                "seriesFamily" to it,
                "collectionAtMs" to it["trashedAtMs"],
                "recordedActionAtMs" to it["trashedAtMs"],
              )
            }
              ?: familyRows[record]?.let {
                mapOf<String, Any?>(
                  "kind" to "RoutineFamily",
                  "routineFamily" to it,
                  "collectionAtMs" to it["trashedAtMs"],
                  "recordedActionAtMs" to it["trashedAtMs"],
                )
              }
              ?: emptyMap<String, Any?>())
        },
      "nextCursor" to
        if (offset + page.size < ordered.size) (offset + page.size).toString() else null,
      "total" to ordered.size,
      "groups" to groups,
      "completedCount" to completedCount,
      "earliestScheduledAlertMs" to earliestScheduledAlertMs,
      "observedAtMs" to queryNow,
      "nextProjectionChangeAtMs" to
        minOf(nextProjectionChangeAtMs, earliestScheduledAlertMs ?: end),
    )
  }

  fun occurrence(id: String): Map<String, Any?>? {
    val db = prepareContentActions()
    return db
      .records()
      .find(id)
      ?.takeUnless { routines.trashed(it.routineId) || hiddenSeriesDate(it, alerts.find(it.id)) }
      ?.let { record ->
        val history =
          db.records().history(id).map {
            mapOf("kind" to it.kind, "atMs" to it.occurredAtMs, "targetMs" to it.targetMs)
          }
        view(record) + ("history" to history)
      }
  }

  private fun collectionKind(record: ReminderRecord): String? =
    when {
      record.deleted -> "Delete"
      record.completed -> "Done"
      record.skipped -> "Skip"
      else -> null
    }

  private fun recordedActionTime(record: ReminderRecord): Long? {
    val kind = collectionKind(record)
    return kind?.let {
      content()
        .records()
        .history(record.id)
        .filter { it.kind == kind }
        .maxOfOrNull { it.occurredAtMs }
    }
  }

  private fun hiddenSeriesDate(
    record: ReminderRecord,
    alert: AlertRecord?,
    at: Long = now(),
  ): Boolean =
    record.seriesTrashId != null ||
      record.routineId == null &&
        (alert?.state in setOf("Replaced", "PauseSkipped") ||
          (alert?.state == "Paused" && agendaAt(record, alert) <= at))

  private fun agendaAt(record: ReminderRecord, alert: AlertRecord? = alerts.find(record.id)): Long =
    if (record.routineId != null) routines.anchor(record)
    else if (record.mode == "None") record.eventStartMs
    else alert?.targetMs ?: record.definedAlarmAtMs ?: record.eventStartMs

  private fun agendaGroup(
    record: ReminderRecord,
    at: Long,
    zone: ZoneId,
    alert: AlertRecord?,
  ): String =
    if (record.routineId != null) {
      if (record.completed || record.skipped) "completed"
      else record.nominalSlot!!.substringBefore('T')
    } else
      com.remilo.alarm.core.Agenda.group(
        agendaAt(record, alert),
        if (alert?.state == "Paused") at else overdueAt(record, alert),
        record.completed,
        record.skipped,
        at,
        zone,
      )

  private fun overdueAt(
    record: ReminderRecord,
    alert: AlertRecord? = alerts.find(record.id),
  ): Long =
    if (record.mode != "None" && record.routineId == null) agendaAt(record, alert)
    else
      OverduePolicy.reference(
        record.mode,
        record.eventStartMs,
        record.definedAlarmAtMs,
        record.allDay,
        ZoneId.of(record.zoneId.ifEmpty { ZoneId.systemDefault().id }),
      )

  private fun overdue(
    record: ReminderRecord,
    at: Long,
    alert: AlertRecord? = alerts.find(record.id),
  ): Boolean =
    record.seriesTrashId == null &&
      record.routineId == null &&
      alert?.state !in setOf("Replaced", "Paused", "PauseSkipped") &&
      OverduePolicy.isOverdue(
        overdueAt(record, alert),
        record.completed,
        record.skipped,
        record.deleted,
        at,
      )

  private fun view(
    record: ReminderRecord,
    queryNow: Long = now(),
    zone: ZoneId = ZoneId.systemDefault(),
    alert: AlertRecord? = alerts.find(record.id),
    recordedActionAtMs: Long? = recordedActionTime(record),
    exactAccess: () -> Boolean = scheduler::canSchedule,
  ): Map<String, Any?> {
    val adjustment =
      if (
        alert?.state == "Scheduled" &&
          alert.targetMs != (record.definedAlarmAtMs ?: record.eventStartMs)
      )
        content()
          .records()
          .history(record.id)
          .lastOrNull { it.targetMs == alert.targetMs && it.kind in setOf("Snooze", "Postpone") }
          ?.kind
      else null
    val segment = record.segmentId?.let { content().records().series(it) }
    val rule =
      if (record.routineId != null) routines.recurrence(record)
      else segment?.let { RuleCodec.decode(it.rule) }
    val repeat = rule?.let { com.remilo.alarm.core.Agenda.summary(it) }
    val repeatRule = rule?.let {
      RuleCodec.map(it).filterKeys { key ->
        key in
          setOf(
            "frequency",
            "interval",
            "weekdays",
            "day",
            "ordinal",
            "weekday",
            "month",
            "count",
            "until",
          )
      } + mapOf("zoneMode" to if (it.zoneId == null) "floating" else "pinned")
    }
    return mapOf(
      "id" to record.id,
      "title" to record.title,
      "eventStartMs" to record.eventStartMs,
      "eventEndMs" to record.eventEndMs,
      "dueAtMs" to record.dueAtMs,
      "details" to record.details?.let(PrivateDetails::decode),
      "agendaAtMs" to agendaAt(record, alert),
      "completed" to record.completed,
      "revision" to record.revision,
      "nextAlertMs" to alert?.targetMs,
      "generation" to (alert?.generation ?: 0L),
      "deliveryState" to (alert?.state ?: "Pending"),
      "approximateNotification" to
        (record.mode == "Notification" && alert?.state == "Scheduled" && !exactAccess()),
      "notes" to record.notes,
      "listId" to record.listId,
      "listName" to record.listId?.let { content().records().list(it)?.name }.orEmpty(),
      "mode" to record.mode,
      "alarmAtMs" to (record.definedAlarmAtMs ?: record.eventStartMs),
      "allDay" to record.allDay,
      "zoneId" to record.zoneId.ifEmpty { ZoneId.systemDefault().id },
      "dueLinked" to record.dueLinked,
      "alarmLinked" to record.alarmLinked,
      "deleted" to record.deleted,
      "sound" to record.sound,
      "vibration" to record.vibration,
      "overdue" to overdue(record, queryNow, alert),
      "overdueAtMs" to if (record.routineId == null) overdueAt(record, alert) else null,
      "routine" to routines.projection(record),
      "quickSnoozeMinutes" to
        (alert?.snoozeMinutes
          ?: (content().records().settings() ?: defaultSettings()).snoozeMinutes),
      "segmentId" to record.segmentId,
      "nominalSlot" to record.nominalSlot,
      "exception" to record.exception,
      "skipped" to record.skipped,
      "seriesId" to segment?.seriesId,
      "familyRevision" to segment?.let { content().records().familyRevision(it.seriesId) },
      "followingInTrash" to
        (segment != null && content().records().seriesTrash(segment.seriesId) != null),
      "seriesState" to
        (record.routineId?.let { content().routines().plan(it)?.state } ?: segment?.state),
      "repeatSummary" to repeat,
      "repeatRule" to repeatRule,
      "alertAdjustment" to
        when (adjustment) {
          "Snooze" -> "Snoozed"
          "Postpone" -> "Postponed"
          else -> null
        },
      "agendaGroup" to agendaGroup(record, queryNow, zone, alert),
    ) +
      if (record.completed || record.deleted || record.skipped)
        mapOf("collectionAtMs" to (recordedActionAtMs ?: record.eventStartMs)) +
          (recordedActionAtMs?.let { mapOf("recordedActionAtMs" to it) } ?: emptyMap())
      else emptyMap()
  }

  private fun epoch(value: Any?, field: String): Long {
    val number =
      (value as? Number)?.toDouble() ?: throw InputError(field, "Choose a valid date and time.")
    validate(
      number.isFinite() && number >= 0 && number <= 8_640_000_000_000_000L && number % 1.0 == 0.0,
      field,
      "Choose a valid date and time.",
    )
    return number.toLong()
  }

  fun preview(draft: Map<String, Any?>): Map<String, Any> {
    prepareContentActions()
    val record = draft(draft + ("title" to (draft["title"] ?: "Preview")), "preview")
    val recurrence = draft["recurrence"] as? Map<String, Any?>
    val upcoming = recurrence?.let { series.preview(record, it, draft["editingSeries"] == true) }
    return mapOf(
      "alarmAtMs" to record.definedAlarmAtMs!!,
      "eventStartMs" to record.eventStartMs,
      "eventEndMs" to record.eventEndMs,
      "dueAtMs" to record.dueAtMs,
      "upcoming" to (upcoming ?: emptyList<Map<String, Any?>>()),
      "warnings" to
        when {
          upcoming != null && upcoming.isEmpty() ->
            listOf("No future occurrences. Change the repeat rule or its ending.")
          upcoming != null ->
            if (upcoming.any { it["adjusted"] == true })
              listOf("A daylight-saving gap shifts the affected time forward.")
            else emptyList<String>()
          record.mode != "None" && record.definedAlarmAtMs <= now() ->
            listOf("The alert is in the past. Choose a future time before saving.")
          else -> emptyList<String>()
        },
    )
  }

  private fun text(
    command: Map<String, Any?>,
    field: String,
    fallback: String,
    maximum: Int,
  ): String {
    val value =
      if (command.containsKey(field))
        command[field] as? String ?: throw InputError(field, "Enter valid text.")
      else fallback
    validate(value.length <= maximum, field, "Use at most $maximum characters.")
    return value
  }

  private fun flag(command: Map<String, Any?>, field: String, fallback: Boolean): Boolean =
    if (command.containsKey(field))
      command[field] as? Boolean ?: throw InputError(field, "Choose a valid option.")
    else fallback

  private fun integer(value: Any?, field: String, minimum: Int, maximum: Int): Int {
    val number = (value as? Number)?.toDouble() ?: throw InputError(field, "Enter a whole number.")
    validate(
      number.isFinite() && number % 1 == 0.0 && number in minimum.toDouble()..maximum.toDouble(),
      field,
      "Choose a whole number from $minimum to $maximum.",
    )
    return number.toInt()
  }

  private fun draft(
    command: Map<String, Any?>,
    id: String,
    old: ReminderRecord? = null,
  ): ReminderRecord {
    val settings = content().records().settings() ?: defaultSettings()
    val title = text(command, "title", old?.title ?: "", 200).trim()
    validate(title.isNotEmpty(), "title", "Enter a title of 1–200 characters.")
    val intent = command["scheduleIntent"]
    validate(
      intent == null || intent == "set" || intent == "preserve" && old != null,
      "alarmAtMs",
      "Choose an alert time in the future.",
    )
    val details =
      try {
        PrivateDetails.edited(old, command)
      } catch (_: Exception) {
        throw InputError("details", "Event end must follow event start.")
      }
    val listId =
      if (!command.containsKey("listId")) old?.listId
      else
        command["listId"]?.let {
          validate(
            it is String && it.isNotBlank() && it.length <= 200,
            "listId",
            "Choose an existing list or No list.",
          )
          it as String
        }
    val list = listId?.let { content().records().list(it) }
    validate(
      listId == null || list != null,
      "listId",
      "This list was removed. Choose an existing list or No list.",
    )
    if (intent == "preserve" && old != null)
      return old.copy(
        title = title,
        notes = text(command, "notes", old.notes, 10000),
        listId = listId,
        listName = list?.name.orEmpty(),
        revision = old.revision + 1,
        details = details,
      )
    val mode = text(command, "mode", old?.mode ?: "Alarm", 20)
    validate(mode in setOf("Alarm", "Notification", "None"), "mode", "Choose an alert mode.")
    val zoneName =
      text(
        command,
        "zoneId",
        old?.zoneId?.ifEmpty { ZoneId.systemDefault().id } ?: ZoneId.systemDefault().id,
        100,
      )
    val zone =
      try {
        ZoneId.of(zoneName)
      } catch (_: Exception) {
        throw InputError("zoneId", "Choose a valid time zone.")
      }
    val allDay = flag(command, "allDay", old?.allDay ?: false)
    val dueLinked = flag(command, "dueLinked", old?.dueLinked ?: true)
    val alarmLinked = flag(command, "alarmLinked", old?.alarmLinked ?: true)
    val explicitAlarm =
      if (command.containsKey("alarmAtMs")) epoch(command["alarmAtMs"], "alarmAtMs") else null
    val rawStart =
      epoch(
        command["eventStartMs"] ?: old?.eventStartMs ?: explicitAlarm ?: now() + 600_000,
        "eventStartMs",
      )
    val day = Instant.ofEpochMilli(rawStart).atZone(zone).toLocalDate()
    val start = if (allDay) day.atStartOfDay(zone).toInstant().toEpochMilli() else rawStart
    val end =
      if (allDay) day.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
      else
        epoch(
          command["eventEndMs"]
            ?: old?.let { it.eventEndMs + start - it.eventStartMs }
            ?: start + 1_800_000,
          "eventEndMs",
        )
    validate(end > start, "eventEndMs", "Event end must follow event start.")
    val defaultDue =
      if (allDay && dueLinked) end
      else old?.let { if (dueLinked) it.dueAtMs + start - it.eventStartMs else it.dueAtMs } ?: start
    val due = epoch(command["dueAtMs"] ?: defaultDue, "dueAtMs")
    val allDayTime =
      old
        ?.takeIf { it.allDay && it.alarmLinked }
        ?.definedAlarmAtMs
        ?.let {
          Instant.ofEpochMilli(it).atZone(ZoneId.of(old.zoneId)).toLocalTime()
        } ?: java.time.LocalTime.of(9, 0)
    val defaultAlarm =
      if (allDay && alarmLinked) day.atTime(allDayTime).atZone(zone).toInstant().toEpochMilli()
      else
        old?.let {
          (it.definedAlarmAtMs ?: it.eventStartMs) + if (alarmLinked) due - it.dueAtMs else 0
        } ?: due
    val alarm = explicitAlarm ?: epoch(defaultAlarm, "alarmAtMs")
    val sound = text(command, "sound", old?.sound ?: settings.sound, 20)
    validate(
      AlarmSounds.supports(sound),
      "sound",
      "Choose a valid sound.",
    )
    return ReminderRecord(
      id,
      title,
      start,
      end,
      due,
      old?.createdAtMs ?: now(),
      old?.completed ?: false,
      (old?.revision ?: 0) + 1,
      text(command, "notes", old?.notes ?: "", 10_000),
      list?.name.orEmpty(),
      mode,
      alarm,
      allDay,
      zone.id,
      dueLinked,
      alarmLinked,
      old?.deleted ?: false,
      sound,
      flag(command, "vibration", old?.vibration ?: settings.vibration),
      listId = listId,
      details = details,
      retentionSinceMs = old?.retentionSinceMs,
    )
  }

  private fun projection(
    operation: String,
    record: ReminderRecord,
    generation: Long,
  ): PendingSchedule =
    PendingSchedule(
      operation,
      record.id,
      record.definedAlarmAtMs ?: record.eventStartMs,
      generation,
      record.mode,
      record.sound,
      record.vibration,
      (content().records().settings() ?: defaultSettings()).snoozeMinutes,
      !record.completed && !record.deleted && !record.skipped,
    )

  private fun modify(
    operation: String,
    command: Map<String, Any?>,
    batch: Boolean = false,
  ): Map<String, Any?> {
    val db = content()
    val kind = command["kind"] as String
    val id = text(command, "occurrenceId", "", 200)
    db.records().receipt(operation)?.let {
      validate(
        it.kind == kind &&
          it.occurrenceId == id &&
          (it.sourceId == null || it.sourceId == commandIdentity(command)),
        "operationId",
        "This operation was already used. Refresh and try again.",
      )
      applyPending(db)
      return result(id)
    }
    val old =
      db.records().find(id) ?: return mapOf("status" to "Rejected", "errorCode" to "NOT_FOUND")
    if (hiddenSeriesDate(old, alerts.find(id)))
      return mapOf("status" to "Rejected", "errorCode" to "NOT_ELIGIBLE")
    if (routines.trashed(old.routineId))
      return mapOf("status" to "Rejected", "errorCode" to "IN_TRASH")
    if (old.routineId != null && kind !in setOf("Delete", "UndoDelete"))
      return mapOf("status" to "Rejected", "errorCode" to "ROUTINE_ACTION_REQUIRED")
    val expected = epoch(command["expectedRevision"], "expectedRevision")
    if (old.revision != expected)
      return mapOf(
        "status" to "Rejected",
        "errorCode" to "STALE_REVISION",
        "errorField" to "expectedRevision",
        "errorMessage" to "This reminder changed. Refresh before editing.",
      )
    if (
      batch &&
        when (kind) {
          "UndoDelete" -> !old.deleted
          "Reopen" -> old.deleted || (!old.completed && !old.skipped)
          "Delete" -> old.deleted || (!old.completed && !old.skipped && old.routineId == null)
          else -> true
        }
    )
      return mapOf("status" to "Rejected", "errorCode" to "NOT_ELIGIBLE")
    val record =
      when (kind) {
        "Edit" ->
          draft(command, id, old)
            .copy(
              segmentId = old.segmentId,
              nominalSlot = old.nominalSlot,
              exception = old.segmentId != null || old.exception,
              skipped = old.skipped,
            )
            .also {
              val changedTime =
                (it.definedAlarmAtMs ?: it.eventStartMs) !=
                  (old.definedAlarmAtMs ?: old.eventStartMs) || it.mode != old.mode
              validate(
                !changedTime || it.mode == "None" || it.completed || it.definedAlarmAtMs!! > now(),
                "alarmAtMs",
                "Choose an alarm time in the future.",
              )
            }
        "Done" -> old.copy(completed = true, revision = old.revision + 1)
        "Reopen" ->
          old.copy(
            completed = false,
            skipped = false,
            exception = old.exception || old.segmentId != null,
            revision = old.revision + 1,
          )
        "Delete" -> old.copy(deleted = true, revision = old.revision + 1, retentionSinceMs = now())
        "UndoDelete" ->
          old.copy(
            deleted = false,
            retentionSinceMs = now(),
            exception = old.exception || old.segmentId != null,
            revision = old.revision + 1,
          )
        "Skip" -> {
          validate(
            old.segmentId != null,
            "occurrenceId",
            "Only recurring occurrences can be skipped.",
          )
          old.copy(skipped = true, revision = old.revision + 1)
        }
        else -> error("Unsupported content command")
      }
    val previous = alerts.find(id)
    // These dates already have a terminal delivery fence. Moving them between
    // History and Trash cannot reactivate a schedule or require OS cancellation.
    if (
      batch &&
        kind == "Delete" &&
        (old.completed || old.skipped) &&
        previous?.state in setOf("Completed", "Skipped") &&
        previous?.sessionId == null
    ) {
      db.runInTransaction {
        db.records().update(record)
        db.records().receipt(CreationReceipt(operation, id, kind, commandIdentity(command)))
        db
          .records()
          .history(
            HistoryRecord(
              operation,
              id,
              kind,
              now(),
              previous!!.generation,
              record.definedAlarmAtMs,
            )
          )
      }
      return mapOf("status" to "Applied")
    }
    val changedDefinition =
      (record.definedAlarmAtMs ?: record.eventStartMs) !=
        (old.definedAlarmAtMs ?: old.eventStartMs) || record.mode != old.mode
    val affectsDelivery =
      kind != "Edit" ||
        changedDefinition ||
        (previous != null &&
          previous.targetMs > now() &&
          previous.state in setOf("Scheduled", "Pending", "Blocked", "Paused") &&
          (record.sound != old.sound || record.vibration != old.vibration))
    if (!affectsDelivery) {
      db.runInTransaction {
        db.records().update(record)
        db.records().receipt(CreationReceipt(operation, id, kind, commandIdentity(command)))
        db.records().history(HistoryRecord(operation, id, kind, now(), previous?.generation ?: 0))
      }
      previous?.sessionId?.let { RingingService.refresh(context, it) }
      if (previous?.state == "Notified" && old.title != record.title)
        AlarmNotifications(context).renamePosted(previous, record.title, resolveAppearance())
      previous?.let {
        if (
          it.sound != record.sound ||
            it.vibration != record.vibration ||
            it.exception != record.exception
        )
          alerts.put(
            it.copy(
              sound = record.sound,
              shuffledSound = it.shuffledSound.takeIf { record.sound == AlarmSounds.SHUFFLE },
              vibration = record.vibration,
              exception = record.exception,
            )
          )
      }
      if (record.segmentId != null) {
        series.replenish()
        series.materialize()
      }
      changed()
      return result(id)
    }
    val generation =
      maxOf(
        previous?.generation ?: 0,
        db.records().pending().filter { it.occurrenceId == id }.maxOfOrNull { it.generation } ?: 0,
      ) + 1
    // Fence first. If the CE commit is interrupted, Changing is recovered from
    // the last committed definition, never from an obsolete outbox or callback.
    alerts.put(
      (previous ?: AlertRecord(id, record.definedAlarmAtMs!!, 0, "Pending")).copy(
        generation = generation,
        state = "Changing",
        sessionId = null,
        previousState =
          if (previous?.state in setOf("Completed", "Deleted", "Skipped")) previous?.previousState
          else previous?.state,
      )
    )
    previous?.let {
      try {
        scheduler.cancel(it)
      } catch (_: Exception) {
        /* stale generation remains fenced */
      }
      it.sessionId?.let { session -> refreshOrEndSession(session) }
    }
    db.runInTransaction {
      db.records().update(record)
      db
        .records()
        .pending(
          projection(operation, record, generation)
            .copy(
              targetMs =
                if (changedDefinition) record.definedAlarmAtMs!!
                else previous?.targetMs ?: record.definedAlarmAtMs!!
            )
        )
      db.records().receipt(CreationReceipt(operation, id, kind, commandIdentity(command)))
      db
        .records()
        .history(HistoryRecord(operation, id, kind, now(), generation, record.definedAlarmAtMs))
    }
    AlarmNotifications(context).clearAttention(id)
    applyPending(db)
    if (batch)
      return mapOf(
        "status" to
          when (alerts.find(id)?.state) {
            "Blocked" -> "Blocked"
            "Pending",
            "Changing" -> "Pending"
            else -> "Applied"
          }
      )
    series.replenish()
    series.materialize()
    changed()
    return result(id)
  }

  private fun purge(
    operation: String,
    command: Map<String, Any?>,
    batch: Boolean = false,
  ): Map<String, Any?> {
    val db = content()
    val dao = db.records()
    val id = text(command, "occurrenceId", "", 200)
    val expected = epoch(command["expectedRevision"], "expectedRevision")
    dao.receipt(operation)?.let {
      validate(
        it.kind == "Purge" && it.occurrenceId == id && it.sourceId == expected.toString(),
        "operationId",
        "This operation was already used. Refresh and try again.",
      )
      return mapOf("status" to "Applied")
    }
    val record =
      dao.find(id)
        ?: return mapOf(
          "status" to "Rejected",
          "errorCode" to "NOT_FOUND",
          "errorMessage" to "This reminder is no longer in Trash.",
        )
    if (record.revision != expected)
      return mapOf(
        "status" to "Rejected",
        "errorCode" to "STALE_REVISION",
        "errorMessage" to "This reminder changed. Refresh before deleting it permanently.",
      )
    validate(record.deleted, "occurrenceId", "Only reminders in Trash can be deleted permanently.")
    if (record.seriesTrashId != null || routines.trashed(record.routineId))
      return mapOf("status" to "Rejected", "errorCode" to "IN_TRASH")
    // Moving to Trash already fenced and cancelled delivery. The CE transaction
    // removes content/history together with the exclusion and exact retry receipt.
    db.runInTransaction {
      dao.purge(PurgedOccurrence(id, record.segmentId, record.nominalSlot))
      dao.purgePending(id)
      dao.purgeHistory(id)
      dao.purgeReminder(id)
      routines.purge(id)
      dao.receipt(CreationReceipt(operation, id, "Purge", expected.toString()))
      purgeCheckpoint("before-commit")
    }
    if (!batch) changed()
    purgeCheckpoint("committed")
    return mapOf("status" to "Applied")
  }

  // Yield the serialized engine between batches. Recheck current policy and revisions
  // after any intervening user actions, including Restore or switching to Never.
  internal fun cleanupBatch(): Boolean {
    if (!unlocked()) return false
    val dao = prepareContentActions().records()
    val at = now()
    val batch =
      CleanupPolicy.candidateIds(dao, at)
        .asSequence()
        .mapNotNull(dao::find)
        .filterNot { hiddenSeriesDate(it, alerts.find(it.id), at) }
        .take(25)
        .toList()
    if (batch.isEmpty()) return false
    try {
      for (record in batch) {
        val kind = if (record.deleted) "Purge" else "Delete"
        val operation =
          UUID.nameUUIDFromBytes("cleanup:$kind:${record.id}:${record.revision}".toByteArray())
            .toString()
        val command =
          mapOf(
            "kind" to kind,
            "operationId" to operation,
            "occurrenceId" to record.id,
            "expectedRevision" to record.revision,
          )
        val result =
          if (record.deleted) purge(operation, command, batch = true)
          else modify(operation, command, batch = true)
        check(result["status"] == "Applied")
      }
      if (batch.any { !it.deleted && it.segmentId != null }) {
        series.replenish()
        series.materialize()
      }
    } finally {
      changed()
    }
    return batch.size == 25
  }

  fun settings(): Map<String, Any> {
    val settings = prepareContentActions().records().settings() ?: defaultSettings()
    return mapOf(
      "revision" to settings.revision,
      "snoozeMinutes" to settings.snoozeMinutes,
      "trashDays" to settings.trashDays,
      "completedDays" to settings.completedDays,
      "routineHistoryDays" to settings.routineHistoryDays,
      "tomorrowMorning" to settings.tomorrowMorning,
      "tomorrowAfternoon" to settings.tomorrowAfternoon,
      "tomorrowEvening" to settings.tomorrowEvening,
      "sound" to settings.sound,
      "vibration" to settings.vibration,
      "hideAlarmTitlesWhenLocked" to settings.hideAlarmTitlesWhenLocked,
      "theme" to settings.theme,
      "atmosphere" to AppearancePolicy.selection(settings.atmosphere),
      "language" to settings.language,
    )
  }

  private fun listView(list: ListRecord): Map<String, Any> {
    val queryNow = now()
    return listView(
      list,
      content().records().all().count { it.listId == list.id && overdue(it, queryNow) },
    )
  }

  private fun listView(list: ListRecord, overdueCount: Int): Map<String, Any> =
    mapOf(
      "id" to list.id,
      "name" to list.name,
      "revision" to list.revision,
      "overdueCount" to overdueCount,
    )

  fun lists(): List<Map<String, Any>> {
    val dao = prepareContentActions().records()
    val records = dao.lists()
    if (records.isEmpty()) return emptyList()
    val queryNow = now()
    val projectedAlerts = alerts.all().associateBy { it.occurrenceId }
    val counts =
      dao
        .all()
        .asSequence()
        .filter { it.listId != null && overdue(it, queryNow, projectedAlerts[it.id]) }
        .groupingBy { it.listId }
        .eachCount()
    return records.map { listView(it, counts[it.id] ?: 0) }
  }

  private fun mutateList(operation: String, command: Map<String, Any?>): Map<String, Any?> {
    val dao = content().records()
    val kind = command["kind"] as String
    val id =
      if (kind == "CreateList")
        UUID.nameUUIDFromBytes("remilo:list-create:$operation".toByteArray()).toString()
      else
        text(command, "listId", "", 200).also {
          validate(it.isNotBlank(), "listId", "Choose an existing list.")
        }
    dao.receipt(operation)?.let {
      validate(
        it.kind == kind &&
          it.occurrenceId == id &&
          (it.sourceId == null || it.sourceId == commandIdentity(command)),
        "operationId",
        "This operation was already used. Try again.",
      )
      return mapOf("status" to "Applied", "list" to dao.list(id)?.let(::listView))
    }
    val old = dao.list(id)
    if (kind != "CreateList") {
      if (old == null)
        return mapOf(
          "status" to "Rejected",
          "errorCode" to "NOT_FOUND",
          "errorField" to "listId",
          "errorMessage" to "This list was removed.",
        )
      if (epoch(command["expectedRevision"], "expectedRevision") != old.revision)
        return mapOf(
          "status" to "Rejected",
          "errorCode" to "STALE_REVISION",
          "errorMessage" to "This list changed. Refresh before updating it.",
        )
    }
    val name =
      if (kind == "RemoveList") null
      else
        ListNames.display(text(command, "name", "", 60)).also { value ->
          validate(value.isNotEmpty(), "name", "Enter a list name.")
          validate(
            dao.lists().none { it.id != id && it.normalizedName == ListNames.key(value) },
            "name",
            "A list with this name already exists.",
          )
        }
    val next = name?.let {
      ListRecord(id, it, ListNames.key(it), (old?.revision ?: 0) + 1, old?.createdAtMs ?: now())
    }
    content().runInTransaction {
      when (kind) {
        "CreateList" -> dao.insertList(requireNotNull(next))
        "RenameList" -> dao.updateList(requireNotNull(next))
        "RemoveList" -> {
          routines.removeList(id)
          dao
            .all()
            .filter { it.listId == id }
            .forEach {
              dao.update(it.copy(listId = null, listName = "", revision = it.revision + 1))
            }
          dao.series().forEach { segment ->
            val template = BackupCodec.decodeRecord(org.json.JSONObject(segment.template))
            val changes = PrivateDetails.remap(segment.changes) { if (it == id) null else it }
            if (template.listId == id || changes != segment.changes)
              dao.series(
                segment.copy(
                  changes = changes,
                  template =
                    org.json
                      .JSONObject(
                        BackupCodec.record(
                          if (template.listId == id) template.copy(listId = null, listName = "")
                          else template
                        )
                      )
                      .toString(),
                  revision = segment.revision + 1,
                )
              )
          }
          dao.removeList(id)
        }
      }
      dao.receipt(CreationReceipt(operation, id, kind, commandIdentity(command)))
    }
    changed()
    return mapOf("status" to "Applied", "list" to next?.let(::listView))
  }

  fun querySeries(): List<Map<String, Any?>> {
    prepareContentActions()
    return series.list()
  }

  fun queryRepeatFamilies(): List<Map<String, Any?>> {
    prepareContentActions()
    return series.families()
  }

  fun timeZones(atMs: Double): List<Map<String, Any>> = TimeZoneCatalog.list(epoch(atMs, "atMs"))

  fun convertTime(input: Map<String, Any?>): Map<String, Any> {
    val id =
      input["zoneId"] as? String ?: throw IllegalArgumentException("Choose a valid time zone.")
    require(input.containsKey("instantMs") != input.containsKey("local")) {
      "Choose one time to convert."
    }
    return if (input.containsKey("instantMs"))
      CivilTime.fromInstant(id, epoch(input["instantMs"], "instantMs"))
    else
      CivilTime.fromLocal(
        id,
        input["local"] as? String ?: throw IllegalArgumentException("Choose a valid local time."),
      )
  }

  fun resolvePostponeTime(input: Map<String, Any?>): Map<String, Any> =
    PostponeTimePolicy.resolve(input)

  fun getSeries(id: String): Map<String, Any?>? {
    val db = prepareContentActions()
    if (routines.trashed(db.records().series(id)?.let { series.template(it).routineId }))
      return null
    return series.get(id)
  }

  fun getSeriesDraft(id: String, nominal: String): Map<String, Any?> {
    prepareContentActions()
    return series.editDraft(id, nominal)
  }

  private fun updateSettings(operation: String, command: Map<String, Any?>): Map<String, Any?> {
    val db = content()
    reconcileLanguage()
    val old = db.records().settings() ?: defaultSettings()
    val receipt = db.records().receipt(operation)
    if (receipt != null) {
      validate(
        receipt.kind == "Settings" && receipt.sourceId == commandIdentity(command),
        "operationId",
        "This operation was already used. Try again.",
      )
      // A newer confirmed preference must keep ownership of the mirror.
      if (old.lastOperationId != operation) return mapOf("status" to "Applied")
    }
    if (old.lastOperationId == operation) {
      syncProtectedSettings(old, command.containsKey("language"))
      if (command.containsKey("language")) presentationChanged() else changed()
      return mapOf("status" to "Applied")
    }
    if (epoch(command["expectedRevision"], "expectedRevision") != old.revision)
      return mapOf(
        "status" to "Rejected",
        "errorCode" to "STALE_REVISION",
        "errorMessage" to "Refresh settings and try again.",
      )
    val language = text(command, "language", old.language, 20)
    validate(language in LanguageCoordinator.selections, "language", "Choose a valid language.")
    val sound = text(command, "sound", old.sound, 20)
    val theme = text(command, "theme", old.theme, 20)
    val atmosphere =
      if (command.containsKey("atmosphere")) text(command, "atmosphere", "automatic", 20)
      else old.atmosphere
    validate(AlarmSounds.supports(sound), "sound", "Choose a valid sound.")
    validate(theme in setOf("system", "light", "dark"), "theme", "Choose a valid appearance.")
    validate(
      !command.containsKey("atmosphere") || atmosphere in AppearancePolicy.selections,
      "atmosphere",
      "Choose a valid atmosphere.",
    )
    fun retention(key: String, saved: Int, options: Set<Int>): Int {
      if (key !in command) return saved
      val value = (command[key] as? Number)?.toDouble()
      return options.firstOrNull { it.toDouble() == value }
        ?: throw InputError(key, "Choose a valid option.")
    }
    val next =
      old.copy(
        revision = old.revision + 1,
        trashDays = retention("trashDays", old.trashDays, CleanupPolicy.trashOptions),
        completedDays = retention("completedDays", old.completedDays, CleanupPolicy.historyOptions),
        routineHistoryDays =
          retention("routineHistoryDays", old.routineHistoryDays, CleanupPolicy.historyOptions),
        snoozeMinutes =
          integer(command["snoozeMinutes"] ?: old.snoozeMinutes, "snoozeMinutes", 1, 1440),
        tomorrowMorning =
          integer(command["tomorrowMorning"] ?: old.tomorrowMorning, "tomorrowMorning", 0, 1439),
        tomorrowAfternoon =
          integer(
            command["tomorrowAfternoon"] ?: old.tomorrowAfternoon,
            "tomorrowAfternoon",
            0,
            1439,
          ),
        tomorrowEvening =
          integer(command["tomorrowEvening"] ?: old.tomorrowEvening, "tomorrowEvening", 0, 1439),
        sound = sound,
        vibration = flag(command, "vibration", old.vibration),
        hideAlarmTitlesWhenLocked =
          flag(command, "hideAlarmTitlesWhenLocked", old.hideAlarmTitlesWhenLocked),
        theme = theme,
        atmosphere = atmosphere,
        language = language,
        lastOperationId = operation,
      )
    db.runInTransaction {
      db.records().settings(next)
      db.records().receipt(CreationReceipt(operation, "app", "Settings", commandIdentity(command)))
    }
    // CE is authority. A failed mirror leaves the same operation retryable; its
    // receipt branch above repairs DP before acknowledging the committed write.
    syncProtectedSettings(next, command.containsKey("language"))
    if (
      next.trashDays != old.trashDays ||
        next.completedDays != old.completedDays ||
        next.routineHistoryDays != old.routineHistoryDays
    )
      CleanupWorker.schedule(context, immediate = true)
    if (command.containsKey("language")) presentationChanged() else changed()
    return mapOf("status" to "Applied")
  }

  private fun mirrorAppearance(settings: SettingsRecord) {
    val mirror =
      AppearanceRecord(
        atmosphere = AppearancePolicy.selection(settings.atmosphere),
        theme = AppearancePolicy.brightness(settings.theme),
      )
    if (alerts.appearance() != mirror) {
      beforeAppearanceWrite()
      alerts.appearance(mirror)
    }
  }

  private fun syncProtectedSettings(settings: SettingsRecord, languageWrite: Boolean = false) {
    if (languageWrite) languages.commit(settings.language, settings.revision)
    presentation = languages.snapshot()
    var snoozeChanged = false
    operational.runInTransaction {
      mirrorAppearance(settings)
      val postpone =
        PostponePreferencesRecord(
          tomorrowMorning = settings.tomorrowMorning,
          tomorrowAfternoon = settings.tomorrowAfternoon,
          tomorrowEvening = settings.tomorrowEvening,
          revision = settings.revision,
        )
      if (alerts.postponePreferences() != postpone) alerts.postponePreferences(postpone)
      alerts
        .all()
        .filter { it.snoozeMinutes != settings.snoozeMinutes }
        .forEach {
          alerts.put(it.copy(snoozeMinutes = settings.snoozeMinutes))
          snoozeChanged = true
        }
      alerts
        .plans()
        .filter { it.snoozeMinutes != settings.snoozeMinutes }
        .forEach { alerts.plan(it.copy(snoozeMinutes = settings.snoozeMinutes)) }
    }
    if (snoozeChanged) alerts.activeSession()?.let { RingingService.refresh(context, it.id) }
  }

  private fun resolveAppearance(): AppearancePolicy.Resolved {
    val mirror =
      try {
        alerts.appearance()
      } catch (_: Exception) {
        null
      }
    return try {
      AppearancePolicy.resolve(
        mirror?.atmosphere,
        mirror?.theme,
        now(),
        appearanceZone(),
        systemDark(),
      )
    } catch (_: Exception) {
      AppearancePolicy.captured(null, null)
    }
  }

  fun diagnostics(): Map<String, Any> {
    prepareContentActions()
    // This snapshot is shared verbatim. Keep the live session and action identities in
    // capabilities().
    val observed = now()
    val delivery = deliveryCapabilities()
    val status =
      mapOf(
        "observedAtMs" to observed,
        "unlocked" to unlocked(),
        "exactAlarms" to delivery.getValue("exactAlarms"),
        "notifications" to delivery.getValue("notifications"),
        "channelEnabled" to delivery.getValue("channelEnabled"),
        "notificationChannelEnabled" to delivery.getValue("notificationChannelEnabled"),
        "fullScreen" to delivery.getValue("fullScreen"),
      )
    return mapOf(
      "observedAtMs" to observed,
      "capabilities" to status,
      "contentSchema" to ContentDatabase.VERSION,
      "operationalSchema" to OperationalDatabase.VERSION,
      "states" to alerts.all().groupingBy { it.state }.eachCount(),
      "pendingOperations" to (content().records().pending().size + alerts.completions().size),
    )
  }

  fun exportBackup(): String {
    val db = prepareContentActions()
    val hiddenFamilies =
      db.records().seriesTrash().filter { it.fromSlot == null }.map { it.id }.toSet()
    val exportedSeries = db.records().series().filterNot { it.seriesId in hiddenFamilies }
    val exportedIds = exportedSeries.map { it.id }.toSet()
    val excludedDates =
      alerts
        .all()
        .filter {
          it.profile != RoutinePolicy.PROFILE &&
            it.segmentId != null &&
            it.state in setOf("Replaced", "PauseSkipped")
        }
        .map { PurgedOccurrence(it.occurrenceId, it.segmentId, it.nominalSlot) }
    val excludedIds = excludedDates.map { it.id }.toSet()
    val records =
      db.records().all().filter {
        it.seriesTrashId == null && (!it.deleted || it.segmentId != null) && it.id !in excludedIds
      }
    val targets = records.associate { record ->
      record.id to
        alerts.find(record.id)?.let { alert ->
          if (
            !record.completed && alert.state in setOf("Scheduled", "Pending", "Blocked", "Paused")
          )
            alert.targetMs
          else null
        }
    }
    return BackupCodec.encode(
      records,
      targets,
      records.flatMap { db.records().history(it.id) },
      now(),
      exportedSeries,
      db.records().lists(),
      (db.records().purged() + excludedDates)
        .distinctBy { it.id }
        .filter {
          it.segmentId in exportedIds
        },
      db.routines().plans(),
      db.routines().versions(),
      db.routines().sessions().filter { s -> records.any { it.id == s.occurrenceId } },
      db.routines().images().filter { it.id in ExerciseImages(context).referenced(db) },
      db.routines().purged(),
    )
  }

  fun previewImport(json: String): Map<String, Any> {
    val bundle = BackupCodec.decode(json)
    val previewNow = now()
    val recordsBySegment = bundle.records.groupBy { it.segmentId }
    val historyById = bundle.history.groupBy { it.occurrenceId }
    val exclusionsBySegment = bundle.purged.groupBy { it.segmentId }
    val dao = prepareContentActions().records()
    val families = bundle.series.groupBy { it.seriesId }
    val localFamilies = dao.series().map { it.seriesId }.toSet()
    val items =
      bundle.records
        .filter { it.segmentId == null }
        .map {
          mapOf(
            "id" to it.id,
            "title" to it.title,
            "conflict" to (dao.find(it.id) != null || dao.purged(it.id) != null),
            "futureAlert" to
              (!it.completed &&
                !it.deleted &&
                !it.skipped &&
                it.mode != "None" &&
                (bundle.nextAlerts[it.id] ?: 0L) > previewNow),
          )
        } +
        families.map { (id, segments) ->
          val segment = segments.lastOrNull { it.state != "Archived" } ?: segments.last()
          mapOf(
            "id" to id,
            "title" to "${series.template(segment).title} (series)",
            "conflict" to
              (id in localFamilies ||
                content().routines().purged(id) != null ||
                dao.seriesTrash(id) != null ||
                segments.any { dao.series(it.id) != null }),
            "futureAlert" to
              segments.any { current ->
                val mode = series.template(current).mode
                val records = recordsBySegment[current.id].orEmpty()
                val excludedSlots =
                  (records
                      .filter {
                        it.completed || it.deleted || it.skipped || it.exception
                      }
                      .map { it.nominalSlot } +
                      exclusionsBySegment[current.id].orEmpty().map { it.nominalSlot })
                    .toSet()
                records.any independent@{
                  val target = bundle.nextAlerts[it.id] ?: return@independent false
                  it.exception &&
                    it.mode != "None" &&
                    !it.completed &&
                    !it.deleted &&
                    !it.skipped &&
                    target > previewNow &&
                    !(current.state == "Paused" &&
                      series.followsPausedSchedule(
                        it,
                        current,
                        target,
                        historyById[it.id].orEmpty(),
                      ))
                } ||
                  (current.state == "Active" &&
                    mode != "None" &&
                    Recurrence.future(
                        RuleCodec.decode(current.rule),
                        previewNow,
                        ZoneId.systemDefault(),
                        mode,
                      )
                      .any { it.nominal.toString() !in excludedSlots })
              },
          )
        }
    val restored = restoredLists(bundle).first
    return mapOf(
      "count" to items.size,
      "items" to items,
      "lists" to
        bundle.lists.map { source ->
          val target = restored.getValue(source.id)
          mapOf(
            "id" to source.id,
            "name" to source.name,
            "restoredName" to target.name,
            "conflict" to (dao.list(source.id) != null || target.name != source.name),
          )
        },
    )
  }

  /** Preserve matching identities; distinct imported lists never merge by name. */
  private fun restoredLists(
    bundle: BackupCodec.Bundle
  ): Pair<Map<String, ListRecord>, List<ListRecord>> {
    val local = content().records().lists().associateBy { it.id }
    val reserved = local.values.map { it.normalizedName }.toMutableSet()
    val rows = mutableListOf<ListRecord>()
    val mapping =
      bundle.lists
        .sortedBy { it.id }
        .associate { source ->
          val target =
            local[source.id]
              ?: run {
                var name = source.name
                var number = 1
                while (ListNames.key(name) in reserved) {
                  val suffix = if (number == 1) " (restored)" else " (restored $number)"
                  name = source.name.take(60 - suffix.length).trimEnd() + suffix
                  number++
                }
                source.copy(name = name, normalizedName = ListNames.key(name), revision = 1).also {
                  rows.add(it)
                }
              }
          reserved.add(target.normalizedName)
          source.id to target
        }
    return mapping to rows
  }

  /** The legacy JSON bridge has no prepared handle. Bind its bytes and choices at entry. */
  fun importJson(json: String, copyIds: List<String>, operation: String): Map<String, Any?> {
    val fingerprint = commandIdentity(mapOf("json" to json, "copies" to copyIds.sorted()))
    return importBackup(json, copyIds, operation, fingerprint)
  }

  fun importBackup(
    json: String,
    copyIds: List<String>,
    operation: String,
    requestFingerprint: String? = null,
  ): Map<String, Any?> {
    var mutationStarted = false
    return try {
      validate(
        operation.isNotBlank() && operation.length <= 200,
        "operationId",
        "Try this import again.",
      )
      val db = content()
      validate(
        alerts.routineAlertReceipt(operation) == null,
        "operationId",
        "This operation was already used.",
      )
      validate(
        alerts.completionReceipt(operation) == null && alerts.bulkSnoozeReceipt(operation) == null,
        "operationId",
        "This operation was already used.",
      )
      db.records().receipt(operation)?.let { receipt ->
        validate(receipt.kind == "Import", "operationId", "This operation was already used.")
        validate(
          receipt.sourceId == requestFingerprint ||
            (receipt.sourceId == null && requestFingerprint?.startsWith("command-v1:") == true),
          "operationId",
          "This operation was already used.",
        )
        // The receipt proves this operation already committed. Replay failure is
        // uncertain even when its exception resembles input validation.
        mutationStarted = true
        prepareContentActions()
        applyPending(db)
        series.recover()
        return mapOf("status" to "Applied", "retry" to true)
      }
      prepareContentActions()
      val bundle =
        BackupCodec.decode(json) // Entire new import is validated before writing anything.
      require(
        bundle.images.isEmpty() ||
          requestFingerprint != null && !requestFingerprint.startsWith("command-v1:")
      ) {
        "Use a prepared archive to restore exercise photos."
      }
      bundle.images.forEach { image ->
        require(
          ExerciseImages(context).file(image.id).let { it.isFile && it.length() == image.bytes }
        )
      }
      val historyById = bundle.history.groupBy { it.occurrenceId }
      val families = bundle.series.groupBy { it.seriesId }
      val localFamilies = db.records().series().map { it.seriesId }.toSet()
      val conflicts =
        families
          .filter { (id, segments) ->
            id in localFamilies ||
              db.routines().purged(id) != null ||
              db.records().seriesTrash(id) != null ||
              segments.any { db.records().series(it.id) != null }
          }
          .keys
      // The destination must also remain exportable after combining independent archives.
      require(bundle.records.none { it.segmentId == null && it.id in localFamilies })
      require(db.records().all().none { it.segmentId == null && it.id in families })
      val recordConflicts =
        bundle.records
          .filter {
            it.segmentId == null &&
              (db.records().find(it.id) != null || db.records().purged(it.id) != null)
          }
          .map { it.id }
          .toSet()
      validate(
        copyIds.all { id ->
          bundle.records.any { it.segmentId == null && it.id == id } || id in families
        },
        "copyIds",
        "Choose conflicts from this backup.",
      )
      val acceptedFamilies = families.filter { (id, _) -> id !in conflicts || id in copyIds }
      val segments = acceptedFamilies.values.flatten()
      val segmentMap = segments.associate {
        it.id to
          if (it.seriesId !in conflicts) it.id
          else UUID.nameUUIDFromBytes("$operation:segment:${it.id}".toByteArray()).toString()
      }
      val accepted =
        bundle.records.filter {
          if (it.segmentId != null) it.segmentId in segmentMap
          else it.id !in recordConflicts || it.id in copyIds
        }
      val mapped = accepted.associate { record ->
        record.id to
          if (record.segmentId != null)
            UUID.nameUUIDFromBytes(
                "remilo:${segmentMap.getValue(record.segmentId)}:${record.nominalSlot}"
                  .toByteArray()
              )
              .toString()
          else if (record.id !in recordConflicts) record.id
          else UUID.nameUUIDFromBytes("$operation:${record.id}".toByteArray()).toString()
      }
      val (listMap, newLists) = restoredLists(bundle)
      val routineMap =
        bundle.routines
          .filter { it.id in acceptedFamilies }
          .associate {
            it.id to
              if (it.id !in conflicts) it.id
              else UUID.nameUUIDFromBytes("$operation:family:${it.id}".toByteArray()).toString()
          }
      mutationStarted = true
      db.runInTransaction {
        bundle.images.forEach { image ->
          require(ExerciseImages(context).file(image.id).isFile)
          db.routines().image(image)
        }
        bundle.purgedRoutines.forEach {
          if (db.routines().plan(it.id) == null) db.routines().purge(it)
        }
        newLists.forEach(db.records()::insertList)
        bundle.routines
          .filter { it.id in routineMap }
          .forEach { db.routines().plan(it.copy(id = routineMap.getValue(it.id))) }
        bundle.routineVersions
          .filter { it.routineId in routineMap }
          .forEach {
            db
              .routines()
              .version(
                it.copy(
                  routineId = routineMap.getValue(it.routineId),
                  listId = it.listId?.let { id -> listMap.getValue(id).id },
                )
              )
          }
        segments.forEach { source ->
          val id = segmentMap.getValue(source.id)
          val family =
            if (source.seriesId !in conflicts) source.seriesId
            else
              UUID.nameUUIDFromBytes("$operation:family:${source.seriesId}".toByteArray())
                .toString()
          val template = BackupCodec.decodeRecord(org.json.JSONObject(source.template))
          val list = template.listId?.let { listMap.getValue(it) }
          db
            .records()
            .series(
              source.copy(
                id = id,
                seriesId = family,
                changes = PrivateDetails.remap(source.changes) { listMap.getValue(it).id },
                template =
                  org.json
                    .JSONObject(
                      BackupCodec.record(
                        template.copy(
                          listId = list?.id,
                          listName = list?.name.orEmpty(),
                          routineId = template.routineId?.let { routineMap.getValue(it) },
                        )
                      )
                    )
                    .toString(),
              )
            )
          db.records().pendingSeries(PendingSeries("$operation:series:$id", id))
        }
        bundle.purged
          .filter { it.segmentId in segmentMap }
          .forEach { source ->
            val segment = segmentMap.getValue(source.segmentId!!)
            val id =
              UUID.nameUUIDFromBytes("remilo:$segment:${source.nominalSlot}".toByteArray())
                .toString()
            db.records().purge(source.copy(id = id, segmentId = segment))
          }
        accepted.forEach { source ->
          val id = mapped.getValue(source.id)
          val record =
            source.copy(
              id = id,
              segmentId = source.segmentId?.let { segmentMap.getValue(it) },
              routineId = source.routineId?.let { routineMap.getValue(it) },
              retentionSinceMs = if (source.deleted) now() else null,
              listId = source.listId?.let { listMap.getValue(it).id },
              listName = source.listId?.let { listMap.getValue(it).name }.orEmpty(),
              title =
                if (id == source.id || source.segmentId != null) source.title
                else "${source.title.take(193)} (copy)",
            )
          db.records().insert(record)
          val pending = bundle.nextAlerts[source.id]
          // An elapsed adjustment is a display boundary, never a request to replay it.
          val retained =
            if (pending == null && record.mode != "None" && record.routineId == null)
              historyById[source.id]
                ?.lastOrNull {
                  it.kind in setOf("Notified", "Postpone", "Snooze") && it.targetMs != null
                }
                ?.targetMs
                ?.takeIf { it <= now() }
            else null
          db
            .records()
            .pending(
              projection("$operation:$id", record, 1)
                .copy(
                  targetMs = pending ?: retained ?: record.definedAlarmAtMs!!,
                  eligible =
                    !record.completed &&
                      !record.deleted &&
                      !record.skipped &&
                      (pending != null || (record.mode == "None" && record.routineId != null)),
                )
            )
        }
        bundle.history
          .filter { it.occurrenceId in mapped }
          .forEach { history ->
            db
              .records()
              .history(
                history.copy(
                  operationId =
                    UUID.nameUUIDFromBytes("$operation:${history.operationId}".toByteArray())
                      .toString(),
                  occurrenceId = mapped.getValue(history.occurrenceId),
                )
              )
          }
        bundle.routineSessions
          .filter { it.occurrenceId in mapped }
          .forEach { s ->
            db
              .routines()
              .session(
                s.copy(
                  occurrenceId = mapped.getValue(s.occurrenceId),
                  routineId = routineMap.getValue(s.routineId),
                )
              )
          }
        db.records().receipt(CreationReceipt(operation, "import", "Import", requestFingerprint))
      }
      applyPending(db)
      series.recover()
      routines.reconcile()
      changed()
      val blocked = mapped.values.count { alerts.find(it)?.state == "Blocked" }
      val added = accepted.count { it.segmentId == null } + acceptedFamilies.size
      mapOf(
        "status" to if (blocked > 0) "Blocked" else "Applied",
        "added" to added,
        "preserved" to bundle.records.count { it.segmentId == null } + families.size - added,
        "blocked" to blocked,
      )
    } catch (error: Exception) {
      // Only proven pre-mutation validation failures release the caller's frozen
      // operation. Once mutation starts, transport failure remains uncertain.
      if (
        !mutationStarted &&
          (error is IllegalArgumentException ||
            error is org.json.JSONException ||
            error is java.time.DateTimeException)
      ) {
        mapOf(
          "status" to "Rejected",
          "errorCode" to
            if (json.toByteArray(Charsets.UTF_8).size > 10_000_000) "BACKUP_TOO_LARGE"
            else "INVALID_BACKUP",
          "errorField" to ((error as? InputError)?.field ?: "backup"),
          "errorMessage" to "This backup could not be restored. Check the file and your choices.",
        )
      } else throw error
    }
  }

  fun previewSound(sound: String, requestId: String): Map<String, Any> {
    validate(AlarmSounds.supports(sound), "sound", "Choose a valid sound.")
    validate(
      requestId.isNotBlank() && requestId.length <= 200,
      "requestId",
      "Try this preview again.",
    )
    return preview.start(sound, requestId, alerts.activeSession() == null)
  }

  fun stopSoundPreview(requestId: String): Map<String, Any>? = preview.stop(requestId)

  fun soundPreview(): Map<String, Any>? = preview.snapshot()

  fun beforeAlarmPlayback(ready: () -> Unit) = submit {
    preview.stop(reason = "AlarmActive", afterStopped = ready)
  }

  fun apply(command: Map<String, Any?>): Map<String, Any?> = apply(command, false)

  /**
   * One bridge request. Yield to alarm actions between chunks and acknowledge only committed
   * prefixes.
   */
  fun historyBatch(
    commands: List<Map<String, Any?>>,
    progress: (Int) -> Unit,
    finish: (List<Map<String, Any?>>) -> Unit,
  ) {
    val results = mutableListOf<Map<String, Any?>>()
    val allowed =
      setOf(
        "Delete",
        "Purge",
        "Reopen",
        "UndoDelete",
        "PurgeRoutine",
        "RestoreRoutine",
        "PurgeSeries",
        "RestoreSeries",
      )
    fun step() {
      submit {
        try {
          val db = prepareContentActions()
          val start = results.size
          val end = minOf(start + 50, commands.size)
          var index = start
          fun perform(command: Map<String, Any?>): Map<String, Any?> {
            if (command["kind"] !in allowed)
              return mapOf("status" to "Rejected", "errorCode" to "NOT_ELIGIBLE")
            if (
              command["kind"] == "Delete" &&
                db.records().find(command["occurrenceId"] as? String ?: "")?.let {
                  !it.completed && !it.skipped
                } == true &&
                db.records().receipt(command["operationId"] as? String ?: "") == null
            )
              return mapOf("status" to "Rejected", "errorCode" to "NOT_ELIGIBLE")
            val result = apply(command, false, batch = true)
            return result.filterKeys { it == "status" || it.startsWith("error") }
          }
          fun contentOnly(command: Map<String, Any?>): Boolean {
            if (command["kind"] == "Purge") return true
            if (command["kind"] != "Delete") return false
            val id = command["occurrenceId"] as? String ?: return false
            val alert = alerts.find(id) ?: return false
            return alert.state in setOf("Completed", "Skipped") &&
              alert.sessionId == null &&
              db.records().receipt(command["operationId"] as? String ?: "") == null
          }
          while (index < end) {
            if (contentOnly(commands[index])) {
              val committed = mutableListOf<Map<String, Any?>>()
              db.runInTransaction {
                while (index < end && contentOnly(commands[index])) committed.add(
                  perform(commands[index++])
                )
              }
              results.addAll(committed)
            } else results.add(perform(commands[index++]))
          }
          if (
            (start until end).any {
              commands[it]["kind"] in setOf("Delete", "Reopen", "UndoDelete")
            }
          ) {
            series.replenish()
            series.materialize()
          }
          if (end < commands.size) {
            runCatching { progress(end) }
            step()
            return@submit
          }
        } catch (error: Exception) {
          Log.e("Remilo", "History batch paused: ${StorageFailureDiagnostics.summary(error)}")
        }
        changed()
        finish(results)
      }
    }
    step()
  }

  private fun apply(
    command: Map<String, Any?>,
    testAlarm: Boolean,
    batch: Boolean = false,
  ): Map<String, Any?> {
    val result =
      try {
        applyValidated(command, testAlarm, batch)
      } catch (error: InputError) {
        mapOf(
          "status" to "Rejected",
          "errorCode" to "INVALID_INPUT",
          "errorField" to error.field,
          "errorMessage" to error.message,
        )
      }
    val text = result["errorMessage"] as? String
    val message = text?.let(com.remilo.alarm.presentation.L10n::descriptor)
    return if (message == null) result
    else result + mapOf("errorMessageKey" to message.key, "errorMessageArgs" to message.args)
  }

  private fun applyValidated(
    command: Map<String, Any?>,
    testAlarm: Boolean,
    batch: Boolean,
  ): Map<String, Any?> {
    val operationId =
      command["operationId"] as? String ?: throw InputError("operationId", "Try this action again.")
    validate(
      operationId.isNotBlank() && operationId.length <= 200,
      "operationId",
      "Try this action again.",
    )
    if (
      alerts.routineAlertReceipt(operationId) != null &&
        command["kind"] !in setOf("DismissRoutineAlarm", "SnoozeRoutineAlarm")
    )
      return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
    if (
      command["kind"] !in
        setOf(
          "Stop",
          "StopAll",
          "CompleteDelivery",
          "DoneAll",
          "SnoozeAll",
          "PostponeAll",
          "Snooze",
          "Postpone",
          "DismissRoutineAlarm",
          "SnoozeRoutineAlarm",
        )
    ) {
      if (!batch) prepareContentActions()
      if (content().records().receipt(operationId)?.kind == ContentDatabase.RETIRED_OPERATION)
        return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
      if (
        alerts.completionReceipt(operationId) != null ||
          alerts.bulkSnoozeReceipt(operationId) != null
      )
        return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
      if (
        content().routines().operation(operationId) != null &&
          command["kind"] !in
            setOf(
              "TrashRoutine",
              "RestoreRoutine",
              "PurgeRoutine",
              "CreateRoutine",
              "EditRoutine",
              "PauseRoutine",
              "ResumeRoutine",
              "SetRoutineExercise",
              "CorrectRoutineExercise",
              "SkipRoutineDay",
              "UndoSkipRoutineDay",
            )
      )
        return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
    }
    return when (command["kind"]) {
      "TrashRoutine",
      "RestoreRoutine",
      "PurgeRoutine",
      "CreateRoutine",
      "EditRoutine",
      "PauseRoutine",
      "ResumeRoutine",
      "SetRoutineExercise",
      "CorrectRoutineExercise",
      "SkipRoutineDay",
      "UndoSkipRoutineDay" -> {
        val result =
          try {
            routines.command(command)
          } catch (error: IllegalArgumentException) {
            throw InputError("routine", error.message ?: "Choose a routine day.")
          }
        if (!batch) changed()
        result
      }
      "Create" -> create(operationId, command, testAlarm)
      "Edit",
      "Done",
      "Reopen",
      "Delete",
      "UndoDelete",
      "Skip" -> modify(operationId, command, batch)
      "Purge" -> purge(operationId, command, batch)
      "EndSeries",
      "TrashSeries",
      "TrashFollowing",
      "RestoreSeries",
      "PurgeSeries" -> {
        val result = seriesRemoval.apply(operationId, command)
        if (!batch) changed()
        result
      }
      "CreateSeries",
      "EditSeries",
      "EditFollowing",
      "PauseSeries",
      "ResumeSeries" -> {
        content().records().receipt(operationId)?.let { receipt ->
          val legacySource =
            if (receipt.kind == "CreateSeries") null else command["segmentId"] as? String
          validate(
            receipt.kind == command["kind"] &&
              (receipt.sourceId == commandIdentity(command) ||
                (receipt.sourceId == legacySource &&
                  legacySource?.startsWith("command-v1:") != true)),
            "operationId",
            "This operation was already used. Try again.",
          )
          // Exact retry can outlive a list or a replaced segment referenced by the draft.
          series.recover()
          return series.response(receipt.occurrenceId)
        }
        if (command["kind"] != "CreateSeries") {
          validate(
            text(command, "segmentId", "", 200).isNotBlank(),
            "segmentId",
            "Choose a series.",
          )
          epoch(command["expectedRevision"], "expectedRevision")
          if (
            content().records().series(command["segmentId"] as String)?.let {
              series.template(it).routineId != null
            } == true
          )
            return mapOf("status" to "Rejected", "errorCode" to "ROUTINE_ACTION_REQUIRED")
        }
        if (command["kind"] in setOf("CreateSeries", "EditSeries", "EditFollowing"))
          validate(command["recurrence"] is Map<*, *>, "recurrence", "Choose a repeat rule.")
        if (command["kind"] == "EditFollowing")
          validate(
            command["nominalSlot"] is String,
            "nominalSlot",
            "Choose an original occurrence.",
          )
        try {
          val result =
            when (command["kind"]) {
              "CreateSeries" ->
                series.create(
                  operationId,
                  draft(command, "template"),
                  command["recurrence"] as Map<String, Any?>,
                  identity = commandIdentity(command),
                )
              "EditSeries",
              "EditFollowing" -> {
                val old =
                  series.editTemplate(
                    command["segmentId"] as String,
                    if (command["kind"] == "EditFollowing") command["nominalSlot"] as String
                    else null,
                  )
                series.mutate(operationId, command, draft(command, "template", old))
              }
              else -> series.mutate(operationId, command)
            }
          changed()
          result
        } catch (error: InputError) {
          throw error
        } catch (_: IllegalArgumentException) {
          mapOf(
            "status" to "Rejected",
            "errorCode" to "INVALID_RECURRENCE",
            "errorField" to "recurrence",
            "errorMessage" to
              "Choose a valid repeat rule and future ending. Intervals support 1–999, counts 1–100,000, and timing offsets up to one year.",
          )
        }
      }
      "Settings" -> updateSettings(operationId, command)
      "CreateList",
      "RenameList",
      "RemoveList" -> mutateList(operationId, command)
      "StopAll" -> stopAll(operationId, text(command, "expectedSessionId", "", 200))
      "DoneAll",
      "SnoozeAll",
      "PostponeAll" -> {
        val sessionId = text(command, "expectedSessionId", "", 200)
        validate(sessionId.isNotBlank(), "expectedSessionId", "Choose the current alarm session.")
        val captured = capturedMembers(command["members"])
        val minutes =
          if (command["kind"] == "SnoozeAll")
            integer(command["snoozeMinutes"], "snoozeMinutes", 1, 1440)
          else null
        val target =
          if (command["kind"] == "PostponeAll") epoch(command["alarmAtMs"], "alarmAtMs") else null
        applySessionAction(
          operationId,
          sessionId,
          captured,
          command["kind"] as String,
          minutes,
          target,
        )
      }
      "DismissRoutineAlarm",
      "SnoozeRoutineAlarm" -> routineAlertAction(operationId, command)
      "Stop",
      "CompleteDelivery",
      "Snooze",
      "Postpone" -> {
        val id =
          command["occurrenceId"] as? String
            ?: throw InputError("occurrenceId", "Choose an existing reminder.")
        validate(
          id.isNotBlank() && id.length <= 200,
          "occurrenceId",
          "Choose an existing reminder.",
        )
        val number =
          (command["expectedGeneration"] as? Number)?.toDouble()
            ?: throw InputError("expectedGeneration", "Refresh this reminder and try again.")
        validate(
          number.isFinite() &&
            number >= 1 &&
            number <= 9_007_199_254_740_991L &&
            number % 1.0 == 0.0,
          "expectedGeneration",
          "Refresh this reminder and try again.",
        )
        val generation = number.toLong()
        val at =
          if (command["kind"] == "Postpone") epoch(command["alarmAtMs"], "alarmAtMs") else null
        val expectedMinutes =
          if (command["kind"] == "Snooze" && command.containsKey("expectedSnoozeMinutes"))
            integer(command["expectedSnoozeMinutes"], "expectedSnoozeMinutes", 1, 1440)
          else null
        val sessionId =
          if (command.containsKey("expectedSessionId"))
            text(command, "expectedSessionId", "", 200).also {
              validate(it.isNotBlank(), "expectedSessionId", "Choose the current alarm session.")
            }
          else null
        applyAction(
          id,
          generation,
          command["kind"] as String,
          operationId,
          at,
          expectedMinutes,
          sessionId,
        )
      }
      else ->
        mapOf("status" to "Rejected", "errorCode" to "UNSUPPORTED_COMMAND", "errorField" to "kind")
    }
  }

  fun testAlarm(operationId: String): Map<String, Any?> =
    apply(
      mapOf(
        "kind" to "Create",
        "operationId" to operationId,
        "title" to
          com.remilo.alarm.presentation.L10n.text(context, NativeMessages.m_414c66fb67ec()),
        "alarmAtMs" to now() + 15_000L,
        "details" to emptyMap<String, Any>(),
      ),
      testAlarm = true,
    )

  private fun create(
    operationId: String,
    command: Map<String, Any?>,
    testAlarm: Boolean,
  ): Map<String, Any?> {
    val db = content()
    // Test's input is the operation alone. Its localized title and clock are generated here.
    val identity = if (testAlarm) "test-alarm" else commandIdentity(command)
    db.records().receipt(operationId)?.let {
      validate(
        it.kind == "Create" && (it.sourceId == null || it.sourceId == identity),
        "operationId",
        "This operation was already used. Refresh and try again.",
      )
      applyPending(db)
      return result(it.occurrenceId)
    }
    val id = UUID.randomUUID().toString()
    val record = draft(command, id)
    validate(
      record.mode == "None" || record.definedAlarmAtMs!! > now(),
      "alarmAtMs",
      "Choose an alarm time in the future.",
    )
    db.runInTransaction {
      db.records().insert(record)
      db.records().pending(projection(operationId, record, 1))
      db.records().receipt(CreationReceipt(operationId, id, sourceId = identity))
    }
    applyPending(db)
    changed()
    return result(id)
  }

  private fun result(id: String): Map<String, Any?> {
    val alert = alerts.find(id)
    val status =
      when (alert?.state) {
        "Scheduled" -> "Scheduled"
        "Blocked" -> "Blocked"
        "Pending",
        "Changing",
        null -> "Pending"
        else -> "Applied"
      }
    return mapOf("status" to status, "occurrence" to occurrence(id))
  }

  private fun register(alert: AlertRecord): AlertRecord {
    val state =
      when {
        alert.profile == RoutinePolicy.PROFILE && (alert.dayEnded || alert.expiresAtMs <= now()) ->
          "Expired"
        alert.mode == "None" -> "NoAlert"
        alert.profile == RoutinePolicy.PROFILE && alert.prompted -> "Available"
        alert.profile == RoutinePolicy.PROFILE && alert.targetMs <= now() -> "Available"
        alert.targetMs <= now() -> "Missed"
        !(if (alert.profile == RoutinePolicy.PROFILE) routineReady(alert.mode)
        else ready(alert.mode)) -> "Blocked"
        else ->
          try {
            scheduler.register(alert)
            "Scheduled"
          } catch (error: Exception) {
            Log.w("Remilo", "Alarm registration failed: ${error.javaClass.simpleName}")
            "Blocked"
          }
      }
    return alert.copy(state = state, sessionId = null).also { alerts.put(it) }
  }

  private fun applyPending(db: ContentDatabase) {
    for (pending in db.records().pending()) {
      val existing = alerts.find(pending.occurrenceId)
      // A native action may have advanced state while the content store was unavailable.
      // This outbox is never permitted to undo it.
      if (
        existing != null &&
          (existing.generation > pending.generation ||
            (existing.generation == pending.generation &&
              existing.state !in setOf("Pending", "Scheduled", "Blocked", "Changing")))
      ) {
        db.records().acknowledge(pending.operationId)
        continue
      }
      val product = db.records().find(pending.occurrenceId)
      val segment = product?.segmentId?.let { db.records().series(it) }
      val resolved =
        if (
          segment != null &&
            product.nominalSlot != null &&
            !product.exception &&
            (if (product.mode == "None") product.eventStartMs else pending.targetMs) > now()
        )
          Recurrence.resolve(
            RuleCodec.decode(segment.rule),
            java.time.LocalDateTime.parse(product.nominalSlot),
            ZoneId.systemDefault(),
          )
        else null
      val target = resolved?.alarmAtMs ?: pending.targetMs
      val restoredPause =
        existing == null &&
          pending.eligible &&
          product != null &&
          product.routineId == null &&
          segment?.state == "Paused" &&
          (!product.exception || series.followsPausedSchedule(product, segment, pending.targetMs))
      val retainedOutcome =
        if (target <= now() && product?.routineId == null) {
          existing?.previousState?.takeIf {
            existing.targetMs == target &&
              existing.mode == pending.mode &&
              it in setOf("Notified", "Missed", "Stopped", "TimedOut", "Interrupted", "Failed")
          }
            ?: if (
              pending.mode == "Notification" &&
                db.records().history(pending.occurrenceId).any {
                  it.kind == "Notified" && it.targetMs == target
                }
            )
              "Notified"
            else null
        } else null
      val desired =
        AlertRecord(
            pending.occurrenceId,
            target,
            pending.generation,
            when {
              db.records().find(pending.occurrenceId)?.completed == true -> "Completed"
              db.records().find(pending.occurrenceId)?.deleted == true -> "Deleted"
              db.records().find(pending.occurrenceId)?.skipped == true -> "Skipped"
              restoredPause -> "Paused"
              db.records().find(pending.occurrenceId)?.let {
                it.segmentId != null &&
                  !it.exception &&
                  db.records().series(it.segmentId)?.state == "Paused" &&
                  (if (it.mode == "None") it.eventStartMs else pending.targetMs) > now()
              } == true ||
                (existing?.previousState == "Paused" &&
                  product?.segmentId != null &&
                  product.routineId == null &&
                  existing.mode == pending.mode &&
                  pending.targetMs == existing.targetMs &&
                  segment?.state == "Paused") -> "Paused"
              retainedOutcome != null -> retainedOutcome
              pending.eligible &&
                target <= now() &&
                pending.mode != "None" &&
                product?.routineId == null &&
                db.records().receipt(pending.operationId)?.kind in
                  setOf("Edit", "Reopen", "UndoDelete") -> "Elapsed"
              pending.eligible -> "Pending"
              product?.routineId != null -> "Available"
              pending.mode == "None" -> "NoAlert"
              else -> "Elapsed"
            },
            previousState = if (pending.eligible) null else existing?.previousState,
            mode = pending.mode,
            sound = pending.sound,
            shuffledSound = existing?.shuffledSound.takeIf { pending.sound == AlarmSounds.SHUFFLE },
            vibration = pending.vibration,
            snoozeMinutes = (db.records().settings() ?: defaultSettings()).snoozeMinutes,
            segmentId = db.records().find(pending.occurrenceId)?.segmentId,
            nominalSlot = db.records().find(pending.occurrenceId)?.nominalSlot,
            exception = db.records().find(pending.occurrenceId)?.exception ?: false,
            resolvedZone = resolved?.zoneId ?: existing?.resolvedZone ?: product?.zoneId.orEmpty(),
          )
          .let {
            if (product?.routineId != null)
              it.copy(
                profile = RoutinePolicy.PROFILE,
                expiresAtMs =
                  RoutinePolicy.end(
                    java.time.LocalDate.parse(product.nominalSlot!!.substringBefore('T')),
                    ZoneId.systemDefault(),
                  ),
                dayEnded = existing?.dayEnded == true,
                prompted = existing?.prompted == true,
                dayStarted = existing?.dayStarted == true,
              )
            else it
          }
      alerts.put(desired)
      val outcome = if (desired.state == "Pending") register(desired) else desired
      if (existing?.state == "Blocked" && outcome.state == "Scheduled")
        AlarmNotifications(context).clearAttention(outcome.occurrenceId)
      if (outcome.state != "Blocked") db.records().acknowledge(pending.operationId)
    }
  }

  private fun replayHistory(db: ContentDatabase) {
    for (action in alerts.actions()) {
      if (db.records().purged(action.occurrenceId) == null)
        db
          .records()
          .history(
            HistoryRecord(
              action.operationId,
              action.occurrenceId,
              action.kind,
              action.occurredAtMs,
              action.generation,
              action.targetMs,
            )
          )
      alerts.acknowledge(action.operationId) // history insert is idempotent; no operational replay
    }
  }

  private fun actionRecord(
    id: String,
    kind: String,
    generation: Long,
    operationId: String = UUID.randomUUID().toString(),
    targetMs: Long? = null,
  ) = ActionRecord(operationId, id, kind, now(), generation, targetMs)

  private fun acknowledgedActionResult(
    current: AlertRecord?,
    kind: String,
    generation: Long,
    targetMs: Long?,
  ): Map<String, Any?> {
    // A receipt acknowledges the mutation, but must not claim its unchanged target
    // was scheduled when registration is still blocked or pending. Later actions
    // retain their own state; replaying this receipt only acknowledges its old result.
    val status =
      if (
        kind in setOf("Snooze", "Postpone") &&
          current?.generation == generation &&
          targetMs != null &&
          current.targetMs == targetMs &&
          current.state in setOf("Blocked", "Pending")
      )
        current.state
      else "Applied"
    return mapOf(
      "status" to status,
      "generation" to if (kind == "Stop" && current != null) current.generation else generation,
    )
  }

  private fun applyAction(
    id: String,
    expected: Long,
    kind: String,
    operationId: String,
    targetMs: Long? = null,
    expectedSnoozeMinutes: Int? = null,
    expectedSessionId: String? = null,
  ): Map<String, Any?> {
    if (alerts.routineAlertReceipt(operationId) != null)
      return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
    alerts.bulkSnoozeReceipt(operationId)?.let { receipt ->
      if (
        receipt.kind != kind ||
          receipt.sessionId != expectedSessionId.orEmpty() ||
          receipt.snoozeMinutes != expectedSnoozeMinutes ||
          (kind == "Postpone" && receipt.targetMs != targetMs) ||
          receipt.snapshotKey != DeliverySnapshot.key(listOf(DeliverySnapshot.Member(id, expected)))
      )
        return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
      if (unlocked()) prepareContentActions()
      val current = alerts.find(id)
      return acknowledgedActionResult(current, kind, expected + 1, receipt.targetMs)
    }
    alerts.completionReceipt(operationId)?.let { receipt ->
      if (
        kind !in setOf("Stop", "CompleteDelivery") ||
          receipt.kind != kind ||
          receipt.occurrenceId != id ||
          receipt.expectedGeneration != expected ||
          (receipt.sessionId != null && receipt.sessionId != expectedSessionId.orEmpty())
      )
        return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
      if (unlocked()) prepareContentActions()
      return completionResult(receipt)
    }
    // Stop's protected commit and sound termination precede CE projection. The
    // narrow legacy receipt lookups below preserve old retry semantics.
    if (kind !in setOf("Stop", "CompleteDelivery") && unlocked()) prepareContentActions()
    val old = alerts.find(id) ?: return mapOf("status" to "Rejected", "errorCode" to "NOT_FOUND")
    val receipt = alerts.action(operationId)
    if (receipt != null) {
      if (
        receipt.occurrenceId != id ||
          receipt.kind != kind ||
          (kind in setOf("Snooze", "Postpone") &&
            (receipt.generation != expected + 1 ||
              (kind == "Postpone" && receipt.targetMs != null && receipt.targetMs != targetMs))) ||
          (kind == "Snooze" &&
            expectedSnoozeMinutes != null &&
            (receipt.targetMs == null ||
              receipt.targetMs - receipt.occurredAtMs != expectedSnoozeMinutes * 60_000L))
      )
        return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
      return acknowledgedActionResult(old, kind, receipt.generation, receipt.targetMs)
    }
    if (unlocked())
      content().records().receipt(operationId)?.let {
        return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
      }
    if (unlocked())
      content().records().historyOperation(operationId)?.let {
        val matches =
          it.kind == kind &&
            it.occurrenceId == id &&
            (kind !in setOf("Snooze", "Postpone") ||
              (it.generation == expected + 1 &&
                (kind != "Postpone" || it.targetMs == null || it.targetMs == targetMs))) &&
            (kind != "Snooze" ||
              expectedSnoozeMinutes == null ||
              (it.targetMs != null &&
                it.targetMs - it.occurredAtMs == expectedSnoozeMinutes * 60_000L))
        return if (matches) acknowledgedActionResult(old, kind, it.generation, it.targetMs)
        else mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
      }
    if (old.generation != expected)
      return mapOf(
        "status" to "Rejected",
        "errorCode" to "STALE_GENERATION",
        "errorField" to "expectedGeneration",
        "generation" to old.generation,
      )
    if (old.profile == RoutinePolicy.PROFILE)
      return mapOf("status" to "Rejected", "errorCode" to "ROUTINE_ACTION_REQUIRED")
    if (
      old.state in
        setOf(
          "Completed",
          "Deleted",
          "Changing",
          "SeriesChanging",
          "Skipped",
          "Replaced",
          "PauseSkipped",
          "Paused",
        ) || old.mode == "None"
    )
      return mapOf(
        "status" to "Rejected",
        "errorCode" to "NOT_ELIGIBLE",
        "errorMessage" to "This reminder has no eligible alert. Refresh it first.",
      )
    if (
      expectedSessionId != null &&
        (old.state != "Alerting" ||
          old.sessionId != expectedSessionId ||
          alerts.activeSession()?.id != expectedSessionId)
    )
      return mapOf(
        "status" to "Rejected",
        "errorCode" to "STALE_SESSION",
        "errorMessage" to "That alarm session has ended. Refresh controls.",
      )
    if (kind == "Stop" && old.state != "Alerting")
      return mapOf("status" to "Rejected", "errorCode" to "NOT_RINGING")
    if (
      kind == "CompleteDelivery" &&
        old.state != "Alerting" &&
        !(old.mode == "Notification" && old.state == "Notified")
    )
      return mapOf(
        "status" to "Rejected",
        "errorCode" to "NOT_DELIVERED",
        "errorMessage" to "That delivery has ended. Refresh this reminder.",
      )
    if (kind in setOf("Stop", "CompleteDelivery")) {
      // Null is reserved for legacy receipts that never recorded the session constraint.
      val receipt =
        CompletionReceipt(
          operationId,
          kind,
          id,
          expected,
          expectedSessionId.orEmpty(),
          old.generation + 1,
          1,
        )
      completeDeliveries(listOf(old), receipt)
      return completionResult(receipt)
    }
    if (
      kind == "Snooze" &&
        expectedSnoozeMinutes != null &&
        old.snoozeMinutes != expectedSnoozeMinutes
    )
      return mapOf(
        "status" to "Rejected",
        "errorCode" to "STALE_SNOOZE",
        "errorMessage" to "The Snooze duration changed. Refresh controls and try again.",
      )
    if (kind == "Postpone")
      validate(requireNotNull(targetMs) > now(), "alarmAtMs", "Choose an alert time in the future.")
    val actionAt = now()
    val next =
      old.copy(
        generation = old.generation + 1,
        sessionId = null,
        exception = old.exception || (old.segmentId != null && kind in setOf("Snooze", "Postpone")),
        targetMs =
          when (kind) {
            "Snooze" -> actionAt + old.snoozeMinutes * 60_000L
            "Postpone" -> requireNotNull(targetMs)
            else -> old.targetMs
          },
        state = "Pending",
      )
    operational.runInTransaction {
      alerts.put(next)
      // The action journal is drained into CE history, which has no session or duration guard.
      // Keep the single-member intent in the protected snooze table. Only groups need a
      // registration worklist. Single retries read the matching generation's current status.
      alerts.bulkSnoozeReceipt(
        BulkSnoozeReceipt(
          operationId,
          expectedSessionId.orEmpty(),
          DeliverySnapshot.key(listOf(DeliverySnapshot.Member(id, expected))),
          actionAt,
          next.targetMs,
          expectedSnoozeMinutes,
          settled = true,
          kind = kind,
        )
      )
      alerts.action(ActionRecord(operationId, id, kind, actionAt, next.generation, next.targetMs))
    }
    old.sessionId?.let { refreshOrEndSession(it) }
    try {
      scheduler.cancel(old)
    } catch (_: Exception) {
      /* generation already fences the old callback */
    }
    val updated = if (kind in setOf("Snooze", "Postpone")) register(next) else next
    if (updated.state == "Blocked") AlarmNotifications(context).unresolved(updated)
    else AlarmNotifications(context).clearAttention(id)
    series.replenish()
    series.materialize()
    changed()
    return mapOf(
      "status" to if (updated.state == "Blocked") "Blocked" else "Applied",
      "generation" to updated.generation,
    )
  }

  private fun routineAlertAction(
    operationId: String,
    command: Map<String, Any?>,
  ): Map<String, Any?> {
    val kind = command["kind"] as String
    val id =
      command["occurrenceId"] as? String
        ?: return mapOf("status" to "Rejected", "errorCode" to "NOT_FOUND")
    val date = command["date"] as? String ?: ""
    val expected = epoch(command["expectedGeneration"], "expectedGeneration")
    val session = command["expectedSessionId"] as? String ?: ""
    val minutes =
      if (kind == "SnoozeRoutineAlarm")
        integer(command["expectedSnoozeMinutes"], "expectedSnoozeMinutes", 1, 1440)
      else null
    validate(id.isNotBlank() && id.length <= 200, "occurrenceId", "Choose an existing reminder.")
    validate(expected >= 1, "expectedGeneration", "Refresh this reminder and try again.")
    validate(
      session.isNotBlank() && session.length <= 200,
      "expectedSessionId",
      "Choose the current alarm session.",
    )
    validate(
      date.length == 10 && runCatching { java.time.LocalDate.parse(date) }.isSuccess,
      "date",
      "Choose a routine day.",
    )
    val fingerprint =
      org.json.JSONArray(listOf(kind, id, date, expected, session, minutes)).toString()
    alerts.routineAlertReceipt(operationId)?.let { receipt ->
      if (
        receipt.fingerprint != fingerprint ||
          receipt.kind != kind ||
          receipt.occurrenceId != id ||
          receipt.date != date ||
          receipt.expectedGeneration != expected ||
          receipt.expectedSessionId != session ||
          receipt.snoozeMinutes != minutes
      )
        return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
      return settleRoutineAlert(receipt)
    }
    if (
      alerts.completionReceipt(operationId) != null ||
        alerts.bulkSnoozeReceipt(operationId) != null ||
        alerts.action(operationId) != null ||
        unlocked() &&
          (content().records().receipt(operationId) != null ||
            content().records().historyOperation(operationId) != null ||
            content().routines().operation(operationId) != null)
    )
      return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
    closeProtectedRoutineDays()
    val old = alerts.find(id) ?: return mapOf("status" to "Rejected", "errorCode" to "NOT_FOUND")
    if (old.profile != RoutinePolicy.PROFILE || old.mode != "Alarm")
      return mapOf("status" to "Rejected", "errorCode" to "NOT_ELIGIBLE")
    if (old.generation != expected || old.sessionId != session || old.state != "Alerting")
      return mapOf("status" to "Rejected", "errorCode" to "STALE_GENERATION")
    if (
      old.nominalSlot?.substringBefore('T') != date ||
        !RoutinePolicy.open(date, old.dayEnded, now(), ZoneId.systemDefault())
    )
      return mapOf("status" to "Rejected", "errorCode" to "DAY_ENDED")
    if (minutes != null && minutes != old.snoozeMinutes)
      return mapOf("status" to "Rejected", "errorCode" to "STALE_SNOOZE")
    if (kind == "SnoozeRoutineAlarm" && (minutes == null || minutes !in 1..1440))
      return mapOf("status" to "Rejected", "errorCode" to "STALE_SNOOZE")
    val at = now()
    val target = minutes?.let { at + it * 60_000L }
    if (target != null && target >= old.expiresAtMs)
      return mapOf(
        "status" to "Rejected",
        "errorCode" to "DAY_ENDED",
        "errorMessage" to "Snooze would pass the end of today.",
      )
    val receipt =
      RoutineAlertReceipt(
        operationId,
        kind,
        id,
        date,
        expected,
        session,
        old.generation + 1,
        at,
        target,
        minutes,
        fingerprint,
      )
    operational.runInTransaction {
      alerts.put(
        old.copy(
          generation = receipt.generation,
          sessionId = null,
          state = if (target == null) "Available" else "Pending",
          targetMs = target ?: old.targetMs,
          prompted = target == null,
          exception = old.exception || target != null,
        )
      )
      alerts.routineAlertReceipt(receipt)
      alerts.action(ActionRecord(operationId, id, kind, at, receipt.generation, target))
    }
    routineAlertCheckpoint("routine-alert-committed")
    return settleRoutineAlert(receipt)
  }

  private fun settleRoutineAlert(receipt: RoutineAlertReceipt): Map<String, Any?> {
    closeProtectedRoutineDays()
    val current = alerts.find(receipt.occurrenceId)
    if (!receipt.settled) {
      refreshOrEndSession(receipt.expectedSessionId)
      current?.let {
        try {
          scheduler.cancel(it.copy(generation = receipt.expectedGeneration))
        } catch (_: Exception) {
          /* committed fence */
        }
      }
      AlarmNotifications(context).clearAttention(receipt.occurrenceId)
      routineAlertCheckpoint("routine-alert-detached")
      if (
        receipt.targetMs != null &&
          current?.generation == receipt.generation &&
          current.state == "Pending" &&
          !current.dayEnded &&
          current.targetMs == receipt.targetMs
      )
        register(current)
      routineAlertCheckpoint("routine-alert-registered")
      val state = alerts.find(receipt.occurrenceId)
      val status =
        if (
          receipt.targetMs != null &&
            state?.generation == receipt.generation &&
            state.state in setOf("Blocked", "Pending")
        )
          state.state
        else "Applied"
      alerts.routineAlertReceipt(receipt.copy(settled = true, resultStatus = status))
      changed()
    }
    val settled = alerts.routineAlertReceipt(receipt.operationId) ?: receipt
    return mapOf(
      "status" to settled.resultStatus,
      "generation" to receipt.generation,
      "occurrenceId" to receipt.occurrenceId,
      "date" to receipt.date,
    )
  }

  private fun completionResult(receipt: CompletionReceipt): Map<String, Any?> =
    mapOf("status" to "Applied") +
      if (receipt.occurrenceId == null) mapOf("count" to receipt.count)
      else mapOf("generation" to receipt.generation)

  private fun stopAll(operationId: String, sessionId: String): Map<String, Any?> {
    validate(sessionId.isNotBlank(), "expectedSessionId", "Choose the current alarm session.")
    if (
      alerts.routineAlertReceipt(operationId) != null ||
        alerts.bulkSnoozeReceipt(operationId) != null
    )
      return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
    alerts.completionReceipt(operationId)?.let { receipt ->
      if (receipt.kind != "StopAll" || receipt.sessionId != sessionId)
        return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
      if (unlocked()) prepareContentActions()
      return completionResult(receipt)
    }
    if (unlocked()) {
      content().records().receipt(operationId)?.let {
        return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
      }
      content().records().historyOperation(operationId)?.let {
        return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
      }
    }
    if (alerts.action(operationId) != null)
      return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
    val session = alerts.activeSession()
    if (session == null || session.id != sessionId)
      return mapOf(
        "status" to "Rejected",
        "errorCode" to "STALE_SESSION",
        "errorMessage" to "That alarm session has ended.",
      )
    val members = alerts.members(session.id)
    if (members.any { it.profile == RoutinePolicy.PROFILE })
      return mapOf("status" to "Rejected", "errorCode" to "ROUTINE_ACTION_REQUIRED")
    val receipt =
      CompletionReceipt(operationId, "StopAll", null, null, sessionId, null, members.size)
    completeDeliveries(members, receipt)
    return completionResult(receipt)
  }

  private fun capturedMembers(input: Any?): List<DeliverySnapshot.Member> {
    validate(input is List<*> && input.isNotEmpty(), "members", "Refresh the current alarm group.")
    val members =
      (input as List<*>)
        .map { raw ->
          validate(raw is Map<*, *>, "members", "Refresh the current alarm group.")
          val member = raw as Map<*, *>
          val id = member["occurrenceId"] as? String
          validate(
            id != null && id.isNotBlank() && id.length <= 200,
            "members",
            "Choose a current alarm.",
          )
          val generation = epoch(member["expectedGeneration"], "expectedGeneration")
          validate(generation >= 1, "expectedGeneration", "Refresh the current alarm group.")
          DeliverySnapshot.Member(requireNotNull(id), generation)
        }
        .sortedBy { it.occurrenceId }
    validate(
      members.map { it.occurrenceId }.distinct().size == members.size,
      "members",
      "Choose each alarm only once.",
    )
    return members
  }

  private fun applySessionAction(
    operationId: String,
    sessionId: String,
    captured: List<DeliverySnapshot.Member>,
    kind: String,
    snoozeMinutes: Int?,
    targetMs: Long? = null,
  ): Map<String, Any?> {
    val key =
      if (kind == "PostponeAll") DeliverySnapshot.postponeKey(captured, requireNotNull(targetMs))
      else DeliverySnapshot.key(captured, snoozeMinutes)
    alerts.completionReceipt(operationId)?.let { receipt ->
      if (kind != receipt.kind || receipt.sessionId != sessionId || receipt.snapshotKey != key)
        return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
      if (unlocked()) prepareContentActions()
      return completionResult(receipt)
    }
    alerts.bulkSnoozeReceipt(operationId)?.let { receipt ->
      if (
        kind != receipt.kind ||
          receipt.sessionId != sessionId ||
          receipt.snapshotKey != key ||
          (kind == "PostponeAll" && receipt.targetMs != targetMs)
      )
        return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
      return resumeBulkSnooze(receipt)
    }
    if (
      alerts.action(operationId) != null ||
        (unlocked() &&
          (content().records().receipt(operationId) != null ||
            content().records().historyOperation(operationId) != null))
    )
      return mapOf("status" to "Rejected", "errorCode" to "OPERATION_REUSED")
    if (kind != "DoneAll" && unlocked()) prepareContentActions()
    val session = alerts.activeSession()
    if (session?.id != sessionId)
      return mapOf(
        "status" to "Rejected",
        "errorCode" to "STALE_SESSION",
        "errorMessage" to "That alarm session has ended. Refresh controls.",
      )
    val members = captured.map { member -> alerts.find(member.occurrenceId) }
    if (
      members.zip(captured).any { (record, member) ->
        record == null ||
          record.state != "Alerting" ||
          record.sessionId != sessionId ||
          record.generation != member.expectedGeneration
      }
    )
      return mapOf(
        "status" to "Rejected",
        "errorCode" to "STALE_MEMBERS",
        "errorMessage" to "The alarm group changed. Refresh controls and try again.",
      )
    val current = members.filterNotNull()
    if (current.any { it.profile == RoutinePolicy.PROFILE })
      return mapOf("status" to "Rejected", "errorCode" to "ROUTINE_ACTION_REQUIRED")
    if (kind == "DoneAll") {
      val receipt =
        CompletionReceipt(operationId, kind, null, null, sessionId, null, current.size, key)
      completeDeliveries(current, receipt)
      return completionResult(receipt)
    }
    if (kind == "SnoozeAll" && current.any { it.snoozeMinutes != snoozeMinutes })
      return mapOf(
        "status" to "Rejected",
        "errorCode" to "STALE_SNOOZE",
        "errorMessage" to "The Snooze duration changed. Refresh controls and try again.",
      )
    val at = now()
    if (kind == "PostponeAll")
      validate(requireNotNull(targetMs) > at, "alarmAtMs", "Choose an alert time in the future.")
    val receipt =
      BulkSnoozeReceipt(
        operationId,
        sessionId,
        key,
        at,
        if (kind == "PostponeAll") requireNotNull(targetMs)
        else at + requireNotNull(snoozeMinutes) * 60_000L,
        snoozeMinutes,
        kind = kind,
      )
    operational.runInTransaction {
      alerts.bulkSnoozeReceipt(receipt)
      current.forEach { old ->
        val next =
          old.copy(
            generation = old.generation + 1,
            state = "Pending",
            sessionId = null,
            targetMs = receipt.targetMs,
            exception = old.exception || old.segmentId != null,
          )
        alerts.put(next)
        alerts.bulkSnoozeMember(
          BulkSnoozeMember(operationId, old.occurrenceId, old.generation, next.generation)
        )
        val actionKind = if (kind == "PostponeAll") "Postpone" else "Snooze"
        val prefix = if (kind == "PostponeAll") "postponeall" else "snoozeall"
        val child =
          UUID.nameUUIDFromBytes("remilo:$prefix:$operationId:${old.occurrenceId}".toByteArray())
            .toString()
        alerts.action(
          ActionRecord(child, old.occurrenceId, actionKind, at, next.generation, receipt.targetMs)
        )
      }
    }
    // Detach the exact captured group before registration or private projection.
    refreshOrEndSession(sessionId)
    current.forEach {
      try {
        scheduler.cancel(it)
      } catch (_: Exception) {
        /* fenced */
      }
    }
    changed()
    bulkSnoozeCheckpoint("protected-committed")
    return resumeBulkSnooze(receipt)
  }

  /** Resume only the frozen target/generations. A newer user action always wins. */
  private fun resumeBulkSnooze(receipt: BulkSnoozeReceipt): Map<String, Any?> {
    if (!receipt.settled) {
      alerts
        .bulkSnoozeMembers(receipt.operationId)
        .filter { it.status == "Pending" }
        .forEach { member ->
          val current = alerts.find(member.occurrenceId)
          val status =
            when {
              current == null ||
                current.generation != member.generation ||
                current.targetMs != receipt.targetMs -> "Superseded"
              current.state in setOf("Scheduled", "Alerting", "Notified") -> "Scheduled"
              current.state == "Blocked" -> "Blocked"
              current.state == "Missed" -> "Missed"
              current.state != "Pending" -> "Superseded"
              else -> {
                try {
                  scheduler.cancel(current.copy(generation = member.expectedGeneration))
                } catch (_: Exception) {
                  /* fenced */
                }
                register(current).state
              }
            }
          bulkSnoozeCheckpoint("member-registered")
          alerts.bulkSnoozeMember(member.copy(status = status))
          if (status in setOf("Blocked", "Missed") && current != null)
            AlarmNotifications(context).unresolved(alerts.find(current.occurrenceId) ?: current)
          else if (status != "Superseded")
            AlarmNotifications(context).clearAttention(member.occurrenceId)
          bulkSnoozeCheckpoint("member-acknowledged")
        }
      alerts.bulkSnoozeReceipt(receipt.copy(settled = true))
      bulkSnoozeCheckpoint("settled")
      series.replenish()
      series.materialize()
      changed()
    }
    val members = alerts.bulkSnoozeMembers(receipt.operationId)
    val status =
      when {
        members.all { it.status == "Scheduled" } -> "Applied"
        members.all { it.status == "Blocked" } -> "Blocked"
        members.all { it.status == "Pending" } -> "Pending"
        else -> "Partial"
      }
    return mapOf(
      "status" to status,
      "count" to members.size,
      "memberResults" to
        members.map {
          mapOf(
            "occurrenceId" to it.occurrenceId,
            "generation" to it.generation,
            "status" to it.status,
            "targetMs" to receipt.targetMs,
          )
        },
    )
  }

  private fun completeDeliveries(members: List<AlertRecord>, receipt: CompletionReceipt) {
    check(members.none { it.profile == RoutinePolicy.PROFILE }) {
      "Routine exercises require routine actions"
    }
    val at = now()
    operational.runInTransaction {
      members.forEach { old ->
        val next =
          old.copy(
            state = "Completed",
            generation = old.generation + 1,
            sessionId = null,
            previousState = old.state,
          )
        alerts.put(next)
        val operation =
          if (receipt.occurrenceId != null) receipt.operationId
          else
            UUID.nameUUIDFromBytes(
                "remilo:${if (receipt.kind == "StopAll") "stopall" else "doneall"}:${receipt.operationId}:${old.occurrenceId}"
                  .toByteArray()
              )
              .toString()
        alerts.completion(PendingCompletion(operation, old.occurrenceId, next.generation, at))
      }
      alerts.completionReceipt(receipt)
    }
    // Sound termination precedes private history/materialization, even if it fails.
    members.mapNotNull { it.sessionId }.distinct().forEach(::refreshOrEndSession)
    members.forEach { old ->
      try {
        scheduler.cancel(old)
      } catch (_: Exception) {
        /* committed generation fence */
      }
      AlarmNotifications(context).clearAttention(old.occurrenceId)
    }
    changed()
    completionCheckpoint("protected-committed")
    series.replenish()
    if (unlocked()) prepareContentActions()
  }

  fun receive(intent: Intent, finished: () -> Unit) =
    submit(finished) {
      reconcileDeliveryPresentation()
      val purpose = intent.action?.substringAfterLast('.')
      if (purpose in setOf("doneall", "snoozeall")) {
        val sessionId = intent.getStringExtra("sessionId") ?: return@submit
        val ids = intent.getStringArrayExtra("memberIds") ?: return@submit
        val generations = intent.getLongArrayExtra("memberGenerations") ?: return@submit
        if (ids.size != generations.size) return@submit
        val command =
          mutableMapOf<String, Any?>(
            "kind" to if (purpose == "doneall") "DoneAll" else "SnoozeAll",
            "expectedSessionId" to sessionId,
            "members" to
              ids.indices.map {
                mapOf("occurrenceId" to ids[it], "expectedGeneration" to generations[it])
              },
            "operationId" to
              "notification:$purpose:${UUID.nameUUIDFromBytes(intent.data.toString().toByteArray())}",
          )
        if (purpose == "snoozeall")
          command["snoozeMinutes"] = intent.getIntExtra("snoozeMinutes", -1)
        val result = apply(command)
        if (result["status"] == "Rejected") RingingService.refresh(context, sessionId)
        return@submit
      }
      if (intent.action?.substringAfterLast('.') == "stopall") {
        val sessionId = intent.getStringExtra("sessionId") ?: return@submit
        apply(
          mapOf(
            "kind" to "StopAll",
            "expectedSessionId" to sessionId,
            "operationId" to "notification-stopall:$sessionId",
          )
        )
        return@submit
      }
      val id = intent.getStringExtra("occurrenceId") ?: return@submit
      val generation = intent.getLongExtra("generation", -1)
      when (intent.action?.substringAfterLast('.')) {
        "fire" -> deliver(id, generation)
        "done",
        "quicksnooze" -> {
          val command =
            mutableMapOf<String, Any?>(
              "kind" to if (purpose == "done") "CompleteDelivery" else "Snooze",
              "occurrenceId" to id,
              "expectedGeneration" to generation,
              "operationId" to
                "notification:$purpose:${UUID.nameUUIDFromBytes(intent.data.toString().toByteArray())}",
            )
          if (purpose == "quicksnooze")
            command["expectedSnoozeMinutes"] = intent.getIntExtra("snoozeMinutes", -1)
          val result = apply(command)
          if (result["status"] == "Rejected")
            alerts.find(id)?.let { current ->
              current.sessionId?.let { RingingService.refresh(context, it) }
              if (current.mode == "Notification" && current.state == "Notified")
                AlarmNotifications(context)
                  .regular(
                    current,
                    memberContent(id)?.title
                      ?: com.remilo.alarm.presentation.L10n.text(
                        context,
                        NativeMessages.m_31757bbfa17e(),
                      ),
                    resolveAppearance(),
                    onlyAlertOnce = true,
                  )
            }
        }
        "routinedismiss",
        "routinesnooze" -> {
          val current = alerts.find(id) ?: return@submit
          apply(
            mapOf(
              "kind" to
                if (purpose == "routinedismiss") "DismissRoutineAlarm" else "SnoozeRoutineAlarm",
              "occurrenceId" to id,
              "date" to
                (intent.getStringExtra("routineDate") ?: current.nominalSlot?.substringBefore('T')),
              "expectedGeneration" to generation,
              "expectedSessionId" to
                (intent.getStringExtra("routineSessionId") ?: current.sessionId),
              "expectedSnoozeMinutes" to
                if (purpose == "routinesnooze") intent.getIntExtra("snoozeMinutes", -1) else null,
              "operationId" to
                "notification:$purpose:${UUID.nameUUIDFromBytes(intent.data.toString().toByteArray())}",
            )
          )
        }
        "stop",
        "snooze" ->
          applyAction(
            id,
            generation,
            if (intent.action!!.endsWith("stop")) "Stop" else "Snooze",
            "${intent.action}:$id:$generation",
          )
      }
    }

  private fun routinePromptEligible(alert: AlertRecord, zone: ZoneId): Boolean {
    // An edited, already-open day can retain its registration on an archived segment.
    val segmentState = alert.segmentId?.let { alerts.plan(it)?.state }
    return !alert.prompted &&
      alert.targetMs < alert.expiresAtMs &&
      RoutinePolicy.open(
        alert.nominalSlot?.substringBefore('T') ?: return false,
        alert.dayEnded,
        alert.targetMs,
        zone,
      ) &&
      (segmentState == "Active" ||
        (alert.exception && alert.dayStarted && segmentState == "Archived"))
  }

  private fun deliver(id: String, generation: Long) {
    var alert = alerts.find(id) ?: return
    if (alert.profile == RoutinePolicy.PROFILE) {
      closeProtectedRoutineDays()
      if (unlocked()) prepareContentActions()
      val current = alerts.find(id) ?: return
      val date = current.nominalSlot?.substringBefore('T') ?: return
      if (!RoutinePolicy.open(date, current.dayEnded, now(), ZoneId.systemDefault())) return
      if (
        generation == current.generation &&
          now() < current.targetMs &&
          current.state in setOf("Scheduled", "Pending")
      ) {
        register(current)
        return
      }
      // An immediately edited open day retains its original occurrence identity.
      // Its DP exception can outlive that archived segment; Pause/Trash fence the
      // alert itself before commit. No CE content is required before unlock.
      val segmentState = current.segmentId?.let { alerts.plan(it)?.state }
      val ownedOpenDay = current.exception && current.dayStarted && segmentState == "Archived"
      if (
        !RoutinePolicy.delivery(
          now(),
          current.targetMs,
          current.expiresAtMs,
          generation,
          current.generation,
          !current.prompted &&
            current.state in setOf("Scheduled", "Pending") &&
            (segmentState == "Active" || ownedOpenDay),
        )
      )
        return
      if (!routineReady(current.mode)) {
        alerts.put(current.copy(state = "Blocked"))
        changed()
        return
      }
      if (current.mode == "Notification") {
        alerts.put(current.copy(state = "Notified", prompted = true, dayStarted = true))
        val title = if (unlocked()) content().records().find(id)?.title else null
        AlarmNotifications(context).routine(current, title, resolveAppearance(), now())
      }
      if (current.mode == "Notification") {
        series.replenish()
        series.materialize()
        changed()
        return
      }
      alert = current
    }
    when (
      AlarmPolicy.delivery(
        now(),
        alert.targetMs,
        generation,
        alert.generation,
        alert.state in setOf("Scheduled", "Pending"),
        ready(alert.mode),
      )
    ) {
      AlarmPolicy.Delivery.STALE -> return
      AlarmPolicy.Delivery.EARLY -> {
        register(alert)
        return
      }
      AlarmPolicy.Delivery.MISSED -> {
        alerts.put(
          alert.copy(
            state = if (alert.profile == RoutinePolicy.PROFILE) "Available" else "Missed",
            prompted = alert.prompted || alert.profile == RoutinePolicy.PROFILE,
          )
        )
        series.replenish()
        series.materialize()
        changed()
        return
      }
      AlarmPolicy.Delivery.BLOCKED -> {
        alerts.put(alert.copy(state = "Blocked"))
        series.replenish()
        series.materialize()
        changed()
        return
      }
      AlarmPolicy.Delivery.RING -> Unit
    }
    series.replenish()
    series.materialize()
    if (alert.mode == "Notification") {
      operational.runInTransaction {
        alerts.put(alert.copy(state = "Notified"))
        alerts.action(actionRecord(id, "Notified", generation, targetMs = alert.targetMs))
      }
      val title =
        memberContent(id)?.title
          ?: com.remilo.alarm.presentation.L10n.text(context, NativeMessages.m_31757bbfa17e())
      AlarmNotifications(context).regular(alert, title, resolveAppearance())
      changed()
      return
    }
    preview.stop(reason = "AlarmActive")
    var session = alerts.activeSession()
    if (
      session != null && session.deadlineElapsedMs > 0 && session.deadlineElapsedMs <= elapsed()
    ) {
      endSession(session.id, "TimedOut")
      session = null
    }
    if (session == null) {
      val appearance = resolveAppearance()
      val shuffle = alert.sound == AlarmSounds.SHUFFLE
      val remembered = alert.shuffledSound?.takeIf(AlarmSounds::isPackaged)
      session =
        SessionRecord(
          UUID.randomUUID().toString(),
          "Starting",
          sound = if (shuffle) remembered ?: rotation().draw() else alert.sound,
          shuffleDraw = shuffle && remembered == null,
          vibration = alert.vibration,
          resolvedAtmosphere = appearance.atmosphere,
          resolvedBrightness = appearance.brightness,
        )
    }
    val active = session
    operational.runInTransaction {
      alerts.session(active)
      alerts.put(
        alert.copy(
          state = "Alerting",
          sessionId = active.id,
          shuffledSound =
            if (active.state == "Active") alert.remember(active) else alert.shuffledSound,
          prompted = alert.prompted || alert.profile == RoutinePolicy.PROFILE,
          dayStarted = alert.dayStarted || alert.profile == RoutinePolicy.PROFILE,
        )
      )
    }
    try {
      val initial =
        AlarmNotifications(context)
          .ringing(
            active.id,
            memberViews(active.id),
            AppearancePolicy.captured(active.resolvedAtmosphere, active.resolvedBrightness),
            now(),
          )
      context.startForegroundService(
        Intent(context, RingingService::class.java)
          .putExtra("sessionId", active.id)
          .putExtra("sound", active.sound)
          .putExtra("vibration", active.vibration)
          .putExtra(RingingService.INITIAL_NOTIFICATION, initial)
      )
    } catch (_: Exception) {
      endSession(active.id, "Blocked")
    }
    changed()
  }

  private fun rotation() = AlarmSounds.Rotation(alerts.playedSounds().orEmpty())

  // A later arrival shares the session's audio without taking another turn.
  // Never substitute an Android tone for a shuffled occurrence on snooze.
  private fun AlertRecord.remember(session: SessionRecord): String? =
    shuffledSound
      ?: session.sound.takeIf { sound == AlarmSounds.SHUFFLE && AlarmSounds.isPackaged(it) }

  fun audioStarted(sessionId: String, elapsed: Long) = submit {
    val session = alerts.session(sessionId) ?: return@submit
    if (session.state == "Starting") {
      operational.runInTransaction {
        if (session.shuffleDraw)
          alerts.shuffle(SoundShuffleRecord(played = rotation().after(session.sound)))
        for (member in alerts.members(sessionId)) {
          val remembered = member.remember(session)
          if (remembered != member.shuffledSound)
            alerts.put(member.copy(shuffledSound = remembered))
        }
        alerts.session(
          session.copy(
            state = "Active",
            startedElapsedMs = elapsed,
            deadlineElapsedMs = elapsed + AlarmPolicy.SESSION_MILLIS,
          )
        )
      }
      Log.i(
        "Remilo",
        "Session Active: elapsed=$elapsed deadline=${elapsed + AlarmPolicy.SESSION_MILLIS}",
      )
      changed()
    }
  }

  fun audioEnded(sessionId: String, reason: String) = submit { endSession(sessionId, reason) }

  private fun refreshOrEndSession(sessionId: String) {
    if (alerts.members(sessionId).isEmpty()) {
      // End the durable session before another delivery can join it. The
      // component-owned controller guards the ID and stops without a CE query.
      endSession(sessionId, "Stopped")
      RingingService.stopSession(sessionId)
    } else RingingService.refresh(context, sessionId)
  }

  private fun endSession(sessionId: String, reason: String) {
    val session = alerts.session(sessionId) ?: return
    if (session.state !in setOf("Active", "Starting")) return
    Log.i("Remilo", "Session $reason: elapsed=${elapsed()}")
    val members = alerts.members(sessionId)
    operational.runInTransaction {
      alerts.session(session.copy(state = reason))
      members.forEach {
        alerts.put(it.copy(state = reason, sessionId = null, generation = it.generation + 1))
        alerts.action(actionRecord(it.occurrenceId, reason, it.generation + 1))
      }
    }
    members.forEach {
      val record = alerts.find(it.occurrenceId)!!
      if (record.profile != RoutinePolicy.PROFILE) AlarmNotifications(context).unresolved(record)
      else AlarmNotifications(context).clearAttention(record.occurrenceId)
    }
    changed()
  }

  /** Service-owned deadline requests are guarded again by native civil-date state. */
  fun expireRoutineDeliveries() = submit {
    closeProtectedRoutineDays()
    changed()
  }

  fun sessionMembers(sessionId: String, callback: (List<Pair<AlertRecord, String>>) -> Unit) =
    submit {
      callback(memberViews(sessionId))
    }

  data class SessionMemberContent(
    val title: String,
    val eventStartMs: Long,
    val eventEndMs: Long,
    val dueAtMs: Long,
    val allDay: Boolean,
    val zoneId: String,
    val dueLinked: Boolean,
  )

  data class SessionSnapshot(
    val id: String,
    val state: String,
    val members: List<Pair<AlertRecord, String>>,
    val theme: String,
    val atmosphere: String,
    val content: Map<String, SessionMemberContent> = emptyMap(),
    val language: String = PresentationLanguage.language,
    val presentationRevision: Long = 0,
    val observedAtMs: Long = 0,
    val postponePreferences: PostponePreferencesRecord? = null,
    val hideAlarmTitlesWhenLocked: Boolean? = null,
  ) {
    fun redacted(label: String): SessionSnapshot =
      copy(members = members.map { it.first to label }, content = emptyMap())

    fun forWindow(context: Context, locked: Boolean?): SessionSnapshot =
      when {
        !AlarmWindowPrivacy.revealsTitles(locked, hideAlarmTitlesWhenLocked) ->
          redactedForAlarmWindow(context)
        locked == true -> copy(content = emptyMap())
        else -> this
      }

    fun redactedForAlarmWindow(context: Context): SessionSnapshot =
      copy(
        members =
          members.mapIndexed { index, (record, _) ->
            record to
              L10n.text(
                context,
                if (members.size == 1) NativeMessages.m_31757bbfa17e()
                else NativeMessages.alarm_private_member(index + 1),
              )
          },
        content = emptyMap(),
      )
  }

  /** Credential storage stays open after the first unlock, including on a later lock screen. */
  private fun notificationContentLocked(): Boolean {
    return AlarmWindowPrivacy.locked(context) != false
  }

  fun sessionSnapshot(
    sessionId: String,
    callback: (SessionSnapshot) -> Unit,
    failed: (String) -> Unit,
    forAlarmWindow: Boolean = false,
  ) =
    request(
      {
        reconcileDeliveryPresentation()
        closeProtectedRoutineDays()
        val session = alerts.session(sessionId)
        val appearance =
          AppearancePolicy.captured(session?.resolvedAtmosphere, session?.resolvedBrightness)
        val members = alerts.members(sessionId)
        val locked = AlarmWindowPrivacy.locked(context)
        val hideTitles =
          if (forAlarmWindow && locked != null)
            runCatching { content().records().settings()?.hideAlarmTitlesWhenLocked ?: false }
              .getOrNull()
          else null
        val showTitles =
          if (forAlarmWindow) AlarmWindowPrivacy.revealsTitles(locked, hideTitles)
          else locked == false
        val content =
          if (!showTitles) emptyMap()
          else
            members
              .mapNotNull { record ->
                memberContent(record.occurrenceId)?.let { record.occurrenceId to it }
              }
              .toMap()
        SessionSnapshot(
            sessionId,
            session?.state ?: "Ended",
            members.map {
              it to
                (content[it.occurrenceId]?.title
                  ?: com.remilo.alarm.presentation.L10n.text(
                    context,
                    NativeMessages.m_31757bbfa17e(),
                  ))
            },
            appearance.brightness,
            appearance.atmosphere,
            if (locked == false) content else emptyMap(),
            presentationRevision = presentationRevision,
            observedAtMs = now(),
            postponePreferences = alerts.postponePreferences(),
            hideAlarmTitlesWhenLocked = hideTitles,
          )
          .let { if (forAlarmWindow && !showTitles) it.redactedForAlarmWindow(context) else it }
      },
      { callback(it as SessionSnapshot) },
      failed,
    )

  private fun memberViews(sessionId: String): List<Pair<AlertRecord, String>> {
    val locked = notificationContentLocked()
    return alerts.members(sessionId).map {
      val title = if (locked) null else memberContent(it.occurrenceId)?.title
      it to
        (title ?: com.remilo.alarm.presentation.L10n.text(context, NativeMessages.m_31757bbfa17e()))
    }
  }

  private fun memberContent(id: String): SessionMemberContent? {
    if (!unlocked()) return null
    return try {
      prepareContentActions().records().find(id)?.let {
        SessionMemberContent(
          it.title,
          it.eventStartMs,
          it.eventEndMs,
          it.dueAtMs,
          it.allDay,
          it.zoneId,
          it.dueLinked,
        )
      }
    } catch (_: Exception) {
      null /* DP actions remain available if private projection is unavailable. */
    }
  }

  fun recover(preserveDueCallbacks: Boolean = false, finished: () -> Unit = {}) =
    submit(finished) {
      reconcileDeliveryPresentation()
      // Older catch-up rows labeled a reminder with no alert as Missed. Repair only
      // this impossible delivery state, without moving targets or registering alarms.
      alerts
        .all()
        .filter { it.mode == "None" && it.state == "Missed" }
        .forEach { alerts.put(it.copy(state = "NoAlert")) }
      if (unlocked()) {
        val db = prepareContentActions()
        applyPending(db)
        series.recover()
        alerts
          .all()
          .filter { it.state == "Changing" }
          .forEach { alert ->
            db.records().find(alert.occurrenceId)?.let { record ->
              val eligible =
                !record.completed &&
                  !record.deleted &&
                  !record.skipped &&
                  (alert.previousState == null ||
                    alert.previousState in setOf("Scheduled", "Pending", "Blocked", "NoAlert"))
              db
                .records()
                .pending(
                  projection(
                      "recover:${alert.occurrenceId}:${alert.generation}",
                      record,
                      alert.generation,
                    )
                    .copy(targetMs = alert.targetMs, eligible = eligible)
                )
            }
          }
        applyPending(db)
        replayHistory(db)
        try {
          syncProtectedSettings(db.records().settings() ?: defaultSettings())
        } catch (_: Exception) {
          /* Leave mirror repair retryable, never block scheduling recovery. */
        }
      }
      alerts.pendingBulkSnoozes().forEach { resumeBulkSnooze(it) }
      alerts.pendingRoutineAlerts().forEach { settleRoutineAlert(it) }
      closeProtectedRoutineDays()
      alerts
        .all()
        .filter { it.state in setOf("Scheduled", "Pending", "Blocked") }
        .forEach { alert ->
          val overdueBy = now() - alert.targetMs
          val callbackWindow =
            if (alert.profile == RoutinePolicy.PROFILE && alert.mode == "Notification")
              alert.expiresAtMs > now()
            else overdueBy <= AlarmPolicy.MAX_LATENESS_MILLIS
          if (
            !(preserveDueCallbacks &&
              alert.state == "Scheduled" &&
              overdueBy >= 0 &&
              callbackWindow)
          ) {
            val updated = register(alert)
            if (alert.state == "Blocked" && updated.state == "Scheduled")
              AlarmNotifications(context).clearAttention(alert.occurrenceId)
          }
        }
      series.recover()
      if (unlocked()) routines.reconcile()
      if (unlocked()) CleanupWorker.schedule(context)
      val caps = capabilities()
      Log.i(
        "Remilo",
        "Recovery finished: unlocked=${caps["unlocked"]} exact=${caps["exactAlarms"]} notifications=${caps["notifications"]} channel=${caps["channelEnabled"]}",
      )
      changed()
    }

  internal fun close() {
    worker
      .submit {
        preview.close()
        content?.close()
        operational.close()
      }
      .get(10, TimeUnit.SECONDS)
    worker.shutdown()
  }

  private fun closeProtectedRoutineDays() {
    val zone = ZoneId.systemDefault()
    val today = RoutinePolicy.date(now(), zone).toString()
    alerts
      .all()
      .filter { it.profile == RoutinePolicy.PROFILE }
      .forEach { alert ->
        val date = alert.nominalSlot?.substringBefore('T') ?: return@forEach
        if (date < today || alert.dayEnded || alert.dayStarted && date != today) {
          val state =
            if (alert.state in setOf("Completed", "Skipped", "Deleted", "Replaced")) alert.state
            else "Expired"
          if (!alert.dayEnded || state != alert.state || alert.sessionId != null) {
            alerts.put(
              alert.copy(
                state = state,
                dayEnded = true,
                generation = alert.generation + 1,
                sessionId = null,
              )
            )
            alert.sessionId?.let(::refreshOrEndSession)
            try {
              scheduler.cancel(alert)
            } catch (_: Exception) {}
          }
          AlarmNotifications(context).clearAttention(alert.occurrenceId)
        } else if (date == today) {
          val expiry = RoutinePolicy.end(java.time.LocalDate.parse(date), zone)
          if (expiry != alert.expiresAtMs) {
            alerts.put(alert.copy(expiresAtMs = expiry))
            alert.sessionId?.let { RingingService.refresh(context, it) }
          }
        }
      }
  }

  companion object {
    @Volatile private var instance: AlarmEngine? = null

    fun get(context: Context): AlarmEngine =
      instance
        ?: synchronized(this) {
          instance ?: AlarmEngine(context.applicationContext).also { instance = it }
        }
  }
}
