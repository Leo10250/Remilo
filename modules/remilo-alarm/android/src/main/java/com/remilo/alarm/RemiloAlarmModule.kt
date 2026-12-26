package com.remilo.alarm

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import com.remilo.alarm.data.BackupCodec
import com.remilo.alarm.data.PortableFiles
import com.remilo.alarm.engine.AlarmEngine
import com.remilo.alarm.system.PhoneAlarmSounds
import com.remilo.alarm.system.QuickAddRequests
import com.remilo.alarm.system.TimeDisplayPreferences
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.UUID

private const val CREATE_BACKUP_DOCUMENT = 6173

class RemiloAlarmModule : Module() {
  private val fileIO = java.util.concurrent.Executors.newSingleThreadExecutor()
  private var photoRequest: String? = null
  private var observation: AutoCloseable? = null
  private var quickAddObservation: AutoCloseable? = null
  private var previewObservation: AutoCloseable? = null
  private var timeObservation: AutoCloseable? = null

  private data class BackupSave(
    val source: Uri,
    val bytes: Long,
    val promise: Promise,
    val previouslyUnconfirmed: Boolean,
    var awaitingPicker: Boolean = true,
  )

  private var backupSave: BackupSave? = null // Main-thread owned through picker and write.

  private fun backupHandoff(context: Context) =
    context.getSharedPreferences("backup-document-handoff", Context.MODE_PRIVATE)

  private fun engine() = AlarmEngine.get(requireNotNull(appContext.reactContext).applicationContext)

  private fun discardPreparedImport(owner: AlarmEngine, files: PortableFiles, handle: String) {
    fileIO.execute {
      try {
        runCatching { files.discard(handle) }
      } finally {
        owner.request({ owner.releasePreparedImport(handle) }, {}, {})
      }
    }
  }

  private fun dispatch(promise: Promise, body: (AlarmEngine) -> Any?) {
    val owner = engine()
    owner.request(
      { body(owner) },
      { promise.resolve(it) },
      { promise.reject(it, "Native operation failed: $it", null) },
    )
  }

