package com.remilo.alarm.engine

import android.app.Application
import android.app.Notification
import android.content.Context
import android.os.UserManager
import com.remilo.alarm.data.*
import com.remilo.alarm.system.AlarmRegistrar
import com.remilo.alarm.system.AlarmScheduler
import com.remilo.alarm.system.RingingService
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

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class AlarmEngineTest {
  private lateinit var context: Context
  private lateinit var engine: AlarmEngine
  private var now = 1_800_000_000_000L
  private val os = FakeRegistrar()

  @Before
  fun setup() {
    context = RuntimeEnvironment.getApplication()
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(true)
    context.deleteDatabase("remilo-content.db")
    context.createDeviceProtectedStorageContext().deleteDatabase("remilo-operational.db")
    engine = AlarmEngine(context, os, { now }, { 10_000L })
  }

  @After
  fun teardown() {
    engine.close()
  }

  private fun request(body: () -> Any?): Any? {
    val result = CompletableFuture<Any?>()
    engine.request(
      body,
      { result.complete(it) },
      { result.completeExceptionally(AssertionError(it)) },
    )
    return result.get(20, TimeUnit.SECONDS)
  }

  @Suppress("UNCHECKED_CAST")
  private fun create(
    operation: String = "create",
    delayMs: Long = 60_000,
    title: String = "Private title",
  ): Map<String, Any?> =
    request {
      engine.apply(
        mapOf(
          "kind" to "Create",
          "operationId" to operation,
          "title" to title,
          "alarmAtMs" to now + delayMs,
        )
      )
    }
      as Map<String, Any?>

  @Suppress("UNCHECKED_CAST")
  private fun id(result: Map<String, Any?>) =
    (result["occurrence"] as Map<String, Any?>)["id"] as String

  @Suppress("UNCHECKED_CAST")
  private fun action(id: String, kind: String, generation: Long, operation: String) =
    request {
      engine.apply(
        mapOf(
          "kind" to kind,
          "operationId" to operation,
          "occurrenceId" to id,
          "expectedGeneration" to generation,
        )
      )
    }
      as Map<String, Any?>

  private fun fire(id: String, generation: Long = 1) {
    val done = CompletableFuture<Unit>()
    engine.receive(AlarmScheduler.intent(context, "fire", id, generation)) { done.complete(Unit) }
    done.get(20, TimeUnit.SECONDS)
  }

  private fun deliveryNotification(): Pair<android.content.Intent, Notification> {
    val intent = shadowOf(RuntimeEnvironment.getApplication()).nextStartedService
    assertNotNull("Native delivery must dispatch its foreground service", intent)
    val notification =
      intent!!.getParcelableExtra(RingingService.INITIAL_NOTIFICATION, Notification::class.java)
    assertNotNull("The first foreground notification must contain controls", notification)
    return intent to notification!!
  }

  @Test
  fun noAlertDraftPersistsAcrossEngineRestartWithoutRegistration() {
    val target = now + 86_400_000L
    @Suppress("UNCHECKED_CAST")
    val saved =
      request {
        engine.apply(
          mapOf(
            "kind" to "Create",
            "operationId" to "offline-no-alert-smoke",
            "title" to "Synthetic offline reminder",
            "eventStartMs" to target,
            "zoneId" to "UTC",
            "mode" to "None",
          )
        )
      }
        as Map<String, Any?>
    val reminder = id(saved)
    engine.close()
    engine = AlarmEngine(context, os, { now }, { 10_000L })
    val stored = readOccurrence(reminder)
    assertEquals("Synthetic offline reminder", stored["title"])
    assertEquals(target, stored["eventStartMs"])
    assertEquals("UTC", stored["zoneId"])
    assertEquals("None", stored["mode"])
    assertTrue(os.registered.isEmpty())
  }

  @Test
  fun privateChangesDoNotTouchDeliveryEvenForSentBlockedSilentAllDayOrRingingReminders() {
    val fold = java.time.Instant.parse("2027-11-07T09:30:00Z").toEpochMilli()
    fun check(id: String) {
      val prior = readOccurrence(id)
      val before = protectedRows().first { it.occurrenceId == id }
      val active = os.active.toMap()
      val calls = os.registered.size
      val facts = mapOf("startMs" to fold, "endMs" to fold + 1800000, "deadlineMs" to now - 60000)
      val fields =
        arrayOf(
          "kind" to "Edit",
          "occurrenceId" to id,
          "expectedRevision" to prior["revision"],
          "scheduleIntent" to "preserve",
          "details" to facts,
          "notes" to "private",
        )
      val saved = reviewCommand(*fields)["occurrence"] as Map<*, *>
      assertEquals(facts, saved["details"])
      assertEquals(before, protectedRows().first { it.occurrenceId == id })
      assertEquals(calls, os.registered.size)
      assertEquals(active, os.active)
      for (key in
        listOf(
          "nextAlertMs",
          "alarmAtMs",
          "eventStartMs",
          "eventEndMs",
          "overdueAtMs",
          "overdue",
          "deliveryState",
          "generation",
          "mode",
        )) assertEquals(key, prior[key], saved[key])
      assertEquals("STALE_REVISION", reviewCommand(*fields)["errorCode"])
      assertEquals(facts, readOccurrence(id)["details"])
    }
    fun make(mode: String, allDay: Boolean = false, at: Long = fold): String {
      val row =
        reviewCommand(
          "kind" to "Create",
          "mode" to mode,
          "title" to "Private",
          "zoneId" to "America/Los_Angeles",
          "allDay" to allDay,
          "alarmAtMs" to at,
          "details" to emptyMap<String, Long>(),
        )["occurrence"]
          as Map<*, *>
      return row["id"] as String
    }
    check(make("Alarm"))
    check(make("Alarm", true))
    check(make("None"))
    check(make("None", true))
    os.fail = true
    val blocked = make("Notification")
    assertEquals("Blocked", readOccurrence(blocked)["deliveryState"])
    check(blocked)
    os.fail = false
    val sent = make("Notification", at = now + 60000)
    now += 60000
    fire(sent)
    assertEquals("Notified", readOccurrence(sent)["deliveryState"])
    check(sent)
    val ringing = make("Alarm", at = now + 60000)
    now += 60000
    fire(ringing)
    assertEquals("Alerting", readOccurrence(ringing)["deliveryState"])
    check(ringing)
  }

  @Test
  fun occurrenceOnlyAppointmentPreservesOriginalSlotAndOtherRegistrationsAcrossRecovery() {
    seriesCommand()
    val before = protectedRows().sortedBy { it.targetMs }
    val row = before.first()
    val facts = mapOf("startMs" to row.targetMs + 1800000, "endMs" to row.targetMs + 5400000)
    reviewCommand(
      "kind" to "Edit",
      "expectedRevision" to 1,
      "occurrenceId" to row.occurrenceId,
      "scheduleIntent" to "preserve",
      "details" to facts,
    )
    for (original in before) {
      val saved = protectedRows().first { it.occurrenceId == original.occurrenceId }
      assertEquals(original.copy(exception = saved.exception), saved)
      assertEquals(1, os.registered.count { it.occurrenceId == original.occurrenceId })
    }
    recoverNow()
    val restored = readOccurrence(row.occurrenceId)
    assertEquals(row.nominalSlot, restored["nominalSlot"])
    assertEquals(row.targetMs, restored["nextAlertMs"])
    val info = restored["details"] as Map<*, *>
    assertEquals(facts["startMs"], info["startMs"])
    assertTrue(info.containsKey("legacy"))
    assertNull(readOccurrence(before.last().occurrenceId)["details"])
  }

  @Test
  fun appointmentEditReloadAndCopyPreservePostponement() {
    val at = java.time.Instant.parse("2027-03-19T13:30:00Z").toEpochMilli()
    fun send(vararg fields: Pair<String, Any?>) =
      request { engine.apply(mapOf(*fields)) } as Map<*, *>
    val first =
      send(
        "kind" to "Create",
        "operationId" to "dentist",
        "title" to "Dentist",
        "alarmAtMs" to at,
        "zoneId" to "UTC",
        "details" to mapOf("startMs" to at + 1800000, "endMs" to at + 5400000),
      )
    val id = (first["occurrence"] as Map<*, *>)["id"] as String
    val later = at + 6300000
    send(
      "kind" to "Postpone",
      "operationId" to "later",
      "occurrenceId" to id,
      "expectedGeneration" to 1,
      "alarmAtMs" to later,
    )
    val before = protectedRows().single()
    val details =
      mapOf("startMs" to at + 9000000, "endMs" to at + 12600000, "deadlineMs" to at + 3600000)
    repeat(2) {
      send(
        "kind" to "Edit",
        "operationId" to "facts",
        "expectedRevision" to 1,
        "occurrenceId" to id,
        "scheduleIntent" to "preserve",
        "details" to details,
        "notes" to "X-ray",
        "dueAtMs" to at + 9000000,
      )
    }
    assertEquals(before, protectedRows().single())
    engine.close()
    engine = AlarmEngine(context, os, { now }, { 10000L })
    val item = request { engine.occurrence(id) } as Map<*, *>
    assertEquals(at, item["alarmAtMs"])
    assertEquals(later, item["nextAlertMs"])
    assertEquals(later, item["overdueAtMs"])
    assertEquals(details, item["details"])
    assertEquals(2L, item["revision"])
    val json = request { engine.exportBackup() } as String
    request { engine.previewImport(json) }
    request { engine.importBackup(json, listOf(id), "copies") }
    val records =
      org.json.JSONObject(request { engine.exportBackup() } as String).getJSONArray("reminders")
    assertEquals(2, records.length())
    repeat(2) {
      assertEquals(
        at + 9000000,
        records.getJSONObject(it).getJSONObject("details").getLong("startMs"),
      )
    }
    send(
      "kind" to "Edit",
      "operationId" to "move",
      "expectedRevision" to 2,
      "occurrenceId" to id,
      "scheduleIntent" to "set",
      "alarmAtMs" to at + 900000,
    )
    val moved = request { engine.occurrence(id) } as Map<*, *>
    assertEquals(at + 900000, moved["nextAlertMs"])
    assertEquals(details, moved["details"])
    assertEquals(at + 900000, moved["overdueAtMs"])
    assertEquals(at + 900000, moved["alarmAtMs"])
    assertNull(moved["alertAdjustment"])
    assertEquals(before.generation + 1, moved["generation"])
  }

  @Test
  fun factualFollowingEditKeepsSegmentRegistrationsAndEarlierOccurrences() {
    val segment = seriesCommand()["segmentId"] as String
    val before = protectedRows().sortedBy { it.targetMs }
    val selected = before.last()
    val result =
      request {
        engine.apply(
          mapOf(
            "kind" to "EditFollowing",
            "operationId" to "facts",
            "expectedRevision" to 1,
            "segmentId" to segment,
            "nominalSlot" to selected.nominalSlot,
            "scheduleIntent" to "preserve",
            "notes" to "later only",
            "details" to mapOf("deadlineMs" to selected.targetMs + 1000),
            "recurrence" to
              mapOf("frequency" to "daily", "interval" to 1, "count" to 5, "zoneMode" to "pinned"),
          )
        )
      }
        as Map<*, *>
    assertEquals(segment, result["segmentId"])
    assertEquals(before, protectedRows().sortedBy { it.targetMs })
    recoverNow()
    assertEquals(
      "Secret notes",
      (request { engine.occurrence(before.first().occurrenceId) } as Map<*, *>)["notes"],
    )
    assertEquals(
      "later only",
      (request { engine.occurrence(selected.occurrenceId) } as Map<*, *>)["notes"],
    )
    assertEquals(1, BackupCodec.decode(request { engine.exportBackup() } as String).series.size)
  }

  @Test
  fun factualEditsRespectOneFollowingAndWholeAcrossIdenticalFamilies() {
    val scopes = listOf("Edit", "EditFollowing", "EditSeries")
    val segments = scopes.associateWith { seriesCommand(it)["segmentId"] as String }
    val before =
      protectedRows()
        .groupBy { it.segmentId }
        .mapValues { (_, rows) ->
          rows.sortedBy { it.targetMs }
        }
    assertEquals(3, before.size)
    assertEquals(1, before.values.map { rows -> rows.map { it.nominalSlot } }.distinct().size)
    val expected = mutableMapOf<String, String>()
    segments.forEach { (scope, segment) ->
      val dates = before.getValue(segment)
      assertEquals(2, dates.size)
      val selected = dates.last()
      val result =
        if (scope == "Edit") {
          reviewCommand(
            "kind" to scope,
            "occurrenceId" to selected.occurrenceId,
            "expectedRevision" to 1,
            "scheduleIntent" to "preserve",
            "notes" to scope,
          )
        } else {
          reviewCommand(
            "kind" to scope,
            "segmentId" to segment,
            "nominalSlot" to if (scope == "EditFollowing") selected.nominalSlot else null,
            "expectedRevision" to 1,
            "scheduleIntent" to "preserve",
            "notes" to scope,
            "recurrence" to
              mapOf("frequency" to "daily", "interval" to 1, "count" to 6, "zoneMode" to "pinned"),
          )
        }
      assertNotEquals("Rejected", result["status"])
      expected[selected.occurrenceId] = scope
      if (scope == "EditSeries") expected[dates.first().occurrenceId] = scope
      before.values.flatten().forEach { row ->
        assertEquals(
          expected[row.occurrenceId] ?: "Secret notes",
          readOccurrence(row.occurrenceId)["notes"],
        )
      }
    }
    engine.close()
    engine = AlarmEngine(context, os, { now }, { 10000L })
    recoverNow()
    val after = protectedRows().associateBy { it.occurrenceId }
    val original = before.values.flatten()
    // Editing a single date makes it an exception outside ordinary two-slot coverage.
    val single = segments.getValue("Edit")
    val extra = (after.keys - original.map { it.occurrenceId }.toSet()).single()
    val third = after.getValue(extra)
    assertEquals(single, third.segmentId)
    assertFalse(third.exception)
    assertEquals(before.getValue(single).last().targetMs + 86400000L, third.targetMs)
    assertEquals("Secret notes", readOccurrence(extra)["notes"])
    assertEquals(original.map { it.occurrenceId }.toSet() + extra, after.keys)
    original.forEach { row ->
      val saved = after.getValue(row.occurrenceId)
      assertEquals(row.copy(exception = expected[row.occurrenceId] == "Edit"), saved)
      assertEquals(
        expected[row.occurrenceId] ?: "Secret notes",
        readOccurrence(row.occurrenceId)["notes"],
      )
    }
    val backup = BackupCodec.decode(request { engine.exportBackup() } as String)
    assertEquals(segments.values.toSet(), backup.series.map { it.id }.toSet())
  }

  @Test
  fun fiftyDeletesReplayOnlyTheUncertainChildWithoutTakingTheNextPage() {
    val records =
      (1..51).map {
        ReminderRecord(
          "row-$it",
          "Same",
          now,
          now + 1000,
          now,
          now,
          completed = true,
          mode = "None",
          definedAlarmAtMs = now,
          zoneId = "UTC",
        )
      }
    val json = BackupCodec.encode(records, emptyMap(), emptyList(), now)
    request { engine.importBackup(json, emptyList(), "seed") }
    val control = readOccurrence("row-51")
    fun child(index: Int, revision: Int = 1) =
      reviewCommand(
        "kind" to "Delete",
        "occurrenceId" to "row-$index",
        "expectedRevision" to revision,
        "operationId" to "child-$index",
      )
    for (index in 1..17) assertEquals("Applied", child(index)["status"])
    engine.close()
    engine = AlarmEngine(context, os, { now }, { 10000L })
    recoverNow()
    assertEquals(17, protectedRows().count { readOccurrence(it.occurrenceId)["deleted"] == true })
    assertEquals("Rejected", child(17, 2)["status"])
    for (index in 17..50) assertEquals("Applied", child(index)["status"])
    recoverNow()
    request {
      val db = ContentDatabase.open(context)
      try {
        val dao = db.records()
        assertEquals(50, dao.all().count { it.deleted && it.completed && it.revision == 2L })
        assertEquals(
          50,
          dao.all().sumOf { row -> dao.history(row.id).count { it.kind == "Delete" } },
        )
        assertTrue(dao.pending().isEmpty())
      } finally {
        db.close()
      }
    }
    assertEquals(control, readOccurrence("row-51"))
    assertTrue(os.active.isEmpty())
  }

  @Test
  fun sameClockSiblingsRejectStaleUndoAfterReopenAndNewCompletion() {
    val list = createList("Scope")
    val chosen = id(create())
    val sibling =
      (reviewCommand(
        "kind" to "Create",
        "title" to "Private title",
        "alarmAtMs" to now + 60000,
        "listId" to list,
      )["occurrence"]
        as Map<*, *>)["id"]
        as String
    val control = readOccurrence(sibling)
    fun change(kind: String, revision: Int, op: String) =
      reviewCommand(
        "kind" to kind,
        "occurrenceId" to chosen,
        "expectedRevision" to revision,
        "operationId" to op,
      )
    change("Done", 1, "first")
    change("Reopen", 2, "reopened")
    change("Done", 3, "again")
    assertEquals("Rejected", change("Reopen", 2, "stale")["status"])
    change("Reopen", 2, "reopened")
    recoverNow()
    assertEquals(4L, readOccurrence(chosen)["revision"])
    assertEquals(true, readOccurrence(chosen)["completed"])
    assertEquals(control, readOccurrence(sibling))
    assertEquals(setOf(sibling), os.active.keys)
  }

  @Test
  fun lostChildReplyBindsRevisionAndTargetEvenAfterReopeningTwice() {
    val chosen = id(create("chosen"))
    val sibling = id(create("sibling"))
    val control = readOccurrence(sibling)
    val command =
      mapOf(
        "kind" to "Done",
        "operationId" to "child17",
        "occurrenceId" to chosen,
        "expectedRevision" to 1,
      )
    fun send(input: Map<String, Any?>) = request { engine.apply(input) } as Map<*, *>
    send(command)
    repeat(2) {
      engine.close()
      engine = AlarmEngine(context, os, { now }, { 10000L })
      recoverNow()
      assertEquals("Applied", send(command)["status"])
      assertEquals("Rejected", send(command + ("occurrenceId" to sibling))["status"])
      assertEquals("Rejected", send(command + ("expectedRevision" to 2))["status"])
      assertEquals(2L, readOccurrence(chosen)["revision"])
      assertEquals(
        1,
        (readOccurrence(chosen)["history"] as List<*>).count {
          (it as Map<*, *>)["kind"] == "Done"
        },
      )
      assertEquals(control, readOccurrence(sibling))
    }
  }

  @Test
  fun changedDraftCannotBorrowAnAcknowledgement() {
    val id = id(create())
    val input =
      mapOf(
        "kind" to "Edit",
        "operationId" to "edit",
        "occurrenceId" to id,
        "scheduleIntent" to "preserve",
        "expectedRevision" to 1,
        "notes" to "private",
        "details" to mapOf("startMs" to now),
      )
    fun send(command: Map<String, Any?>) = request { engine.apply(command) } as Map<*, *>
    assertEquals("Scheduled", send(input)["status"])
    val before = protectedRows()
    assertEquals("Scheduled", send(input.entries.reversed().associate { it.toPair() })["status"])
    assertEquals("Rejected", send(input + ("details" to mapOf("startMs" to now + 1)))["status"])
    assertEquals("Rejected", send(input + ("notes" to "another"))["status"])
    assertEquals("Rejected", create(delayMs = 120000)["status"])
    assertEquals("private", readOccurrence(id)["notes"])
    assertEquals(before, protectedRows())
  }

  @Test
  fun cleanupPreferencesValidateIndependentlyAndRejectReusedOperations() {
    fun send(cmd: Map<String, Any?>) = request { engine.apply(cmd) } as Map<*, *>
    val defaults = request { engine.settings() } as Map<*, *>
    assertEquals(30, defaults["trashDays"])
    assertEquals(0, defaults["completedDays"])
    assertEquals(0, defaults["routineHistoryDays"])
    val base = mapOf("kind" to "Settings", "expectedRevision" to 1, "operationId" to "policy")
    for ((field, value) in
      listOf(
        "trashDays" to 365,
        "completedDays" to 7,
        "routineHistoryDays" to 30.5,
        "trashDays" to null,
      )) {
      val failure = send(base + (field to value))
      assertEquals("Rejected", failure["status"])
      assertEquals(field, failure["errorField"])
      assertNotNull(failure["errorMessageKey"])
    }
    val patch = base + mapOf("completedDays" to 90, "routineHistoryDays" to 365)
    assertEquals("Applied", send(patch)["status"])
    assertEquals("Rejected", send(patch + ("routineHistoryDays" to 180))["status"])
    assertEquals(
      "Applied",
      send(base + mapOf("operationId" to "off", "expectedRevision" to 2, "trashDays" to 0))[
        "status"],
    )
    assertEquals("Applied", send(patch)["status"])
    val saved = request { engine.settings() } as Map<*, *>
    assertEquals(0, saved["trashDays"])
    assertEquals(90, saved["completedDays"])
    assertEquals(365, saved["routineHistoryDays"])
  }

  @Test
  fun completedCleanupUsesLastCompletionAndRestartsTheRecoveryWindowAfterRestore() {
    val day = 86_400_000L
    val done = id(create())
    val active = id(create("active"))
    fun change(kind: String, revision: Int) =
      request {
        engine.apply(
          mapOf(
            "operationId" to "change-$revision",
            "kind" to kind,
            "occurrenceId" to done,
            "expectedRevision" to revision,
          )
        )
      }
        as Map<*, *>
    fun read() = request { engine.occurrence(done) } as Map<*, *>?
    fun clean() = request { engine.cleanupBatch() }
    change("Done", 1)
    now += 100 * day
    clean()
    assertEquals(false, read()!!["deleted"])
    change("Reopen", 2)
    change("Done", 3)
    request {
      engine.apply(
        mapOf(
          "kind" to "Settings",
          "expectedRevision" to 1,
          "operationId" to "enable",
          "completedDays" to 30,
          "trashDays" to 7,
        )
      )
    }
    now += 30 * day - 1
    clean()
    assertEquals(false, read()!!["deleted"])
    now++
    clean()
    assertEquals(true, read()!!["deleted"])
    now += 6 * day
    change("UndoDelete", 5)
    clean()
    assertEquals(false, read()!!["deleted"])
    assertEquals(true, read()!!["completed"])
    now += 30 * day
    clean()
    assertEquals(true, read()!!["deleted"])
    now += 7 * day - 1
    clean()
    assertNotNull(read())
    now++
    clean()
    clean()
    assertNull(read())
    assertEquals(false, (request { engine.occurrence(active) } as Map<*, *>)["deleted"])
  }

  @Test
  fun defaultTrashCleanupWaitsForUnlockAndHonorsNever() {
    val id = id(create())
    request {
      engine.apply(
        mapOf(
          "kind" to "Delete",
          "operationId" to "remove",
          "occurrenceId" to id,
          "expectedRevision" to 1,
        )
      )
    }
    now += 30 * 86_400_000L - 1
    request { engine.cleanupBatch() }
    assertNotNull(request { engine.occurrence(id) })
    now++
    val user = shadowOf(context.getSystemService(UserManager::class.java))
    user.setUserUnlocked(false)
    assertEquals(false, request { engine.cleanupBatch() })
    user.setUserUnlocked(true)
    request {
      engine.apply(
        mapOf(
          "kind" to "Settings",
          "expectedRevision" to 1,
          "operationId" to "off",
          "trashDays" to 0,
        )
      )
    }
    request { engine.cleanupBatch() }
    assertNotNull(request { engine.occurrence(id) })
    request {
      engine.apply(
        mapOf(
          "kind" to "Settings",
          "expectedRevision" to 2,
          "operationId" to "on",
          "trashDays" to 30,
        )
      )
    }
    request { engine.cleanupBatch() }
    assertNull(request { engine.occurrence(id) })
  }

  @Test
  fun listAndSettingsReceiptsRejectReplacementIntent() {
    val list = mapOf("kind" to "CreateList", "name" to "A", "operationId" to "list")
    fun send(command: Map<String, Any?>) = request { engine.apply(command) } as Map<*, *>
    assertEquals("Applied", send(list)["status"])
    assertEquals("Rejected", send(list + ("name" to "B"))["status"])
    val first =
      mapOf(
        "kind" to "Settings",
        "expectedRevision" to 1,
        "snoozeMinutes" to 8,
        "operationId" to "prefs",
      )
    assertEquals("Applied", send(first)["status"])
    assertEquals("Rejected", send(first + ("snoozeMinutes" to 9))["status"])
    assertEquals(
      "Applied",
      send(first + mapOf("operationId" to "newer", "expectedRevision" to 2, "snoozeMinutes" to 12))[
        "status"],
    )
    assertEquals("Applied", send(first)["status"])
    assertEquals(12, (request { engine.settings() } as Map<*, *>)["snoozeMinutes"])
    assertEquals("Rejected", send(list + ("operationId" to "prefs"))["status"])
  }

  @Test
  fun seriesReceiptsAreBoundToRuleAndRevision() {
    val segment = seriesCommand()["segmentId"] as String
    val before = protectedRows()
    assertEquals("Rejected", seriesCommand(count = 8)["status"])
    assertEquals(before, protectedRows())
    seriesMutation(segment, "PauseSeries")
    assertEquals(
      "Rejected",
      reviewCommand(
        "kind" to "PauseSeries",
        "operationId" to "PauseSeries:1",
        "segmentId" to segment,
        "expectedRevision" to 2,
      )["status"],
    )
  }

  @Test
  fun retryingCreationNeverDuplicatesTheReminder() {
    val first = create()
    val retry = create()
    assertEquals(id(first), id(retry))
    val page = request { engine.query("all", null) } as Map<*, *>
    assertEquals(1, (page["items"] as List<*>).size)
    assertEquals("Scheduled", first["status"])
  }

  @Test
  fun invalidCommandsIdentifyTheirFieldWithoutPersistingOrScheduling() {
    val cases =
      listOf(
        "operationId" to " ",
        "title" to " ",
        "alarmAtMs" to Double.NaN,
        "alarmAtMs" to now,
        "alarmAtMs" to now + 60_000.5,
        "eventEndMs" to now,
        "dueAtMs" to "not a date",
      )
    cases.forEachIndexed { index, (field, value) ->
      val command =
        mapOf(
          "kind" to "Create",
          "operationId" to "invalid-$index",
          "title" to "Private title",
          "alarmAtMs" to now + 60_000,
        ) + (field to value)
      val result = request { engine.apply(command) } as Map<*, *>
      assertEquals("Rejected", result["status"])
      assertEquals("INVALID_INPUT", result["errorCode"])
      assertEquals(field, result["errorField"])
      assertFalse(result["errorMessage"].toString().contains("Private title"))
    }
    assertTrue(os.registered.isEmpty())
    val page = request { engine.query("all", null) } as Map<*, *>
    assertTrue((page["items"] as List<*>).isEmpty())
    request {
      val db = ContentDatabase.open(context)
      try {
        assertTrue(db.records().pending().isEmpty())
      } finally {
        db.close()
      }
    }
  }

  @Test
  fun malformedDeliveryGenerationsCannotSnoozeOrChangeTheCurrentAlarm() {
    val id = id(create())
    listOf(Double.NaN, Double.POSITIVE_INFINITY, 0.0, 1.5).forEachIndexed { index, generation ->
      val result =
        request {
          engine.apply(
            mapOf(
              "kind" to "Snooze",
              "operationId" to "invalid-$index",
              "occurrenceId" to id,
              "expectedGeneration" to generation,
            )
          )
        }
          as Map<*, *>
      assertEquals("Rejected", result["status"])
      assertEquals("expectedGeneration", result["errorField"])
    }
    val after = request { engine.occurrence(id) } as Map<*, *>
    assertEquals(1L, after["generation"])
    assertEquals(now + 60_000, after["nextAlertMs"])
    assertEquals(1, os.registered.size)
  }

  @Test
  fun snoozeFencesOldActionsAndDoesNotChangeDueTime() {
    val id = id(create())
    now += 60_000
    fire(id)
    val before = request { engine.occurrence(id) } as Map<*, *>
    assertEquals("Alerting", before["deliveryState"])
    assertEquals("Applied", action(id, "Snooze", 1, "snooze")["status"])
    assertEquals("STALE_GENERATION", action(id, "Stop", 1, "old-stop")["errorCode"])
    fire(id, 1)
    val after = request { engine.occurrence(id) } as Map<*, *>
    assertEquals("Scheduled", after["deliveryState"])
    assertEquals(before["dueAtMs"], after["dueAtMs"])
    assertEquals(now + 600_000, after["nextAlertMs"])
    assertEquals(false, after["completed"])
  }

  @Test
  fun firstAndSnoozedDeliveriesIncludeUsableControlsFromTheirFirstPost() {
    val id = id(create())
    now += 60_000
    fire(id)
    val (firstIntent, first) = deliveryNotification()
    assertEquals(listOf("Mark as done", "Postpone"), first.actions.map { it.title.toString() })
    assertTrue(first.actions.all { it.actionIntent.isImmutable })
    val capturedSession = (request { engine.capabilities() } as Map<*, *>)["activeSessionActions"]
    first.actions[1].actionIntent.send()
    assertEquals("Alerting", (request { engine.occurrence(id) } as Map<*, *>)["deliveryState"])
    assertEquals(1L, (request { engine.occurrence(id) } as Map<*, *>)["generation"])
    assertEquals(
      capturedSession,
      (request { engine.capabilities() } as Map<*, *>)["activeSessionActions"],
    )
    val oldStop = shadowOf(first.actions[0].actionIntent).savedIntent
    assertEquals(1L, oldStop.getLongExtra("generation", -1))
    action(id, "Snooze", 1, "snooze")
    engine.audioEnded(firstIntent.getStringExtra("sessionId")!!, "Stopped")
    request { Unit }
    now += 600_000
    fire(id, 2)
    val (_, second) = deliveryNotification()
    assertEquals(listOf("Mark as done", "Postpone"), second.actions.map { it.title.toString() })
    val newStop = shadowOf(second.actions[0].actionIntent).savedIntent
    assertEquals(2L, newStop.getLongExtra("generation", -1))
    assertNotEquals(first.actions[0].actionIntent, second.actions[0].actionIntent)
    val done = CompletableFuture<Unit>()
    engine.receive(oldStop) { done.complete(Unit) }
    done.get(20, TimeUnit.SECONDS)
    assertEquals("Alerting", (request { engine.occurrence(id) } as Map<*, *>)["deliveryState"])
    val stopped = CompletableFuture<Unit>()
    engine.receive(newStop) { stopped.complete(Unit) }
    stopped.get(20, TimeUnit.SECONDS)
    val after = request { engine.occurrence(id) } as Map<*, *>
    assertEquals("Completed", after["deliveryState"])
    assertEquals(true, after["completed"])
  }

  @Test
  fun stopCompletesOnlyTheRingingOccurrence() {
    val id = id(create())
    assertEquals("NOT_RINGING", action(id, "Stop", 1, "too-early")["errorCode"])
    now += 60_000
    fire(id)
    action(id, "Stop", 1, "stop")
    val after = request { engine.occurrence(id) } as Map<*, *>
    assertEquals("Completed", after["deliveryState"])
    assertEquals(true, after["completed"])
  }

  @Test
  fun registrationFailureLeavesARecoverableSave() {
    os.fail = true
    val first = create()
    assertEquals("Blocked", first["status"])
    os.fail = false
    val done = CompletableFuture<Unit>()
    engine.recover { done.complete(Unit) }
    done.get(20, TimeUnit.SECONDS)
    val after = request { engine.occurrence(id(first)) } as Map<*, *>
    assertEquals("Scheduled", after["deliveryState"])
  }

  @Test
  fun recoveryNeverReplaysAnElapsedAlarm() {
    val id = id(create())
    os.registered.clear()
    now += 60_001
    val done = CompletableFuture<Unit>()
    engine.recover { done.complete(Unit) }
    done.get(20, TimeUnit.SECONDS)
    assertTrue(os.registered.isEmpty())
    assertEquals("Missed", (request { engine.occurrence(id) } as Map<*, *>)["deliveryState"])
  }

  @Test
  fun oldProjectionAndHistoryCannotUndoANativeSnooze() {
    val id = id(create())
    action(id, "Snooze", 1, "snooze")
    request {
      val db = ContentDatabase.open(context)
      try {
        db.records().pending(PendingSchedule("interrupted-old-save", id, now + 60_000, 1))
      } finally {
        db.close()
      }
    }
    val done = CompletableFuture<Unit>()
    engine.recover { done.complete(Unit) }
    done.get(20, TimeUnit.SECONDS)
    val after = request { engine.occurrence(id) } as Map<*, *>
    assertEquals(2L, after["generation"])
    assertEquals(now + 600_000, after["nextAlertMs"])
    request {
      val db = ContentDatabase.open(context)
      try {
        assertTrue(db.records().pending().isEmpty())
        assertEquals("Snooze", db.records().history(id).single().kind)
      } finally {
        db.close()
      }
    }
  }

  @Test
  fun committedCreationRecoversBeforeItsOperationalProjectionExists() {
    val savedId = "committed-reminder"
    request {
      val db = ContentDatabase.open(context)
      try {
        db.runInTransaction {
          db
            .records()
            .insert(
              ReminderRecord(
                savedId,
                "Private title",
                now + 60_000,
                now + 1_860_000,
                now + 60_000,
                now,
              )
            )
          db.records().pending(PendingSchedule("interrupted-create", savedId, now + 60_000, 1))
          db.records().receipt(CreationReceipt("interrupted-create", savedId))
        }
      } finally {
        db.close()
      }
    }
    assertTrue(os.registered.isEmpty())
    engine.close()
    engine = AlarmEngine(context, os, { now }, { 1L })
    val recovered = CompletableFuture<Unit>()
    engine.recover { recovered.complete(Unit) }
    recovered.get(20, TimeUnit.SECONDS)
    assertEquals(savedId, id(create("interrupted-create")))
    assertEquals(setOf(savedId), os.active.keys)
    assertEquals(
      "Scheduled",
      (request { engine.occurrence(savedId) } as Map<*, *>)["deliveryState"],
    )
    request {
      val db = ContentDatabase.open(context)
      try {
        assertEquals(1, db.records().all().size)
        assertTrue(db.records().pending().isEmpty())
      } finally {
        db.close()
      }
    }
  }

  @Test
  fun committedStopFencesAnObsoleteCallbackAcrossRecovery() {
    val id = id(create())
    now += 60_000
    fire(id)
    deliveryNotification()
    request {
      val operational = OperationalDatabase.open(context)
      val content = ContentDatabase.open(context)
      try {
        // Persisted boundary: the native transaction committed, but cancellation
        // and history copying did not run before process loss.
        operational.runInTransaction {
          operational.records().put(AlertRecord(id, now, 2, "Stopped"))
          operational.records().action(ActionRecord("interrupted-stop", id, "Stop", now, 2))
        }
        content.records().pending(PendingSchedule("obsolete-create", id, now, 1))
      } finally {
        operational.close()
        content.close()
      }
    }
    assertEquals(1L, os.active[id]!!.generation)
    engine.close()
    engine = AlarmEngine(context, os, { now }, { 1L })
    val recovered = CompletableFuture<Unit>()
    engine.recover { recovered.complete(Unit) }
    recovered.get(20, TimeUnit.SECONDS)
    fire(id, 1)
    assertNull(shadowOf(RuntimeEnvironment.getApplication()).nextStartedService)
    val after = request { engine.occurrence(id) } as Map<*, *>
    assertEquals("Stopped", after["deliveryState"])
    assertEquals(2L, after["generation"])
    assertEquals(false, after["completed"])
    assertEquals(1, os.registered.size)
    request {
      val db = ContentDatabase.open(context)
      try {
        assertTrue(db.records().pending().isEmpty())
        assertEquals("Stop", db.records().history(id).single().kind)
      } finally {
        db.close()
      }
    }
  }

  @Test
  fun historyCopyCommittedBeforeAcknowledgementIsIdempotent() {
    val id = id(create())
    action(id, "Snooze", 1, "copied-snooze")
    request {
      val db = ContentDatabase.open(context)
      try {
        db.records().history(HistoryRecord("copied-snooze", id, "Snooze", now, 2))
      } finally {
        db.close()
      }
    }
    engine.close()
    engine = AlarmEngine(context, os, { now }, { 1L })
    val recovered = CompletableFuture<Unit>()
    engine.recover { recovered.complete(Unit) }
    recovered.get(20, TimeUnit.SECONDS)
    val after = request { engine.occurrence(id) } as Map<*, *>
    assertEquals(2L, after["generation"])
    assertEquals(now + 600_000, after["nextAlertMs"])
    request {
      val content = ContentDatabase.open(context)
      val operational = OperationalDatabase.open(context)
      try {
        assertEquals(1, content.records().history(id).size)
        assertTrue(operational.records().actions().isEmpty())
      } finally {
        content.close()
        operational.close()
      }
    }
  }

  @Test
  fun coldProcessInterruptsAnActiveSessionSilently() {
    val id = id(create())
    now += 60_000
    fire(id)
    engine.close()
    os.registered.clear()
    engine = AlarmEngine(context, os, { now }, { 1L })
    val after = request { engine.occurrence(id) } as Map<*, *>
    assertEquals("Interrupted", after["deliveryState"])
    assertTrue(os.registered.isEmpty())
  }

  @Test
  fun interruptedEarlierDeliveryDoesNotRemoveTheIndependentLaterAlarm() {
    val first = id(create("first"))
    val second = id(create("second", 120_000))
    assertEquals(setOf(first, second), os.registered.map { it.occurrenceId }.toSet())
    now += 60_000
    fire(first)
    engine.close()
    engine = AlarmEngine(context, os, { now }, { 1L })
    assertEquals(
      "Interrupted",
      (request { engine.occurrence(first) } as Map<*, *>)["deliveryState"],
    )
    assertEquals("Scheduled", (request { engine.occurrence(second) } as Map<*, *>)["deliveryState"])
    now += 60_000
    fire(second)
    assertEquals("Alerting", (request { engine.occurrence(second) } as Map<*, *>)["deliveryState"])
  }

  @Test
  fun joiningAnActiveSessionKeepsItsFirstDeadlineAndIndependentMembers() {
    val first = id(create("first"))
    val second = id(create("second"))
    now += 60_000
    fire(first)
    val sessionId =
      request {
        val db = OperationalDatabase.open(context)
        try {
          db.records().activeSession()!!.id
        } finally {
          db.close()
        }
      }
        as String
    engine.audioStarted(sessionId, 9_000L)
    fire(second)
    request {
      val db = OperationalDatabase.open(context)
      try {
        assertEquals(309_000L, db.records().activeSession()!!.deadlineElapsedMs)
        assertEquals(
          setOf(first, second),
          db.records().members(sessionId).map { it.occurrenceId }.toSet(),
        )
      } finally {
        db.close()
      }
    }
    action(first, "Stop", 1, "stop-first")
    assertEquals("Completed", (request { engine.occurrence(first) } as Map<*, *>)["deliveryState"])
    assertEquals("Alerting", (request { engine.occurrence(second) } as Map<*, *>)["deliveryState"])
  }

  @Test
  fun directBootDoesNotOpenCredentialStorage() {
    val id = id(create())
    engine.close()
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(false)
    engine = AlarmEngine(context, os, { now }, { 10_000L })
    now += 60_000
    fire(id)
    val (_, notification) = deliveryNotification()
    assertEquals(
      "Reminder",
      notification.extras.getCharSequence(Notification.EXTRA_TITLE).toString(),
    )
    val target =
      com.remilo.alarm.system.TimeDisplayPreferences.formatter().format(java.util.Date(now))
    assertEquals(
      "Remilo · $target alarm",
      notification.extras.getCharSequence(Notification.EXTRA_TEXT).toString(),
    )
    assertEquals(now, notification.`when`)
    assertFalse(notification.extras.toString().contains("Private title"))
    assertEquals(
      listOf("Mark as done", "Postpone"),
      notification.actions.map { it.title.toString() },
    )
    val done = CompletableFuture<List<Pair<AlertRecord, String>>>()
    val session =
      request {
        val db = OperationalDatabase.open(context)
        try {
          db.records().activeSession()!!.id
        } finally {
          db.close()
        }
      }
        as String
    engine.sessionMembers(session) { done.complete(it) }
    assertEquals("Reminder", done.get(20, TimeUnit.SECONDS).single().second)
    val snapshot = CompletableFuture<AlarmEngine.SessionSnapshot>()
    engine.sessionSnapshot(
      session,
      { snapshot.complete(it) },
      { snapshot.completeExceptionally(AssertionError(it)) },
    )
    val controls = snapshot.get(20, TimeUnit.SECONDS)
    assertTrue(controls.theme in setOf("light", "dark"))
    assertTrue(controls.atmosphere in com.remilo.alarm.core.AppearancePolicy.atmospheres)
    assertTrue(controls.content.isEmpty())
    assertEquals("Reminder", controls.members.single().second)
    assertEquals("Starting", controls.state)
    action(id, "Snooze", 1, "locked-snooze")
    assertEquals(2L, os.registered.last().generation)
  }

  @Test
  fun postponeReplacesSnoozeAndPreservesOriginalTiming() {
    val id = id(create())
    val original = request { engine.occurrence(id) } as Map<*, *>
    action(id, "Snooze", 1, "snooze")
    val result =
      request {
        engine.apply(
          mapOf(
            "kind" to "Postpone",
            "operationId" to "postpone",
            "occurrenceId" to id,
            "expectedGeneration" to 2,
            "alarmAtMs" to now + 900_000,
          )
        )
      }
        as Map<*, *>
    assertEquals("Applied", result["status"])
    fire(id, 1)
    fire(id, 2)
    assertNull(shadowOf(RuntimeEnvironment.getApplication()).nextStartedService)
    val after = request { engine.occurrence(id) } as Map<*, *>
    assertEquals(3L, after["generation"])
    assertEquals(now + 900_000, after["nextAlertMs"])
    listOf("eventStartMs", "eventEndMs", "dueAtMs", "alarmAtMs").forEach {
      assertEquals(original[it], after[it])
    }
    assertEquals(3L, os.active[id]!!.generation)
  }

  @Test
  fun doneCancelsTheAlertAndPastReopenDoesNotReplayIt() {
    val id = id(create())
    val done =
      request {
        engine.apply(
          mapOf(
            "kind" to "Done",
            "operationId" to "done",
            "occurrenceId" to id,
            "expectedRevision" to 1,
          )
        )
      }
        as Map<*, *>
    assertEquals("Applied", done["status"])
    assertNull(os.active[id])
    assertEquals("STALE_GENERATION", action(id, "Snooze", 1, "old-snooze")["errorCode"])
    now += 60_001
    request {
      engine.apply(
        mapOf(
          "kind" to "Reopen",
          "operationId" to "reopen",
          "occurrenceId" to id,
          "expectedRevision" to 2,
        )
      )
    }
    fire(id, 1)
    assertNull(shadowOf(RuntimeEnvironment.getApplication()).nextStartedService)
    val after = request { engine.occurrence(id) } as Map<*, *>
    assertEquals(false, after["completed"])
    assertEquals("Elapsed", after["deliveryState"])
  }

  @Test
  fun metadataEditPreservesPostponementAndStaleRevisionIsRejected() {
    val id = id(create())
    action(id, "Snooze", 1, "snooze")
    now += 120_000 // The definition's original alert is now past, its Snooze is future.
    val edited =
      request {
        engine.apply(
          mapOf(
            "kind" to "Edit",
            "operationId" to "edit",
            "occurrenceId" to id,
            "expectedRevision" to 1,
            "notes" to "Edited notes",
          )
        )
      }
        as Map<*, *>
    assertEquals("Scheduled", edited["status"])
    val after = request { engine.occurrence(id) } as Map<*, *>
    assertEquals(2L, after["generation"])
    assertEquals(now - 120_000 + 600_000, after["nextAlertMs"])
    assertEquals("Edited notes", after["notes"])
    val stale =
      request {
        engine.apply(
          mapOf(
            "kind" to "Delete",
            "operationId" to "delete",
            "occurrenceId" to id,
            "expectedRevision" to 1,
          )
        )
      }
        as Map<*, *>
    assertEquals("STALE_REVISION", stale["errorCode"])
    assertEquals(false, (request { engine.occurrence(id) } as Map<*, *>)["deleted"])
  }

  @Test
  fun deleteAndUndoPreserveAFutureSnoozeWithoutRevivingOldCallbacks() {
    val id = id(create())
    action(id, "Snooze", 1, "snooze")
    request {
      engine.apply(
        mapOf(
          "kind" to "Delete",
          "operationId" to "delete",
          "occurrenceId" to id,
          "expectedRevision" to 1,
        )
      )
    }
    assertNull(os.active[id])
    fire(id, 1)
    fire(id, 2)
    request {
      engine.apply(
        mapOf(
          "kind" to "UndoDelete",
          "operationId" to "undo",
          "occurrenceId" to id,
          "expectedRevision" to 2,
        )
      )
    }
    val after = request { engine.occurrence(id) } as Map<*, *>
    assertEquals(now + 600_000, after["nextAlertMs"])
    assertEquals("Scheduled", after["deliveryState"])
    assertEquals(false, after["deleted"])
    assertEquals(4L, after["generation"])
    assertEquals(4L, os.active[id]!!.generation)
  }

  @Test
  fun ambiguousFamilyAndStandaloneCopyKeyIsRejectedBeforeRestore() {
    val segment = seriesCommand()["segmentId"] as String
    val source = BackupCodec.decode(request { engine.exportBackup() } as String)
    val ambiguous =
      ReminderRecord(
        segment,
        "Standalone",
        now,
        now + 1000,
        now,
        now,
        mode = "None",
        definedAlarmAtMs = now,
        zoneId = "UTC",
      )
    val invalid =
      BackupCodec.encode(
        source.records + ambiguous,
        source.nextAlerts,
        source.history,
        now,
        source.series,
      )
    val before = protectedRows()
    val result = request { engine.importBackup(invalid, listOf(segment), "ambiguous") } as Map<*, *>
    assertEquals("Rejected", result["status"])
    assertEquals(before, protectedRows())
    assertEquals(source, BackupCodec.decode(request { engine.exportBackup() } as String))
  }

  @Test
  fun legacyJsonBridgeBindsTheFileAndChoicesAndRejectsIncompleteHistory() {
    val id = id(create())
    val json = request { engine.exportBackup() } as String
    val invalid = org.json.JSONObject(json).apply { remove("history") }.toString()
    fun apply(input: String, choices: List<String>) =
      request { engine.importJson(input, choices, "restore") } as Map<*, *>
    assertEquals("Rejected", apply(invalid, listOf(id))["status"])
    assertEquals(1, protectedRows().size)
    assertEquals(1, apply(json, listOf(id))["added"])
    assertEquals("Rejected", apply(json, emptyList())["status"])
    assertEquals("Rejected", apply(json + " ", listOf(id))["status"])
    assertEquals(true, apply(json, listOf(id))["retry"])
    assertEquals(2, protectedRows().size)
  }

  @Test
  fun preparedReceiptRejectsAnotherHandleOrCopySetAfterProcessLoss() {
    val id = id(create())
    val json = request { engine.exportBackup() } as String
    val files = com.remilo.alarm.data.PortableFiles(context)
    val uri = android.net.Uri.parse(files.export(json, emptyList())["uri"] as String)
    val handle = files.prepare(uri)
    request { engine.retainPreparedImport(handle) }
    assertEquals(emptyList<String>(), request { engine.claimAbandonedImports(listOf(handle)) })
    val fingerprint = org.json.JSONArray(listOf(handle, listOf(id))).toString()
    os.fail = true
    val result =
      request { engine.importBackup(json, listOf(id), "prepare", fingerprint) } as Map<*, *>
    assertEquals("Blocked", result["status"])
    assertEquals(1, result["added"])
    assertEquals(1, result["blocked"])
    engine.close()
    engine = AlarmEngine(context, os, { now }, { 10000L })
    assertTrue(files.directory(handle).exists())
    val user = shadowOf(context.getSystemService(UserManager::class.java))
    user.setUserUnlocked(false)
    assertEquals(emptyList<String>(), request { engine.claimAbandonedImports(listOf(handle)) })
    user.setUserUnlocked(true)
    assertEquals(listOf(handle), request { engine.claimAbandonedImports(listOf(handle)) })
    assertTrue(files.discard(handle))
    request { engine.finishAbandonedImports(listOf(handle)) }
    assertFalse(files.directory(handle).exists())
    repeat(2) {
      val replay = request { engine.preparedImportReplay("prepare", fingerprint) } as Map<*, *>
      assertEquals(mapOf("status" to "Applied", "retry" to true), replay)
      for (other in
        listOf(
          org.json.JSONArray(listOf(handle, emptyList<String>())).toString(),
          fingerprint.replace(handle, "other"),
        )) {
        assertEquals(
          "Rejected",
          (request { engine.preparedImportReplay("prepare", other) } as Map<*, *>)["status"],
        )
      }
      assertEquals(2, protectedRows().size)
    }
  }

  @Test
  fun restoreRollsBackBeforeReceiptAndRepairsCommittedProjectionExactlyOnce() {
    val control = id(create("control"))
    val before = readOccurrence(control)
    val records =
      (1..31).map {
        ReminderRecord(
          "batch-$it",
          "Item $it",
          now,
          now + 1000,
          now,
          now,
          mode = "None",
          definedAlarmAtMs = now,
          zoneId = "UTC",
          listId = "incoming",
        )
      }
    val json =
      BackupCodec.encode(
        records,
        emptyMap(),
        emptyList(),
        now,
        lists = listOf(ListRecord("incoming", "Work", "work", createdAtMs = now)),
      )
    fun dbFault(protected: Boolean, sql: String) {
      request {
        val db = if (protected) OperationalDatabase.open(context) else ContentDatabase.open(context)
        try {
          db.openHelper.writableDatabase.execSQL(sql)
        } finally {
          db.close()
        }
      }
    }
    fun apply() = request { engine.importBackup(json, emptyList(), "transaction") } as Map<*, *>
    fun counts(rows: Int, lists: Int, pending: Int) {
      request {
        val db = ContentDatabase.open(context)
        try {
          val dao = db.records()
          assertEquals(rows, dao.all().size)
          assertEquals(lists, dao.lists().size)
          assertEquals(pending, dao.pending().size)
          assertEquals(rows > 1, dao.receipt("transaction") != null)
        } finally {
          db.close()
        }
      }
    }
    dbFault(
      false,
      "CREATE TRIGGER interrupt BEFORE INSERT ON creation_receipts BEGIN SELECT RAISE(ABORT,'before commit'); END",
    )
    assertThrows(java.util.concurrent.ExecutionException::class.java) { apply() }
    counts(1, 0, 0)
    dbFault(false, "DROP TRIGGER interrupt")
    dbFault(
      true,
      "CREATE TRIGGER interrupt BEFORE INSERT ON alerts WHEN NEW.occurrenceId LIKE 'batch-%' BEGIN SELECT RAISE(ABORT,'projection'); END",
    )
    assertThrows(java.util.concurrent.ExecutionException::class.java) { apply() }
    counts(32, 1, 31)
    dbFault(true, "DROP TRIGGER interrupt")
    repeat(2) {
      engine.close()
      engine = AlarmEngine(context, os, { now }, { 10000L })
      recoverNow()
      assertEquals(true, apply()["retry"])
      counts(32, 1, 0)
      assertEquals(before, readOccurrence(control))
      assertEquals(setOf(control), os.active.keys)
      assertEquals(31, protectedRows().count { it.state == "NoAlert" })
    }
    val preview = request { engine.previewImport(json) } as Map<*, *>
    assertEquals(31, (preview["items"] as List<*>).count { (it as Map<*, *>)["conflict"] == true })
    val copy = request { engine.importBackup(json, listOf("batch-31"), "second-page") } as Map<*, *>
    assertEquals(1, copy["added"])
    assertEquals(30, copy["preserved"])
    counts(33, 1, 0)
  }

  @Test
  fun backupRestorePreservesConflictsAndCopiesOnlyExplicitSelection() {
    val id = id(create())
    val json = request { engine.exportBackup() } as String
    assertFalse(json.contains("generation"))
    assertFalse(json.contains("sessionId"))
    val skipped = request { engine.importBackup(json, emptyList(), "restore-1") } as Map<*, *>
    assertEquals(0, skipped["added"])
    assertEquals(1, skipped["preserved"])
    val copied = request { engine.importBackup(json, listOf(id), "restore-2") } as Map<*, *>
    assertEquals(1, copied["added"])
    request { engine.importBackup(json, listOf(id), "restore-2") }
    val page = request { engine.query("all", null) } as Map<*, *>
    assertEquals(2, (page["items"] as List<*>).size)
    assertEquals(2, os.active.size)
  }

  @Test
  fun malformedBackupWritesNothingAndCompletedRestoreStaysSilent() {
    val id = id(create())
    request {
      engine.apply(
        mapOf(
          "kind" to "Done",
          "operationId" to "done",
          "occurrenceId" to id,
          "expectedRevision" to 1,
        )
      )
    }
    val json = request { engine.exportBackup() } as String
    val bad = json.replace("\"mode\": \"Alarm\"", "\"mode\": \"Unknown\"")
    val rejected = request { engine.importBackup(bad, listOf(id), "invalid-backup") } as Map<*, *>
    assertEquals("Rejected", rejected["status"])
    assertEquals("INVALID_BACKUP", rejected["errorCode"])
    assertEquals(
      1,
      (request { engine.query("history", null) } as Map<*, *>)["items"].let {
        (it as List<*>).size
      },
    )
    request { engine.importBackup(json, listOf(id), "restore-completed") }
    assertTrue(os.active.isEmpty())
    assertEquals(
      2,
      ((request { engine.query("history", null) } as Map<*, *>)["items"] as List<*>).size,
    )
  }

  @Test
  fun allDayUsesAnExclusiveLocalBoundaryAcrossDst() {
    val start =
      java.time.LocalDate.of(2027, 3, 14)
        .atStartOfDay(java.time.ZoneId.of("America/Los_Angeles"))
        .toInstant()
        .toEpochMilli()
    now = start - 60_000
    val result =
      request {
        engine.apply(
          mapOf(
            "kind" to "Create",
            "operationId" to "all-day",
            "title" to "All-day",
            "eventStartMs" to start,
            "allDay" to true,
            "zoneId" to "America/Los_Angeles",
          )
        )
      }
        as Map<*, *>
    val item = result["occurrence"] as Map<*, *>
    assertEquals(start + 23 * 3_600_000L, item["dueAtMs"])
    assertEquals(start + 8 * 3_600_000L, item["alarmAtMs"])
    assertEquals(item["dueAtMs"], item["eventEndMs"])
  }

  @Test
  fun failedAlarmEditFencesTheOldGenerationAndRecoversTheNewTarget() {
    val id = id(create())
    os.fail = true
    val edited =
      request {
        engine.apply(
          mapOf(
            "kind" to "Edit",
            "operationId" to "edit-alarm",
            "occurrenceId" to id,
            "expectedRevision" to 1,
            "alarmAtMs" to now + 300_000,
          )
        )
      }
        as Map<*, *>
    assertEquals("Blocked", edited["status"])
    assertNull(os.active[id])
    fire(id, 1)
    assertNull(shadowOf(RuntimeEnvironment.getApplication()).nextStartedService)
    os.fail = false
    val recovered = CompletableFuture<Unit>()
    engine.recover { recovered.complete(Unit) }
    recovered.get(20, TimeUnit.SECONDS)
    val after = request { engine.occurrence(id) } as Map<*, *>
    assertEquals(now + 300_000, after["nextAlertMs"])
    assertEquals(2L, after["generation"])
    assertEquals(2L, os.active[id]!!.generation)
  }

  @Test
  fun preCommitFenceRecoveryPreservesThePreviouslySnoozedTarget() {
    val id = id(create())
    action(id, "Snooze", 1, "snooze")
    request {
      val db = OperationalDatabase.open(context)
      try {
        db
          .records()
          .put(
            db
              .records()
              .find(id)!!
              .copy(generation = 3, state = "Changing", previousState = "Scheduled")
          )
      } finally {
        db.close()
      }
    }
    engine.close()
    engine = AlarmEngine(context, os, { now }, { 1L })
    val recovered = CompletableFuture<Unit>()
    engine.recover { recovered.complete(Unit) }
    recovered.get(20, TimeUnit.SECONDS)
    val after = request { engine.occurrence(id) } as Map<*, *>
    assertEquals(now + 600_000, after["nextAlertMs"])
    assertEquals(3L, after["generation"])
    fire(id, 2)
    assertNull(shadowOf(RuntimeEnvironment.getApplication()).nextStartedService)
  }

  @Test
  fun stopAllRejectsAnOldSessionAndCompletesCapturedMembers() {
    val first = id(create("first"))
    val second = id(create("second"))
    now += 60_000
    fire(first)
    fire(second)
    val session = (request { engine.capabilities() } as Map<*, *>)["activeSessionId"] as String
    val stale =
      request {
        engine.apply(
          mapOf(
            "kind" to "StopAll",
            "operationId" to "old-stop-all",
            "expectedSessionId" to "obsolete",
          )
        )
      }
        as Map<*, *>
    assertEquals("STALE_SESSION", stale["errorCode"])
    request {
      engine.apply(
        mapOf("kind" to "StopAll", "operationId" to "stop-all", "expectedSessionId" to session)
      )
    }
    listOf(first, second).forEach { id ->
      val after = request { engine.occurrence(id) } as Map<*, *>
      assertEquals("Completed", after["deliveryState"])
      assertEquals(true, after["completed"])
    }
  }

  @Test
  fun changedSnoozePreferenceIsAvailableBeforeFirstUnlock() {
    val id = id(create())
    request {
      engine.apply(
        mapOf(
          "kind" to "Settings",
          "operationId" to "settings",
          "expectedRevision" to 1,
          "snoozeMinutes" to 15,
        )
      )
    }
    engine.close()
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(false)
    engine = AlarmEngine(context, os, { now }, { 1L })
    now += 60_000
    fire(id)
    val (_, notification) = deliveryNotification()
    assertEquals("Postpone", notification.actions[1].title.toString())
    // The delivery row owns the mirrored preference; the registrar still has the original schedule.
    assertEquals(15, protectedRows().single { it.occurrenceId == id }.snoozeMinutes)
    action(id, "Snooze", 1, "locked-snooze")
    assertEquals(15, os.active[id]!!.snoozeMinutes)
    assertEquals(now + 900_000, os.active[id]!!.targetMs)
  }

  @Test
  fun notificationAndNoAlertModesDoNotStartTheRingingService() {
    os.allowed = false
    val noAlert =
      request {
        engine.apply(
          mapOf(
            "kind" to "Create",
            "operationId" to "no-alert",
            "title" to "No alert",
            "alarmAtMs" to now + 60_000,
            "mode" to "None",
          )
        )
      }
        as Map<*, *>
    assertEquals("Applied", noAlert["status"])
    assertTrue(os.registered.isEmpty())
    val notification =
      request {
        engine.apply(
          mapOf(
            "kind" to "Create",
            "operationId" to "notification",
            "title" to "Gentle reminder",
            "alarmAtMs" to now + 60_000,
            "mode" to "Notification",
          )
        )
      }
        as Map<String, Any?>
    assertEquals("Scheduled", notification["status"])
    now += 60_000
    fire(id(notification))
    assertNull(shadowOf(RuntimeEnvironment.getApplication()).nextStartedService)
    assertEquals(
      "Notified",
      (request { engine.occurrence(id(notification)) } as Map<*, *>)["deliveryState"],
    )
    val alarm = create("exact-required")
    assertEquals("Blocked", alarm["status"])
  }

  @Suppress("UNCHECKED_CAST")
  private fun seriesCommand(operation: String = "series", count: Int = 6): Map<String, Any?> =
    request {
      engine.apply(
        mapOf(
          "kind" to "CreateSeries",
          "operationId" to operation,
          "title" to "Private series",
          "notes" to "Secret notes",
          "eventStartMs" to now + 60_000,
          "alarmAtMs" to now + 60_000,
          "zoneId" to "UTC",
          "recurrence" to
            mapOf(
              "frequency" to "daily",
              "interval" to 1,
              "count" to count,
              "zoneMode" to "pinned",
            ),
        )
      )
    }
      as Map<String, Any?>

  private fun protectedRows(): List<AlertRecord> =
    request {
      val db = OperationalDatabase.open(context)
      try {
        db.records().all()
      } finally {
        db.close()
      }
    }
      as List<AlertRecord>

  private fun seriesMutation(segment: String, kind: String, revision: Long = 1): Map<*, *> =
    request {
      engine.apply(
        mapOf(
          "kind" to kind,
          "operationId" to "$kind:$revision",
          "segmentId" to segment,
          "expectedRevision" to revision,
        )
      )
    }
      as Map<*, *>

  private fun recoverNow() {
    val done = CompletableFuture<Unit>()
    engine.recover { done.complete(Unit) }
    done.get(20, TimeUnit.SECONDS)
  }

  @Test
  fun silentAllDayCreationKeepsTodayAndTwoFutureSlotsAcrossRetryAndRecovery() {
    val today = now - now % 86_400_000L
    val command =
      mapOf(
        "kind" to "CreateSeries",
        "operationId" to "silent-day",
        "title" to "All day",
        "mode" to "None",
        "allDay" to true,
        "zoneId" to "UTC",
        "eventStartMs" to today,
        "recurrence" to mapOf("frequency" to "daily", "count" to 3, "zoneMode" to "pinned"),
      )
    fun dates(result: Map<*, *>) =
      (result["upcoming"] as List<*>).map { (it as Map<*, *>)["eventStartMs"] }
    val expected = (0L..2L).map { today + it * 86_400_000L }
    assertEquals(expected, dates(request { engine.preview(command) } as Map<*, *>))
    assertEquals(
      expected.drop(1),
      dates(request { engine.preview(command + ("editingSeries" to true)) } as Map<*, *>),
    )
    val first = request { engine.apply(command) } as Map<*, *>
    assertNotNull(first["segmentId"])
    val created = protectedRows()
    assertEquals(3, created.size)
    assertTrue(created.all { it.state == "NoAlert" })
    assertEquals(
      expected,
      created.map { readOccurrence(it.occurrenceId)["eventStartMs"] as Long }.sorted(),
    )
    assertEquals(first["segmentId"], (request { engine.apply(command) } as Map<*, *>)["segmentId"])
    engine.close()
    engine = AlarmEngine(context, os, { now }, { 10_000L })
    recoverNow()
    assertEquals(created.toSet(), protectedRows().toSet())
    fun family() = (request { engine.queryRepeatFamilies() } as List<*>).single() as Map<*, *>
    assertEquals(expected, dates(family()))
    assertTrue((family()["upcoming"] as List<*>).all { (it as Map<*, *>)["allDay"] == true })
    now = today + 86_400_000L
    recoverNow()
    assertEquals(expected.drop(1), dates(family()))
    assertTrue(os.registered.isEmpty())
  }

  @Test
  fun oneSilentDayIsAValidSeriesAndCompletingItDoesNotRecreateIt() {
    val command =
      mapOf(
        "kind" to "CreateSeries",
        "operationId" to "only-today",
        "title" to "Counted",
        "mode" to "None",
        "allDay" to true,
        "zoneId" to "UTC",
        "eventStartMs" to now,
        "recurrence" to mapOf("frequency" to "daily", "count" to 1, "zoneMode" to "pinned"),
      )
    request { engine.apply(command) }
    val row = protectedRows().single()
    request {
      engine.apply(
        mapOf(
          "kind" to "Done",
          "operationId" to "done-day",
          "occurrenceId" to row.occurrenceId,
          "expectedRevision" to 1,
        )
      )
    }
    recoverNow()
    assertEquals(true, readOccurrence(row.occurrenceId)["completed"])
    assertEquals(
      "Ended",
      ((request { engine.queryRepeatFamilies() } as List<*>).single() as Map<*, *>)["state"],
    )
    assertEquals(1, protectedRows().size)
    assertTrue(os.registered.isEmpty())
  }

  @Test
  fun seriesRegistersTwoIndependentSlotsAndRetryDoesNotDuplicate() {
    val result = seriesCommand()
    assertEquals(result["segmentId"], seriesCommand()["segmentId"])
    val rows = protectedRows()
    assertEquals(2, rows.size)
    assertEquals(2, rows.map { it.occurrenceId }.distinct().size)
    assertTrue(rows.all { it.state == "Scheduled" && it.segmentId == result["segmentId"] })
    request {
      val db = OperationalDatabase.open(context)
      try {
        assertFalse(db.records().plans().single().rule.contains("Private"))
        assertFalse(db.records().plans().single().rule.contains("Secret"))
      } finally {
        db.close()
      }
    }
  }

  @Test
  fun seriesReplenishesBeforeLockedDeliveryWithoutCredentialStore() {
    seriesCommand()
    val first = protectedRows().minBy { it.targetMs }
    engine.close()
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(false)
    engine = AlarmEngine(context, os, { now }, { 10_000L })
    now = first.targetMs
    fire(first.occurrenceId)
    val rows = protectedRows()
    assertEquals(2, rows.count { it.targetMs > now && it.state == "Scheduled" })
    val (_, notification) = deliveryNotification()
    assertFalse(notification.toString().contains("Private series"))
    assertEquals(2, notification.actions.size)
  }

  @Test
  fun postponedSeriesOccurrenceSurvivesPauseAndSeriesReplacement() {
    val result = seriesCommand()
    val segment = result["segmentId"] as String
    val first = protectedRows().minBy { it.targetMs }
    val postponed = now + 3 * 86_400_000
    request {
      engine.apply(
        mapOf(
          "kind" to "Postpone",
          "operationId" to "postpone-series",
          "occurrenceId" to first.occurrenceId,
          "expectedGeneration" to first.generation,
          "alarmAtMs" to postponed,
        )
      )
    }
    assertEquals(3, protectedRows().count { it.state == "Scheduled" })
    seriesMutation(segment, "PauseSeries")
    assertEquals(1, protectedRows().count { it.state == "Scheduled" })
    assertEquals(
      postponed,
      protectedRows().first { it.occurrenceId == first.occurrenceId }.targetMs,
    )
    val replaced =
      request {
        engine.apply(
          mapOf(
            "kind" to "EditSeries",
            "operationId" to "edit-series",
            "segmentId" to segment,
            "expectedRevision" to 2,
            "title" to "New series title",
            "eventStartMs" to now + 120_000,
            "alarmAtMs" to now + 120_000,
            "recurrence" to mapOf("frequency" to "daily", "interval" to 2, "zoneMode" to "pinned"),
          )
        )
      }
        as Map<*, *>
    assertNotEquals(segment, replaced["segmentId"])
    val after = request { engine.occurrence(first.occurrenceId) } as Map<*, *>
    assertEquals(postponed, after["nextAlertMs"])
    assertEquals("Private series", after["title"])
    assertEquals(true, after["exception"])
    fire(first.occurrenceId, 1) // Obsolete pre-postponement callback.
    assertEquals(
      "Scheduled",
      (request { engine.occurrence(first.occurrenceId) } as Map<*, *>)["deliveryState"],
    )
  }

  @Test
  fun skipDoesNotConsumeExtraCountAndResumeNeverReplaysElapsed() {
    val segment = seriesCommand(count = 4)["segmentId"] as String
    val first = protectedRows().minBy { it.targetMs }
    request {
      engine.apply(
        mapOf(
          "kind" to "Skip",
          "operationId" to "skip",
          "occurrenceId" to first.occurrenceId,
          "expectedRevision" to 1,
        )
      )
    }
    assertEquals(
      "Skipped",
      (request { engine.occurrence(first.occurrenceId) } as Map<*, *>)["deliveryState"],
    )
    assertEquals(2, protectedRows().count { it.state == "Scheduled" })
    seriesMutation(segment, "PauseSeries")
    now += 2 * 86_400_000
    seriesMutation(segment, "ResumeSeries", 2)
    assertTrue(
      protectedRows()
        .filter { it.targetMs <= now }
        .all { it.state in setOf("PauseSkipped", "Skipped") }
    )
    assertNull(shadowOf(RuntimeEnvironment.getApplication()).nextStartedService)
    val normal = protectedRows().filter { it.state == "Scheduled" }
    assertEquals(2, normal.size)
    assertTrue(normal.all { it.targetMs > now })
  }

  @Test
  fun lateSeriesCallbackStillReplenishesIndependentFutureSlots() {
    seriesCommand()
    val first = protectedRows().minBy { it.targetMs }
    now = first.targetMs + 360_000
    fire(first.occurrenceId)
    assertEquals(2, protectedRows().count { it.state == "Scheduled" && it.targetMs > now })
    assertEquals("Missed", protectedRows().first { it.occurrenceId == first.occurrenceId }.state)
    assertNull(shadowOf(RuntimeEnvironment.getApplication()).nextStartedService)
  }

  @Test
  fun seriesChangingBeforeContentCommitRecoversPriorCommittedRule() {
    val segment = seriesCommand()["segmentId"] as String
    val before = protectedRows()
    request {
      val db = OperationalDatabase.open(context)
      try {
        db.records().plan(db.records().plan(segment)!!.copy(state = "Changing"))
        before.forEach {
          db
            .records()
            .put(
              it.copy(
                state = "SeriesChanging",
                previousState = it.state,
                generation = it.generation + 1,
              )
            )
        }
      } finally {
        db.close()
      }
    }
    engine.close()
    engine = AlarmEngine(context, os, { now }, { 10_000L })
    recoverNow()
    val rows = protectedRows()
    assertEquals(2, rows.count { it.state == "Scheduled" })
    assertEquals(before.map { it.targetMs }.sorted(), rows.map { it.targetMs }.sorted())
    assertTrue(rows.all { it.generation == 2L })
  }

  @Test
  fun backupRestoresWholeSeriesAsRetryStableCopyAndKeepsItsExceptions() {
    val segment = seriesCommand()["segmentId"] as String
    val first = protectedRows().minBy { it.targetMs }
    request {
      engine.apply(
        mapOf(
          "kind" to "Postpone",
          "operationId" to "postpone-copy",
          "occurrenceId" to first.occurrenceId,
          "expectedGeneration" to 1,
          "alarmAtMs" to now + 6 * 86_400_000,
        )
      )
    }
    seriesMutation(segment, "PauseSeries")
    val backup = request { engine.exportBackup() } as String
    val bundle = BackupCodec.decode(backup)
    assertEquals(1, bundle.series.size)
    assertTrue(bundle.records.any { it.exception })
    val preview = request { engine.previewImport(backup) } as Map<*, *>
    assertEquals(1, preview["count"])
    val skipped = request { engine.importBackup(backup, emptyList(), "keep-series") } as Map<*, *>
    assertEquals(0, skipped["added"])
    val copied =
      request { engine.importBackup(backup, listOf(segment), "copy-series") } as Map<*, *>
    assertEquals(1, copied["added"])
    assertEquals(
      true,
      (request { engine.importBackup(backup, listOf(segment), "copy-series") } as Map<*, *>)[
        "retry"],
    )
    val all = request { engine.querySeries() } as List<*>
    assertEquals(2, all.size)
    assertEquals(2, protectedRows().count { it.exception && it.state == "Scheduled" })
    assertTrue(protectedRows().filter { !it.exception }.all { it.state == "Paused" })
  }

  @Test
  fun longOutageRetainsEveryElapsedSlotSilentlyAndRearmsOnlyFuture() {
    seriesCommand(count = 12)
    now += 7 * 86_400_000
    recoverNow()
    val rows = protectedRows()
    assertEquals(7, rows.count { it.state == "Missed" })
    assertEquals(2, rows.count { it.state == "Scheduled" && it.targetMs > now })
    assertNull(shadowOf(RuntimeEnvironment.getApplication()).nextStartedService)
    assertEquals(
      9,
      (request { engine.query("all", null) } as Map<*, *>)["items"].let { it as List<*> }.size,
    )
  }

  @Test
  fun followingSplitUsesOriginalSlotAndRemainingCountDespitePostponement() {
    val segment = seriesCommand(count = 5)["segmentId"] as String
    val selected = protectedRows().maxBy { it.targetMs }
    val originalSlot = selected.nominalSlot!!
    val draft = request { engine.getSeriesDraft(segment, originalSlot) } as Map<*, *>
    assertEquals(4, draft["remainingCount"])
    request {
      engine.apply(
        mapOf(
          "kind" to "Postpone",
          "operationId" to "postpone-following",
          "occurrenceId" to selected.occurrenceId,
          "expectedGeneration" to 1,
          "alarmAtMs" to now + 10 * 86_400_000,
        )
      )
    }
    val changed =
      request {
        engine.apply(
          mapOf(
            "kind" to "EditFollowing",
            "operationId" to "following",
            "segmentId" to segment,
            "expectedRevision" to 1,
            "nominalSlot" to originalSlot,
            "eventStartMs" to selected.targetMs,
            "alarmAtMs" to selected.targetMs,
            "title" to "Following segment",
            "recurrence" to
              mapOf(
                "frequency" to "daily",
                "interval" to 2,
                "count" to 4,
                "zoneMode" to "pinned",
              ),
          )
        )
      }
        as Map<*, *>
    assertEquals("Scheduled", changed["status"])
    val preserved = request { engine.occurrence(selected.occurrenceId) } as Map<*, *>
    assertEquals(now + 10 * 86_400_000, preserved["nextAlertMs"])
    assertEquals(originalSlot, preserved["nominalSlot"])
    assertEquals(2, (request { engine.querySeries() } as List<*>).size)
    // Pause affects the complete family, including the later segment.
    seriesMutation(changed["segmentId"] as String, "PauseSeries", 1)
    val ordinary = protectedRows().filter { !it.exception && it.targetMs > now }
    assertEquals(3, ordinary.count { it.state == "Paused" })
    assertEquals(1, ordinary.count { it.state == "Replaced" })
    assertTrue(ordinary.none { it.state == "Scheduled" })
  }

  @Test
  fun floatingTravelMovesFutureNormalAlertsButNotPostponedOrElapsedOnes() {
    val originalZone = java.util.TimeZone.getDefault()
    try {
      java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone("UTC"))
      request {
        engine.apply(
          mapOf(
            "kind" to "CreateSeries",
            "operationId" to "floating",
            "title" to "Travel",
            "zoneId" to "UTC",
            "eventStartMs" to now + 60_000,
            "alarmAtMs" to now + 60_000,
            "recurrence" to
              mapOf("frequency" to "daily", "interval" to 1, "zoneMode" to "floating"),
          )
        )
      }
      val initial = protectedRows().sortedBy { it.targetMs }
      val first = initial.first()
      now = first.targetMs + 60_000
      java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone("America/New_York"))
      recoverNow()
      val elapsed = protectedRows().first { it.occurrenceId == first.occurrenceId }
      assertEquals(
        "Missed",
        elapsed.state,
      ) // Its new local-zone instant would be later, but recovery never revives it.
      assertEquals(first.targetMs, elapsed.targetMs)
      val next = protectedRows().first { it.occurrenceId == initial[1].occurrenceId }
      assertEquals(initial[1].targetMs + 5 * 3_600_000, next.targetMs)
      val postponed = now + 10 * 86_400_000
      request {
        engine.apply(
          mapOf(
            "kind" to "Postpone",
            "operationId" to "travel-postpone",
            "occurrenceId" to next.occurrenceId,
            "expectedGeneration" to next.generation,
            "alarmAtMs" to postponed,
          )
        )
      }
      java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone("Asia/Tokyo"))
      recoverNow()
      assertEquals(
        postponed,
        protectedRows().first { it.occurrenceId == next.occurrenceId }.targetMs,
      )
      assertEquals("Missed", protectedRows().first { it.occurrenceId == first.occurrenceId }.state)
      assertEquals(
        2,
        protectedRows().count { !it.exception && it.state == "Scheduled" && it.targetMs > now },
      )
      assertNull(shadowOf(RuntimeEnvironment.getApplication()).nextStartedService)
    } finally {
      java.util.TimeZone.setDefault(originalZone)
    }
  }

  @Test
  fun reusedSeriesOperationCannotMutateAnotherFamily() {
    val first = seriesCommand("first-family")["segmentId"] as String
    val second = seriesCommand("second-family")["segmentId"] as String
    seriesMutation(first, "PauseSeries")
    val reused = seriesMutation(second, "PauseSeries") // Same operation ID, different source.
    assertEquals("Rejected", reused["status"])
    assertEquals("Active", (request { engine.getSeries(second) } as Map<*, *>)["state"])
    assertEquals(2, protectedRows().count { it.segmentId == second && it.state == "Scheduled" })
  }

  @Test
  fun replayedActionOperationCannotChangeAnotherOccurrenceAfterHistoryAcknowledgement() {
    val first = id(create("first-action"))
    val second = id(create("second-action"))
    action(first, "Snooze", 1, "unique-action")
    request { engine.query("all", null) } // Journals are acknowledged after CE history insert.
    assertEquals("Rejected", action(second, "Snooze", 1, "unique-action")["status"])
    assertEquals(now + 60_000, (request { engine.occurrence(second) } as Map<*, *>)["nextAlertMs"])
  }

  @Test
  fun reopenedFutureSeriesOccurrenceIsIndependentOfOrdinaryCoverage() {
    seriesCommand()
    val first = protectedRows().minBy { it.targetMs }
    request {
      engine.apply(
        mapOf(
          "kind" to "Done",
          "operationId" to "done-series",
          "occurrenceId" to first.occurrenceId,
          "expectedRevision" to 1,
        )
      )
    }
    assertEquals(2, protectedRows().count { !it.exception && it.state == "Scheduled" })
    request {
      engine.apply(
        mapOf(
          "kind" to "Reopen",
          "operationId" to "reopen-series",
          "occurrenceId" to first.occurrenceId,
          "expectedRevision" to 2,
        )
      )
    }
    assertEquals(2, protectedRows().count { !it.exception && it.state == "Scheduled" })
    assertEquals(1, protectedRows().count { it.exception && it.state == "Scheduled" })
    assertEquals(
      first.targetMs,
      protectedRows().first { it.occurrenceId == first.occurrenceId }.targetMs,
    )
  }

  @Test
  fun lastMemberSnoozeEndsSessionBeforeAnotherIndependentAlarmArrives() {
    val first = id(create("last-member"))
    val second = id(create("next-member", 120_000))
    now += 60_000
    fire(first)
    val (firstIntent, _) = deliveryNotification()
    action(first, "Snooze", 1, "last-snooze")
    request {
      val db = OperationalDatabase.open(context)
      try {
        assertNull(db.records().activeSession())
      } finally {
        db.close()
      }
    }
    now += 60_000
    fire(second)
    val (nextIntent, _) = deliveryNotification()
    assertNotEquals(firstIntent.getStringExtra("sessionId"), nextIntent.getStringExtra("sessionId"))
    assertEquals("Alerting", (request { engine.occurrence(second) } as Map<*, *>)["deliveryState"])
    assertEquals("Scheduled", (request { engine.occurrence(first) } as Map<*, *>)["deliveryState"])
  }

  @Test
  fun agendaOrdersBeforePaginationAndCountsAllMatchingRecords() {
    request {
      val db = ContentDatabase.open(context)
      try {
        (0 until 55).reversed().forEach { n ->
          db
            .records()
            .insert(
              ReminderRecord(
                "future-%02d".format(n),
                "Future $n",
                now + 86_400_000,
                now + 88_200_000,
                now + 86_400_000,
                now,
                listName = "Work",
                mode = "None",
              )
            )
        }
        db
          .records()
          .insert(
            ReminderRecord(
              "overdue",
              "Overdue",
              now + 172_800_000,
              now + 174_600_000,
              now - 1,
              now,
              listName = "Work",
              definedAlarmAtMs = now - 172_800_000,
            )
          )
        db
          .records()
          .insert(
            ReminderRecord(
              "earlier",
              "Earlier",
              now - 86_400_000,
              now - 84_600_000,
              now + 3_600_000,
              now,
              listName = "Work",
            )
          )
        db
          .records()
          .insert(
            ReminderRecord(
              "complete",
              "Completed",
              now,
              now + 1_800_000,
              now,
              now,
              completed = true,
              listName = "Work",
            )
          )
        db
          .records()
          .insert(
            ReminderRecord(
              "skip",
              "Skipped",
              now,
              now + 1_800_000,
              now,
              now,
              skipped = true,
              listName = "Work",
            )
          )
        db
          .records()
          .insert(
            ReminderRecord(
              "other",
              "Unrelated",
              now,
              now + 1_800_000,
              now,
              now,
              listName = "Personal",
            )
          )
      } finally {
        db.close()
      }
    }
    val first =
      request { engine.query(mapOf("view" to "agenda", "listName" to "Work"), null) } as Map<*, *>
    val firstRows = first["items"] as List<*>
    assertEquals(57, first["total"])
    assertEquals(1, first["completedCount"])
    assertEquals(57, (first["groups"] as Map<*, *>).values.sumOf { it as Int })
    assertEquals("overdue", (firstRows[0] as Map<*, *>)["id"])
    assertEquals("earlier", (firstRows[1] as Map<*, *>)["id"])
    assertEquals("future-00", (firstRows[2] as Map<*, *>)["id"])
    val next =
      request {
        engine.query(mapOf("view" to "agenda", "listName" to "Work"), first["nextCursor"] as String)
      }
        as Map<*, *>
    val combined = firstRows + (next["items"] as List<*>)
    assertEquals(57, combined.map { (it as Map<*, *>)["id"] }.distinct().size)
    assertNull(next["nextCursor"])
    assertEquals(
      1,
      (request { engine.query(mapOf("view" to "completed"), null) } as Map<*, *>)["total"],
    )
    assertEquals(
      2,
      (request { engine.query(mapOf("view" to "completed", "includeSkipped" to true), null) }
        as Map<*, *>)["total"],
    )
  }

  @Test
  fun globalNextUsesConfirmedFutureTargetsBeforeFiltersAndAcrossPages() {
    val day = 86_400_000L
    val earliest = now + day
    val later = earliest + day
    val laterList = createList("Later")
    request {
      val content = ContentDatabase.open(context)
      val operational = OperationalDatabase.open(context)
      try {
        fun insert(
          id: String,
          target: Long,
          state: String = "Scheduled",
          mode: String = "Alarm",
          completed: Boolean = false,
          skipped: Boolean = false,
          deleted: Boolean = false,
          listId: String? = null,
        ) {
          content
            .records()
            .insert(
              ReminderRecord(
                id,
                id,
                target,
                target + 1_800_000,
                target,
                now,
                completed = completed,
                skipped = skipped,
                deleted = deleted,
                mode = mode,
                definedAlarmAtMs = target,
                listId = listId,
              )
            )
          operational.records().put(AlertRecord(id, target, 1, state, mode = mode))
        }
        repeat(51) { insert("tie-%02d".format(it), earliest) }
        insert("later", later, listId = laterList)
        insert("blocked", now + 100, "Blocked")
        insert("failed", now + 100, "Failed")
        insert("pending", now + 100, "Pending")
        insert("paused", now + 100, "Paused")
        insert("hidden", now + 100, "Replaced")
        insert("skipped", now + 100, skipped = true)
        insert("completed", now + 100, completed = true)
        insert("deleted", now + 100, deleted = true)
        insert("silent", now + 100, mode = "None")
        insert("elapsed", now - 100)
        // This row shares the winner's target but has no confirmed registration.
        insert("blocked-tie", earliest, "Blocked")
      } finally {
        operational.close()
        content.close()
      }
    }
    fun page(vararg filters: Pair<String, Any?>, cursor: String? = null): Map<*, *> =
      request { engine.query(mapOf("view" to "agenda") + filters, cursor) } as Map<*, *>
    fun nextRows(page: Map<*, *>) =
      (page["items"] as List<*>).map { it as Map<*, *> }.filter { it["isNext"] == true }
    val first = page()
    val second = page(cursor = first["nextCursor"] as String)
    assertEquals(earliest, first["earliestScheduledAlertMs"])
    assertEquals(earliest, second["earliestScheduledAlertMs"])
    assertTrue(nextRows(first).isNotEmpty())
    assertTrue(nextRows(second).isNotEmpty())
    assertEquals(51, (nextRows(first) + nextRows(second)).map { it["id"] }.distinct().size)
    for (filtered in
      listOf(page("search" to "later"), page("listId" to laterList), page("view" to "today"))) {
      assertEquals(earliest, filtered["earliestScheduledAlertMs"])
      assertTrue(nextRows(filtered).isEmpty())
    }
    os.allowed = false
    assertNull(page()["earliestScheduledAlertMs"])
    os.allowed = true
    now = earliest
    assertEquals(later, page()["earliestScheduledAlertMs"])
    assertEquals("later", nextRows(page("search" to "later")).single()["id"])
    now = later
    assertNull(page()["earliestScheduledAlertMs"])
  }

  @Test
  fun postponementMovesTheOverdueBoundaryToTheNewTarget() {
    val reminderId = id(create())
    now += 120_000
    request {
      engine.apply(
        mapOf(
          "kind" to "Postpone",
          "operationId" to "postpone-overdue",
          "occurrenceId" to reminderId,
          "expectedGeneration" to 1L,
          "alarmAtMs" to now + 86_400_000,
        )
      )
    }
    val target = now + 86_400_000
    val row = request { engine.occurrence(reminderId) } as Map<*, *>
    assertEquals(false, row["overdue"])
    assertEquals(target, row["nextAlertMs"])
    assertEquals(target, row["overdueAtMs"])
    assertEquals("Postponed", row["alertAdjustment"])
    val agenda = request { engine.query("agenda", null) } as Map<*, *>
    assertEquals(target, agenda["earliestScheduledAlertMs"])
    assertEquals(true, ((agenda["items"] as List<*>).single() as Map<*, *>)["isNext"])
    now = target
    assertEquals(0, (request { engine.query("overdue", null) } as Map<*, *>)["total"])
    now++
    assertEquals(1, (request { engine.query("overdue", null) } as Map<*, *>)["total"])
  }

  @Test
  fun sharedDiagnosticsExcludeRingingSessionAndMemberIdentities() {
    val first = id(create("first"))
    val second = id(create("second"))
    now += 60_000
    fire(first)
    fire(second)

    val live = request { engine.capabilities() } as Map<*, *>
    val actions = live["activeSessionActions"] as Map<*, *>
    assertEquals(2, (actions["members"] as List<*>).size)
    val report = request { engine.diagnostics() } as Map<*, *>
    assertEquals(
      setOf(
        "observedAtMs",
        "capabilities",
        "contentSchema",
        "operationalSchema",
        "states",
        "pendingOperations",
      ),
      report.keys,
    )
    assertEquals(ContentDatabase.VERSION, report["contentSchema"])
    assertEquals(OperationalDatabase.VERSION, report["operationalSchema"])
    assertEquals(0, report["pendingOperations"])
    assertEquals(mapOf("Alerting" to 2), report["states"])
    assertEquals(now, report["observedAtMs"])
    val fields =
      setOf(
        "observedAtMs",
        "unlocked",
        "exactAlarms",
        "notifications",
        "channelEnabled",
        "notificationChannelEnabled",
        "fullScreen",
      )
    assertEquals(fields.associateWith { live[it] }, report["capabilities"])
    for (value in listOf(first, second, actions["sessionId"] as String, "Private title")) {
      assertFalse(report.toString().contains(value))
    }
    assertEquals(actions, (request { engine.capabilities() } as Map<*, *>)["activeSessionActions"])
  }

  @Test
  fun sessionSnapshotsConfirmPartialMembershipAndFinalTermination() {
    val first = id(create("first"))
    val second = id(create("second"))
    now += 60_000
    fire(first)
    fire(second)
    val sessionId = (request { engine.capabilities() } as Map<*, *>)["activeSessionId"] as String
    fun snapshot(): AlarmEngine.SessionSnapshot {
      val future = CompletableFuture<AlarmEngine.SessionSnapshot>()
      engine.sessionSnapshot(
        sessionId,
        { future.complete(it) },
        { future.completeExceptionally(AssertionError(it)) },
      )
      return future.get(20, TimeUnit.SECONDS)
    }
    assertEquals(2, snapshot().members.size)
    action(first, "Stop", 1L, "stop-first")
    assertEquals(1, snapshot().members.size)
    assertEquals("Starting", snapshot().state)
    action(second, "Snooze", 1L, "snooze-final")
    assertEquals("Stopped", snapshot().state)
    assertTrue(snapshot().members.isEmpty())
  }

  @Test
  fun groupedNotificationStopAllCannotStopALaterSession() {
    val first = id(create("first"))
    val second = id(create("second"))
    now += 60_000
    fire(first)
    deliveryNotification()
    fire(second)
    val (intent, notification) = deliveryNotification()
    val oldSession = intent.getStringExtra("sessionId")!!
    assertEquals(
      listOf("Mark all as done (2)", "Postpone all"),
      notification.actions.map { it.title.toString() },
    )
    request {
      engine.apply(
        mapOf("kind" to "StopAll", "operationId" to "end-old", "expectedSessionId" to oldSession)
      )
    }
    val third = id(create("third"))
    now += 60_000
    fire(third)
    val done = CompletableFuture<Unit>()
    engine.receive(AlarmScheduler.stopAllIntent(context, oldSession)) { done.complete(Unit) }
    done.get(20, TimeUnit.SECONDS)
    assertEquals("Alerting", (request { engine.occurrence(third) } as Map<*, *>)["deliveryState"])
  }

  @Test
  fun repeatFamiliesMergeSplitDatesAndUseWholeFamilyPauseState() {
    val firstSegment = seriesCommand(count = 5)["segmentId"] as String
    val split = protectedRows().maxBy { it.targetMs }
    now += 1_000
    val changed =
      request {
        engine.apply(
          mapOf(
            "kind" to "EditFollowing",
            "operationId" to "family-split",
            "segmentId" to firstSegment,
            "expectedRevision" to 1,
            "nominalSlot" to split.nominalSlot,
            "title" to "Following family",
            "eventStartMs" to split.targetMs,
            "alarmAtMs" to split.targetMs,
            "zoneId" to "America/Los_Angeles",
            "mode" to "Notification",
            "recurrence" to
              mapOf("frequency" to "daily", "interval" to 1, "count" to 4, "zoneMode" to "pinned"),
          )
        )
      }
        as Map<*, *>
    val current = changed["segmentId"] as String
    fun family() = (request { engine.queryRepeatFamilies() } as List<*>).single() as Map<*, *>
    val active = family()
    assertEquals(firstSegment, active["seriesId"])
    assertEquals(current, (active["current"] as Map<*, *>)["id"])
    assertEquals("Active", active["state"])
    val dates = active["upcoming"] as List<*>
    assertEquals(3, dates.size)
    assertEquals(firstSegment, (dates[0] as Map<*, *>)["segmentId"])
    assertEquals(current, (dates[1] as Map<*, *>)["segmentId"])
    assertEquals("UTC", (dates[0] as Map<*, *>)["zoneId"])
    assertEquals("America/Los_Angeles", (dates[1] as Map<*, *>)["zoneId"])
    assertEquals("Alarm", (dates[0] as Map<*, *>)["mode"])
    assertEquals("Notification", (dates[1] as Map<*, *>)["mode"])
    assertTrue(dates.all { (it as Map<*, *>)["state"] == "Active" })
    assertEquals(3, active["unfinishedCount"])
    seriesMutation(current, "PauseSeries")
    assertEquals("Paused", family()["state"])
    assertEquals(3, (family()["upcoming"] as List<*>).size)
    assertTrue((family()["upcoming"] as List<*>).all { (it as Map<*, *>)["state"] == "Paused" })
    now += 6 * 86_400_000
    assertEquals("Ended", family()["state"])
    assertTrue((family()["upcoming"] as List<*>).isEmpty())
  }

  @Test
  fun familyFiltersRetainArchivedExceptionsAndTheirHistoryWithoutOtherFamilies() {
    val familyId = seriesCommand("history-family")["segmentId"] as String
    val first = protectedRows().filter { it.segmentId == familyId }.minBy { it.targetMs }
    request {
      engine.apply(
        mapOf(
          "kind" to "Postpone",
          "operationId" to "retained-exception",
          "occurrenceId" to first.occurrenceId,
          "expectedGeneration" to first.generation,
          "alarmAtMs" to now + 15 * 86_400_000,
        )
      )
    }
    now += 1_000
    val replacement =
      request {
        engine.apply(
          mapOf(
            "kind" to "EditSeries",
            "operationId" to "replacement-family",
            "segmentId" to familyId,
            "expectedRevision" to 1,
            "title" to "Current family",
            "eventStartMs" to now + 120_000,
            "alarmAtMs" to now + 120_000,
            "zoneId" to "UTC",
            "recurrence" to mapOf("frequency" to "daily", "interval" to 1, "zoneMode" to "pinned"),
          )
        )
      }
        as Map<*, *>
    seriesCommand("unrelated-family")
    fun page(view: String) =
      request { engine.query(mapOf("view" to view, "seriesId" to familyId), null) } as Map<*, *>
    val active = page("all")
    assertEquals(3, active["total"])
    assertTrue((active["items"] as List<*>).any { (it as Map<*, *>)["id"] == first.occurrenceId })
    assertTrue(
      (active["items"] as List<*>).all {
        (it as Map<*, *>)["segmentId"] in setOf(familyId, replacement["segmentId"])
      }
    )
    request {
      engine.apply(
        mapOf(
          "kind" to "Done",
          "operationId" to "complete-retained",
          "occurrenceId" to first.occurrenceId,
          "expectedRevision" to 1,
        )
      )
    }
    val completed = page("completed")
    assertEquals(1, completed["total"])
    assertEquals(1, completed["completedCount"])
    assertEquals(first.occurrenceId, ((completed["items"] as List<*>).single() as Map<*, *>)["id"])
    assertEquals(now, ((completed["items"] as List<*>).single() as Map<*, *>)["collectionAtMs"])
    val familyRecords = page("series")["items"] as List<*>
    assertEquals(3, familyRecords.size)
    assertEquals(
      true,
      (familyRecords.single { (it as Map<*, *>)["id"] == first.occurrenceId } as Map<*, *>)[
        "completed"],
    )
    assertTrue(
      familyRecords.all {
        (it as Map<*, *>)["segmentId"] in setOf(familyId, replacement["segmentId"])
      }
    )
    assertEquals(
      2,
      ((request { engine.queryRepeatFamilies() } as List<*>).first {
        (it as Map<*, *>)["seriesId"] == familyId
      } as Map<*, *>)["unfinishedCount"],
    )
    assertEquals(
      0,
      (request { engine.query(mapOf("view" to "all", "seriesId" to "missing-family"), null) }
        as Map<*, *>)["total"],
    )
  }

  @Test
  fun futureExceptionDoesNotKeepAnExhaustedOrdinaryFamilyActive() {
    val familyId = seriesCommand(count = 1)["segmentId"] as String
    val first = protectedRows().single()
    request {
      engine.apply(
        mapOf(
          "kind" to "Postpone",
          "operationId" to "last-exception",
          "occurrenceId" to first.occurrenceId,
          "expectedGeneration" to 1,
          "alarmAtMs" to now + 15 * 86_400_000,
        )
      )
    }
    val family = (request { engine.queryRepeatFamilies() } as List<*>).single() as Map<*, *>
    assertEquals("Ended", family["state"])
    assertTrue((family["upcoming"] as List<*>).isEmpty())
    assertEquals(1, family["unfinishedCount"])
    assertEquals("Scheduled", protectedRows().single().state)
    assertEquals(
      1,
      (request { engine.query(mapOf("view" to "all", "seriesId" to familyId), null) } as Map<*, *>)[
        "total"],
    )
  }

  @Test
  fun aPausedFamilyKeepsItsIndependentExceptionWithoutBecomingActive() {
    val familyId = seriesCommand(count = 5)["segmentId"] as String
    val first = protectedRows().minBy { it.targetMs }
    request {
      engine.apply(
        mapOf(
          "kind" to "Postpone",
          "operationId" to "paused-exception",
          "occurrenceId" to first.occurrenceId,
          "expectedGeneration" to 1,
          "alarmAtMs" to now + 15 * 86_400_000,
        )
      )
    }
    seriesMutation(familyId, "PauseSeries")
    val family = (request { engine.queryRepeatFamilies() } as List<*>).single() as Map<*, *>
    assertEquals("Paused", family["state"])
    assertEquals(3, (family["upcoming"] as List<*>).size)
    assertEquals("Scheduled", protectedRows().first { it.occurrenceId == first.occurrenceId }.state)
    assertEquals(3, family["unfinishedCount"])
  }

  @Test
  fun historyOrdersByCollectionActionBeforePaginationAndKeepsStableFallbacks() {
    request {
      val db = ContentDatabase.open(context)
      try {
        (0 until 55).reversed().forEach { n ->
          val id = "history-%02d".format(n)
          db
            .records()
            .insert(
              ReminderRecord(
                id,
                "Completed $n",
                now + (55 - n) * 60_000,
                now + (85 - n) * 60_000,
                now,
                now,
                completed = true,
                mode = "None",
              )
            )
          db.records().history(HistoryRecord("done-$n", id, "Done", now + n * 1_000, 1))
          db.records().history(HistoryRecord("later-stop-$n", id, "Stop", now + 1_000_000, 1))
        }
        db
          .records()
          .insert(
            ReminderRecord("skipped", "Skipped", now, now + 1_800_000, now, now, skipped = true)
          )
        db.records().history(HistoryRecord("skip-history", "skipped", "Skip", now + 55_000, 1))
        db
          .records()
          .insert(ReminderRecord("trash", "Trash", now, now + 1_800_000, now, now, deleted = true))
        db.records().history(HistoryRecord("delete-history", "trash", "Delete", now + 56_000, 1))
      } finally {
        db.close()
      }
    }
    val filter = mapOf("view" to "completed", "includeSkipped" to true)
    val first = request { engine.query(filter, null) } as Map<*, *>
    val rows = first["items"] as List<*>
    assertEquals(56, first["total"])
    assertEquals("skipped", (rows[0] as Map<*, *>)["id"])
    assertEquals(now + 55_000, (rows[0] as Map<*, *>)["recordedActionAtMs"])
    assertEquals("history-54", (rows[1] as Map<*, *>)["id"])
    assertEquals(now + 54_000, (rows[1] as Map<*, *>)["collectionAtMs"])
    assertEquals(now + 54_000, (rows[1] as Map<*, *>)["recordedActionAtMs"])
    val second = request { engine.query(filter, first["nextCursor"] as String) } as Map<*, *>
    assertEquals(
      56,
      (rows + (second["items"] as List<*>)).map { (it as Map<*, *>)["id"] }.distinct().size,
    )
    assertNull(second["nextCursor"])
    val deleted = request { engine.query(mapOf("view" to "deleted"), null) } as Map<*, *>
    assertEquals(
      now + 56_000,
      ((deleted["items"] as List<*>).single() as Map<*, *>)["collectionAtMs"],
    )
    assertEquals(
      now + 56_000,
      ((deleted["items"] as List<*>).single() as Map<*, *>)["recordedActionAtMs"],
    )
  }

  @Test
  fun historyUsesLatestMatchingActionAndStableIdsWhenActionEvidenceIsAbsent() {
    request {
      val db = ContentDatabase.open(context)
      try {
        listOf("fallback-b", "fallback-a", "latest").forEach { id ->
          db
            .records()
            .insert(
              ReminderRecord(
                id,
                id,
                now - 10_000,
                now + 1_790_000,
                now,
                now,
                completed = true,
                mode = "None",
              )
            )
        }
        db.records().history(HistoryRecord("old-done", "latest", "Done", now - 20_000, 1))
        db.records().history(HistoryRecord("new-done", "latest", "Done", now - 5_000, 1))
        db.records().history(HistoryRecord("later-snooze", "latest", "Snooze", now + 10_000, 1))
        db.records().history(HistoryRecord("same-time", "fallback-b", "Done", now - 10_000, 1))
      } finally {
        db.close()
      }
    }
    val page = request { engine.query(mapOf("view" to "completed"), null) } as Map<*, *>
    val rows = page["items"] as List<*>
    assertEquals(listOf("latest", "fallback-a", "fallback-b"), rows.map { (it as Map<*, *>)["id"] })
    assertEquals(now - 5_000, (rows[0] as Map<*, *>)["collectionAtMs"])
    assertEquals(now - 10_000, (rows[1] as Map<*, *>)["collectionAtMs"])
    assertEquals(now - 5_000, (rows[0] as Map<*, *>)["recordedActionAtMs"])
    assertNull((rows[1] as Map<*, *>)["recordedActionAtMs"])
    assertEquals(now - 10_000, (rows[2] as Map<*, *>)["recordedActionAtMs"])
  }

  @Test
  fun familyAndCivilTimeQueriesLeaveRegistrationsAndGenerationsUnchanged() {
    seriesCommand()
    val before = protectedRows()
    val registered = os.registered.size
    request {
      engine.queryRepeatFamilies()
      engine.convertTime(mapOf("zoneId" to "America/Los_Angeles", "local" to "2027-03-14T02:30:00"))
      engine.convertTime(mapOf("zoneId" to "US/Pacific", "instantMs" to now))
      engine.timeZones(now.toDouble())
    }
    assertEquals(before, protectedRows())
    assertEquals(registered, os.registered.size)
  }

  @Test
  fun listCatalogRetainsHistoricalAndDeletedCollections() {
    request {
      val db = ContentDatabase.open(context)
      try {
        listOf("Active", "History", "Trash only").forEach {
          db.records().insertList(ListRecord(it, it, ListNames.key(it), createdAtMs = now))
        }
        db
          .records()
          .insert(
            ReminderRecord(
              "active-list",
              "Active",
              now,
              now + 1_800_000,
              now - 1,
              now,
              listName = "Active",
              listId = "Active",
              definedAlarmAtMs = now - 1,
            )
          )
        db
          .records()
          .insert(
            ReminderRecord(
              "completed-list",
              "Completed",
              now,
              now + 1_800_000,
              now,
              now,
              completed = true,
              listName = "History",
              listId = "History",
            )
          )
        db
          .records()
          .insert(
            ReminderRecord(
              "deleted-list",
              "Deleted",
              now,
              now + 1_800_000,
              now,
              now,
              deleted = true,
              listName = "Trash only",
              listId = "Trash only",
            )
          )
        db
          .records()
          .insert(
            ReminderRecord(
              "duplicate-list",
              "Duplicate",
              now,
              now + 1_800_000,
              now,
              now,
              deleted = true,
              listName = "History",
              listId = "History",
            )
          )
        db
          .records()
          .insert(ReminderRecord("empty-list", "Unlisted", now, now + 1_800_000, now, now))
      } finally {
        db.close()
      }
    }
    val lists = request { engine.lists() } as List<*>
    assertEquals(listOf("Active", "History", "Trash only"), lists.map { (it as Map<*, *>)["name"] })
    assertEquals(listOf(1, 0, 0), lists.map { (it as Map<*, *>)["overdueCount"] })
    val deleted =
      request { engine.query(mapOf("view" to "deleted", "listId" to "Trash only"), null) }
        as Map<*, *>
    assertEquals(1, deleted["total"])
  }

  private fun createList(name: String, operation: String = "list:$name"): String {
    val result =
      request {
        engine.apply(mapOf("kind" to "CreateList", "name" to name, "operationId" to operation))
      }
        as Map<*, *>
    assertEquals("Applied", result["status"])
    return (result["list"] as Map<*, *>)["id"] as String
  }

  @Test
  fun noAlertRecurrenceCatchupAndLegacyRepairNeverInventMissedDelivery() {
    val created =
      request {
        engine.apply(
          mapOf(
            "kind" to "CreateSeries",
            "operationId" to "silent-series",
            "title" to "Quiet task",
            "mode" to "None",
            "eventStartMs" to now + 60_000,
            "alarmAtMs" to now + 60_000,
            "zoneId" to "UTC",
            "recurrence" to
              mapOf("frequency" to "daily", "interval" to 1, "count" to 12, "zoneMode" to "pinned"),
          )
        )
      }
        as Map<*, *>
    assertNotNull(created["segmentId"])
    now += 7 * 86_400_000
    recoverNow()
    val rows = protectedRows()
    assertTrue(rows.size >= 9)
    assertTrue(rows.all { it.state == "NoAlert" })
    val legacy = rows.minBy { it.targetMs }
    val contentBefore = request {
      val db = ContentDatabase.open(context)
      try {
        db
          .records()
          .history(
            HistoryRecord(
              "legacy-stop-note",
              legacy.occurrenceId,
              "Edit",
              now - 1,
              legacy.generation,
            )
          )
        db.records().all() to db.records().history(legacy.occurrenceId)
      } finally {
        db.close()
      }
    }
    request {
      val db = OperationalDatabase.open(context)
      try {
        db.records().put(legacy.copy(state = "Missed"))
      } finally {
        db.close()
      }
    }
    recoverNow()
    recoverNow()
    assertEquals(legacy, protectedRows().single { it.occurrenceId == legacy.occurrenceId })
    assertEquals(
      contentBefore,
      request {
        val db = ContentDatabase.open(context)
        try {
          db.records().all() to db.records().history(legacy.occurrenceId)
        } finally {
          db.close()
        }
      },
    )
    val overdue = request { engine.query(mapOf("view" to "overdue"), null) } as Map<*, *>
    assertEquals(7, overdue["total"])
    val issues =
      request { engine.query(mapOf("view" to "agenda", "deliveryIssuesOnly" to true), null) }
        as Map<*, *>
    assertEquals(0, issues["total"])
    assertTrue(os.registered.isEmpty())
    assertNull(shadowOf(RuntimeEnvironment.getApplication()).nextStartedService)
  }

  @Test
  fun deliveryIssuesFilterRunsBeforePaginationAndExcludesStoppedNotifiedAndNoAlert() {
    request {
      val db = ContentDatabase.open(context)
      val protected = OperationalDatabase.open(context)
      try {
        repeat(60) { index ->
          val id = "ordinary-$index"
          db
            .records()
            .insert(
              ReminderRecord(id, id, now - 60_000 + index, now + 1_800_000, now + 86_400_000, now)
            )
          protected
            .records()
            .put(AlertRecord(id, now - 1, 1, if (index % 2 == 0) "Stopped" else "Notified"))
        }
        repeat(55) { index ->
          val id = "issue-%02d".format(index)
          db
            .records()
            .insert(
              ReminderRecord(id, id, now + index * 60_000, now + 5_400_000, now + 86_400_000, now)
            )
          protected
            .records()
            .put(
              AlertRecord(
                id,
                now + 60_000,
                1,
                listOf("Missed", "TimedOut", "Interrupted", "Blocked", "Failed")[index % 5],
              )
            )
        }
        db
          .records()
          .insert(
            ReminderRecord(
              "silent",
              "Silent",
              now,
              now + 1_800_000,
              now + 86_400_000,
              now,
              mode = "None",
            )
          )
        protected.records().put(AlertRecord("silent", now - 1, 1, "Missed", mode = "None"))
      } finally {
        db.close()
        protected.close()
      }
    }
    val filter = mapOf("view" to "agenda", "deliveryIssuesOnly" to true)
    val first = request { engine.query(filter, null) } as Map<*, *>
    assertEquals(55, first["total"])
    assertEquals(50, (first["items"] as List<*>).size)
    assertTrue(
      (first["items"] as List<*>).all { (it as Map<*, *>)["id"].toString().startsWith("issue-") }
    )
    val second = request { engine.query(filter, first["nextCursor"] as String) } as Map<*, *>
    assertEquals(5, (second["items"] as List<*>).size)
    assertNull(second["nextCursor"])
  }

  @Test
  fun listRenameIsMetadataOnlyAndCommandsRejectDuplicateAndStaleIdentity() {
    val list = createList(" Work ")
    val first =
      request {
        engine.apply(
          mapOf(
            "kind" to "Create",
            "operationId" to "listed",
            "title" to "Listed",
            "alarmAtMs" to now + 60_000,
            "listId" to list,
          )
        )
      }
        as Map<String, Any?>
    val before = protectedRows()
    val registered = os.registered.size
    val renamed =
      request {
        engine.apply(
          mapOf(
            "kind" to "RenameList",
            "operationId" to "rename",
            "listId" to list,
            "expectedRevision" to 1,
            "name" to "Errands",
          )
        )
      }
        as Map<*, *>
    assertEquals("Applied", renamed["status"])
    assertEquals(before, protectedRows())
    assertEquals(registered, os.registered.size)
    val record = request { engine.occurrence(id(first)) } as Map<*, *>
    assertEquals("Errands", record["listName"])
    assertEquals(1L, record["revision"])
    assertEquals(
      1,
      (request { engine.query(mapOf("view" to "agenda", "listName" to "Errands"), null) }
        as Map<*, *>)["total"],
    )
    assertEquals(
      0,
      (request { engine.query(mapOf("view" to "agenda", "listName" to "Work"), null) }
        as Map<*, *>)["total"],
    )
    val duplicate =
      request {
        engine.apply(
          mapOf("kind" to "CreateList", "operationId" to "duplicate", "name" to " errands ")
        )
      }
        as Map<*, *>
    assertEquals("Rejected", duplicate["status"])
    val stale =
      request {
        engine.apply(
          mapOf(
            "kind" to "RemoveList",
            "operationId" to "stale-remove",
            "listId" to list,
            "expectedRevision" to 1,
          )
        )
      }
        as Map<*, *>
    assertEquals("STALE_REVISION", stale["errorCode"])
    val retry =
      request {
        engine.apply(
          mapOf(
            "kind" to "RenameList",
            "operationId" to "rename",
            "listId" to list,
            "expectedRevision" to 1,
            "name" to "Errands",
          )
        )
      }
        as Map<*, *>
    assertEquals("Applied", retry["status"])
    val noList =
      request { engine.query(mapOf("view" to "agenda", "listId" to null), null) } as Map<*, *>
    assertEquals(0, noList["total"])
    assertEquals(
      1,
      (request { engine.query(mapOf("view" to "agenda", "listId" to list), null) } as Map<*, *>)[
        "total"],
    )
  }

  @Test
  fun removingListClearsRetainedTemplatesAndContentWithoutChangingAlertTargets() {
    val list = createList("Projects")
    val initial =
      request {
        engine.apply(
          mapOf(
            "kind" to "CreateSeries",
            "operationId" to "listed-series",
            "title" to "Recurring",
            "eventStartMs" to now + 60_000,
            "alarmAtMs" to now + 60_000,
            "zoneId" to "UTC",
            "listId" to list,
            "recurrence" to
              mapOf("frequency" to "daily", "interval" to 1, "count" to 8, "zoneMode" to "pinned"),
          )
        )
      }
        as Map<*, *>
    val firstSegment = initial["segmentId"] as String
    val exception = protectedRows().minBy { it.targetMs }
    request {
      engine.apply(
        mapOf(
          "kind" to "Postpone",
          "operationId" to "listed-exception",
          "occurrenceId" to exception.occurrenceId,
          "expectedGeneration" to exception.generation,
          "alarmAtMs" to now + 10 * 86_400_000,
        )
      )
    }
    val replacement =
      request {
        engine.apply(
          mapOf(
            "kind" to "EditSeries",
            "operationId" to "listed-replacement",
            "segmentId" to firstSegment,
            "expectedRevision" to 1,
            "title" to "Current",
            "eventStartMs" to now + 120_000,
            "alarmAtMs" to now + 120_000,
            "zoneId" to "UTC",
            "listId" to list,
            "recurrence" to
              mapOf("frequency" to "daily", "interval" to 1, "count" to 8, "zoneMode" to "pinned"),
          )
        )
      }
        as Map<*, *>
    val currentSegment = replacement["segmentId"] as String
    seriesMutation(currentSegment, "PauseSeries")
    val completed =
      request {
        engine.apply(
          mapOf(
            "kind" to "Create",
            "operationId" to "completed-listed",
            "title" to "Completed",
            "alarmAtMs" to now + 60_000,
            "listId" to list,
          )
        )
      }
        as Map<String, Any?>
    val completedId = id(completed)
    request {
      engine.apply(
        mapOf(
          "kind" to "Done",
          "operationId" to "done-listed",
          "occurrenceId" to completedId,
          "expectedRevision" to 1,
        )
      )
    }
    request {
      engine.apply(
        mapOf(
          "kind" to "Delete",
          "operationId" to "trash-listed",
          "occurrenceId" to completedId,
          "expectedRevision" to 2,
        )
      )
    }
    val before = protectedRows()
    val registrations = os.registered.size
    val contentBefore =
      request {
        val db = ContentDatabase.open(context)
        try {
          db.records().all()
        } finally {
          db.close()
        }
      }
        as List<ReminderRecord>
    val seriesBefore =
      request {
        val db = ContentDatabase.open(context)
        try {
          db.records().series()
        } finally {
          db.close()
        }
      }
        as List<SeriesRecord>
    val historyBefore = request {
      val db = ContentDatabase.open(context)
      try {
        db.records().all().associate { it.id to db.records().history(it.id) }
      } finally {
        db.close()
      }
    }
    val result =
      request {
        engine.apply(
          mapOf(
            "kind" to "RemoveList",
            "operationId" to "remove-projects",
            "listId" to list,
            "expectedRevision" to 1,
          )
        )
      }
        as Map<*, *>
    assertEquals("Applied", result["status"])
    assertEquals(before, protectedRows())
    assertEquals(registrations, os.registered.size)
    request {
      val db = ContentDatabase.open(context)
      try {
        assertTrue(db.records().lists().isEmpty())
        db.records().all().forEach { after ->
          val previous = contentBefore.single { it.id == after.id }
          assertNull(after.listId)
          assertEquals("", after.listName)
          assertEquals(previous.revision + 1, after.revision)
          assertEquals(previous.completed, after.completed)
          assertEquals(previous.deleted, after.deleted)
          assertEquals(previous.skipped, after.skipped)
          assertEquals(previous.dueAtMs, after.dueAtMs)
          assertEquals(previous.definedAlarmAtMs, after.definedAlarmAtMs)
        }
        assertEquals(setOf("Archived", "Paused"), db.records().series().map { it.state }.toSet())
        db.records().series().forEach { after ->
          val previous = seriesBefore.single { it.id == after.id }
          assertNull(BackupCodec.decodeRecord(org.json.JSONObject(after.template)).listId)
          assertEquals(previous.revision + 1, after.revision)
          assertEquals(previous.rule, after.rule)
          assertEquals(previous.state, after.state)
        }
        assertEquals(
          historyBefore,
          db.records().all().associate { it.id to db.records().history(it.id) },
        )
      } finally {
        db.close()
      }
    }
    val invalid =
      request {
        engine.apply(
          mapOf(
            "kind" to "Create",
            "operationId" to "removed-id",
            "title" to "Stale",
            "alarmAtMs" to now + 60_000,
            "listId" to list,
          )
        )
      }
        as Map<*, *>
    assertEquals("Rejected", invalid["status"])
    assertEquals("listId", invalid["errorField"])
    val staleEdit =
      request {
        engine.apply(
          mapOf(
            "kind" to "Edit",
            "operationId" to "removed-list-editor",
            "occurrenceId" to completedId,
            "expectedRevision" to 3,
            "title" to "Stale content",
          )
        )
      }
        as Map<*, *>
    assertEquals("STALE_REVISION", staleEdit["errorCode"])
    val staleSeries =
      request {
        engine.apply(
          mapOf(
            "kind" to "EditSeries",
            "operationId" to "removed-list-series-editor",
            "segmentId" to currentSegment,
            "expectedRevision" to 2,
            "title" to "Stale repeat",
            "recurrence" to
              mapOf("frequency" to "daily", "interval" to 1, "count" to 8, "zoneMode" to "pinned"),
          )
        )
      }
        as Map<*, *>
    assertEquals("STALE_REVISION", staleSeries["errorCode"])
    assertEquals(before, protectedRows())
  }

  @Test
  fun backupListsPreserveIdentitiesSuffixCollisionsAndRetryWithoutDuplicates() {
    val local = createList("Work")
    val sourceList = ListRecord("imported-work", "work", "work", createdAtMs = now)
    val reminder =
      ReminderRecord(
        "imported-reminder",
        "Imported",
        now + 60_000,
        now + 1_860_000,
        now + 60_000,
        now,
        definedAlarmAtMs = now + 60_000,
        zoneId = "UTC",
        listName = "work",
        listId = sourceList.id,
      )
    val backup =
      BackupCodec.encode(
        listOf(reminder),
        mapOf(reminder.id to reminder.definedAlarmAtMs),
        emptyList(),
        now,
        lists = listOf(sourceList),
      )
    val preview = request { engine.previewImport(backup) } as Map<*, *>
    val listPreview = (preview["lists"] as List<*>).single() as Map<*, *>
    assertEquals("work (restored)", listPreview["restoredName"])
    assertEquals(true, listPreview["conflict"])
    request { engine.importBackup(backup, emptyList(), "list-import") }
    request { engine.importBackup(backup, emptyList(), "list-import") }
    val restored = request { engine.occurrence(reminder.id) } as Map<*, *>
    assertEquals(sourceList.id, restored["listId"])
    assertEquals("work (restored)", restored["listName"])
    assertEquals(2, (request { engine.lists() } as List<*>).size)
    val exported = BackupCodec.decode(request { engine.exportBackup() } as String)
    assertEquals(setOf(local, sourceList.id), exported.lists.map { it.id }.toSet())
    assertEquals(sourceList.id, exported.records.single().listId)
    val conflicting = sourceList.copy(id = local, name = "Old name", normalizedName = "old name")
    val sameIdBackup =
      BackupCodec.encode(emptyList(), emptyMap(), emptyList(), now, lists = listOf(conflicting))
    val sameIdPreview = request { engine.previewImport(sameIdBackup) } as Map<*, *>
    assertEquals(
      "Work",
      ((sameIdPreview["lists"] as List<*>).single() as Map<*, *>)["restoredName"],
    )
    request { engine.importBackup(sameIdBackup, emptyList(), "same-list-import") }
    assertEquals(2, (request { engine.lists() } as List<*>).size)
  }

  @Test
  fun trashUndoPreservesCompletedAndSkippedStatesAndRejectsStaleDeletionRevision() {
    val completedId = id(create("historical-trash"))
    request {
      engine.apply(
        mapOf(
          "kind" to "Done",
          "operationId" to "historical-done",
          "occurrenceId" to completedId,
          "expectedRevision" to 1,
        )
      )
    }
    request {
      engine.apply(
        mapOf(
          "kind" to "Delete",
          "operationId" to "historical-delete",
          "occurrenceId" to completedId,
          "expectedRevision" to 2,
        )
      )
    }
    val stale =
      request {
        engine.apply(
          mapOf(
            "kind" to "UndoDelete",
            "operationId" to "historical-stale-undo",
            "occurrenceId" to completedId,
            "expectedRevision" to 2,
          )
        )
      }
        as Map<*, *>
    assertEquals("STALE_REVISION", stale["errorCode"])
    request {
      engine.apply(
        mapOf(
          "kind" to "UndoDelete",
          "operationId" to "historical-undo",
          "occurrenceId" to completedId,
          "expectedRevision" to 3,
        )
      )
    }
    val completed = request { engine.occurrence(completedId) } as Map<*, *>
    assertEquals(true, completed["completed"])
    assertEquals(false, completed["deleted"])
    assertFalse(os.active.containsKey(completedId))

    request {
      engine.apply(
        mapOf(
          "kind" to "CreateSeries",
          "operationId" to "skipped-trash-series",
          "title" to "Skipped occurrence",
          "eventStartMs" to now + 120_000,
          "alarmAtMs" to now + 120_000,
          "zoneId" to "UTC",
          "recurrence" to
            mapOf("frequency" to "daily", "interval" to 1, "count" to 3, "zoneMode" to "pinned"),
        )
      )
    }
    val skippedId =
      protectedRows().filter { it.segmentId != null }.minBy { it.targetMs }.occurrenceId
    request {
      engine.apply(
        mapOf(
          "kind" to "Skip",
          "operationId" to "historical-skip",
          "occurrenceId" to skippedId,
          "expectedRevision" to 1,
        )
      )
    }
    request {
      engine.apply(
        mapOf(
          "kind" to "Delete",
          "operationId" to "skipped-delete",
          "occurrenceId" to skippedId,
          "expectedRevision" to 2,
        )
      )
    }
    request {
      engine.apply(
        mapOf(
          "kind" to "UndoDelete",
          "operationId" to "skipped-undo",
          "occurrenceId" to skippedId,
          "expectedRevision" to 3,
        )
      )
    }
    val skipped = request { engine.occurrence(skippedId) } as Map<*, *>
    assertEquals(false, skipped["completed"])
    assertEquals(true, skipped["skipped"])
    assertEquals(false, skipped["deleted"])
    assertEquals(true, skipped["exception"])
    assertFalse(os.active.containsKey(skippedId))
    assertEquals(
      1,
      (request { engine.query(mapOf("view" to "completed"), null) } as Map<*, *>)["total"],
    )
    assertEquals(
      2,
      (request { engine.query(mapOf("view" to "completed", "includeSkipped" to true), null) }
        as Map<*, *>)["total"],
    )
    assertEquals(
      0,
      (request { engine.query(mapOf("view" to "deleted"), null) } as Map<*, *>)["total"],
    )
  }

  private fun snapshot(
    sessionId: String,
    forAlarmWindow: Boolean = false,
  ): AlarmEngine.SessionSnapshot {
    val result = CompletableFuture<AlarmEngine.SessionSnapshot>()
    engine.sessionSnapshot(
      sessionId,
      { result.complete(it) },
      { result.completeExceptionally(AssertionError(it)) },
      forAlarmWindow = forAlarmWindow,
    )
    return result.get(20, TimeUnit.SECONDS)
  }

  private fun activeSession() =
    (request { engine.capabilities() } as Map<*, *>)["activeSessionId"] as String

  @Test
  fun appearanceWritesNeverChangeReminderTargetsGenerationsOrHistory() {
    val first = id(create("appearance-reminder"))
    action(first, "Snooze", 1, "appearance-snooze")
    val rows = protectedRows()
    val before = request { engine.occurrence(first) } as Map<*, *>
    request {
      engine.apply(
        mapOf(
          "kind" to "Settings",
          "expectedRevision" to 1,
          "operationId" to "appearance-settings",
          "atmosphere" to "evening",
          "theme" to "dark",
        )
      )
    }
    assertEquals(rows, protectedRows())
    assertEquals(before, request { engine.occurrence(first) })
    assertEquals("evening", (request { engine.settings() } as Map<*, *>)["atmosphere"])
  }

  @Test
  fun credentialCommittedMirrorFailureRetriesTheSameOperationWithoutAnotherRevision() {
    engine.close()
    var failMirror = false
    engine =
      AlarmEngine(
        context,
        os,
        { now },
        { 10_000L },
        beforeAppearanceWrite = { if (failMirror) throw java.io.IOException("fixture") },
      )
    request {
      engine.settings()
    } // Wait for unlocked initialization before injecting the write boundary.
    val first = id(create("mirror-reminder"))
    val rows = protectedRows()
    val command =
      mapOf(
        "kind" to "Settings",
        "expectedRevision" to 1,
        "operationId" to "mirror-settings",
        "atmosphere" to "sunrise",
        "theme" to "dark",
      )
    failMirror = true
    request {
      try {
        engine.apply(command)
        fail("DP failure must remain unacknowledged")
      } catch (_: java.io.IOException) {}
    }
    assertEquals(2L, (request { engine.settings() } as Map<*, *>)["revision"])
    request {
      val db = OperationalDatabase.open(context)
      try {
        assertEquals(AppearanceRecord(), db.records().appearance())
      } finally {
        db.close()
      }
    }
    failMirror = false
    assertEquals("Applied", (request { engine.apply(command) } as Map<*, *>)["status"])
    assertEquals(2L, (request { engine.settings() } as Map<*, *>)["revision"])
    assertEquals(rows, protectedRows())
    request {
      val db = OperationalDatabase.open(context)
      try {
        assertEquals(
          AppearanceRecord(atmosphere = "sunrise", theme = "dark"),
          db.records().appearance(),
        )
      } finally {
        db.close()
      }
    }
    assertNotNull(request { engine.occurrence(first) })
  }

  @Test
  fun unknownStoredAtmosphereFallsBackWithoutBeingOverwrittenByOtherPreferences() {
    request {
      val db = ContentDatabase.open(context)
      try {
        db.records().settings(SettingsRecord(atmosphere = "unknown-future-value", theme = "dark"))
      } finally {
        db.close()
      }
    }
    assertEquals("automatic", (request { engine.settings() } as Map<*, *>)["atmosphere"])
    request {
      engine.apply(
        mapOf(
          "kind" to "Settings",
          "expectedRevision" to 1,
          "operationId" to "unknown-setting",
          "vibration" to false,
        )
      )
    }
    request {
      val db = ContentDatabase.open(context)
      try {
        assertEquals("unknown-future-value", db.records().settings()!!.atmosphere)
        assertEquals("dark", db.records().settings()!!.theme)
      } finally {
        db.close()
      }
    }
    val invalid =
      request {
        engine.apply(
          mapOf(
            "kind" to "Settings",
            "expectedRevision" to 2,
            "operationId" to "invalid-atmosphere",
            "atmosphere" to "unknown",
          )
        )
      }
        as Map<*, *>
    assertEquals("Rejected", invalid["status"])
    assertEquals("atmosphere", invalid["errorField"])
  }

  @Test
  fun lockedDeliveryKeepsTheAuthoredTitleInTheWindowAndOutOfBothNotifications() {
    val reminder = id(create("locked-delivery", title = "给薄荷浇水"))
    val keyguard = shadowOf(context.getSystemService(android.app.KeyguardManager::class.java))
    keyguard.setIsDeviceLocked(true)
    try {
      now += 60_000
      fire(reminder)
      val (_, notification) = deliveryNotification()
      for (version in listOf(notification, notification.publicVersion)) {
        assertEquals(
          "Reminder",
          version.extras.getCharSequence(Notification.EXTRA_TITLE).toString(),
        )
        assertFalse(version.extras.toString().contains("给薄荷浇水"))
      }
      val session = activeSession()
      assertEquals("给薄荷浇水", snapshot(session, forAlarmWindow = true).members.single().second)
      assertEquals("Reminder", snapshot(session).members.single().second)
    } finally {
      keyguard.setIsDeviceLocked(false)
    }
  }

  @Test
  fun keyguardAfterFirstUnlockShowsTitlesOnlyInTheAlarmWindowWithoutChangingActions() {
    val first = id(create("locked-first"))
    val second = id(create("locked-second", title = "Water plants"))
    now += 60_000
    fire(first)
    val session = activeSession()
    val visible = snapshot(session)
    assertEquals("Private title", visible.members.single().second)
    val cached = visible.redacted("Reminder")
    assertEquals("Reminder", cached.members.single().second)
    assertTrue(cached.content.isEmpty())
    assertEquals(visible.members.single().first, cached.members.single().first)
    val keyguard = shadowOf(context.getSystemService(android.app.KeyguardManager::class.java))
    keyguard.setKeyguardLocked(true)
    try {
      assertTrue(context.getSystemService(UserManager::class.java).isUserUnlocked)
      assertEquals(
        "Private title",
        snapshot(session, forAlarmWindow = true).members.single().second,
      )
      fire(second)
      val hidden = snapshot(session)
      assertTrue(hidden.content.isEmpty())
      assertEquals(listOf("Reminder", "Reminder"), hidden.members.map { it.second })
      assertEquals(setOf(first, second), hidden.members.map { it.first.occurrenceId }.toSet())
      assertTrue(hidden.members.all { it.first.generation == 1L && it.first.sessionId == session })
      val window = snapshot(session, forAlarmWindow = true)
      assertTrue(window.content.isEmpty())
      assertEquals(hidden.members.map { it.first }, window.members.map { it.first })
      assertEquals(
        mapOf(first to "Private title", second to "Water plants"),
        window.members.associate { it.first.occurrenceId to it.second },
      )
      action(first, "Stop", 1, "locked-stop")
      assertEquals(second, snapshot(session).members.single().first.occurrenceId)
    } finally {
      keyguard.setKeyguardLocked(false)
    }
    keyguard.setIsDeviceLocked(true)
    try {
      assertTrue(snapshot(session).content.isEmpty())
      assertEquals("Reminder", snapshot(session).members.single().second)
      assertEquals(
        "Water plants",
        snapshot(session, forAlarmWindow = true).members.single().second,
      )
    } finally {
      keyguard.setIsDeviceLocked(false)
    }
    assertEquals("Water plants", snapshot(session).members.single().second)
    assertEquals("Completed", protectedRows().single { it.occurrenceId == first }.state)
  }

  @Test
  fun optedInPrivacySurvivesRestartAndRedactsALateProjectionWithoutChangingMembers() {
    val command =
      mapOf(
        "kind" to "Settings",
        "expectedRevision" to 1,
        "operationId" to "alarm-title-privacy",
        "hideAlarmTitlesWhenLocked" to true,
      )
    val applied = request { engine.apply(command) }
    engine.close()
    engine = AlarmEngine(context, os, { now }, { 10_000L })
    assertEquals(applied, request { engine.apply(command) })
    val settings = request { engine.settings() } as Map<*, *>
    assertEquals(true, settings["hideAlarmTitlesWhenLocked"])
    assertEquals(2L, settings["revision"])
    assertFalse((request { engine.exportBackup() } as String).contains("hideAlarmTitlesWhenLocked"))

    val first = id(create("private-group-one", title = "Private milk order"))
    val second = id(create("private-group-two", title = "Private appointment"))
    now += 60_000
    fire(first)
    val session = activeSession()
    val keyguard = shadowOf(context.getSystemService(android.app.KeyguardManager::class.java))
    keyguard.setKeyguardLocked(true)
    try {
      assertEquals("Reminder", snapshot(session, forAlarmWindow = true).members.single().second)
      fire(second)
      val hidden = snapshot(session, forAlarmWindow = true)
      assertEquals(listOf("Reminder 1", "Reminder 2"), hidden.members.map { it.second })
      assertEquals(setOf(first, second), hidden.members.map { it.first.occurrenceId }.toSet())
      assertTrue(hidden.content.isEmpty())

      keyguard.setKeyguardLocked(false)
      val unlocked = snapshot(session, forAlarmWindow = true)
      assertEquals(
        setOf("Private milk order", "Private appointment"),
        unlocked.members.map { it.second }.toSet(),
      )
      keyguard.setKeyguardLocked(true)
      assertEquals(hidden.members, unlocked.forWindow(context, true).members)
      assertEquals(hidden.members, unlocked.forWindow(context, null).members)
      assertTrue(unlocked.forWindow(context, true).content.isEmpty())
      assertTrue(
        unlocked.copy(hideAlarmTitlesWhenLocked = null).forWindow(context, false).content.isEmpty()
      )
      action(second, "Stop", 1, "privacy-done-second")
      assertEquals(
        first,
        snapshot(session, forAlarmWindow = true).members.single().first.occurrenceId,
      )
      assertEquals("Completed", protectedRows().single { it.occurrenceId == second }.state)
    } finally {
      keyguard.setKeyguardLocked(false)
    }
  }

  @Test
  fun plainIsOptInAndCapturedBeforeUnlockWithoutAddingNotificationArtwork() {
    val first = id(create("plain-alarm"))
    val rows = protectedRows()
    val before = request { engine.occurrence(first) }
    assertEquals("automatic", (request { engine.settings() } as Map<*, *>)["atmosphere"])
    val change =
      mapOf(
        "kind" to "Settings",
        "expectedRevision" to 1,
        "operationId" to "plain-settings",
        "atmosphere" to "plain",
        "theme" to "system",
      )
    repeat(2) { request { engine.apply(change) } }
    assertEquals("plain", (request { engine.settings() } as Map<*, *>)["atmosphere"])
    assertEquals(rows, protectedRows())
    assertEquals(before, request { engine.occurrence(first) })
    engine.close()
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(false)
    var dark = true
    engine = AlarmEngine(context, os, { now }, { 10_000L }, systemDark = { dark })
    now += 60_000
    fire(first)
    val session = activeSession()
    val notification = deliveryNotification().second
    dark = false
    val controls = snapshot(session, forAlarmWindow = true)
    assertEquals("plain", controls.atmosphere)
    assertEquals("dark", controls.theme)
    assertEquals("Reminder", controls.members.single().second)
    assertTrue(controls.content.isEmpty())
    for (version in listOf(notification, notification.publicVersion)) {
      assertNull(version.getLargeIcon())
      assertEquals(com.remilo.alarm.R.drawable.ic_remilo_notification, version.smallIcon.resId)
      assertEquals(listOf("Mark as done", "Postpone"), version.actions.map { it.title.toString() })
    }
    assertEquals(
      "plain",
      shadowOf(notification.contentIntent).savedIntent.getStringExtra("atmosphere"),
    )
  }

  @Test
  fun directBootUsesTheSavedManualGlobalPairAndOnlyGenericContent() {
    val first = id(create("themed-direct-boot"))
    request {
      engine.apply(
        mapOf(
          "kind" to "Settings",
          "expectedRevision" to 1,
          "operationId" to "boot-appearance",
          "atmosphere" to "evening",
          "theme" to "dark",
        )
      )
    }
    engine.close()
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(false)
    engine = AlarmEngine(context, os, { now }, { 10_000L }, systemDark = { false })
    now += 60_000
    fire(first)
    val (_, notification) = deliveryNotification()
    val controls = snapshot(activeSession())
    val window = snapshot(controls.id, forAlarmWindow = true)
    assertEquals("Reminder", window.members.single().second)
    assertTrue(window.content.isEmpty())
    assertEquals("evening", controls.atmosphere)
    assertEquals("dark", controls.theme)
    for (version in listOf(notification, notification.publicVersion)) {
      assertEquals(Notification.COLOR_DEFAULT, version.color)
      assertEquals(com.remilo.alarm.R.drawable.ic_remilo_notification, version.smallIcon.resId)
      assertEquals(com.remilo.alarm.R.drawable.ic_agenda_evening_dark, version.getLargeIcon().resId)
    }
    val loading = shadowOf(notification.contentIntent).savedIntent
    assertEquals("evening", loading.getStringExtra("atmosphere"))
    assertEquals("dark", loading.getStringExtra("brightness"))
    assertEquals("Reminder", controls.members.single().second)
    assertTrue(controls.content.isEmpty())
    assertEquals(
      "Reminder",
      notification.publicVersion.extras.getCharSequence(Notification.EXTRA_TITLE).toString(),
    )
    assertEquals(
      listOf("Mark as done", "Postpone"),
      notification.publicVersion.actions.map { it.title.toString() },
    )
    assertFalse(notification.publicVersion.extras.toString().contains("Private title"))
    action(first, "Stop", 1, "themed-boot-stop")
    assertEquals("Completed", protectedRows().single().state)
  }

  @Test
  fun nativeSessionFreezesItsPairAcrossChangesArrivalsRemovalAndUnlock() {
    engine.close()
    var dark = true
    var zone = java.time.ZoneId.of("America/Los_Angeles")
    now = java.time.Instant.parse("2026-10-09T13:59:00Z").toEpochMilli()
    engine =
      AlarmEngine(
        context,
        os,
        { now },
        { 10_000L },
        appearanceZone = { zone },
        systemDark = { dark },
      )
    val first = id(create("frozen-first"))
    now += 60_000
    fire(first)
    val session = activeSession()
    val initial = deliveryNotification().second
    assertEquals(com.remilo.alarm.R.drawable.ic_agenda_sunrise_dark, initial.getLargeIcon().resId)
    engine.audioStarted(session, 9_000L)
    assertEquals("sunrise", snapshot(session).atmosphere)
    assertEquals("dark", snapshot(session).theme)
    dark = false
    zone = java.time.ZoneId.of("Asia/Shanghai")
    request {
      engine.apply(
        mapOf(
          "kind" to "Settings",
          "expectedRevision" to 1,
          "operationId" to "frozen-preferences",
          "atmosphere" to "sky",
          "theme" to "light",
        )
      )
    }
    now += 3_600_000
    val second = id(create("frozen-second"))
    now += 60_000
    fire(second)
    val group = deliveryNotification().second
    for (version in listOf(group, group.publicVersion)) {
      assertEquals(initial.getLargeIcon().resId, version.getLargeIcon().resId)
    }
    assertEquals(session, activeSession())
    action(first, "Stop", 1, "frozen-stop-first")
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(false)
    val generic = snapshot(session)
    assertEquals("sunrise", generic.atmosphere)
    assertEquals("dark", generic.theme)
    assertEquals(second, generic.members.single().first.occurrenceId)
    assertTrue(generic.content.isEmpty())
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(true)
    val unlocked = snapshot(session)
    assertEquals("sunrise", unlocked.atmosphere)
    assertEquals("dark", unlocked.theme)
    assertEquals("Private title", unlocked.content.getValue(second).title)
    request {
      val db = OperationalDatabase.open(context)
      try {
        assertEquals(309_000L, db.records().session(session)!!.deadlineElapsedMs)
      } finally {
        db.close()
      }
    }
    action(second, "Stop", 1, "frozen-stop-final")
    val third = id(create("new-session"))
    now += 60_000
    fire(third)
    val next = deliveryNotification().second
    assertEquals(com.remilo.alarm.R.drawable.ic_agenda_sky_light, next.getLargeIcon().resId)
    assertNotEquals(session, activeSession())
    assertEquals("sky", snapshot(activeSession()).atmosphere)
    assertEquals("light", snapshot(activeSession()).theme)
  }

  @Test
  fun publicRingingNotificationRedactsPrivateContentButKeepsGenerationSafeControls() {
    val first = id(create("public-notification"))
    now += 60_000
    fire(first)
    val (_, notification) = deliveryNotification()
    assertEquals(
      "Private title",
      notification.extras.getCharSequence(Notification.EXTRA_TITLE).toString(),
    )
    assertEquals(
      "Reminder",
      notification.publicVersion.extras.getCharSequence(Notification.EXTRA_TITLE).toString(),
    )
    assertEquals(
      listOf("Mark as done", "Postpone"),
      notification.publicVersion.actions.map { it.title.toString() },
    )
    assertFalse(notification.publicVersion.extras.toString().contains("Private title"))
  }

  @Test
  fun identifiedTestAlarmRetriesKeepTheOriginalReminderAndInstant() {
    val first = request { engine.testAlarm("identified-test") } as Map<*, *>
    val occurrence = first["occurrence"] as Map<*, *>
    now += 8_000
    val retry =
      (request { engine.testAlarm("identified-test") } as Map<*, *>)["occurrence"] as Map<*, *>
    assertEquals(occurrence["id"], retry["id"])
    assertEquals(occurrence["nextAlertMs"], retry["nextAlertMs"])
    assertEquals(1, (request { engine.query("all", null) } as Map<*, *>)["total"])
    assertEquals("Rejected", (request { engine.testAlarm(" ") } as Map<*, *>)["status"])
  }

  @Test
  fun overdueOnlyComposesWithAgendaMembershipAndDeliveryProblems() {
    val overdue = id(create("overdue-filter"))
    id(create("future-filter", 120_000))
    now += 61_000
    request {
      val db = OperationalDatabase.open(context)
      try {
        val row = db.records().find(overdue)!!
        db.records().put(row.copy(state = "Missed"))
      } finally {
        db.close()
      }
    }
    val page =
      request {
        engine.query(
          mapOf("view" to "agenda", "overdueOnly" to true, "deliveryIssuesOnly" to true),
          null,
        )
      }
        as Map<*, *>
    assertEquals(1, page["total"])
    assertEquals(mapOf("overdue" to 1), page["groups"])
    assertEquals(overdue, ((page["items"] as List<*>).single() as Map<*, *>)["id"])
  }

  @Test
  fun reopeningSkippedOccurrenceClearsSkippedAndPreservesRecordedSkipAndSiblingIdentity() {
    request {
      engine.apply(
        mapOf(
          "kind" to "CreateSeries",
          "operationId" to "reopen-skipped-series",
          "title" to "Skipped occurrence",
          "eventStartMs" to now + 120_000,
          "alarmAtMs" to now + 120_000,
          "zoneId" to "UTC",
          "recurrence" to
            mapOf("frequency" to "daily", "interval" to 1, "count" to 3, "zoneMode" to "pinned"),
        )
      )
    }
    val skippedId =
      protectedRows().filter { it.segmentId != null }.minBy { it.targetMs }.occurrenceId
    request {
      engine.apply(
        mapOf(
          "kind" to "Skip",
          "operationId" to "skip-to-reopen",
          "occurrenceId" to skippedId,
          "expectedRevision" to 1,
        )
      )
    }
    val siblings = protectedRows().filter { it.occurrenceId != skippedId }
    request {
      engine.apply(
        mapOf(
          "kind" to "Reopen",
          "operationId" to "reopen-skipped",
          "occurrenceId" to skippedId,
          "expectedRevision" to 2,
        )
      )
    }
    val reopened = request { engine.occurrence(skippedId) } as Map<*, *>
    assertEquals(false, reopened["skipped"])
    assertEquals(false, reopened["completed"])
    assertEquals(true, reopened["exception"])
    assertEquals("Scheduled", reopened["deliveryState"])
    assertEquals(siblings, protectedRows().filter { it.occurrenceId != skippedId })
    assertEquals(
      listOf("Skip", "Reopen"),
      (reopened["history"] as List<*>).map { (it as Map<*, *>)["kind"] },
    )
  }

  @Test
  fun invalidRestoreChoicesReturnRejectedWithoutCreatingAReceiptOrMutatingRecords() {
    create("restore-validation")
    val json = request { engine.exportBackup() } as String
    val before = protectedRows()
    val result =
      request { engine.importBackup(json, listOf("not-in-file"), "invalid-restore-choices") }
        as Map<*, *>
    assertEquals("Rejected", result["status"])
    assertEquals("copyIds", result["errorField"])
    assertEquals(before, protectedRows())
    request {
      val db = ContentDatabase.open(context)
      try {
        assertNull(db.records().receipt("invalid-restore-choices"))
        assertEquals(1, db.records().all().size)
      } finally {
        db.close()
      }
    }
  }

  @Test
  fun malformedBackupZoneReturnsRejectedBeforeAnyRestoreMutation() {
    create("restore-invalid-zone")
    val backup = org.json.JSONObject(request { engine.exportBackup() } as String)
    backup.getJSONArray("reminders").getJSONObject(0).put("zoneId", "Invalid/Sentinel")
    val before = protectedRows()
    val result =
      request { engine.importBackup(backup.toString(), emptyList(), "invalid-zone-restore") }
        as Map<*, *>
    assertEquals("Rejected", result["status"])
    assertEquals("INVALID_BACKUP", result["errorCode"])
    assertEquals(before, protectedRows())
    request {
      val db = ContentDatabase.open(context)
      try {
        assertNull(db.records().receipt("invalid-zone-restore"))
        assertEquals(1, db.records().all().size)
      } finally {
        db.close()
      }
    }
  }

  @Test
  fun committedRestoreRetryNeverReportsPrecommitRejection() {
    val sourceId = id(create("committed-restore-source"))
    val backup = request { engine.exportBackup() } as String
    assertEquals(
      "Applied",
      (request { engine.importBackup(backup, listOf(sourceId), "committed-restore") } as Map<*, *>)[
        "status"],
    )
    val committed = protectedRows()
    // Once the receipt exists, the supplied payload is no longer a new import.
    assertEquals(
      true,
      (request { engine.importBackup("malformed retry", emptyList(), "committed-restore") }
        as Map<*, *>)["retry"],
    )
    assertEquals(committed, protectedRows())

    val segmentId = seriesCommand("restore-replay-fixture", count = 2)["segmentId"] as String
    val alert = protectedRows().first { it.segmentId == segmentId }
    val original =
      request {
        val db = ContentDatabase.open(context)
        try {
          val segment = db.records().series(segmentId)!!
          db
            .records()
            .series(
              segment.copy(rule = "{}")
            ) // Validation-shaped replay fault, after a proven commit.
          db
            .records()
            .pending(
              PendingSchedule(
                "restore-replay",
                alert.occurrenceId,
                alert.targetMs,
                alert.generation + 1,
              )
            )
          segment
        } finally {
          db.close()
        }
      }
        as SeriesRecord
    val failure =
      assertThrows(java.util.concurrent.ExecutionException::class.java) {
        request { engine.importBackup(backup, listOf(sourceId), "committed-restore") }
      }
    assertEquals(
      "STORAGE_ERROR",
      failure.cause?.message,
    ) // Transport remains uncertain; no structured Rejected.
    request {
      val db = ContentDatabase.open(context)
      try {
        assertEquals("Import", db.records().receipt("committed-restore")?.kind)
        assertEquals(1, db.records().pending().size)
        db.records().series(original)
      } finally {
        db.close()
      }
    }
    assertEquals(
      true,
      (request { engine.importBackup(backup, listOf(sourceId), "committed-restore") } as Map<*, *>)[
        "retry"],
    )
    assertEquals(committed, protectedRows().filter { it.segmentId == null })
    request {
      val db = ContentDatabase.open(context)
      try {
        assertTrue(db.records().pending().isEmpty())
      } finally {
        db.close()
      }
    }
  }

  @Test
  fun languageChangePreservesRingingTargetsActionsAndPortableContent() {
    val reminder = id(create("language-fixture"))
    now += 60_000
    fire(reminder)
    val session = activeSession()
    deliveryNotification()
    engine.audioStarted(session, 9_000L)
    val before = snapshot(session)
    val rows = protectedRows()
    val registrations = os.registered.size
    val backup = request { engine.exportBackup() }
    val lifetime = request {
      val db = OperationalDatabase.open(context)
      try {
        db.records().session(session)
      } finally {
        db.close()
      }
    }
    val revision = (request { engine.settings() } as Map<*, *>)["revision"]
    val result =
      request {
        engine.apply(
          mapOf(
            "kind" to "Settings",
            "expectedRevision" to revision,
            "operationId" to "switch-language",
            "language" to "zh-Hans",
          )
        )
      }
        as Map<*, *>
    assertEquals("Applied", result["status"])
    val after = snapshot(session)
    assertEquals("zh-Hans", after.language)
    val mirroredBefore = requireNotNull(before.postponePreferences)
    val mirroredAfter = requireNotNull(after.postponePreferences)
    assertEquals(mirroredBefore.copy(revision = (revision as Number).toLong() + 1), mirroredAfter)
    assertEquals(
      before.copy(
        language = after.language,
        presentationRevision = after.presentationRevision,
        postponePreferences = mirroredAfter,
      ),
      after,
    )
    assertEquals(rows, protectedRows())
    assertEquals(registrations, os.registered.size)
    assertEquals(backup, request { engine.exportBackup() })
    request {
      val db = OperationalDatabase.open(context)
      try {
        assertEquals(lifetime, db.records().session(session))
      } finally {
        db.close()
      }
    }
    assertEquals("Private title", after.members.single().second)
    assertEquals(
      "Applied",
      action(reminder, "Stop", rows.single().generation, "captured-language-done")["status"],
    )
  }

  @Test
  fun localeServiceFailureDoesNotBlockAnExistingAlarmBeforeUnlock() {
    val reminder = id(create("locale-failure-fixture"))
    request {
      val db = OperationalDatabase.open(context)
      try {
        db.records().language(LanguageRecord(preference = "en", pendingProjection = true))
      } finally {
        db.close()
      }
    }
    engine.close()
    context.getSystemService(android.app.LocaleManager::class.java).applicationLocales =
      android.os.LocaleList.getEmptyLocaleList()
    shadowOf(context.getSystemService(UserManager::class.java)).setUserUnlocked(false)
    engine =
      AlarmEngine(
        context,
        os,
        { now },
        { 10_000L },
        beforeLanguageProjection = { throw IllegalStateException("injected") },
      )
    now += 60_000
    fire(reminder)
    assertEquals("Alerting", protectedRows().single().state)
    assertEquals("Reminder", snapshot(activeSession()).members.single().second)
    val notification = deliveryNotification().second
    assertFalse(notification.extras.toString().contains("Private title"))
  }

  private fun reviewCommand(vararg entries: Pair<String, Any?>): Map<*, *> =
    request {
      engine.apply(mapOf("operationId" to java.util.UUID.randomUUID().toString(), *entries))
    }
      as Map<*, *>

  private fun readOccurrence(id: String) = request { engine.occurrence(id) } as Map<*, *>

  private fun renameSeries(segment: String, changeSchedule: Boolean = false) =
    reviewCommand(
      "kind" to "EditSeries",
      "segmentId" to segment,
      "expectedRevision" to 1,
      "title" to "Renamed series",
      "recurrence" to
        mapOf(
          "frequency" to "daily",
          "interval" to if (changeSchedule) 2 else 1,
          "count" to 6,
          "zoneMode" to "pinned",
        ),
    )

  @Test
  fun renamingSeriesPreservesPostponedSkippedAndCompletedDates() {
    val segment = seriesCommand()["segmentId"] as String
    val first = protectedRows().minBy { it.targetMs }
    reviewCommand(
      "kind" to "Postpone",
      "occurrenceId" to first.occurrenceId,
      "expectedGeneration" to 1,
      "alarmAtMs" to now + 3_600_000,
    )
    val next = protectedRows().filter { !it.exception }.sortedBy { it.targetMs }
    reviewCommand("kind" to "Skip", "occurrenceId" to next[0].occurrenceId, "expectedRevision" to 1)
    reviewCommand("kind" to "Done", "occurrenceId" to next[1].occurrenceId, "expectedRevision" to 1)
    val before = os.active.toMap()
    assertEquals(segment, renameSeries(segment)["segmentId"])
    assertEquals(before, os.active)
    assertEquals("Postponed", readOccurrence(first.occurrenceId)["alertAdjustment"])
    assertEquals("Renamed series", readOccurrence(first.occurrenceId)["title"])
    assertEquals(true, readOccurrence(next[0].occurrenceId)["skipped"])
    assertEquals(true, readOccurrence(next[1].occurrenceId)["completed"])
    val unchangedDate = before.values.first { !it.exception }
    assertEquals("Renamed series", readOccurrence(unchangedDate.occurrenceId)["title"])
  }

  @Test
  fun retiredDatesNeverEnterSkippedHistoryOrReopen() {
    val segment = seriesCommand()["segmentId"] as String
    val first = protectedRows().minBy { it.targetMs }
    assertNotEquals(segment, renameSeries(segment, changeSchedule = true)["segmentId"])
    val completed =
      request { engine.query(mapOf("view" to "completed", "includeSkipped" to true), null) }
        as Map<*, *>
    assertEquals(0, completed["total"])
    assertEquals(
      "Rejected",
      reviewCommand(
        "kind" to "Reopen",
        "occurrenceId" to first.occurrenceId,
        "expectedRevision" to 1,
      )["status"],
    )
    assertEquals(1, os.active.values.count { it.targetMs == first.targetMs })
  }

  @Test
  fun aTitleEditDuringPauseDoesNotPreventThatDateFromResuming() {
    val segment = seriesCommand()["segmentId"] as String
    val first = protectedRows().minBy { it.targetMs }
    seriesMutation(segment, "PauseSeries")
    reviewCommand(
      "kind" to "Edit",
      "occurrenceId" to first.occurrenceId,
      "expectedRevision" to 1,
      "title" to "Special title",
    )
    assertNull(os.active[first.occurrenceId])
    seriesMutation(segment, "ResumeSeries", 2)
    assertNotNull(os.active[first.occurrenceId])
    assertEquals("Special title", readOccurrence(first.occurrenceId)["title"])
    seriesMutation(segment, "PauseSeries", 3)
    now += 3 * 86_400_000
    assertEquals(0, (request { engine.query("overdue", null) } as Map<*, *>)["total"])
    seriesMutation(segment, "ResumeSeries", 4)
    assertEquals(0, (request { engine.query("overdue", null) } as Map<*, *>)["total"])
    assertNull(os.active[first.occurrenceId])
  }

  @Test
  fun editingTheLastPausedDateKeepsResumeAvailable() {
    val segment = seriesCommand(count = 1)["segmentId"] as String
    val first = protectedRows().single()
    seriesMutation(segment, "PauseSeries")
    reviewCommand(
      "kind" to "Edit",
      "occurrenceId" to first.occurrenceId,
      "expectedRevision" to 1,
      "title" to "One date",
    )
    val family = (request { engine.queryRepeatFamilies() } as List<*>).single() as Map<*, *>
    assertEquals("Paused", family["state"])
    assertEquals(1, (family["upcoming"] as List<*>).size)
    seriesMutation(segment, "ResumeSeries", 2)
    assertEquals(first.targetMs, os.active[first.occurrenceId]?.targetMs)
  }

  @Test
  fun soundEditBetweenTargetAndCallbackCannotCancelTheAlarm() {
    val id = id(create())
    now += 61_000
    reviewCommand(
      "kind" to "Edit",
      "occurrenceId" to id,
      "expectedRevision" to 1,
      "sound" to "system",
    )
    fire(id)
    assertEquals("Alerting", readOccurrence(id)["deliveryState"])
  }

  @Test
  fun foregroundRefreshKeepsARecentNotificationCallbackEligible() {
    val id =
      id(
        reviewCommand(
          "kind" to "Create",
          "title" to "Notification",
          "mode" to "Notification",
          "alarmAtMs" to now + 60_000,
        )
          as Map<String, Any?>
      )
    now += 61_000
    val done = CompletableFuture<Unit>()
    engine.recover(preserveDueCallbacks = true) { done.complete(Unit) }
    done.get(20, TimeUnit.SECONDS)
    fire(id)
    assertEquals("Notified", readOccurrence(id)["deliveryState"])
  }

  @Test
  fun timeZoneChangeWhilePausedUpdatesRegistrationsOnResume() {
    val original = java.util.TimeZone.getDefault()
    try {
      java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone("UTC"))
      val start = now + 86_400_000
      val segment =
        reviewCommand(
          "kind" to "CreateSeries",
          "title" to "Floating series",
          "zoneId" to "UTC",
          "eventStartMs" to start,
          "alarmAtMs" to start,
          "recurrence" to mapOf("frequency" to "daily", "zoneMode" to "floating"),
        )["segmentId"]
          as String
      seriesMutation(segment, "PauseSeries")
      java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone("America/New_York"))
      recoverNow()
      seriesMutation(segment, "ResumeSeries", 2)
      assertEquals(start + 5 * 3_600_000, os.active.values.minOf { it.targetMs })
      assertTrue(os.active.values.all { it.resolvedZone == "America/New_York" })
    } finally {
      java.util.TimeZone.setDefault(original)
    }
  }

  @Test
  fun movingAnAlertIntoThePastUpdatesItsOverdueBoundary() {
    val original = java.util.TimeZone.getDefault()
    try {
      java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone("UTC"))
      val start = now + 3_600_000
      reviewCommand(
        "kind" to "CreateSeries",
        "title" to "Floating series",
        "zoneId" to "UTC",
        "eventStartMs" to start,
        "alarmAtMs" to start,
        "recurrence" to mapOf("frequency" to "daily", "zoneMode" to "floating"),
      )
      val first = protectedRows().minBy { it.targetMs }
      java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone("Asia/Tokyo"))
      recoverNow()
      val after = readOccurrence(first.occurrenceId)
      assertEquals(true, after["overdue"])
      assertEquals("Missed", after["deliveryState"])
      assertEquals(start - 9 * 3_600_000, after["alarmAtMs"])
      assertEquals(after["alarmAtMs"], after["overdueAtMs"])
    } finally {
      java.util.TimeZone.setDefault(original)
    }
  }

  @Test
  fun soundEditKeepsAnAlreadyRingingDelivery() {
    val id = id(create())
    now += 61_000
    fire(id)
    val before = readOccurrence(id)
    reviewCommand(
      "kind" to "Edit",
      "occurrenceId" to id,
      "expectedRevision" to 1,
      "sound" to "system",
    )
    val after = readOccurrence(id)
    assertEquals("Alerting", after["deliveryState"])
    assertEquals(before["generation"], after["generation"])
    assertEquals("system", after["sound"])
  }

  @Test
  fun aPostedNotificationKeepsItsOutcomeThroughUndoAndBackup() {
    val id =
      id(
        reviewCommand(
          "kind" to "Create",
          "title" to "Notification",
          "mode" to "Notification",
          "alarmAtMs" to now + 60_000,
        )
          as Map<String, Any?>
      )
    now += 61_000
    fire(id)
    reviewCommand("kind" to "Done", "occurrenceId" to id, "expectedRevision" to 1)
    reviewCommand("kind" to "Reopen", "occurrenceId" to id, "expectedRevision" to 2)
    assertEquals("Notified", readOccurrence(id)["deliveryState"])
    val backup = request { engine.exportBackup() } as String
    request { engine.importBackup(backup, listOf(id), "notification-restore") }
    val page = request { engine.query("agenda", null) } as Map<*, *>
    assertEquals(
      listOf("Notified", "Notified"),
      (page["items"] as List<*>).map { (it as Map<*, *>)["deliveryState"] },
    )
  }

  @Test
  fun restorePreviewIncludesPostponedAlertsFromPausedSeries() {
    val segment = seriesCommand()["segmentId"] as String
    val first = protectedRows().minBy { it.targetMs }
    reviewCommand(
      "kind" to "Postpone",
      "occurrenceId" to first.occurrenceId,
      "expectedGeneration" to 1,
      "alarmAtMs" to now + 3_600_000,
    )
    seriesMutation(segment, "PauseSeries")
    val backup = request { engine.exportBackup() } as String
    val preview = request { engine.previewImport(backup) } as Map<*, *>
    val family = (preview["items"] as List<*>).single() as Map<*, *>
    assertEquals(true, family["futureAlert"])
  }

  @Test
  fun restoringAPausedSeriesAfterItsNextDatesPassKeepsTheBreak() {
    val segment = seriesCommand()["segmentId"] as String
    val first = protectedRows().minBy { it.targetMs }
    seriesMutation(segment, "PauseSeries")
    reviewCommand(
      "kind" to "Edit",
      "occurrenceId" to first.occurrenceId,
      "expectedRevision" to 1,
      "title" to "My date",
    )
    val backup = request { engine.exportBackup() } as String
    val preview = request { engine.previewImport(backup) } as Map<*, *>
    assertEquals(false, ((preview["items"] as List<*>).single() as Map<*, *>)["futureAlert"])
    now += 3 * 86_400_000
    assertNull(request { engine.occurrence(first.occurrenceId) })
    val result =
      request { engine.importBackup(backup, listOf(segment), "paused-copy") } as Map<*, *>
    assertEquals(1, result["added"])
    assertEquals(0, (request { engine.query("overdue", null) } as Map<*, *>)["total"])
    val copy = protectedRows().first { it.segmentId != segment }.segmentId!!
    reviewCommand("kind" to "ResumeSeries", "segmentId" to copy, "expectedRevision" to 1)
    recoverNow()
    assertEquals(0, (request { engine.query("overdue", null) } as Map<*, *>)["total"])
    assertEquals(2, os.active.size)
    val expired = protectedRows().first { it.segmentId == copy && it.state == "PauseSkipped" }
    assertEquals(
      "Rejected",
      action(expired.occurrenceId, "Snooze", expired.generation, "expired")["status"],
    )
  }

  @Test
  fun restoringAPostponedNotificationKeepsTheDeliveredTargetAndOutcome() {
    val original = now + 60_000
    val id =
      id(
        reviewCommand(
          "kind" to "Create",
          "title" to "Notification",
          "mode" to "Notification",
          "alarmAtMs" to original,
        )
          as Map<String, Any?>
      )
    now = original
    fire(id)
    val postponed = now + 3_600_000
    reviewCommand(
      "kind" to "Postpone",
      "occurrenceId" to id,
      "expectedGeneration" to 1,
      "alarmAtMs" to postponed,
    )
    now = postponed + 1
    fire(id, 2)
    val backup = request { engine.exportBackup() } as String
    request { engine.importBackup(backup, listOf(id), "delivered-copy") }
    val page = request { engine.query("overdue", null) } as Map<*, *>
    assertEquals(2, page["total"])
    (page["items"] as List<*>).forEach {
      val row = it as Map<*, *>
      assertEquals("Notified", row["deliveryState"])
      assertEquals(original, row["alarmAtMs"])
      assertEquals(postponed, row["overdueAtMs"])
    }
  }

  @Test
  fun seriesRenamesUpdateVisibleNotificationsWithoutRepostingDismissedOnes() {
    shadowOf(context as Application)
      .grantPermissions(android.Manifest.permission.POST_NOTIFICATIONS)
    val manager = context.getSystemService(android.app.NotificationManager::class.java)
    val rule = mapOf("frequency" to "daily", "count" to 6, "zoneMode" to "pinned")
    val segment =
      reviewCommand(
        "kind" to "CreateSeries",
        "title" to "Series",
        "mode" to "Notification",
        "alarmAtMs" to now + 60_000,
        "zoneId" to "UTC",
        "recurrence" to rule,
      )["segmentId"]
        as String
    val first = protectedRows().minBy { it.targetMs }
    now = first.targetMs
    fire(first.occurrenceId)
    renameSeries(segment)
    val posted = manager.activeNotifications.single { it.tag == first.occurrenceId }
    assertEquals(
      "Renamed series",
      posted.notification.extras.getCharSequence(Notification.EXTRA_TITLE).toString(),
    )
    manager.cancel(first.occurrenceId, 1)
    reviewCommand(
      "kind" to "EditSeries",
      "segmentId" to segment,
      "expectedRevision" to 2,
      "title" to "New title",
      "recurrence" to rule,
    )
    assertFalse(manager.activeNotifications.any { it.tag == first.occurrenceId })
  }

  @Test
  fun notificationsRefreshTheirTitleOrClearAnObsoleteBlockedWarning() {
    shadowOf(context as Application)
      .grantPermissions(android.Manifest.permission.POST_NOTIFICATIONS)
    val manager = context.getSystemService(android.app.NotificationManager::class.java)
    val notification =
      id(
        reviewCommand(
          "kind" to "Create",
          "title" to "Original",
          "mode" to "Notification",
          "alarmAtMs" to now + 60_000,
        )
          as Map<String, Any?>
      )
    now += 61_000
    fire(notification)
    reviewCommand(
      "kind" to "Edit",
      "occurrenceId" to notification,
      "expectedRevision" to 1,
      "title" to "Renamed",
    )
    assertEquals(
      "Renamed",
      manager.activeNotifications
        .single { it.tag == notification }
        .notification
        .extras
        .getCharSequence(Notification.EXTRA_TITLE)
        .toString(),
    )
    val alarm = id(create("blocked-alarm"))
    now += 61_000
    fire(alarm)
    os.allowed = false
    reviewCommand(
      "kind" to "Postpone",
      "occurrenceId" to alarm,
      "expectedGeneration" to 1,
      "alarmAtMs" to now + 3_600_000,
    )
    assertTrue(manager.activeNotifications.any { it.tag == alarm })
    os.allowed = true
    recoverNow()
    assertEquals("Scheduled", readOccurrence(alarm)["deliveryState"])
    assertFalse(manager.activeNotifications.any { it.tag == alarm })
  }

  private class FakeRegistrar : AlarmRegistrar {
    var fail = false
    var allowed = true
    val registered = mutableListOf<AlertRecord>()
    val active = mutableMapOf<String, AlertRecord>()

    override fun canSchedule() = allowed

    override fun register(alert: AlertRecord) {
      if (fail) throw SecurityException()
      registered.add(alert)
      active[alert.occurrenceId] = alert
    }

    override fun cancel(alert: AlertRecord) {
      if (active[alert.occurrenceId]?.generation == alert.generation)
        active.remove(alert.occurrenceId)
    }
  }
}
