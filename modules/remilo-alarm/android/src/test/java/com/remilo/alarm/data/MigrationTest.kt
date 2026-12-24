package com.remilo.alarm.data

import android.app.Application
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import androidx.room.Room
import com.remilo.alarm.core.RecurrenceRule
import java.time.LocalDateTime
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class MigrationTest {
  @Test
  fun upgrading19GivesExistingTrashANewWindowWithoutChangingHistoryOrSettings() {
    val context = RuntimeEnvironment.getApplication()
    val name = "retention.db"
    legacy(context, "com.remilo.alarm.data.ContentDatabase", name, 19).use {
      it.execSQL(
        "INSERT INTO settings (id,revision,snoozeMinutes,tomorrowMorning,tomorrowAfternoon,tomorrowEvening,sound,vibration,theme,lastOperationId) VALUES ('app',4,15,600,840,1020,'system',0,'dark','saved')"
      )
      it.execSQL(
        "INSERT INTO reminders (id,title,eventStartMs,eventEndMs,dueAtMs,createdAtMs,completed,revision,deleted) VALUES ('old','Old',1000,2000,1000,500,0,7,1)"
      )
      it.execSQL(
        "INSERT INTO history (operationId,occurrenceId,kind,occurredAtMs,generation) VALUES ('trash','old','Delete',3000,2)"
      )
    }
    val before = System.currentTimeMillis()
    var start: Long? = null
    repeat(2) {
      val db = openContent(context, name)
      try {
        val dao = db.records()
        val saved = dao.settings()!!
        assertEquals(4L, saved.revision)
        assertEquals("dark", saved.theme)
        assertEquals(30, saved.trashDays)
        assertEquals(0, saved.completedDays)
        assertEquals(0, saved.routineHistoryDays)
        val row = dao.find("old")!!
        assertTrue(row.deleted)
        assertEquals(7L, row.revision)
        assertEquals(3000L, dao.history("old").single().occurredAtMs)
        val since = row.retentionSinceMs!!
        assertTrue(since in before..System.currentTimeMillis())
        if (start == null) start = since else assertEquals(start, since)
        assertTrue(dao.cleanupCandidateIds("2026-01-01", since - 1, null, null, null).isEmpty())
        assertEquals(
          "old",
          dao.cleanupCandidateIds("2026-01-01", since, null, null, null).single(),
        )
      } finally {
        db.close()
      }
    }
  }

  @Test
  fun upgrading18PreservesEqualUnknownTimesWithoutInventingAuthorship() {
    val context = RuntimeEnvironment.getApplication()
    val name = "legacy18.db"
    legacy(context, "com.remilo.alarm.data.ContentDatabase", name, 18).use {
      it.execSQL(
        "INSERT INTO reminders (id,title,eventStartMs,eventEndMs,dueAtMs,createdAtMs,completed,revision,definedAlarmAtMs) VALUES ('legacy','Equal',1000,1801000,1000,500,0,7,1000)"
      )
    }
    val db =
      Room.databaseBuilder(context, ContentDatabase::class.java, name)
        .allowMainThreadQueries()
        .addMigrations(*ContentDatabase.MIGRATIONS)
        .build()
    try {
      assertEquals(22, db.openHelper.readableDatabase.version)
      val r = db.records().find("legacy")!!
      assertEquals(1801000L, r.eventEndMs)
      assertEquals(7L, r.revision)
      assertNull(BackupCodec.record(r)["details"])
    } finally {
      db.close()
    }
    context.deleteDatabase(name)
  }

  @Test
  fun version18RetainsIndependentSilentAndHistoricalRowsAcrossTwoOpens() {
    val context = RuntimeEnvironment.getApplication()
    val name = "p9-mixed.db"
    legacy(context, "com.remilo.alarm.data.ContentDatabase", name, 18).use { raw ->
      raw.execSQL(
        "INSERT INTO reminders (id,title,eventStartMs,eventEndMs,dueAtMs,createdAtMs,completed,revision,definedAlarmAtMs,dueLinked,alarmLinked,mode,zoneId,segmentId,nominalSlot,exception) VALUES " +
          "('a','Independent',1000,1801000,2000,500,0,7,900,0,0,'None','UTC',NULL,NULL,0)," +
          "('b','Linked',3000,1803000,3000,500,1,8,3000,1,1,'Alarm','UTC','seg','1970-01-01T00:00:03',1)"
      )
      raw.execSQL(
        "INSERT INTO history (operationId,occurrenceId,kind,occurredAtMs,generation,targetMs) VALUES ('done','b','Done',3500,4,3000)"
      )
      val rule =
        RuleCodec.encode(
          RecurrenceRule(LocalDateTime.of(1970, 1, 1, 0, 0, 3), "daily", count = 5, zoneId = "UTC")
        )
      val template =
        JSONObject(
            BackupCodec.record(
              ReminderRecord(
                "template",
                "Linked",
                3000,
                1803000,
                3000,
                500,
                definedAlarmAtMs = 3000,
                zoneId = "UTC",
              )
            )
          )
          .apply { remove("details") }
      raw.execSQL(
        "INSERT INTO series (id,seriesId,template,rule,revision,state,createdAtMs) VALUES ('seg','family',?,?,5,'Paused',500)",
        arrayOf(template.toString(), rule),
      )
    }
    repeat(2) {
      val db = openContent(context, name)
      try {
        val dao = db.records()
        val rows = dao.all()
        assertEquals(listOf("a", "b"), rows.map { it.id })
        assertTrue(rows.all { it.details == null })
        val a = rows.first()
        assertEquals("None", a.mode)
        assertFalse(a.alarmLinked || a.dueLinked || a.completed)
        assertEquals(900L, a.definedAlarmAtMs)
        assertEquals(2000L, a.dueAtMs)
        val b = rows.last()
        assertTrue(b.completed && b.exception && b.alarmLinked && b.dueLinked)
        assertEquals(8L, b.revision)
        assertEquals("1970-01-01T00:00:03", b.nominalSlot)
        assertEquals("Paused", dao.series("seg")!!.state)
        val series = dao.series("seg")!!
        assertNull(series.changes)
        assertNull(BackupCodec.decodeRecord(JSONObject(series.template)).details)
        assertEquals(5, RuleCodec.decode(series.rule).count)
        assertEquals(3500L, dao.history("b").single().occurredAtMs)
        assertTrue(dao.pending().isEmpty())
      } finally {
        db.close()
      }
    }
  }

  @Test
  fun chooserCredentialVersion13PreservesPostponeHistoryAndAuthoredTimingThroughCurrentUpgrade() {
    val context = RuntimeEnvironment.getApplication()
    val name = "chooser-content-v13.db"
    legacy(context, "com.remilo.alarm.data.ContentDatabase", name, 13).use { raw ->
      raw.execSQL(
        "INSERT INTO reminders (id,title,eventStartMs,eventEndMs,dueAtMs,createdAtMs,completed,revision,definedAlarmAtMs,notes) VALUES ('postponed','Retained reminder',1000,2000,1500,500,0,7,1200,'Retained notes')"
      )
      raw.execSQL(
        "INSERT INTO history (operationId,occurrenceId,kind,occurredAtMs,generation,targetMs) VALUES ('postpone-history','postponed','Postpone',1300,8,99000)"
      )
    }
    val db =
      Room.databaseBuilder(context, ContentDatabase::class.java, name)
        .allowMainThreadQueries()
        .addMigrations(*ContentDatabase.MIGRATIONS)
        .build()
    try {
      val reminder = db.records().find("postponed")!!
      assertEquals("Retained reminder", reminder.title)
      assertEquals("Retained notes", reminder.notes)
      assertEquals(1000L, reminder.eventStartMs)
      assertEquals(2000L, reminder.eventEndMs)
      assertEquals(1500L, reminder.dueAtMs)
      assertEquals(1200L, reminder.definedAlarmAtMs)
      assertFalse(reminder.completed)
      assertEquals(7L, reminder.revision)
      val history = db.records().history("postponed").single()
      assertEquals("Postpone", history.kind)
      assertEquals(99000L, history.targetMs)
      assertEquals(8L, history.generation)
      assertEquals(ContentDatabase.VERSION, db.openHelper.readableDatabase.version)
    } finally {
      db.close()
      context.deleteDatabase(name)
    }
  }

  @Test
  fun protectedV7PostponeMigrationPreservesPendingAndSettledSnoozeReceipts() {
    val context = RuntimeEnvironment.getApplication().createDeviceProtectedStorageContext()
    legacy(context, "com.remilo.alarm.data.OperationalDatabase", "protected-v7-postpone.db", 7)
      .use { db ->
        db.execSQL(
          "INSERT INTO bulk_snooze_receipts VALUES ('pending','session','key',50000,650000,10,0)"
        )
        db.execSQL(
          "INSERT INTO bulk_snooze_receipts VALUES ('settled','session','other',60000,960000,15,1)"
        )
        db.execSQL("INSERT INTO bulk_snooze_members VALUES ('pending','one',7,8,'Pending')")
        db.execSQL("INSERT INTO bulk_snooze_members VALUES ('settled','two',2,3,'Blocked')")
      }
    val db =
      Room.databaseBuilder(context, OperationalDatabase::class.java, "protected-v7-postpone.db")
        .allowMainThreadQueries()
        .addMigrations(*OperationalDatabase.MIGRATIONS)
        .build()
    try {
      assertEquals(
        BulkSnoozeReceipt("pending", "session", "key", 50000, 650000, 10),
        db.records().bulkSnoozeReceipt("pending"),
      )
      assertEquals(
        BulkSnoozeReceipt("settled", "session", "other", 60000, 960000, 15, true),
        db.records().bulkSnoozeReceipt("settled"),
      )
      assertEquals(
        listOf(BulkSnoozeMember("pending", "one", 7, 8)),
        db.records().bulkSnoozeMembers("pending"),
      )
      assertEquals("Blocked", db.records().bulkSnoozeMembers("settled").single().status)
      assertNull(db.records().postponePreferences())
      val postpone =
        BulkSnoozeReceipt(
          "postpone",
          "session",
          "postpone-key",
          60000,
          999999,
          null,
          kind = "PostponeAll",
        )
      db.records().bulkSnoozeReceipt(postpone)
      assertEquals(postpone, db.records().bulkSnoozeReceipt("postpone"))
      val mirror =
        PostponePreferencesRecord(
          tomorrowMorning = 630,
          tomorrowAfternoon = 900,
          tomorrowEvening = 1080,
          revision = 17,
        )
      db.records().postponePreferences(mirror)
      assertEquals(mirror, db.records().postponePreferences())
      val columns = mutableListOf<String>()
      db.openHelper.readableDatabase.query("PRAGMA table_info(postpone_preferences)").use { cursor
        ->
        while (cursor.moveToNext()) columns.add(cursor.getString(1))
      }
      assertEquals(
        listOf("id", "tomorrowMorning", "tomorrowAfternoon", "tomorrowEvening", "revision"),
        columns,
      )
    } finally {
      db.close()
      context.deleteDatabase("protected-v7-postpone.db")
    }
  }

  @Test
  fun languageMigrationPreservesContentAndDropsLegacyAccount() {
    val context = RuntimeEnvironment.getApplication()
    legacy(context, "com.remilo.alarm.data.ContentDatabase", "language-migration.db", 12).use { db
      ->
      db.execSQL(
        "INSERT INTO settings VALUES ('app',9,10,600,840,1020,'remilo',1,'dark','retained','night')"
      )
      db.execSQL(
        "INSERT INTO calendar_connection VALUES ('google',5,1,'subject','owner@example.test','owned','Owned','UTC','Google account connected. Review Calendar setup to continue.')"
      )
      db.execSQL(
        "INSERT INTO reminders (id,title,eventStartMs,eventEndMs,dueAtMs,createdAtMs,completed,revision,notes) VALUES ('one','My title 标题',1000,2000,1500,500,0,7,'Private notes')"
      )
    }
    val db =
      Room.databaseBuilder(context, ContentDatabase::class.java, "language-migration.db")
        .allowMainThreadQueries()
        .addMigrations(*ContentDatabase.MIGRATIONS)
        .build()
    try {
      val settings = db.records().settings()!!
      assertEquals("en", settings.language)
      assertEquals(9L, settings.revision)
      assertEquals("dark", settings.theme)
      assertEquals("night", settings.atmosphere)
      assertEquals("My title 标题", db.records().find("one")!!.title)
      assertEquals("Private notes", db.records().find("one")!!.notes)
      assertEquals(7L, db.records().find("one")!!.revision)
      assertLocalSchema(db)
    } finally {
      db.close()
      context.deleteDatabase("language-migration.db")
    }
  }

  @Test
  fun protectedLanguageMigrationStoresOnlyEnglishAndReconciliationMetadata() {
    val context = RuntimeEnvironment.getApplication()
    legacy(context, "com.remilo.alarm.data.OperationalDatabase", "language-protected.db", 6).close()
    val db =
      Room.databaseBuilder(context, OperationalDatabase::class.java, "language-protected.db")
        .allowMainThreadQueries()
        .addMigrations(*OperationalDatabase.MIGRATIONS)
        .build()
    try {
      assertEquals(LanguageRecord(preference = "en"), db.records().language())
      val fields = LanguageRecord::class.java.declaredFields.map { it.name }.toSet()
      assertFalse(
        fields.any {
          it.contains("title", true) ||
            it.contains("notes", true) ||
            it.contains("args", true) ||
            it.contains("calendar", true)
        }
      )
    } finally {
      db.close()
      context.deleteDatabase("language-protected.db")
    }
  }

  @Test
  fun earlyUpgradePreservesVersionSixContentAndPendingAlarmState() {
    val context = RuntimeEnvironment.getApplication()
    legacy(context, "com.remilo.alarm.data.ContentDatabase", "calendar-migration.db", 6).use { db ->
      db.execSQL(
        "INSERT INTO reminders (id,title,eventStartMs,eventEndMs,dueAtMs,createdAtMs,completed,revision,notes) VALUES ('one','Private',1000,2000,1500,500,0,7,'Retained')"
      )
      db.execSQL("INSERT INTO history VALUES ('done','one','Done',600,2,1000)")
      db.execSQL(
        "INSERT INTO settings VALUES ('app',9,15,620,840,1040,'system',1,'dark','saved-settings','night')"
      )
      db.execSQL("INSERT INTO lists VALUES ('empty','Empty','empty',3,500)")
      db.execSQL("INSERT INTO purged_occurrences VALUES ('purged',NULL,NULL)")
      db.execSQL(
        "INSERT INTO pending_schedules (operationId,occurrenceId,targetMs,generation) VALUES ('pending','one',9000,8)"
      )
    }
    val db =
      Room.databaseBuilder(context, ContentDatabase::class.java, "calendar-migration.db")
        .allowMainThreadQueries()
        .addMigrations(*ContentDatabase.MIGRATIONS)
        .build()
    try {
      assertEquals("Retained", db.records().find("one")!!.notes)
      assertEquals(7L, db.records().find("one")!!.revision)
      assertEquals("Done", db.records().history("one").single().kind)
      assertEquals("night", db.records().settings()!!.atmosphere)
      assertEquals("Empty", db.records().list("empty")!!.name)
      assertNotNull(db.records().purged("purged"))
      assertEquals(8L, db.records().pending().single().generation)
      assertEquals(9000L, db.records().pending().single().targetMs)
      assertLocalSchema(db)
    } finally {
      db.close()
      context.deleteDatabase("calendar-migration.db")
    }
  }

  @Test
  fun purgeMigrationRetainsExistingTrashHistorySettingsAndLists() {
    val context = RuntimeEnvironment.getApplication()
    legacy(context, "com.remilo.alarm.data.ContentDatabase", "content-v5-purge.db", 5).use { db ->
      db.execSQL(
        "INSERT INTO reminders (id,title,eventStartMs,eventEndMs,dueAtMs,createdAtMs,completed,revision,deleted,notes) VALUES ('old','Private',1000,2000,1500,500,0,7,1,'Keep until confirmed')"
      )
      db.execSQL("INSERT INTO history VALUES ('trash','old','Delete',600,2,1000)")
      db.execSQL(
        "INSERT INTO settings VALUES ('app',9,15,620,840,1040,'system',1,'dark','saved-settings','night')"
      )
      db.execSQL("INSERT INTO lists VALUES ('empty','Empty','empty',3,500)")
    }
    val db =
      Room.databaseBuilder(context, ContentDatabase::class.java, "content-v5-purge.db")
        .allowMainThreadQueries()
        .addMigrations(*ContentDatabase.MIGRATIONS)
        .build()
    try {
      assertEquals("Keep until confirmed", db.records().find("old")!!.notes)
      assertTrue(db.records().find("old")!!.deleted)
      assertEquals(7L, db.records().find("old")!!.revision)
      assertEquals("Delete", db.records().history("old").single().kind)
      assertEquals("night", db.records().settings()!!.atmosphere)
      assertEquals("dark", db.records().settings()!!.theme)
      assertEquals("Empty", db.records().list("empty")!!.name)
      assertTrue(db.records().purged().isEmpty())
    } finally {
      db.close()
      context.deleteDatabase("content-v5-purge.db")
    }
  }

  @Test
  fun everyHistoricalContentSchemaUpgradesAndReopens() {
    val context = RuntimeEnvironment.getApplication()
    val name = "historical-content.db"
    try {
      for (version in 1..17) {
        legacy(context, "com.remilo.alarm.data.ContentDatabase", name, version).use {
          it.execSQL(
            "INSERT INTO reminders (id,title,eventStartMs,eventEndMs,dueAtMs,createdAtMs,completed,revision) " +
              "VALUES ('one','Reminder $version',1000,2000,1500,500,0,7)"
          )
        }
        repeat(2) {
          openContent(context, name).withDatabase { db ->
            assertLocalSchema(db)
            assertEquals("Reminder $version", db.records().find("one")!!.title)
          }
        }
      }
    } finally {
      context.deleteDatabase(name)
    }
  }

  @Test
  fun upgrading21PreservesSettingsAndDefaultsToShowingAlarmTitles() {
    val context = RuntimeEnvironment.getApplication()
    val name = "alarm-window-privacy.db"
    try {
      legacy(context, "com.remilo.alarm.data.ContentDatabase", name, 21).use {
        it.execSQL(
          "INSERT INTO settings (id,revision,snoozeMinutes,tomorrowMorning,tomorrowAfternoon,tomorrowEvening,sound,vibration,theme,lastOperationId,language) VALUES ('app',8,15,600,840,1020,'system',0,'dark','saved','zh-Hans')"
        )
      }
      openContent(context, name).withDatabase { db ->
        val migrated = db.records().settings()!!
        assertFalse(migrated.hideAlarmTitlesWhenLocked)
        assertEquals(8L, migrated.revision)
        assertEquals("zh-Hans", migrated.language)
        assertEquals("saved", migrated.lastOperationId)
        db.records().settings(migrated.copy(hideAlarmTitlesWhenLocked = true))
      }
      openContent(context, name).withDatabase { db ->
        assertTrue(db.records().settings()!!.hideAlarmTitlesWhenLocked)
      }
    } finally {
      context.deleteDatabase(name)
    }
  }

  @Test
  fun retirementDropsRemoteStateAndPreservesLocalTimingAndReceipts() {
    val context = RuntimeEnvironment.getApplication()
    val name = "content-v17-retirement.db"
    val rule =
      RecurrenceRule(LocalDateTime.parse("2026-12-15T09:00"), "daily", zoneId = "Asia/Shanghai")
    val template = ReminderRecord("segment", "Imported repeat", 1000, 2000, 1500, 500)
    try {
      legacy(context, "com.remilo.alarm.data.ContentDatabase", name, 17).use { db ->
        db.execSQL(
          "INSERT INTO reminders (id,title,eventStartMs,eventEndMs,dueAtMs,createdAtMs,completed," +
            "revision,notes,zoneId,definedAlarmAtMs,alarmLinked) VALUES " +
            "('imported','Imported reminder',1000,2000,1500,500,0,7,'Original notes','Asia/Shanghai',1200,0)"
        )
        db.execSQL(
          "INSERT INTO pending_schedules (operationId,occurrenceId,targetMs,generation) VALUES ('pending','imported',99000,8)"
        )
        db.execSQL("INSERT INTO history VALUES ('postponed','imported','Postpone',700,8,99000)")
        db.execSQL(
          "INSERT INTO calendar_connection (id, revision, connected, subject, email, calendarId, calendarName, calendarZone, message) VALUES ('google',5,1,'subject','owner@example.test','remote','Owned','UTC','Connected')"
        )
        db.execSQL("INSERT INTO creation_receipts VALUES ('created','imported','Create',NULL)")
        db.execSQL(
          "INSERT INTO creation_receipts VALUES ('retired','imported','CalendarUnlink','remote-private-id')"
        )
        db.execSQL(
          "INSERT INTO series VALUES ('segment','family',?, ?,4,'Paused',500)",
          arrayOf(JSONObject(BackupCodec.record(template)).toString(), RuleCodec.encode(rule)),
        )
        db.execSQL(
          "INSERT INTO purged_occurrences VALUES ('excluded-slot','segment','2026-12-16T09:00')"
        )
        db.execSQL("INSERT INTO pending_series VALUES ('project-series','segment')")
        db.execSQL(
          "INSERT INTO calendar_links (occurrenceId,remoteKey,subject,calendarId,eventId," +
            "calendarName,origin,revision,baseline,etag,state,message,htmlLink,erased) VALUES " +
            "('segment','link','subject','remote','master','Owned','Imported',2,'{}','v2','Linked','','',0)"
        )
        db.execSQL(
          "INSERT INTO calendar_managed_issues VALUES ('review','Link','segment','Conflict','saved',600,1,'')"
        )
        db.execSQL(
          "INSERT INTO calendar_operations (operationId,occurrenceId,requestKey,reminderRevision," +
            "connectionRevision,subject,email,calendarId,calendarName,zoneId,eventId,fingerprint," +
            "payload,state,attempted,readOnly,message,htmlLink,etag) VALUES " +
            "('publication','imported','private-request',7,5,'subject','owner@example.test','remote'," +
            "'Owned','UTC','remote-event','proof','private snapshot','Unconfirmed',1,0,'','','')"
        )
        db.execSQL(
          "INSERT INTO calendar_link_operations (operationId,occurrenceId,remoteKey,kind,requestKey," +
            "subject,calendarId,eventId,calendarName,origin,expectedRevision,expectedGeneration," +
            "expectedLinkRevision,expectedConnectionRevision,etag,remote,desired,draft,patch," +
            "disableReminders,state,localApplied,remoteAttempted,localStatus,message,erased,htmlLink) " +
            "VALUES ('import','never-created','remote-key','ImportCalendarEvent','request','subject'," +
            "'remote','event','Owned','Imported',0,0,0,5,'','{}','{}','{}','{}',0,'Pending',0,0,'','',0,'')"
        )
      }
      repeat(2) {
        openContent(context, name).withDatabase { db ->
          assertLocalSchema(db)
          val reminder = db.records().find("imported")!!
          assertEquals("Imported reminder", reminder.title)
          assertEquals("Original notes", reminder.notes)
          assertEquals("Asia/Shanghai", reminder.zoneId)
          assertEquals(1200L, reminder.definedAlarmAtMs)
          assertFalse(reminder.alarmLinked)
          assertEquals(99000L, db.records().pending().single().targetMs)
          assertEquals(8L, db.records().pending().single().generation)
          assertEquals(99000L, db.records().history("imported").single().targetMs)
          val series = db.records().series("segment")!!
          assertEquals("family", series.seriesId)
          assertEquals("Paused", series.state)
          assertEquals(4L, series.revision)
          assertEquals(rule, RuleCodec.decode(series.rule))
          assertEquals(
            "Imported repeat",
            BackupCodec.decodeRecord(JSONObject(series.template)).title,
          )
          assertEquals("2026-12-16T09:00", db.records().purged("excluded-slot")!!.nominalSlot)
          assertEquals(
            PendingSeries("project-series", "segment"),
            db.records().pendingSeries().single(),
          )
          assertEquals(CreationReceipt("created", "imported"), db.records().receipt("created"))
          assertEquals(
            CreationReceipt("retired", "", ContentDatabase.RETIRED_OPERATION),
            db.records().receipt("retired"),
          )
          for (operation in listOf("publication", "import")) {
            assertEquals(
              CreationReceipt(operation, "", ContentDatabase.RETIRED_OPERATION),
              db.records().receipt(operation),
            )
          }
          assertNull(db.records().find("never-created"))
        }
      }
    } finally {
      context.deleteDatabase(name)
    }
  }

  @Test
  fun freshContentSchemaHasNoIntegrationTables() {
    val context = RuntimeEnvironment.getApplication()
    val name = "fresh-content-v18.db"
    try {
      openContent(context, name).withDatabase(::assertLocalSchema)
    } finally {
      context.deleteDatabase(name)
    }
  }

  private fun <T> ContentDatabase.withDatabase(block: (ContentDatabase) -> T): T =
    try {
      block(this)
    } finally {
      close()
    }

  private fun openContent(context: Context, name: String): ContentDatabase =
    Room.databaseBuilder(context, ContentDatabase::class.java, name)
      .allowMainThreadQueries()
      .addMigrations(*ContentDatabase.MIGRATIONS)
      .build()

  private fun assertLocalSchema(db: ContentDatabase) {
    val sqlite = db.openHelper.readableDatabase
    assertEquals(ContentDatabase.VERSION, sqlite.version)
    sqlite.query("SELECT name FROM sqlite_master WHERE name GLOB '*calendar_*'").use {
      assertFalse(it.moveToFirst())
    }
  }

  private fun legacy(
    context: Context,
    database: String,
    name: String,
    version: Int = 1,
  ): SQLiteDatabase {
    context.deleteDatabase(name)
    val path = context.getDatabasePath(name)
    path.parentFile!!.mkdirs()
    val source =
      javaClass.getResourceAsStream("/$database/$version.json")!!.bufferedReader().use {
        it.readText()
      }
    val schema = JSONObject(source).getJSONObject("database")
    return SQLiteDatabase.openOrCreateDatabase(path, null).also { db ->
      val entities = schema.getJSONArray("entities")
      for (index in 0 until entities.length()) {
        val entity = entities.getJSONObject(index)
        db.execSQL(
          entity.getString("createSql").replace("\${TABLE_NAME}", entity.getString("tableName"))
        )
        val indices = entity.optJSONArray("indices") ?: org.json.JSONArray()
        for (indexIndex in 0 until indices.length()) {
          db.execSQL(
            indices
              .getJSONObject(indexIndex)
              .getString("createSql")
              .replace("\${TABLE_NAME}", entity.getString("tableName"))
          )
        }
      }
      val setup = schema.getJSONArray("setupQueries")
      for (index in 0 until setup.length()) db.execSQL(setup.getString(index))
      db.version = version
    }
  }

  @Test
  fun contentUpgradeRetainsDefinitionsReceiptsAndHistory() {
    val context = RuntimeEnvironment.getApplication()
    legacy(context, "com.remilo.alarm.data.ContentDatabase", "content-migration.db").use { db ->
      db.execSQL(
        "INSERT INTO reminders VALUES ('old', 'Migration probe', 1000, 2000, 1500, 500, 0, 7)"
      )
      db.execSQL("INSERT INTO creation_receipts VALUES ('creation', 'old')")
      db.execSQL("INSERT INTO history VALUES ('action', 'old', 'Snooze', 900, 3)")
    }
    val db =
      Room.databaseBuilder(context, ContentDatabase::class.java, "content-migration.db")
        .allowMainThreadQueries()
        .addMigrations(*ContentDatabase.MIGRATIONS)
        .build()
    try {
      val record = db.records().find("old")!!
      assertEquals("Migration probe", record.title)
      assertEquals(7L, record.revision)
      assertEquals(1000L, record.definedAlarmAtMs)
      assertEquals("Create", db.records().receipt("creation")!!.kind)
      assertEquals("Snooze", db.records().history("old").single().kind)
      assertNull(db.records().settings())
    } finally {
      db.close()
      context.deleteDatabase("content-migration.db")
    }
  }

  @Test
  fun protectedUpgradeRetainsSnoozedTargetAndGeneration() {
    val context = RuntimeEnvironment.getApplication().createDeviceProtectedStorageContext()
    legacy(context, "com.remilo.alarm.data.OperationalDatabase", "protected-migration.db").use { db
      ->
      db.execSQL("INSERT INTO alerts VALUES ('old', 60000, 3, 'Scheduled', NULL)")
      db.execSQL("INSERT INTO actions VALUES ('snooze', 'old', 'Snooze', 900, 3)")
    }
    val db =
      Room.databaseBuilder(context, OperationalDatabase::class.java, "protected-migration.db")
        .allowMainThreadQueries()
        .addMigrations(*OperationalDatabase.MIGRATIONS)
        .build()
    try {
      val alert = db.records().find("old")!!
      assertEquals(60000L, alert.targetMs)
      assertEquals(3L, alert.generation)
      assertEquals("Scheduled", alert.state)
      assertEquals("Snooze", db.records().actions().single().kind)
      assertEquals(10, alert.snoozeMinutes)
      assertNull(alert.previousState)
    } finally {
      db.close()
      context.deleteDatabase("protected-migration.db")
    }
  }

  @Test
  fun secondBetaContentUpgradeKeepsSettingsAndIndependentTiming() {
    val context = RuntimeEnvironment.getApplication()
    legacy(context, "com.remilo.alarm.data.ContentDatabase", "content-v2.db", 2).use { db ->
      db.execSQL(
        "INSERT INTO reminders (id,title,eventStartMs,eventEndMs,dueAtMs,createdAtMs,completed,revision,definedAlarmAtMs,notes) VALUES ('v2','Private',1000,2000,1500,500,0,8,1800,'Retained')"
      )
      db.execSQL(
        "INSERT INTO settings VALUES ('app',4,15,600,840,1020,'system',1,'dark','preferences')"
      )
    }
    val db =
      Room.databaseBuilder(context, ContentDatabase::class.java, "content-v2.db")
        .allowMainThreadQueries()
        .addMigrations(*ContentDatabase.MIGRATIONS)
        .build()
    try {
      assertEquals(1800L, db.records().find("v2")!!.definedAlarmAtMs)
      assertEquals("Retained", db.records().find("v2")!!.notes)
      assertEquals(15, db.records().settings()!!.snoozeMinutes)
      assertEquals("dark", db.records().settings()!!.theme)
      assertTrue(db.records().series().isEmpty())
    } finally {
      db.close()
      context.deleteDatabase("content-v2.db")
    }
  }

  @Test
  fun secondBetaProtectedUpgradeKeepsCurrentTargetAndSoundProfile() {
    val context = RuntimeEnvironment.getApplication().createDeviceProtectedStorageContext()
    legacy(context, "com.remilo.alarm.data.OperationalDatabase", "protected-v2.db", 2).use { db ->
      db.execSQL(
        "INSERT INTO alerts (occurrenceId,targetMs,generation,state,mode,sound,vibration,snoozeMinutes) VALUES ('v2',60000,9,'Scheduled','Alarm','system',1,15)"
      )
    }
    val db =
      Room.databaseBuilder(context, OperationalDatabase::class.java, "protected-v2.db")
        .allowMainThreadQueries()
        .addMigrations(*OperationalDatabase.MIGRATIONS)
        .build()
    try {
      val alert = db.records().find("v2")!!
      assertEquals(60000L, alert.targetMs)
      assertEquals(9L, alert.generation)
      assertEquals("system", alert.sound)
      assertTrue(alert.vibration)
      assertNull(alert.segmentId)
      assertTrue(db.records().plans().isEmpty())
    } finally {
      db.close()
      context.deleteDatabase("protected-v2.db")
    }
  }

  @Test
  fun listMigrationPreservesExactNamesAndAllRetainedTemplateMemberships() {
    val context = RuntimeEnvironment.getApplication()
    val work =
      ReminderRecord(
        "template",
        "Repeat",
        1000,
        2000,
        1500,
        500,
        listName = "Work",
        definedAlarmAtMs = 1000,
        zoneId = "UTC",
      )
    val spaced = work.copy(listName = " Work ")
    legacy(context, "com.remilo.alarm.data.ContentDatabase", "content-v3-lists.db", 3).use { db ->
      db.execSQL(
        "INSERT INTO reminders (id,title,eventStartMs,eventEndMs,dueAtMs,createdAtMs,completed,revision,listName) VALUES ('a','A',1000,2000,1500,500,0,8,'Work')"
      )
      db.execSQL(
        "INSERT INTO reminders (id,title,eventStartMs,eventEndMs,dueAtMs,createdAtMs,completed,revision,listName,deleted) VALUES ('b','B',1000,2000,1500,500,1,9,'work',1)"
      )
      db.execSQL(
        "INSERT INTO series VALUES ('active','family',?,'{}',4,'Paused',500)",
        arrayOf(JSONObject(BackupCodec.record(work)).toString()),
      )
      db.execSQL(
        "INSERT INTO series VALUES ('old','family',?,'{}',5,'Archived',500)",
        arrayOf(JSONObject(BackupCodec.record(spaced)).toString()),
      )
    }
    val db =
      Room.databaseBuilder(context, ContentDatabase::class.java, "content-v3-lists.db")
        .allowMainThreadQueries()
        .addMigrations(*ContentDatabase.MIGRATIONS)
        .build()
    try {
      assertEquals(setOf("Work", "work", " Work "), db.records().lists().map { it.name }.toSet())
      assertEquals(3, db.records().lists().map { it.id }.toSet().size)
      assertEquals(ListNames.legacyId("Work"), db.records().find("a")!!.listId)
      assertEquals(ListNames.legacyId("work"), db.records().find("b")!!.listId)
      assertTrue(db.records().find("b")!!.completed)
      assertTrue(db.records().find("b")!!.deleted)
      assertEquals(8L, db.records().find("a")!!.revision)
      val active = db.records().series("active")!!
      val archived = db.records().series("old")!!
      assertEquals("Paused", active.state)
      assertEquals(4L, active.revision)
      assertEquals("Archived", archived.state)
      assertEquals(5L, archived.revision)
      assertEquals(
        ListNames.legacyId("Work"),
        BackupCodec.decodeRecord(JSONObject(active.template)).listId,
      )
      assertEquals(
        ListNames.legacyId(" Work "),
        BackupCodec.decodeRecord(JSONObject(archived.template)).listId,
      )
    } finally {
      db.close()
      context.deleteDatabase("content-v3-lists.db")
    }
  }

  @Test
  fun atmosphereUpgradePreservesBrightnessAndSettingReceiptWithoutTouchingContent() {
    val context = RuntimeEnvironment.getApplication()
    legacy(context, "com.remilo.alarm.data.ContentDatabase", "content-v4-appearance.db", 4).use { db
      ->
      db.execSQL(
        "INSERT INTO settings VALUES ('app',9,15,620,840,1040,'system',1,'dark','saved-settings')"
      )
      db.execSQL(
        "INSERT INTO reminders (id,title,eventStartMs,eventEndMs,dueAtMs,createdAtMs,completed,revision) VALUES ('old','Private',1000,2000,1500,500,0,7)"
      )
    }
    val db =
      Room.databaseBuilder(context, ContentDatabase::class.java, "content-v4-appearance.db")
        .allowMainThreadQueries()
        .addMigrations(*ContentDatabase.MIGRATIONS)
        .build()
    try {
      val settings = db.records().settings()!!
      assertEquals("automatic", settings.atmosphere)
      assertEquals("dark", settings.theme)
      assertEquals(9L, settings.revision)
      assertEquals("saved-settings", settings.lastOperationId)
      assertEquals(7L, db.records().find("old")!!.revision)
    } finally {
      db.close()
      context.deleteDatabase("content-v4-appearance.db")
    }
  }

  @Test
  fun appearanceProtectedUpgradeKeepsDeliveryAndDoesNotInventSessionCapture() {
    val context = RuntimeEnvironment.getApplication().createDeviceProtectedStorageContext()
    legacy(context, "com.remilo.alarm.data.OperationalDatabase", "protected-v3-appearance.db", 3)
      .use { db ->
        db.execSQL(
          "INSERT INTO alerts (occurrenceId,targetMs,generation,state,sessionId) VALUES ('old',60000,7,'Alerting','session')"
        )
        db.execSQL("INSERT INTO sessions VALUES ('session','Active',1000,301000,'system',1)")
      }
    val db =
      Room.databaseBuilder(context, OperationalDatabase::class.java, "protected-v3-appearance.db")
        .allowMainThreadQueries()
        .addMigrations(*OperationalDatabase.MIGRATIONS)
        .build()
    try {
      assertNull(db.records().appearance())
      val session = db.records().activeSession()!!
      assertNull(session.resolvedAtmosphere)
      assertNull(session.resolvedBrightness)
      assertEquals(301000L, session.deadlineElapsedMs)
      assertEquals("system", session.sound)
      assertEquals(7L, db.records().find("old")!!.generation)
      assertEquals(60000L, db.records().find("old")!!.targetMs)
      val columns = mutableListOf<String>()
      db.openHelper.readableDatabase.query("PRAGMA table_info(appearance_preferences)").use { cursor
        ->
        while (cursor.moveToNext()) columns.add(cursor.getString(1))
      }
      assertEquals(listOf("id", "atmosphere", "theme"), columns)
    } finally {
      db.close()
      context.deleteDatabase("protected-v3-appearance.db")
    }
  }

  @Test
  fun protectedV4UpgradeKeepsLegacyStopsAndAddsOnlyCompletionIdentityTables() {
    val context = RuntimeEnvironment.getApplication()
    legacy(context, "com.remilo.alarm.data.OperationalDatabase", "protected-v4-completion.db", 4)
      .use { db ->
        db.execSQL(
          "INSERT INTO alerts (occurrenceId,targetMs,generation,state) VALUES ('legacy',60000,7,'Stopped')"
        )
        db.execSQL(
          "INSERT INTO actions (operationId,occurrenceId,kind,occurredAtMs,generation) VALUES ('old-stop','legacy','Stop',50000,7)"
        )
      }
    val db =
      Room.databaseBuilder(context, OperationalDatabase::class.java, "protected-v4-completion.db")
        .allowMainThreadQueries()
        .addMigrations(*OperationalDatabase.MIGRATIONS)
        .build()
    try {
      assertEquals("Stopped", db.records().find("legacy")!!.state)
      assertEquals("Stop", db.records().action("old-stop")!!.kind)
      assertTrue(db.records().completions().isEmpty())
      assertNull(db.records().completionReceipt("old-stop"))
      for (table in listOf("completion_receipts", "pending_completions")) {
        val columns = mutableListOf<String>()
        db.openHelper.readableDatabase.query("PRAGMA table_info($table)").use { cursor ->
          while (cursor.moveToNext()) columns.add(cursor.getString(1))
        }
        assertFalse(
          columns.any { it in setOf("title", "notes", "listName", "template", "credentials") }
        )
      }
    } finally {
      db.close()
      context.deleteDatabase("protected-v4-completion.db")
    }
  }

  @Test
  fun protectedV5UpgradeRetainsLegacyCompletionFingerprintsAndSnoozeProfiles() {
    val context = RuntimeEnvironment.getApplication().createDeviceProtectedStorageContext()
    legacy(context, "com.remilo.alarm.data.OperationalDatabase", "protected-v5-actions.db", 5)
      .use { db ->
        db.execSQL(
          "INSERT INTO alerts (occurrenceId,targetMs,generation,state,snoozeMinutes) VALUES ('old',60000,7,'Completed',15)"
        )
        db.execSQL("INSERT INTO completion_receipts VALUES ('done','Stop','old',6,NULL,7,1)")
        db.execSQL("INSERT INTO pending_completions VALUES ('done','old',7,50000)")
      }
    val db =
      Room.databaseBuilder(context, OperationalDatabase::class.java, "protected-v5-actions.db")
        .allowMainThreadQueries()
        .addMigrations(*OperationalDatabase.MIGRATIONS)
        .build()
    try {
      val receipt = db.records().completionReceipt("done")!!
      assertEquals("Stop", receipt.kind)
      assertEquals(6L, receipt.expectedGeneration)
      assertNull(receipt.snapshotKey)
      assertEquals(15, db.records().find("old")!!.snoozeMinutes)
      assertEquals(50000L, db.records().completions().single().occurredAtMs)
      assertTrue(db.records().pendingBulkSnoozes().isEmpty())
      for (table in listOf("bulk_snooze_receipts", "bulk_snooze_members")) {
        val columns = mutableListOf<String>()
        db.openHelper.readableDatabase.query("PRAGMA table_info($table)").use { cursor ->
          while (cursor.moveToNext()) columns.add(cursor.getString(1))
        }
        assertFalse(
          columns.any { it in setOf("title", "notes", "listName", "template", "credentials") }
        )
      }
    } finally {
      db.close()
      context.deleteDatabase("protected-v5-actions.db")
    }
  }

  @Test
  fun routineImmutableRevisionMigrationPreservesEveryDatedReference() {
    val context = RuntimeEnvironment.getApplication()
    val days =
      org.json
        .JSONArray(
          (0..6).map { day ->
            mapOf(
              "type" to "Exercises",
              "exercises" to
                listOf(
                  mapOf(
                    "id" to "step-$day",
                    "name" to "Exercise $day",
                    "target" to "3 x 10",
                    "notes" to "",
                    "illustration" to "",
                  )
                ),
            )
          }
        )
        .toString()
    val steps = org.json.JSONArray(days).getJSONObject(1).getJSONArray("exercises").toString()
    legacy(context, "com.remilo.alarm.data.ContentDatabase", "routine-revisions.db", 14).use { db ->
      db.execSQL("INSERT INTO routine_plans VALUES ('plan',4,'2026-10-12','Active','[]')")
      db.execSQL(
        "INSERT INTO routine_versions VALUES ('plan','2026-10-12','Monday',540,'Notification',NULL,?)",
        arrayOf(days),
      )
      db.execSQL(
        "INSERT INTO routine_versions VALUES ('plan','2026-10-13','Tuesday',600,'None',NULL,?)",
        arrayOf(days),
      )
      db.execSQL(
        "INSERT INTO routine_sessions VALUES ('tuesday','plan','2026-10-13','2026-10-13',?,'[]',1,7,'[]')",
        arrayOf(steps),
      )
    }
    val db =
      Room.databaseBuilder(context, ContentDatabase::class.java, "routine-revisions.db")
        .allowMainThreadQueries()
        .addMigrations(*ContentDatabase.MIGRATIONS)
        .build()
    try {
      assertEquals(listOf(1L, 2L), db.routines().versions("plan").map { it.revision })
      val session = db.routines().session("tuesday")!!
      assertEquals(2L, session.versionRevision)
      assertEquals("2026-10-13", session.versionDate)
      assertEquals(steps, session.steps)
      assertEquals(7L, session.revision)
      assertTrue(session.ended)
      assertEquals(
        "Tuesday",
        db.routines().versions("plan").single { it.revision == session.versionRevision }.title,
      )
      assertEquals(4L, db.routines().plan("plan")!!.revision)
      assertTrue(
        db.routines().versions("plan").all {
          it.notes.isEmpty() && it.sound == "remilo" && !it.vibration
        }
      )
      assertTrue(
        db.routines().versions("plan").all {
          it.authoringMode == "ByWeekday" && it.presentationPreset == "Exercise"
        }
      )
    } finally {
      db.close()
      context.deleteDatabase("routine-revisions.db")
    }
  }
}