  override fun definition() = ModuleDefinition {
    Name("RemiloAlarm")
    AsyncFunction("chooseExercisePhoto") { request: String, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null || photoRequest != null || request.length !in 1..100)
        promise.reject("NOT_AVAILABLE", "Open Remilo after unlocking.", null)
      else {
        photoRequest = request
        val context = activity.applicationContext
        val owner = engine()
        com.remilo.alarm.media.ExercisePhotoActivity.callbacks[request] = { uri ->
          photoRequest = null
          if (uri == null) promise.resolve(null)
          else
            fileIO.execute {
              try {
                val image = com.remilo.alarm.data.ExerciseImages(context).normalize(uri)
                owner.request(
                  { owner.stageExerciseImage(image, request) },
                  { promise.resolve(it) },
                  { promise.reject(it, "Could not add this photo.", null) },
                )
              } catch (error: Exception) {
                val code =
                  when {
                    error is com.remilo.alarm.data.ExerciseImageException -> error.code
                    generateSequence(error as Throwable?) { it.cause }
                      .any { it.message?.contains("ENOSPC") == true } -> "IMAGE_STORAGE_FULL"
                    else -> "IMAGE_UNREADABLE"
                  }
                promise.reject(code, "Could not add this photo.", null)
              }
            }
        }
        activity.runOnUiThread {
          try {
            activity.startActivity(
              Intent(activity, com.remilo.alarm.media.ExercisePhotoActivity::class.java)
                .putExtra("request", request)
            )
          } catch (_: Exception) {
            com.remilo.alarm.media.ExercisePhotoActivity.callbacks.remove(request)
            photoRequest = null
            promise.reject("NOT_AVAILABLE", "Photo picker could not open.", null)
          }
        }
      }
    }
    AsyncFunction("getExerciseImage") { id: String, lease: String?, promise: Promise ->
      dispatch(promise) { it.exerciseImage(id, lease) }
    }
    AsyncFunction("releaseExerciseImage") { lease: String, promise: Promise ->
      dispatch(promise) {
        it.releaseExerciseImage(lease)
        true
      }
    }
    AsyncFunction("prepareBackupExport") { promise: Promise ->
      val context = requireNotNull(appContext.reactContext).applicationContext
      val owner = engine()
      val lease = UUID.randomUUID().toString()
      owner.request(
        { owner.captureBackupFile(lease) },
        { value ->
          @Suppress("UNCHECKED_CAST")
          val capture = value as Pair<String, List<com.remilo.alarm.data.ExerciseImage>>
          fileIO.execute {
            try {
              promise.resolve(
                com.remilo.alarm.data.PortableFiles(context).export(capture.first, capture.second)
              )
            } catch (_: Exception) {
              promise.reject("BACKUP_FAILED", "Could not prepare this backup.", null)
            } finally {
              owner.request({ owner.releaseBackupFile(lease, capture.second) }, {}, {})
            }
          }
        },
        { promise.reject(it, "Could not prepare this backup.", null) },
      )
    }
    AsyncFunction("saveBackupCopy") { uri: String, bytes: Long, promise: Promise ->
        val activity = appContext.currentActivity
        if (
          backupSave != null || activity == null || activity.isFinishing || activity.isDestroyed
        ) {
          promise.resolve("saveUnavailable")
        } else {
          val marker = backupHandoff(activity)
          val previouslyUnconfirmed = marker.getBoolean("unconfirmed", false)
          backupSave = BackupSave(Uri.parse(uri), bytes, promise, previouslyUnconfirmed)
          marker.edit().putBoolean("unconfirmed", true).apply()
          try {
            activity.startActivityForResult(
              Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("application/zip")
                .putExtra(Intent.EXTRA_TITLE, "Remilo-${java.time.LocalDate.now()}.remilo"),
              CREATE_BACKUP_DOCUMENT,
            )
          } catch (_: Exception) {
            backupSave = null
            if (!previouslyUnconfirmed) marker.edit().remove("unconfirmed").apply()
            promise.resolve("saveUnavailable")
          }
        }
      }
      .runOnQueue(Queues.MAIN)
    AsyncFunction("wasBackupSaveInterrupted") {
      val context = requireNotNull(appContext.reactContext).applicationContext
      backupHandoff(context).getBoolean("unconfirmed", false)
    }
    OnActivityResult { activity, (requestCode, resultCode, intent) ->
      if (requestCode != CREATE_BACKUP_DOCUMENT) return@OnActivityResult
      val save = backupSave ?: return@OnActivityResult
      if (!save.awaitingPicker) return@OnActivityResult
      save.awaitingPicker = false
      val destination = intent?.data
      if (resultCode != Activity.RESULT_OK || destination == null) {
        backupSave = null
        if (resultCode == Activity.RESULT_CANCELED && !save.previouslyUnconfirmed)
          backupHandoff(activity).edit().remove("unconfirmed").apply()
        save.promise.resolve(
          if (resultCode == Activity.RESULT_CANCELED) "cancelled" else "saveInterrupted"
        )
        return@OnActivityResult
      }
      val context = activity.applicationContext
      fileIO.execute {
        val marker = backupHandoff(context)
        val outcome =
          try {
            if (!marker.edit().putBoolean("unconfirmed", true).commit()) "saveInterrupted"
            else
              PortableFiles(context).saveExport(save.source, save.bytes, destination).also {
                if (it == "saved") marker.edit().remove("unconfirmed").commit()
              }
          } catch (_: Exception) {
            "saveInterrupted"
          }
        activity.runOnUiThread {
          if (backupSave === save) {
            backupSave = null
            save.promise.resolve(outcome)
          }
        }
      }
    }
    AsyncFunction("prepareBackupImport") { uri: String, promise: Promise ->
      val context = requireNotNull(appContext.reactContext).applicationContext
      val owner = engine()
      val files = PortableFiles(context)
      val handle = UUID.randomUUID().toString()
      owner.request(
        { owner.retainPreparedImport(handle) },
        {
          fileIO.execute {
            try {
              files.prepare(Uri.parse(uri), handle)
              val json = java.io.File(files.directory(handle), "content.json").readText()
              val bundle = BackupCodec.decode(json)
              owner.request(
                {
                  owner.previewImport(json) +
                    mapOf("handle" to handle, "imageCount" to bundle.images.size)
                },
                { promise.resolve(it) },
                {
                  discardPreparedImport(owner, files, handle)
                  promise.reject(it, "Could not read this backup.", null)
                },
              )
            } catch (_: Exception) {
              discardPreparedImport(owner, files, handle)
              promise.reject("INVALID_BACKUP", "Could not read this backup.", null)
            }
          }
        },
        { promise.reject(it, "Could not read this backup.", null) },
      )
    }
    AsyncFunction("releasePreparedImport") { handle: String ->
      val context = requireNotNull(appContext.reactContext).applicationContext
      discardPreparedImport(engine(), PortableFiles(context), handle)
      true
    }
    AsyncFunction("applyPreparedImport") {
      handle: String,
      copies: List<String>,
      operation: String,
      promise: Promise ->
      val context = requireNotNull(appContext.reactContext).applicationContext
      val owner = engine()
      val fingerprint = org.json.JSONArray(listOf(handle, copies.sorted())).toString()
      owner.request(
        {
          owner.preparedImportReplay(operation, fingerprint)
            ?: run {
              owner.retainPreparedImport(handle)
              null
            }
        },
        { replay ->
          if (replay != null) promise.resolve(replay)
          else
            fileIO.execute {
              try {
                val files = PortableFiles(context)
                val bundle = files.validate(handle)
                files.install(handle, bundle)
                val json = java.io.File(files.directory(handle), "content.json").readText()
                owner.request(
                  { owner.importBackup(json, copies, operation, fingerprint) },
                  { promise.resolve(it) },
                  { promise.reject(it, "Restore could not be confirmed.", null) },
                )
              } catch (_: Exception) {
                promise.resolve(mapOf("status" to "Rejected", "errorCode" to "INVALID_BACKUP"))
              }
            }
        },
        { promise.reject(it, "Restore could not be confirmed.", null) },
      )
    }
    AsyncFunction("getWidgetSupport") {
      val context = requireNotNull(appContext.reactContext).applicationContext
      mapOf(
        "pinSupported" to
          android.appwidget.AppWidgetManager.getInstance(context).isRequestPinAppWidgetSupported,
        "instanceCount" to com.remilo.alarm.widget.WidgetWork.ids(context).size,
      )
    }
    AsyncFunction("openWidgetSetup") { routineId: String?, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) promise.reject("NOT_AVAILABLE", "Open Remilo after unlocking.", null)
      else
        activity.runOnUiThread {
          try {
            val intent =
              Intent(activity, com.remilo.alarm.widget.WidgetConfigureActivity::class.java)
            if (routineId != null) intent.putExtra("routineId", routineId)
            activity.startActivity(intent)
            promise.resolve(mapOf("opened" to true))
          } catch (_: Exception) {
            promise.reject("NOT_AVAILABLE", "Widget setup could not open.", null)
          }
        }
    }
    Events(
      "onChange",
      "onQuickAdd",
      "onSoundPreviewState",
      "onTimeDisplayPreferencesChanged",
      "onHistoryProgress",
    )
    OnCreate {
      val context = requireNotNull(appContext.reactContext).applicationContext
      quickAddObservation = QuickAddRequests.observe {
        sendEvent("onQuickAdd", emptyMap<String, Any>())
      }
      timeObservation =
        runCatching {
          TimeDisplayPreferences.observe(context) {
            engine().presentationChanged {
              sendEvent("onTimeDisplayPreferencesChanged", TimeDisplayPreferences.read(context))
            }
          }
        }
          .getOrNull()
      val owner = engine()
      observation = owner.observe {
        sendEvent("onChange", emptyMap<String, Any>())
        sendEvent("onTimeDisplayPreferencesChanged", owner.presentationSnapshot())
      }
      previewObservation = owner.observeSoundPreview { sendEvent("onSoundPreviewState", it) }
      owner.recover(preserveDueCallbacks = true)
    }
    OnDestroy {
      quickAddObservation?.close()
      quickAddObservation = null
      backupSave = null
      photoRequest?.let { com.remilo.alarm.media.ExercisePhotoActivity.callbacks.remove(it) }
      photoRequest = null
      fileIO.shutdown()
      observation?.close()
      observation = null
      previewObservation?.close()
      previewObservation = null
      timeObservation?.close()
      timeObservation = null
    }
    AsyncFunction("getTimeDisplayPreferences") { promise: Promise ->
      val owner = engine()
      owner.presentationChanged { promise.resolve(owner.presentationSnapshot()) }
    }
    Function("createOperationId") { UUID.randomUUID().toString() }
    Function("takeQuickAdd") { QuickAddRequests.take() }
    AsyncFunction("getCapabilities") { promise: Promise -> dispatch(promise) { it.capabilities() } }
    AsyncFunction("queryReminders") { filter: Map<String, Any?>, cursor: String?, promise: Promise
      ->
      dispatch(promise) { it.query(filter, cursor) }
    }
    AsyncFunction("getOccurrence") { id: String, promise: Promise ->
      dispatch(promise) { it.occurrence(id) }
    }
    AsyncFunction("previewSchedule") { draft: Map<String, Any?>, promise: Promise ->
      dispatch(promise) { it.preview(draft) }
    }
    AsyncFunction("applyCommand") { command: Map<String, Any?>, promise: Promise ->
      dispatch(promise) { it.apply(command) }
    }
    AsyncFunction("historyTargets") { filter: Map<String, Any?>, promise: Promise ->
      dispatch(promise) { it.historyTargets(filter) }
    }
    AsyncFunction("applyHistoryBatch") {
      id: String,
      commands: List<Map<String, Any?>>,
      promise: Promise ->
      engine()
        .historyBatch(
          commands,
          { done -> sendEvent("onHistoryProgress", mapOf("id" to id, "done" to done)) },
          { results -> promise.resolve(results) },
        )
    }
    AsyncFunction("scheduleTestAlarm") { operationId: String, promise: Promise ->
      dispatch(promise) { it.testAlarm(operationId) }
    }
    AsyncFunction("getSettings") { promise: Promise -> dispatch(promise) { it.settings() } }
    AsyncFunction("getLists") { promise: Promise -> dispatch(promise) { it.lists() } }
    AsyncFunction("queryLists") { promise: Promise -> dispatch(promise) { it.lists() } }
    AsyncFunction("querySeries") { promise: Promise -> dispatch(promise) { it.querySeries() } }
    AsyncFunction("queryRoutines") { promise: Promise -> dispatch(promise) { it.queryRoutines() } }
    AsyncFunction("previewRoutine") { input: Map<String, Any?>, promise: Promise ->
      dispatch(promise) { it.previewRoutine(input) }
    }
    AsyncFunction("getRoutineSession") { id: String, date: String?, promise: Promise ->
      dispatch(promise) { it.routineSession(id, date) }
    }
    AsyncFunction("queryRoutineHistory") { id: String, cursor: String?, promise: Promise ->
      dispatch(promise) { it.routineHistory(id, cursor) }
    }
    AsyncFunction("queryRepeatFamilies") { promise: Promise ->
      dispatch(promise) { it.queryRepeatFamilies() }
    }
    AsyncFunction("getTimeZones") { atMs: Double, promise: Promise ->
      dispatch(promise) { it.timeZones(atMs) }
    }
    AsyncFunction("convertTime") { input: Map<String, Any?>, promise: Promise ->
      dispatch(promise) { it.convertTime(input) }
    }
    AsyncFunction("resolvePostponeTime") { input: Map<String, Any?>, promise: Promise ->
      dispatch(promise) { it.resolvePostponeTime(input) }
    }
    AsyncFunction("getSeries") { id: String, promise: Promise ->
      dispatch(promise) { it.getSeries(id) }
    }
    AsyncFunction("getSeriesDraft") { id: String, nominal: String, promise: Promise ->
      dispatch(promise) { it.getSeriesDraft(id, nominal) }
    }
    AsyncFunction("getDiagnostics") { promise: Promise -> dispatch(promise) { it.diagnostics() } }
    AsyncFunction("getPhoneAlarmSounds") { promise: Promise ->
      val resolver = requireNotNull(appContext.reactContext).applicationContext.contentResolver
      fileIO.execute { promise.resolve(PhoneAlarmSounds.choices(resolver)) }
    }
    AsyncFunction("previewSound") { sound: String, requestId: String, promise: Promise ->
      dispatch(promise) { it.previewSound(sound, requestId) }
    }
    AsyncFunction("stopSoundPreview") { requestId: String, promise: Promise ->
      dispatch(promise) { it.stopSoundPreview(requestId) }
    }
    AsyncFunction("getSoundPreview") { promise: Promise -> dispatch(promise) { it.soundPreview() } }
    AsyncFunction("exportBackup") { promise: Promise -> dispatch(promise) { it.exportBackup() } }
    AsyncFunction("previewImport") { json: String, promise: Promise ->
      dispatch(promise) { it.previewImport(json) }
    }
    AsyncFunction("importBackup") {
      json: String,
      copyIds: List<String>,
      operation: String,
      promise: Promise ->
      dispatch(promise) { it.importJson(json, copyIds, operation) }
    }
    AsyncFunction("reconcile") { promise: Promise ->
      engine().recover(preserveDueCallbacks = true) { promise.resolve(null) }
    }
    AsyncFunction("openSettings") { kind: String ->
      val context = requireNotNull(appContext.reactContext)
      val intent =
        when (kind) {
          "exact" ->
            Intent(
              Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
              Uri.parse("package:${context.packageName}"),
            )
          "fullScreen" ->
            Intent(
              Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
              Uri.parse("package:${context.packageName}"),
            )
          "notifications" ->
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
              .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
          "alarmChannel",
          "notificationChannel",
          "routineChannel" ->
            Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
              .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
              .putExtra(
                Settings.EXTRA_CHANNEL_ID,
                when (kind) {
                  "alarmChannel" -> com.remilo.alarm.system.AlarmNotifications.RINGING_CHANNEL
                  "notificationChannel" ->
                    com.remilo.alarm.system.AlarmNotifications.NOTIFICATION_CHANNEL
                  else -> com.remilo.alarm.system.AlarmNotifications.ROUTINE_CHANNEL
                },
              )
          else -> throw IllegalArgumentException("Unknown settings destination")
        }
      context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
  }
}
