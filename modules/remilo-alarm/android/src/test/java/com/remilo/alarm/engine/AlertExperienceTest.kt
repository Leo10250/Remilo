package com.remilo.alarm.engine

import android.Manifest
import android.app.AlarmManager
import android.app.Application
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.os.UserManager
import com.remilo.alarm.data.*
import com.remilo.alarm.system.AlarmRegistrar
import com.remilo.alarm.system.AlarmScheduler
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAlarmManager

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class AlertExperienceTest {
  private lateinit var context: Context
  private lateinit var engine: AlarmEngine
  private var now = 1_800_000_000_000L
  private var failAt: String? = null
  private val failedIds = mutableSetOf<String>()
  private val registrations = mutableListOf<AlertRecord>()
  private val registrar =
    object : AlarmRegistrar {
      override fun canSchedule() = true

      override fun cancel(alert: AlertRecord) {}

      override fun register(alert: AlertRecord) {
        if (alert.occurrenceId in failedIds) throw IllegalStateException("Registration unavailable")
        registrations.add(alert)
      }
    }

  private fun newEngine() =
    AlarmEngine(
      context,
      registrar,
      { now },
      { 10_000L },
      bulkSnoozeCheckpoint = { stage ->
        if (stage == failAt) {
          failAt = null
          throw IllegalStateException("Simulated process loss")
        }
      },
    )

  @Before
  fun setup() {
    context = RuntimeEnvironment.getApplication()
    shadowOf(RuntimeEnvironment.getApplication())
      .grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(true)
    context.deleteDatabase("remilo-content.db")
    context.createDeviceProtectedStorageContext().deleteDatabase("remilo-operational.db")
    engine = newEngine()
  }

  @After
  fun teardown() {
    engine.close()
  }

  private fun request(block: () -> Any?): Any? {
    val result = CompletableFuture<Any?>()
    engine.request(
      block,
      { result.complete(it) },
      { result.completeExceptionally(IllegalStateException(it)) },
    )
    return result.get(20, TimeUnit.SECONDS)
  }

  private fun apply(command: Map<String, Any?>) = request { engine.apply(command) } as Map<*, *>

  private fun create(operation: String, mode: String = "Alarm"): String {
    val result =
      apply(
        mapOf(
          "kind" to "Create",
          "operationId" to operation,
          "title" to "Private $operation",
          "alarmAtMs" to now + 60_000,
          "mode" to mode,
        )
      )
    return (result["occurrence"] as Map<*, *>)["id"] as String
  }

  private fun receive(intent: Intent) {
    val done = CompletableFuture<Unit>()
    engine.receive(intent) { done.complete(Unit) }
    done.get(20, TimeUnit.SECONDS)
  }

  private fun fire(id: String, generation: Long = 1) =
    receive(AlarmScheduler.intent(context, "fire", id, generation))

  private fun occurrence(id: String) = request { engine.occurrence(id) } as Map<*, *>

  private fun actions() = request { engine.capabilities()["activeSessionActions"] } as Map<*, *>

  private fun group(
    kind: String,
    operation: String,
    snapshot: Map<*, *> = actions(),
  ): Map<String, Any?> =
    mutableMapOf<String, Any?>(
        "kind" to kind,
        "operationId" to operation,
        "expectedSessionId" to snapshot["sessionId"],
        "members" to snapshot["members"],
      )
      .also { if (kind == "SnoozeAll") it["snoozeMinutes"] = snapshot["snoozeMinutes"] }

  private fun records(): List<AlertRecord> =
    request {
      val db = OperationalDatabase.open(context)
      try {
        db.records().all()
      } finally {
        db.close()
      }
    }
      as List<AlertRecord>

  private fun complete(id: String, op: String = "complete", generation: Long = 1) =
    apply(
      mapOf(
        "kind" to "CompleteDelivery",
        "operationId" to op,
        "occurrenceId" to id,
        "expectedGeneration" to generation,
      )
    )

  private fun postponeGroup(operation: String, target: Long, snapshot: Map<*, *> = actions()) =
    group("PostponeAll", operation, snapshot) + ("alarmAtMs" to target)

  private fun soundState(): Pair<SessionRecord?, String?> =
    request {
      val db = OperationalDatabase.open(context)
      try {
        db.records().activeSession() to db.records().playedSounds()
      } finally {
        db.close()
      }
    }
      as Pair<SessionRecord?, String?>

  @Test
  fun shuffleAdvancesOnlyOnConfirmedNewPlaybackAndSurvivesGroupedSnoozeAndRestart() {
    apply(
      mapOf(
        "kind" to "Settings",
        "operationId" to "defaults",
        "expectedRevision" to 1L,
        "sound" to "shuffle",
      )
    )
    val first = create("first")
    val joining = create("joining")
    val later = create("later")
    assertEquals("shuffle", occurrence(first)["sound"])
    now += 60_000
    fire(first)
    fire(joining)
    val session = soundState().first!!
    assertTrue(session.shuffleDraw)
    assertNull(soundState().second)
    engine.audioStarted(session.id, 10_000)
    engine.audioStarted(session.id, 11_000)
    fire(later)
    assertEquals(session.sound, soundState().second)
    assertTrue(records().all { it.sound == "shuffle" && it.shuffledSound == session.sound })
    assertEquals("Applied", apply(group("SnoozeAll", "snooze"))["status"])
    engine.close()
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(false)
    engine = newEngine()
    now += 600_000
    fire(joining, 2)
    val retry = soundState().first!!
    assertFalse(retry.shuffleDraw)
    assertEquals(session.sound, retry.sound)
    engine.audioStarted(retry.id, 10_000)
    assertEquals(session.sound, soundState().second)
    engine.audioEnded(retry.id, "Interrupted")
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(true)
    val next = create("next")
    now += 60_000
    fire(next)
    val second = soundState().first!!
    assertNotEquals(session.sound, second.sound)
    engine.audioStarted(second.id, 10_000)
    assertEquals("${session.sound},${second.sound}", soundState().second)
  }

  @Test
  fun failedShuffleAndExplicitPhoneSoundsDoNotConsumeTheCycle() {
    fun schedule(sound: String): String {
      val result =
        apply(
          mapOf(
            "kind" to "Create",
            "operationId" to sound,
            "title" to "Alarm",
            "alarmAtMs" to now + 60_000,
            "sound" to sound,
          )
        )
      return (result["occurrence"] as Map<*, *>)["id"] as String
    }
    val shuffled = schedule("shuffle")
    val tone = "android:Abc-_1234567"
    val fixed = schedule(tone)
    now += 60_000
    fire(shuffled)
    val failed = soundState().first!!
    engine.audioEnded(failed.id, "Blocked")
    engine.audioStarted(failed.id, 10_000)
    assertNull(soundState().second)
    fire(fixed)
    val session = soundState().first!!
    assertEquals(tone, session.sound)
    engine.audioStarted(session.id, 10_000)
    assertNull(soundState().second)
    assertTrue(records().all { it.shuffledSound == null })
  }

  @Test
  fun postponeAllUsesTheShownAbsoluteTargetExcludesLaterArrivalsAndKeepsWorkUnfinished() {
    val a = create("postpone-a")
    val b = create("postpone-b")
    val later = create("postpone-later")
    now += 60_000
    fire(a)
    fire(b)
    val originals = listOf(a, b).associateWith(::occurrence)
    now++
    val target = now + 86_400_000
    val command = postponeGroup("postpone-all", target)
    fire(later)
    apply(
      mapOf(
        "kind" to "Settings",
        "operationId" to "duration-after-selection",
        "expectedRevision" to 1L,
        "snoozeMinutes" to 25,
      )
    )
    assertEquals("Applied", apply(command)["status"])
    for (id in listOf(a, b)) {
      val value = occurrence(id)
      assertEquals(target, value["nextAlertMs"])
      assertEquals(2L, value["generation"])
      assertEquals(false, value["completed"])
      assertEquals(false, value["overdue"])
      assertEquals(target, value["overdueAtMs"])
      listOf(
          "title",
          "notes",
          "eventStartMs",
          "eventEndMs",
          "dueAtMs",
          "alarmAtMs",
          "listId",
          "revision",
        )
        .forEach { field ->
          assertEquals(originals.getValue(id)[field], value[field])
        }
      assertEquals("Postponed", value["alertAdjustment"])
      assertEquals(
        1,
        (value["history"] as List<*>).count { (it as Map<*, *>)["kind"] == "Postpone" },
      )
    }
    assertEquals("Alerting", occurrence(later)["deliveryState"])
    assertEquals("Applied", apply(command)["status"])
    assertEquals(1L, occurrence(later)["generation"])
  }

  @Test
  fun postponeAllRejectsStaleMembersAndExpiredUncommittedTargetsWithoutPartialMutation() {
    val a = create("stale-postpone-a")
    val b = create("stale-postpone-b")
    now += 60_000
    fire(a)
    fire(b)
    val snapshot = actions()
    val target = now + 120_000
    assertEquals(
      "INVALID_INPUT",
      apply(postponeGroup("expired-postpone", now, snapshot))["errorCode"],
    )
    assertTrue(records().all { it.state == "Alerting" && it.generation == 1L })
    val stale = postponeGroup("stale-postpone", target, snapshot)
    complete(a, "complete-before-postpone")
    assertEquals("STALE_MEMBERS", apply(stale)["errorCode"])
    assertEquals("Alerting", occurrence(b)["deliveryState"])
    assertEquals(1L, occurrence(b)["generation"])
  }

  @Test
  fun postponeAllIdentityRejectsChangedTargetKindMembersAndSessionButAcknowledgesElapsedExactRetry() {
    val a = create("postpone-identity-a")
    val b = create("postpone-identity-b")
    now += 60_000
    fire(a)
    fire(b)
    val snapshot = actions()
    val target = now + 120_000
    val command = postponeGroup("postpone-identity", target, snapshot)
    assertEquals("Applied", apply(command)["status"])
    assertEquals("OPERATION_REUSED", apply(command + ("alarmAtMs" to target + 1))["errorCode"])
    assertEquals(
      "OPERATION_REUSED",
      apply(command + ("expectedSessionId" to "other-session"))["errorCode"],
    )
    assertEquals(
      "OPERATION_REUSED",
      apply(
        command + ("members" to listOf(mapOf("occurrenceId" to a, "expectedGeneration" to 1L)))
      )["errorCode"],
    )
    assertEquals(
      "OPERATION_REUSED",
      apply(command + mapOf("kind" to "SnoozeAll", "snoozeMinutes" to 10))["errorCode"],
    )
    assertEquals("OPERATION_REUSED", apply(command + ("kind" to "DoneAll"))["errorCode"])
    now = target + 1
    assertEquals("Applied", apply(command)["status"])
    assertTrue(records().all { it.generation == 2L && it.targetMs == target })
  }

  @Test
  fun bulkPostponeResumesEveryDurableCrashBoundaryWithoutRetimingOrDuplicateHistory() {
    for (stage in
      listOf("protected-committed", "member-registered", "member-acknowledged", "settled")) {
      val a = create("postpone-a-$stage")
      val b = create("postpone-b-$stage")
      now += 60_000
      fire(a)
      fire(b)
      val target = now + 3_600_000
      val command = postponeGroup("postpone-$stage", target)
      failAt = stage
      try {
        apply(command)
        fail("Fault must interrupt acknowledgement")
      } catch (_: java.util.concurrent.ExecutionException) {}
      engine.close()
      now += 5_000
      engine = newEngine()
      assertEquals("Applied", apply(command)["status"])
      for (id in listOf(a, b)) {
        val value = occurrence(id)
        assertEquals(target, value["nextAlertMs"])
        assertEquals(2L, value["generation"])
        assertEquals(
          1,
          (value["history"] as List<*>).count { (it as Map<*, *>)["kind"] == "Postpone" },
        )
      }
    }
  }

  @Test
  fun resumedBulkPostponeCannotUndoANewerDoneOrRegisterAnElapsedTarget() {
    val a = create("newer-postpone-a")
    val b = create("newer-postpone-b")
    now += 60_000
    fire(a)
    fire(b)
    val target = now + 120_000
    val command = postponeGroup("interrupted-postpone", target)
    failAt = "protected-committed"
    try {
      apply(command)
      fail("Fault must interrupt acknowledgement")
    } catch (_: java.util.concurrent.ExecutionException) {}
    apply(
      mapOf(
        "kind" to "Done",
        "operationId" to "newer-done",
        "occurrenceId" to a,
        "expectedRevision" to 1L,
      )
    )
    now = target + 1
    val result = apply(command)
    assertEquals("Partial", result["status"])
    assertEquals(
      setOf("Superseded", "Missed"),
      (result["memberResults"] as List<*>).map { (it as Map<*, *>)["status"] }.toSet(),
    )
    assertEquals(true, occurrence(a)["completed"])
    assertEquals(false, occurrence(b)["completed"])
    assertEquals("Missed", occurrence(b)["deliveryState"])
  }

  @Test
  fun partialBulkPostponeRemainsTruthfulAndDoesNotResubmitSettledRegistrations() {
    val a = create("mixed-postpone-a")
    val b = create("mixed-postpone-b")
    now += 60_000
    fire(a)
    fire(b)
    val target = now + 1_800_000
    val command = postponeGroup("mixed-postpone", target)
    failedIds.add(b)
    val result = apply(command)
    assertEquals("Partial", result["status"])
    assertEquals(
      setOf("Scheduled", "Blocked"),
      (result["memberResults"] as List<*>).map { (it as Map<*, *>)["status"] }.toSet(),
    )
    val count = registrations.size
    failedIds.clear()
    now += 10_000
    assertEquals(result, apply(command))
    assertEquals(count, registrations.size)
    assertTrue(records().all { it.targetMs == target && it.generation == 2L })
    assertFalse(occurrence(a)["completed"] as Boolean)
    assertFalse(occurrence(b)["completed"] as Boolean)
  }

  @Test
  fun resumedBulkPostponeCannotReplaceANewerSinglePostpone() {
    val a = create("superseded-postpone-a")
    val b = create("superseded-postpone-b")
    now += 60_000
    fire(a)
    fire(b)
    val target = now + 120_000
    val command = postponeGroup("older-bulk-postpone", target)
    failAt = "protected-committed"
    try {
      apply(command)
      fail("Fault must interrupt acknowledgement")
    } catch (_: java.util.concurrent.ExecutionException) {}
    val newerTarget = target + 300_000
    assertEquals(
      "Applied",
      apply(
        mapOf(
          "kind" to "Postpone",
          "operationId" to "newer-single-postpone",
          "occurrenceId" to a,
          "expectedGeneration" to 2L,
          "alarmAtMs" to newerTarget,
        )
      )["status"],
    )
    val result = apply(command)
    assertEquals("Partial", result["status"])
    assertEquals(
      setOf("Superseded", "Scheduled"),
      (result["memberResults"] as List<*>).map { (it as Map<*, *>)["status"] }.toSet(),
    )
    assertEquals(newerTarget, occurrence(a)["nextAlertMs"])
    assertEquals(3L, occurrence(a)["generation"])
    assertEquals(target, occurrence(b)["nextAlertMs"])
    assertEquals(2L, occurrence(b)["generation"])
  }

  @Test
  fun directBootPostponeUsesMirroredPreferencesAndProjectsHistoryExactlyOnceAfterUnlock() {
    val a = create("boot-postpone-a")
    val b = create("boot-postpone-b")
    apply(
      mapOf(
        "kind" to "Settings",
        "operationId" to "postpone-shortcuts",
        "expectedRevision" to 1L,
        "tomorrowMorning" to 630,
        "tomorrowAfternoon" to 900,
        "tomorrowEvening" to 1080,
      )
    )
    engine.close()
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(false)
    engine = newEngine()
    now += 60_000
    fire(a)
    fire(b)
    val session = actions()["sessionId"] as String
    val snapshot = CompletableFuture<AlarmEngine.SessionSnapshot>()
    engine.sessionSnapshot(
      session,
      { snapshot.complete(it) },
      { snapshot.completeExceptionally(IllegalStateException(it)) },
    )
    val safe = snapshot.get(20, TimeUnit.SECONDS)
    assertTrue(safe.content.isEmpty())
    assertTrue(safe.members.all { it.second == "Reminder" })
    assertEquals(
      PostponePreferencesRecord(
        tomorrowMorning = 630,
        tomorrowAfternoon = 900,
        tomorrowEvening = 1080,
        revision = 2,
      ),
      safe.postponePreferences,
    )
    val target = now + 86_400_000
    val command = postponeGroup("boot-postpone", target)
    assertEquals("Applied", apply(command)["status"])
    engine.close()
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(true)
    engine = newEngine()
    assertEquals("Applied", apply(command)["status"])
    for (id in listOf(a, b)) {
      val value = occurrence(id)
      assertEquals(target, value["nextAlertMs"])
      assertEquals(false, value["completed"])
      assertEquals(
        1,
        (value["history"] as List<*>).count { (it as Map<*, *>)["kind"] == "Postpone" },
      )
    }
  }

  @Test
  fun missingPreUnlockPostponeMirrorIsAbsentUntilCredentialSettingsAreReconciled() {
    engine.close()
    context.createDeviceProtectedStorageContext().deleteDatabase("remilo-operational.db")
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(false)
    engine = newEngine()
    fun snapshot(): AlarmEngine.SessionSnapshot {
      val result = CompletableFuture<AlarmEngine.SessionSnapshot>()
      engine.sessionSnapshot(
        "absent",
        { result.complete(it) },
        { result.completeExceptionally(IllegalStateException(it)) },
      )
      return result.get(20, TimeUnit.SECONDS)
    }
    assertNull(snapshot().postponePreferences)
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(true)
    val recovered = CompletableFuture<Unit>()
    engine.recover { recovered.complete(Unit) }
    recovered.get(20, TimeUnit.SECONDS)
    assertEquals(PostponePreferencesRecord(revision = 1), snapshot().postponePreferences)
  }

  @Test
  fun relativeAndCustomPostponeRemainOperationalBeforeUnlockWithoutAShortcutMirror() {
    val a = create("mirrorless-relative")
    val b = create("mirrorless-custom")
    request {
      val db = OperationalDatabase.open(context)
      try {
        db.openHelper.writableDatabase.execSQL("DELETE FROM postpone_preferences")
      } finally {
        db.close()
      }
    }
    engine.close()
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(false)
    engine = newEngine()
    now += 60_000
    fire(a)
    fire(b)
    val sessionId = actions()["sessionId"]
    val relative =
      request {
        engine.resolvePostponeTime(
          mapOf("kind" to "Relative", "zoneId" to "UTC", "referenceAtMs" to now, "minutes" to 30)
        )
      }
        as Map<*, *>
    val customLocal = com.remilo.alarm.core.CivilTime.fromInstant("UTC", now + 3_600_000)["local"]
    val custom =
      request {
        engine.resolvePostponeTime(
          mapOf(
            "kind" to "Custom",
            "zoneId" to "UTC",
            "referenceAtMs" to now,
            "local" to customLocal,
          )
        )
      }
        as Map<*, *>
    for ((id, target) in listOf(a to relative["instantMs"], b to custom["instantMs"])) {
      assertEquals(
        "Applied",
        apply(
          mapOf(
            "kind" to "Postpone",
            "operationId" to "mirrorless-$id",
            "occurrenceId" to id,
            "expectedGeneration" to 1L,
            "expectedSessionId" to sessionId,
            "alarmAtMs" to target,
          )
        )["status"],
      )
    }
    assertTrue(records().all { it.state == "Scheduled" && it.generation == 2L })
    val mirror = request {
      val db = OperationalDatabase.open(context)
      try {
        db.records().postponePreferences()
      } finally {
        db.close()
      }
    }
    assertNull(mirror)
  }

  @Test
  fun exactSettingsRetryRepairsPostponeMirrorWithoutAnotherCredentialRevision() {
    val settings =
      mapOf(
        "kind" to "Settings",
        "operationId" to "mirror-settings",
        "expectedRevision" to 1L,
        "tomorrowMorning" to 615,
        "tomorrowAfternoon" to 855,
        "tomorrowEvening" to 1035,
      )
    assertEquals("Applied", apply(settings)["status"])
    request {
      val db = OperationalDatabase.open(context)
      try {
        db.openHelper.writableDatabase.execSQL("DELETE FROM postpone_preferences")
      } finally {
        db.close()
      }
    }
    assertEquals("Applied", apply(settings)["status"])
    val mirrored = request {
      val db = OperationalDatabase.open(context)
      try {
        db.records().postponePreferences()
      } finally {
        db.close()
      }
    }
    assertEquals(
      PostponePreferencesRecord(
        tomorrowMorning = 615,
        tomorrowAfternoon = 855,
        tomorrowEvening = 1035,
        revision = 2,
      ),
      mirrored,
    )
    val revision = request {
      val db = ContentDatabase.open(context)
      try {
        db.records().settings()!!.revision
      } finally {
        db.close()
      }
    }
    assertEquals(2L, revision)
  }

  @Test
  fun resolvingPostponeTimeDoesNotMutateOrRegisterAnAlert() {
    create("read-only-postpone")
    val before = records()
    val registrationCount = registrations.size
    val resolved =
      request {
        engine.resolvePostponeTime(
          mapOf(
            "kind" to "Relative",
            "zoneId" to "UTC",
            "referenceAtMs" to now,
            "minutes" to 30,
          )
        )
      }
        as Map<*, *>
    assertEquals(now + 1_800_000, resolved["instantMs"])
    assertEquals(before, records())
    assertEquals(registrationCount, registrations.size)
  }

  @Test
  fun notificationFallbackIsDisclosedWithoutChangingTiesOrDowngradingAlarms() {
    engine.close()
    val manager = shadowOf(context.getSystemService(AlarmManager::class.java))
    ShadowAlarmManager.setCanScheduleExactAlarms(false)
    engine = AlarmEngine(context, AlarmScheduler(context), { now }, { 10_000L })
    val alarm = create("blocked")
    val silent = create("quiet", "None")
    val ties = setOf(create("a", "Notification"), create("b", "Notification"))
    fun scheduled() =
      manager.scheduledAlarms.filter {
        shadowOf(it.operation).savedIntent.action == "com.remilo.alarm.fire"
      }
    assertEquals(
      ties,
      scheduled().map { shadowOf(it.operation).savedIntent.getStringExtra("occurrenceId") }.toSet(),
    )
    assertTrue(
      scheduled().all {
        it.isAllowWhileIdle &&
          it.triggerAtMs == now + 60_000 &&
          it.windowLengthMs == ShadowAlarmManager.WINDOW_HEURISTIC
      }
    )
    assertEquals("Blocked", occurrence(alarm)["deliveryState"])
    assertEquals("NoAlert", occurrence(silent)["deliveryState"])
    val page = request { engine.query("agenda", null) } as Map<*, *>
    val rows = (page["items"] as List<*>).filterIsInstance<Map<*, *>>()
    assertEquals(ties, rows.filter { it["isNext"] == true }.map { it["id"] }.toSet())
    assertEquals(
      ties,
      rows.filter { it["approximateNotification"] == true }.map { it["id"] }.toSet(),
    )
    assertTrue(ties.all { occurrence(it)["approximateNotification"] == true })
    ShadowAlarmManager.setCanScheduleExactAlarms(true)
    val exact = create("exact", "Notification")
    assertEquals(false, occurrence(exact)["approximateNotification"])
    assertEquals(
      ShadowAlarmManager.WINDOW_EXACT,
      scheduled()
        .single {
          shadowOf(it.operation).savedIntent.getStringExtra("occurrenceId") == exact
        }
        .windowLengthMs,
    )
  }

  @Test
  fun staleSingleDeliverySessionCannotResolveACurrentMember() {
    val id = create("current")
    now += 60_000
    fire(id)
    val before = records()
    for (kind in listOf("CompleteDelivery", "Stop", "Snooze")) {
      val command =
        mapOf(
          "kind" to kind,
          "operationId" to "stale-$kind",
          "occurrenceId" to id,
          "expectedGeneration" to 1L,
          "expectedSessionId" to "older",
        )
      assertEquals("STALE_SESSION", apply(command)["errorCode"])
      assertEquals(before, records())
    }
  }

  @Test
  fun singlePostponeBindsSessionAcrossLockedRetryProjectionAndLaterAction() {
    val id = create("captured")
    val sibling = create("untouched")
    now += 60_000
    fire(id)
    fire(sibling)
    val command =
      mapOf(
        "kind" to "Postpone",
        "operationId" to "single",
        "occurrenceId" to id,
        "expectedGeneration" to 1L,
        "alarmAtMs" to now + 120_000,
        "expectedSessionId" to actions()["sessionId"],
      )
    val siblingBefore = records().single { it.occurrenceId == sibling }
    val user = shadowOf(context.getSystemService(UserManager::class.java))
    user.setUserUnlocked(false)
    assertEquals(2L, apply(command)["generation"])
    fun verifyRetry() {
      val before = records()
      assertEquals(2L, apply(command)["generation"])
      assertEquals("OPERATION_REUSED", apply(command - "expectedSessionId")["errorCode"])
      assertEquals(
        "OPERATION_REUSED",
        apply(command + ("expectedSessionId" to "another"))["errorCode"],
      )
      assertEquals(before, records())
    }
    verifyRetry()
    assertEquals(siblingBefore, records().single { it.occurrenceId == sibling })
    user.setUserUnlocked(true)
    occurrence(id)
    val later =
      command - "expectedSessionId" +
        mapOf("operationId" to "later", "expectedGeneration" to 2L, "alarmAtMs" to now + 600_000)
    assertEquals(3L, apply(later)["generation"])
    engine.close()
    now += 180_000
    engine = newEngine()
    occurrence(id)
    verifyRetry()
    assertEquals(3L, occurrence(id)["generation"])
    assertEquals(later["alarmAtMs"], occurrence(id)["nextAlertMs"])
    assertEquals(
      2,
      (occurrence(id)["history"] as List<*>).count { (it as Map<*, *>)["kind"] == "Postpone" },
    )
  }

  @Test
  fun singleSnoozeAndCompletionRejectChangedScopeAfterAcknowledgement() {
    for (kind in listOf("Snooze", "CompleteDelivery", "Stop")) {
      val id = create("new-$kind")
      now += 60_000
      fire(id)
      val command =
        mapOf(
          "kind" to kind,
          "operationId" to "attempt-$kind",
          "occurrenceId" to id,
          "expectedGeneration" to 1L,
          "expectedSessionId" to actions()["sessionId"],
        ) + if (kind == "Snooze") mapOf("expectedSnoozeMinutes" to 10) else emptyMap()
      assertEquals(2L, apply(command)["generation"])
      occurrence(id)
      assertEquals(2L, apply(command)["generation"])
      assertEquals("OPERATION_REUSED", apply(command - "expectedSessionId")["errorCode"])
      if (kind == "Snooze")
        assertEquals("OPERATION_REUSED", apply(command - "expectedSnoozeMinutes")["errorCode"])
    }
  }

  @Test
  fun nativeSinglePostponeRejectsWrongSessionButDetailsPostponeStillWorksWithoutSession() {
    val id = create("single-session-postpone")
    now += 60_000
    fire(id)
    val target = now + 120_000
    val command =
      mapOf(
        "kind" to "Postpone",
        "operationId" to "single-session",
        "occurrenceId" to id,
        "expectedGeneration" to 1L,
        "alarmAtMs" to target,
      )
    assertEquals(
      "STALE_SESSION",
      apply(command + ("expectedSessionId" to "wrong-session"))["errorCode"],
    )
    assertEquals(1L, occurrence(id)["generation"])
    val captured = command + ("expectedSessionId" to actions()["sessionId"])
    assertEquals("Applied", apply(captured)["status"])
    now = target + 1
    assertEquals("Applied", apply(captured)["status"])
    assertEquals(
      "Applied",
      apply(
        command +
          mapOf(
            "operationId" to "details-postpone",
            "expectedGeneration" to 2L,
            "alarmAtMs" to now + 60_000,
          )
      )["status"],
    )
  }

  @Test
  fun postponeAllRetainsRecurringOccurrenceIdentityAndFutureNormalSlot() {
    apply(
      mapOf(
        "kind" to "CreateSeries",
        "operationId" to "postpone-repeat",
        "title" to "Repeat",
        "alarmAtMs" to now + 60_000,
        "recurrence" to
          mapOf("frequency" to "daily", "interval" to 1, "count" to 2, "zoneMode" to "floating"),
      )
    )
    val first = records().minBy { it.targetMs }
    val future = records().maxBy { it.targetMs }
    now += 60_000
    fire(first.occurrenceId)
    val target = now + 1_800_000
    assertEquals("Applied", apply(postponeGroup("postpone-repeat-action", target))["status"])
    val postponed = records().first { it.occurrenceId == first.occurrenceId }
    assertEquals(first.nominalSlot, postponed.nominalSlot)
    assertEquals(first.segmentId, postponed.segmentId)
    assertTrue(postponed.exception)
    assertEquals(target, postponed.targetMs)
    assertEquals(future, records().first { it.occurrenceId == future.occurrenceId })
  }

  @Test
  fun postedNotificationHasBothNativeActionsAndDismissalLeavesItUnfinished() {
    val id = create("notification", "Notification")
    now += 60_000
    fire(id)
    assertNull(shadowOf(RuntimeEnvironment.getApplication()).nextStartedService)
    val manager = context.getSystemService(NotificationManager::class.java)
    val notification = manager.activeNotifications.single().notification
    assertEquals(
      listOf("Mark as done", "Postpone"),
      notification.actions.map { it.title.toString() },
    )
    assertEquals(
      listOf("Mark as done", "Postpone"),
      notification.publicVersion.actions.map { it.title.toString() },
    )
    assertNull(notification.fullScreenIntent)
    val unchanged = records().single()
    notification.actions[1].actionIntent.send()
    assertEquals(unchanged, records().single())
    assertEquals(
      Intent.ACTION_VIEW,
      shadowOf(RuntimeEnvironment.getApplication()).nextStartedActivity.action,
    )
    manager.cancel(id, 1)
    assertEquals(false, occurrence(id)["completed"])
    assertEquals("Notified", occurrence(id)["deliveryState"])
    assertEquals("Applied", complete(id)["status"])
    assertEquals(true, occurrence(id)["completed"])
    assertEquals(
      listOf("Notified", "Done"),
      (occurrence(id)["history"] as List<*>).map { (it as Map<*, *>)["kind"] },
    )
  }

  @Test
  fun legacyNotificationSnoozeIntentsRemainCompatibleBeforeFirstUnlockAndCannotAffectANewerDelivery() {
    val id = create("boot-notification", "Notification")
    engine.close()
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(false)
    engine = newEngine()
    now += 60_000
    fire(id)
    val notification =
      context
        .getSystemService(NotificationManager::class.java)
        .activeNotifications
        .single()
        .notification
    assertEquals("Reminder", notification.extras.getCharSequence("android.title").toString())
    val done = shadowOf(notification.actions[0].actionIntent).savedIntent
    val legacySnooze =
      AlarmScheduler.capturedActionIntent(context, "quicksnooze", records().single())
    receive(legacySnooze)
    assertEquals("Scheduled", records().single().state)
    assertEquals(2L, records().single().generation)
    receive(done)
    assertEquals("Scheduled", records().single().state)
    now += 600_000
    fire(id, 2)
    val current =
      context
        .getSystemService(NotificationManager::class.java)
        .activeNotifications
        .single()
        .notification
    receive(shadowOf(current.actions[0].actionIntent).savedIntent)
    assertEquals("Completed", records().single().state)
    engine.close()
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(true)
    engine = newEngine()
    assertEquals(true, occurrence(id)["completed"])
    assertEquals(
      1,
      (occurrence(id)["history"] as List<*>).count { (it as Map<*, *>)["kind"] == "Done" },
    )
  }

  @Test
  fun doneAllCompletesExactlyDisplayedMembersAndRetainsLaterArrivalsAcrossRetry() {
    val a = create("a")
    val b = create("b")
    val later = create("later")
    now += 60_000
    fire(a)
    fire(b)
    val command = group("DoneAll", "done-group")
    fire(later)
    assertEquals(2, apply(command)["count"])
    assertEquals(true, occurrence(a)["completed"])
    assertEquals(true, occurrence(b)["completed"])
    assertEquals("Alerting", occurrence(later)["deliveryState"])
    complete(later, "later-done")
    engine.close()
    engine = newEngine()
    assertEquals(2, apply(command)["count"])
    val changed =
      command + ("members" to listOf(mapOf("occurrenceId" to later, "expectedGeneration" to 1L)))
    assertEquals("OPERATION_REUSED", apply(changed)["errorCode"])
  }

  @Test
  fun staleCapturedMemberRejectsWholeDoneOrSnoozeGroupBeforeMutation() {
    val a = create("a")
    val b = create("b")
    now += 60_000
    fire(a)
    fire(b)
    val done = group("DoneAll", "done-group")
    val snooze = group("SnoozeAll", "snooze-group")
    complete(a, "complete-a")
    assertEquals("STALE_MEMBERS", apply(done)["errorCode"])
    assertEquals("STALE_MEMBERS", apply(snooze)["errorCode"])
    assertEquals("Alerting", occurrence(b)["deliveryState"])
    assertEquals(false, occurrence(b)["completed"])
    assertEquals(1L, occurrence(b)["generation"])
  }

  @Test
  fun snoozeAllUsesOneTargetAndReportsMixedRegistrationResultsWithoutCompletion() {
    val a = create("a")
    val b = create("b")
    now += 60_000
    fire(a)
    fire(b)
    val command = group("SnoozeAll", "snooze-group")
    failedIds.add(b)
    val result = apply(command)
    assertEquals("Partial", result["status"])
    assertEquals(
      setOf("Scheduled", "Blocked"),
      (result["memberResults"] as List<*>).map { (it as Map<*, *>)["status"] }.toSet(),
    )
    val target = now + 600_000
    assertTrue(records().all { it.targetMs == target && it.generation == 2L })
    assertTrue(listOf(a, b).all { occurrence(it)["completed"] == false })
    assertNull(request { engine.capabilities()["activeSessionActions"] })
    now += 30_000
    failedIds.clear()
    assertEquals(result, apply(command))
    assertTrue(records().all { it.targetMs == target })
  }

  @Test
  fun bulkSnoozeResumesEveryDurableCrashBoundaryWithoutRetimingOrDuplicateHistory() {
    for (stage in
      listOf("protected-committed", "member-registered", "member-acknowledged", "settled")) {
      val a = create("a-$stage")
      val b = create("b-$stage")
      now += 60_000
      fire(a)
      fire(b)
      val command = group("SnoozeAll", "group-$stage")
      val target = now + 600_000
      failAt = stage
      try {
        apply(command)
        fail("Fault must interrupt acknowledgement")
      } catch (_: java.util.concurrent.ExecutionException) {}
      engine.close()
      now += 5_000
      engine = newEngine()
      assertEquals("Applied", apply(command)["status"])
      for (id in listOf(a, b)) {
        val current = occurrence(id)
        assertEquals(target, current["nextAlertMs"])
        assertEquals(2L, current["generation"])
        assertEquals(
          1,
          (current["history"] as List<*>).count { (it as Map<*, *>)["kind"] == "Snooze" },
        )
      }
    }
  }

  @Test
  fun resumedBulkCannotUndoANewerDoneOrScheduleAnElapsedTarget() {
    val a = create("a")
    val b = create("b")
    now += 60_000
    fire(a)
    fire(b)
    val command = group("SnoozeAll", "group")
    failAt = "protected-committed"
    try {
      apply(command)
      fail("Fault must interrupt acknowledgement")
    } catch (_: java.util.concurrent.ExecutionException) {}
    apply(
      mapOf(
        "kind" to "Done",
        "operationId" to "manual-done",
        "occurrenceId" to a,
        "expectedRevision" to 1L,
      )
    )
    now += 600_001
    val result = apply(command)
    assertEquals("Partial", result["status"])
    assertEquals(
      setOf("Superseded", "Missed"),
      (result["memberResults"] as List<*>).map { (it as Map<*, *>)["status"] }.toSet(),
    )
    assertEquals(true, occurrence(a)["completed"])
    assertEquals(false, occurrence(b)["completed"])
    assertEquals("Missed", occurrence(b)["deliveryState"])
  }

  @Test
  fun currentGlobalDurationChangesRejectOnlyUncommittedShownActions() {
    val a = create("a")
    val b = create("b")
    now += 60_000
    fire(a)
    fire(b)
    val snapshot = actions()
    val group = group("SnoozeAll", "group", snapshot)
    val oldRecord = records().first { it.occurrenceId == a }
    val oldIntent = AlarmScheduler.capturedActionIntent(context, "quicksnooze", oldRecord)
    apply(
      mapOf(
        "kind" to "Settings",
        "operationId" to "new-duration",
        "expectedRevision" to 1L,
        "snoozeMinutes" to 15,
      )
    )
    assertEquals(15, actions()["snoozeMinutes"])
    assertEquals(15, occurrence(a)["quickSnoozeMinutes"])
    assertEquals("STALE_SNOOZE", apply(group)["errorCode"])
    val single =
      mapOf(
        "kind" to "Snooze",
        "operationId" to "single",
        "occurrenceId" to a,
        "expectedGeneration" to 1L,
        "expectedSnoozeMinutes" to 10,
      )
    assertEquals("STALE_SNOOZE", apply(single)["errorCode"])
    val freshIntent =
      AlarmScheduler.capturedActionIntent(
        context,
        "quicksnooze",
        records().first { it.occurrenceId == a },
      )
    assertNotEquals(oldIntent.data, freshIntent.data)
    val current = single + ("expectedSnoozeMinutes" to 15)
    assertEquals("Applied", apply(current)["status"])
    val target = now + 900_000
    apply(
      mapOf(
        "kind" to "Settings",
        "operationId" to "newer-duration",
        "expectedRevision" to 2L,
        "snoozeMinutes" to 20,
      )
    )
    assertEquals("Applied", apply(current)["status"])
    assertEquals(target, occurrence(a)["nextAlertMs"])
    assertEquals("OPERATION_REUSED", apply(current + ("expectedSnoozeMinutes" to 20))["errorCode"])
    receive(oldIntent)
    assertEquals(target, occurrence(a)["nextAlertMs"])
  }

  @Test
  fun directBootGroupUsesCurrentMirroredPreferenceAndSnapshotsExcludeLaterMember() {
    val a = create("a")
    val b = create("b")
    val c = create("c")
    apply(
      mapOf(
        "kind" to "Settings",
        "operationId" to "duration",
        "expectedRevision" to 1L,
        "snoozeMinutes" to 15,
      )
    )
    engine.close()
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(false)
    engine = newEngine()
    now += 60_000
    fire(a)
    fire(b)
    val captured = records().filter { it.state == "Alerting" }
    val old =
      AlarmScheduler.capturedGroupIntent(
        context,
        "snoozeall",
        actions()["sessionId"] as String,
        captured,
      )
    fire(c)
    val expanded =
      AlarmScheduler.capturedGroupIntent(
        context,
        "snoozeall",
        actions()["sessionId"] as String,
        records().filter { it.state == "Alerting" },
      )
    assertNotEquals(old.data, expanded.data)
    receive(old)
    assertTrue(
      records()
        .filter { it.occurrenceId in setOf(a, b) }
        .all { it.targetMs == now + 900_000 && it.state == "Scheduled" }
    )
    assertEquals("Alerting", records().first { it.occurrenceId == c }.state)
    receive(old)
    assertEquals(2L, records().first { it.occurrenceId == a }.generation)
  }

  @Test
  fun directBootDoneAllRetainsExactlyOneCompletionPerCapturedMemberAfterUnlock() {
    val a = create("a")
    val b = create("b")
    engine.close()
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(false)
    engine = newEngine()
    now += 60_000
    fire(a)
    fire(b)
    val command = group("DoneAll", "boot-done")
    assertEquals(2, apply(command)["count"])
    assertTrue(records().all { it.state == "Completed" })
    engine.close()
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(true)
    engine = newEngine()
    assertEquals(2, apply(command)["count"])
    for (id in listOf(a, b)) {
      assertEquals(true, occurrence(id)["completed"])
      assertEquals(
        1,
        (occurrence(id)["history"] as List<*>).count { (it as Map<*, *>)["kind"] == "Done" },
      )
    }
  }

  @Test
  fun snapshotCompletionRetainsFiniteRecurringFamilyAndLegacyStopRetry() {
    apply(
      mapOf(
        "kind" to "CreateSeries",
        "operationId" to "repeat",
        "title" to "Repeat",
        "alarmAtMs" to now + 60_000,
        "recurrence" to
          mapOf("frequency" to "daily", "interval" to 1, "count" to 2, "zoneMode" to "floating"),
      )
    )
    val first = records().minBy { it.targetMs }
    val future = records().maxBy { it.targetMs }
    now += 60_000
    fire(first.occurrenceId)
    assertEquals("Applied", complete(first.occurrenceId)["status"])
    assertEquals(future, records().first { it.occurrenceId == future.occurrenceId })
    val legacy = create("legacy")
    now += 60_000
    fire(legacy)
    val stop =
      mapOf(
        "kind" to "Stop",
        "operationId" to "legacy-stop",
        "occurrenceId" to legacy,
        "expectedGeneration" to 1L,
      )
    assertEquals("Applied", apply(stop)["status"])
    assertEquals("Applied", apply(stop)["status"])
    assertEquals(true, occurrence(legacy)["completed"])
    assertEquals("OPERATION_REUSED", apply(stop + ("kind" to "CompleteDelivery"))["errorCode"])
  }

  @Test
  fun postponedActionCanAcknowledgeExactRetryAfterItsTargetHasElapsed() {
    val id = create("postpone")
    val target = now + 120_000
    val command =
      mapOf(
        "kind" to "Postpone",
        "operationId" to "postpone-action",
        "occurrenceId" to id,
        "expectedGeneration" to 1L,
        "alarmAtMs" to target,
      )
    assertEquals("Applied", apply(command)["status"])
    occurrence(id) // Acknowledge the protected journal into credential history.
    now = target + 1
    assertEquals(2L, apply(command)["generation"])
    assertEquals(target, occurrence(id)["nextAlertMs"])
    assertEquals("OPERATION_REUSED", apply(command + ("alarmAtMs" to target + 1))["errorCode"])
    assertEquals("OPERATION_REUSED", apply(command + ("expectedGeneration" to 2L))["errorCode"])
    assertEquals(
      1,
      (occurrence(id)["history"] as List<*>).count { (it as Map<*, *>)["kind"] == "Postpone" },
    )
  }

  @Test
  fun acknowledgedSingleSnoozeReturnsItsOriginalGenerationWithoutUndoingLaterPostpone() {
    val id = create("single")
    val command =
      mapOf(
        "kind" to "Snooze",
        "operationId" to "single-snooze",
        "occurrenceId" to id,
        "expectedGeneration" to 1L,
        "expectedSnoozeMinutes" to 10,
      )
    assertEquals(2L, apply(command)["generation"])
    occurrence(id)
    val later = now + 1_200_000
    apply(
      mapOf(
        "kind" to "Postpone",
        "operationId" to "later",
        "occurrenceId" to id,
        "expectedGeneration" to 2L,
        "alarmAtMs" to later,
      )
    )
    assertEquals(2L, apply(command)["generation"])
    assertEquals(3L, occurrence(id)["generation"])
    assertEquals(later, occurrence(id)["nextAlertMs"])
    assertEquals("OPERATION_REUSED", apply(command + ("expectedGeneration" to 2L))["errorCode"])
  }

  @Test
  fun blockedSingleActionRetriesStayTruthfulBeforeAndAfterHistoryAcknowledgement() {
    for (kind in listOf("Snooze", "Postpone")) {
      val id = create("blocked-$kind")
      now += 60_000
      fire(id)
      val command =
        mutableMapOf<String, Any?>(
            "kind" to kind,
            "operationId" to "blocked-action-$kind",
            "occurrenceId" to id,
            "expectedGeneration" to 1L,
          )
          .also {
            if (kind == "Snooze") it["expectedSnoozeMinutes"] = 10
            else it["alarmAtMs"] = now + 120_000
          }
      failedIds.add(id)
      shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(false)
      assertEquals("Blocked", apply(command)["status"])
      val target = records().first { it.occurrenceId == id }.targetMs
      // A lost response before unlock retries the protected ActionRecord receipt.
      assertEquals("Blocked", apply(command)["status"])
      assertEquals(2L, apply(command)["generation"])
      shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(true)
      // prepareContentActions acknowledges that record into CE history; its retry
      // must report the same scheduling failure without retiming or another action.
      assertEquals("Blocked", apply(command)["status"])
      assertEquals(target, occurrence(id)["nextAlertMs"])
      assertEquals(1, (occurrence(id)["history"] as List<*>).size)
      request {
        val db = OperationalDatabase.open(context)
        try {
          assertNull(db.records().action(command["operationId"] as String))
        } finally {
          db.close()
        }
      }
      // A distinct later blocked generation belongs to its own command. The old
      // receipt still acknowledges generation two and cannot inherit that failure.
      val later = now + 1_800_000
      assertEquals(
        "Blocked",
        apply(
          mapOf(
            "kind" to "Postpone",
            "operationId" to "later-$kind",
            "occurrenceId" to id,
            "expectedGeneration" to 2L,
            "alarmAtMs" to later,
          )
        )["status"],
      )
      assertEquals("Applied", apply(command)["status"])
      assertEquals(2L, apply(command)["generation"])
      assertEquals(3L, occurrence(id)["generation"])
      assertEquals(later, occurrence(id)["nextAlertMs"])
    }
  }

  @Test
  fun creationOutboxRetryCannotRollBackTheCurrentProtectedGlobalDuration() {
    val id = create("creation")
    request {
      val db = ContentDatabase.open(context)
      try {
        db.records().pending(PendingSchedule("old-outbox", id, now + 60_000, 1, snoozeMinutes = 10))
      } finally {
        db.close()
      }
    }
    apply(
      mapOf(
        "kind" to "Settings",
        "operationId" to "duration",
        "expectedRevision" to 1L,
        "snoozeMinutes" to 15,
      )
    )
    assertEquals(id, create("creation"))
    assertEquals(15, records().single().snoozeMinutes)
    assertEquals(15, occurrence(id)["quickSnoozeMinutes"])
  }
}
