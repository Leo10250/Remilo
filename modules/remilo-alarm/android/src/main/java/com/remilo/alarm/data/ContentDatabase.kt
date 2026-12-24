package com.remilo.alarm.data

import android.content.Context
import androidx.room.*
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

@Entity(tableName = "reminders")
data class ReminderRecord(
  @PrimaryKey val id: String,
  val title: String,
  val eventStartMs: Long,
  val eventEndMs: Long,
  val dueAtMs: Long,
  val createdAtMs: Long,
  val completed: Boolean = false,
  val revision: Long = 1,
  @ColumnInfo(defaultValue = "''") val notes: String = "",
  @ColumnInfo(defaultValue = "''") val listName: String = "",
  @ColumnInfo(defaultValue = "'Alarm'") val mode: String = "Alarm",
  @ColumnInfo(defaultValue = "NULL") val definedAlarmAtMs: Long? = null,
  @ColumnInfo(defaultValue = "0") val allDay: Boolean = false,
  @ColumnInfo(defaultValue = "''") val zoneId: String = "",
  @ColumnInfo(defaultValue = "1") val dueLinked: Boolean = true,
  @ColumnInfo(defaultValue = "1") val alarmLinked: Boolean = true,
  @ColumnInfo(defaultValue = "0") val deleted: Boolean = false,
  @ColumnInfo(defaultValue = "'remilo'") val sound: String = "remilo",
  @ColumnInfo(defaultValue = "0") val vibration: Boolean = false,
  @ColumnInfo(defaultValue = "NULL") val segmentId: String? = null,
  @ColumnInfo(defaultValue = "NULL") val nominalSlot: String? = null,
  @ColumnInfo(defaultValue = "0") val exception: Boolean = false,
  @ColumnInfo(defaultValue = "0") val skipped: Boolean = false,
  @ColumnInfo(defaultValue = "NULL") val listId: String? = null,
  @ColumnInfo(defaultValue = "NULL") val routineId: String? = null,
  @ColumnInfo(defaultValue = "NULL") val details: String? = null,
  // Local recovery window, independent of portable action history and authored dates.
  @ColumnInfo(defaultValue = "NULL") val retentionSinceMs: Long? = null,
  @ColumnInfo(defaultValue = "NULL") val seriesTrashId: String? = null,
)

/** A recoverable schedule and its retained dates. A purged family keeps only its ID. */
@Entity(tableName = "series_trash")
data class SeriesTrash(
  @PrimaryKey val id: String,
  val segmentId: String,
  val fromSlot: String?,
  val atMs: Long,
  val rules: String,
)

@Entity(tableName = "lists", indices = [Index(value = ["normalizedName"])])
data class ListRecord(
  @PrimaryKey val id: String,
  val name: String,
  val normalizedName: String,
  val revision: Long = 1,
  val createdAtMs: Long,
)

@Entity(tableName = "series")
data class SeriesRecord(
  @PrimaryKey val id: String,
  val seriesId: String,
  val template: String,
  val rule: String,
  val revision: Long = 1,
  val state: String = "Active",
  val createdAtMs: Long,
  @ColumnInfo(defaultValue = "NULL") val changes: String? = null,
)

@Entity(tableName = "pending_series")
data class PendingSeries(@PrimaryKey val operationId: String, val segmentId: String)

/** Identity only: prevents recovery/old backups from restoring purged content. */
@Entity(tableName = "purged_occurrences")
data class PurgedOccurrence(
  @PrimaryKey val id: String,
  val segmentId: String?,
  val nominalSlot: String?,
)

@Entity(tableName = "pending_schedules")
data class PendingSchedule(
  @PrimaryKey val operationId: String,
  val occurrenceId: String,
  val targetMs: Long,
  val generation: Long,
  @ColumnInfo(defaultValue = "'Alarm'") val mode: String = "Alarm",
  @ColumnInfo(defaultValue = "'remilo'") val sound: String = "remilo",
  @ColumnInfo(defaultValue = "0") val vibration: Boolean = false,
  @ColumnInfo(defaultValue = "10") val snoozeMinutes: Int = 10,
  @ColumnInfo(defaultValue = "1") val eligible: Boolean = true,
)

@Entity(tableName = "creation_receipts")
data class CreationReceipt(
  @PrimaryKey val operationId: String,
  val occurrenceId: String,
  @ColumnInfo(defaultValue = "'Create'") val kind: String = "Create",
  @ColumnInfo(defaultValue = "NULL") val sourceId: String? = null,
)

@Entity(tableName = "settings")
data class SettingsRecord(
  @PrimaryKey val id: String = "app",
  val revision: Long = 1,
  val snoozeMinutes: Int = 10,
  val tomorrowMorning: Int = 600,
  val tomorrowAfternoon: Int = 840,
  val tomorrowEvening: Int = 1020,
  val sound: String = "remilo",
  val vibration: Boolean = true,
  val theme: String = "system",
  val lastOperationId: String = "",
  @ColumnInfo(defaultValue = "'automatic'") val atmosphere: String = "automatic",
  @ColumnInfo(defaultValue = "'en'") val language: String = "system",
  @ColumnInfo(defaultValue = "30") val trashDays: Int = 30,
  @ColumnInfo(defaultValue = "0") val completedDays: Int = 0,
  @ColumnInfo(defaultValue = "0") val routineHistoryDays: Int = 0,
  @ColumnInfo(defaultValue = "0") val hideAlarmTitlesWhenLocked: Boolean = false,
)

@Entity(tableName = "history")
data class HistoryRecord(
  @PrimaryKey val operationId: String,
  val occurrenceId: String,
  val kind: String,
  val occurredAtMs: Long,
  val generation: Long,
  @ColumnInfo(defaultValue = "NULL") val targetMs: Long? = null,
)

@Dao
interface ContentDao {
  @Query("SELECT * FROM reminders ORDER BY eventStartMs") fun all(): List<ReminderRecord>

  @Query("SELECT * FROM reminders WHERE id = :id") fun find(id: String): ReminderRecord?

  // Whole trashed plans own their children, even previously deleted days.
  @Query(
    """
    SELECT r.id FROM reminders r
    LEFT JOIN routine_plans p ON p.id = r.routineId
    LEFT JOIN routine_sessions s ON s.occurrenceId = r.id AND s.routineId = p.id
    WHERE r.seriesTrashId IS NULL AND (r.routineId IS NULL OR (p.state != 'Trashed' AND s.ended = 1 AND s.date < :today))
    AND (
      (r.deleted = 1 AND r.retentionSinceMs <= :trashCutoff)
      OR (r.deleted = 0 AND r.routineId IS NULL AND r.completed = 1 AND r.skipped = 0
        AND (r.retentionSinceMs IS NULL OR r.retentionSinceMs <= :completedCutoff)
        AND :completedCutoff IS NOT NULL
        AND r.id IN (SELECT occurrenceId FROM history WHERE kind = 'Done'
          GROUP BY occurrenceId HAVING MAX(occurredAtMs) <= :completedCutoff))
      OR (r.deleted = 0 AND s.date <= :routineDate
        AND (r.retentionSinceMs IS NULL OR r.retentionSinceMs <= :routineCutoff))
    )
    ORDER BY r.id
  """
  )
  fun cleanupCandidateIds(
    today: String,
    trashCutoff: Long?,
    completedCutoff: Long?,
    routineDate: String?,
    routineCutoff: Long?,
  ): List<String>

  @Insert(onConflict = OnConflictStrategy.ABORT) fun insert(record: ReminderRecord)

  @Update fun update(record: ReminderRecord)

  @Query("DELETE FROM reminders WHERE id = :id") fun purgeReminder(id: String)

  @Query("DELETE FROM history WHERE occurrenceId = :id") fun purgeHistory(id: String)

  @Query("DELETE FROM pending_schedules WHERE occurrenceId = :id") fun purgePending(id: String)

  @Query("SELECT * FROM purged_occurrences") fun purged(): List<PurgedOccurrence>

  @Query("SELECT * FROM purged_occurrences WHERE id = :id")
  fun purged(id: String): PurgedOccurrence?

  @Insert fun purge(record: PurgedOccurrence)

  @Query("SELECT * FROM lists ORDER BY normalizedName, id") fun lists(): List<ListRecord>

  @Query("SELECT * FROM lists WHERE id = :id") fun list(id: String): ListRecord?

  @Insert fun insertList(record: ListRecord)

  @Update fun updateList(record: ListRecord)

  @Query("DELETE FROM lists WHERE id = :id") fun removeList(id: String)

  @Query("SELECT * FROM series ORDER BY createdAtMs") fun series(): List<SeriesRecord>

  @Query("SELECT * FROM series WHERE id = :id") fun series(id: String): SeriesRecord?

  @Query("SELECT SUM(revision) FROM series WHERE seriesId = :id")
  fun familyRevision(id: String): Long

  @Query("DELETE FROM series WHERE seriesId = :id") fun purgeSeriesFamily(id: String)

  @Query("SELECT * FROM series_trash WHERE id = :id") fun seriesTrash(id: String): SeriesTrash?

  @Query("SELECT * FROM series_trash WHERE segmentId != ''") fun seriesTrash(): List<SeriesTrash>

  @Insert(onConflict = OnConflictStrategy.REPLACE) fun seriesTrash(value: SeriesTrash)

  @Query("DELETE FROM series_trash WHERE id = :id") fun clearSeriesTrash(id: String)

  @Insert(onConflict = OnConflictStrategy.REPLACE) fun series(record: SeriesRecord)

  @Insert(onConflict = OnConflictStrategy.REPLACE) fun pendingSeries(record: PendingSeries)

  @Query("SELECT * FROM pending_series") fun pendingSeries(): List<PendingSeries>

  @Query("DELETE FROM pending_series WHERE operationId = :id") fun acknowledgeSeries(id: String)

  @Query("SELECT * FROM settings WHERE id = 'app'") fun settings(): SettingsRecord?

  @Insert(onConflict = OnConflictStrategy.REPLACE) fun settings(record: SettingsRecord)

  @Insert(onConflict = OnConflictStrategy.REPLACE) fun pending(record: PendingSchedule)

  @Query("SELECT * FROM pending_schedules") fun pending(): List<PendingSchedule>

  @Query("DELETE FROM pending_schedules WHERE operationId = :id") fun acknowledge(id: String)

  @Insert fun receipt(record: CreationReceipt)

  @Query("SELECT * FROM creation_receipts WHERE operationId = :id")
  fun receipt(id: String): CreationReceipt?

  @Insert(onConflict = OnConflictStrategy.IGNORE) fun history(record: HistoryRecord)

  @Query("SELECT * FROM history WHERE occurrenceId = :id ORDER BY occurredAtMs")
  fun history(id: String): List<HistoryRecord>

  @Query("SELECT * FROM history WHERE kind IN ('Done', 'Skip', 'Delete')")
  fun collectionHistory(): List<HistoryRecord>

  @Query("SELECT * FROM history WHERE operationId = :id")
  fun historyOperation(id: String): HistoryRecord?
}

@Database(
  entities =
    [
      ReminderRecord::class,
      PendingSchedule::class,
      CreationReceipt::class,
      HistoryRecord::class,
      SettingsRecord::class,
      SeriesRecord::class,
      SeriesTrash::class,
      PendingSeries::class,
      ListRecord::class,
      PurgedOccurrence::class,
      RoutinePlan::class,
      RoutineVersion::class,
      RoutineSession::class,
      RoutineOperation::class,
      ExerciseImage::class,
      PurgedRoutine::class,
    ],
  version = ContentDatabase.VERSION,
  exportSchema = true,
)
abstract class ContentDatabase : RoomDatabase() {
  abstract fun records(): ContentDao

  abstract fun routines(): RoutineDao

  companion object {
    const val VERSION = 22
    internal const val RETIRED_OPERATION = "Retired"

    fun open(context: Context): ContentDatabase =
      Room.databaseBuilder(
          context,
          ContentDatabase::class.java,
          "remilo-content.db",
        )
        .addMigrations(*MIGRATIONS)
        .build()

    private val MIGRATION_17_18 =
      object : Migration(17, 18) {
        override fun migrate(db: SupportSQLiteDatabase) = retireCalendar(db)
      }

    // Versions 6–12 share the same local schema. Skip the retired feature's intermediate
    // migrations.
    private fun migrateEarlyContentTo18(version: Int) =
      object : Migration(version, 18) {
        override fun migrate(db: SupportSQLiteDatabase) {
          db.execSQL("ALTER TABLE settings ADD COLUMN language TEXT NOT NULL DEFAULT 'en'")
          MIGRATION_13_14.migrate(db)
          MIGRATION_14_15.migrate(db)
          MIGRATION_15_16.migrate(db)
          MIGRATION_16_17.migrate(db)
          retireCalendar(db)
        }
      }

    private fun retireCalendar(db: SupportSQLiteDatabase) {
      // Preserve operation reservations with just their opaque ID, including interrupted jobs.
      for (table in
        listOf(
          "calendar_operations",
          "calendar_link_operations",
          "calendar_managed_operations",
          "calendar_managed_receipts",
        )) {
        if (
          db
            .query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", arrayOf(table))
            .use { it.moveToFirst() }
        ) {
          db.execSQL(
            "INSERT OR IGNORE INTO creation_receipts (operationId, occurrenceId, kind, sourceId) " +
              "SELECT operationId, '', '$RETIRED_OPERATION', NULL FROM $table"
          )
        }
      }
      db.execSQL(
        "UPDATE creation_receipts SET occurrenceId = '', kind = '$RETIRED_OPERATION', sourceId = NULL " +
          "WHERE kind IN ('CalendarSelect', 'CalendarDisconnect', 'CalendarUnlink', " +
          "'CalendarActivationBatch', 'CalendarImportBatch', 'CalendarNotifications', " +
          "'CalendarResolution', 'CalendarSeriesSchedule', 'CalendarSeriesMetadata')"
      )
      for (table in
        listOf(
          "calendar_connection",
          "calendar_publications",
          "calendar_operations",
          "calendar_links",
          "calendar_link_operations",
          "calendar_resources",
          "calendar_resource_jobs",
          "calendar_sync_state",
          "calendar_sync_guards",
          "calendar_sync_cursors",
          "calendar_sync_cache",
          "calendar_review_issues",
          "calendar_review_preferences",
          "calendar_activity",
          "calendar_sync_runs",
          "calendar_installation_origin",
          "calendar_managed_binding",
          "calendar_managed_policy",
          "calendar_managed_previews",
          "calendar_managed_operations",
          "calendar_managed_candidates",
          "calendar_managed_cache",
          "calendar_managed_exports",
          "calendar_managed_dispositions",
          "calendar_managed_suppressions",
          "calendar_managed_issues",
          "calendar_managed_receipts",
        )) {
        db.execSQL("DROP TABLE IF EXISTS $table")
      }
    }

    val MIGRATION_16_17 =
      object : Migration(16, 17) {
        override fun migrate(db: SupportSQLiteDatabase) {
          db.execSQL(
            "ALTER TABLE routine_versions ADD COLUMN authoringMode TEXT NOT NULL DEFAULT 'ByWeekday'"
          )
          db.execSQL(
            "ALTER TABLE routine_versions ADD COLUMN presentationPreset TEXT NOT NULL DEFAULT 'Exercise'"
          )
        }
      }
    val MIGRATION_15_16 =
      object : Migration(15, 16) {
        override fun migrate(db: SupportSQLiteDatabase) {
          db.execSQL(
            "ALTER TABLE routine_plans ADD COLUMN priorState TEXT NOT NULL DEFAULT 'Active'"
          )
          db.execSQL("ALTER TABLE routine_plans ADD COLUMN trashedAtMs INTEGER NOT NULL DEFAULT 0")
          db.execSQL(
            "ALTER TABLE routine_plans ADD COLUMN trashIntervals TEXT NOT NULL DEFAULT '[]'"
          )
          db.execSQL(
            "CREATE TABLE exercise_images (id TEXT NOT NULL PRIMARY KEY, mime TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, bytes INTEGER NOT NULL)"
          )
          db.execSQL("CREATE TABLE purged_routines (id TEXT NOT NULL PRIMARY KEY)")
        }
      }
    val MIGRATION_14_15 =
      object : Migration(14, 15) {
        override fun migrate(db: SupportSQLiteDatabase) {
          // Old effective dates are not identities: clock travel can make an edit reuse one.
          // Preserve authored insertion order when assigning legacy immutable identities.
          db.execSQL(
            "CREATE TABLE routine_versions_new (routineId TEXT NOT NULL, effectiveDate TEXT NOT NULL, title TEXT NOT NULL, minutes INTEGER NOT NULL, mode TEXT NOT NULL, listId TEXT, days TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', sound TEXT NOT NULL DEFAULT 'remilo', vibration INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(routineId,revision))"
          )
          db.execSQL(
            "INSERT INTO routine_versions_new (routineId,effectiveDate,title,minutes,mode,listId,days,revision) SELECT v.routineId,v.effectiveDate,v.title,v.minutes,v.mode,v.listId,v.days,(SELECT COUNT(*) FROM routine_versions old WHERE old.routineId=v.routineId AND old.rowid<=v.rowid) FROM routine_versions v"
          )
          db.execSQL("DROP TABLE routine_versions")
          db.execSQL("ALTER TABLE routine_versions_new RENAME TO routine_versions")
          db.execSQL(
            "ALTER TABLE routine_sessions ADD COLUMN versionRevision INTEGER NOT NULL DEFAULT 0"
          )
          db.execSQL(
            "UPDATE routine_sessions SET versionRevision = (SELECT v.revision FROM routine_versions v WHERE v.routineId=routine_sessions.routineId AND v.effectiveDate=routine_sessions.versionDate)"
          )
        }
      }
    val MIGRATION_13_14 =
      object : Migration(13, 14) {
        override fun migrate(db: SupportSQLiteDatabase) {
          db.execSQL("ALTER TABLE reminders ADD COLUMN routineId TEXT DEFAULT NULL")
          RoutineSchema.create(db)
        }
      }
    val MIGRATION_5_6 =
      object : Migration(5, 6) {
        override fun migrate(db: SupportSQLiteDatabase) {
          db.execSQL(
            "CREATE TABLE IF NOT EXISTS purged_occurrences (id TEXT NOT NULL PRIMARY KEY, segmentId TEXT, nominalSlot TEXT)"
          )
        }
      }
    val MIGRATION_4_5 =
      object : Migration(4, 5) {
        override fun migrate(db: SupportSQLiteDatabase) {
          db.execSQL("ALTER TABLE settings ADD COLUMN atmosphere TEXT NOT NULL DEFAULT 'automatic'")
        }
      }
    val MIGRATION_3_4 =
      object : Migration(3, 4) {
        override fun migrate(db: SupportSQLiteDatabase) {
          db.execSQL("ALTER TABLE reminders ADD COLUMN listId TEXT DEFAULT NULL")
          db.execSQL(
            "CREATE TABLE IF NOT EXISTS lists (id TEXT NOT NULL PRIMARY KEY, name TEXT NOT NULL, normalizedName TEXT NOT NULL, revision INTEGER NOT NULL, createdAtMs INTEGER NOT NULL)"
          )
          db.execSQL(
            "CREATE INDEX IF NOT EXISTS index_lists_normalizedName ON lists (normalizedName)"
          )
          val names = linkedMapOf<String, String>()
          db.query("SELECT listName FROM reminders ORDER BY createdAtMs, id").use { cursor ->
            while (cursor.moveToNext()) cursor
              .getString(0)
              .takeIf { it.isNotEmpty() }
              ?.let { names.putIfAbsent(it, it) }
          }
          val templates = mutableListOf<Pair<String, org.json.JSONObject>>()
          db.query("SELECT id, template FROM series ORDER BY createdAtMs, id").use { cursor ->
            while (cursor.moveToNext()) {
              val template = org.json.JSONObject(cursor.getString(1))
              templates.add(cursor.getString(0) to template)
              template
                .optString("listName")
                .takeIf { it.isNotEmpty() }
                ?.let { names.putIfAbsent(it, it) }
            }
          }
          names.forEach { (key, name) ->
            db.execSQL(
              "INSERT INTO lists (id,name,normalizedName,revision,createdAtMs) VALUES (?,?,?,1,0)",
              arrayOf(ListNames.legacyId(key), name, ListNames.key(name)),
            )
          }
          db.query("SELECT id, listName FROM reminders").use { cursor ->
            while (cursor.moveToNext()) {
              val key = cursor.getString(1)
              if (key.isNotEmpty())
                db.execSQL(
                  "UPDATE reminders SET listId = ?, listName = ? WHERE id = ?",
                  arrayOf(ListNames.legacyId(key), names.getValue(key), cursor.getString(0)),
                )
            }
          }
          templates.forEach { (id, template) ->
            val key = template.optString("listName")
            template.put(
              "listId",
              if (key.isEmpty()) org.json.JSONObject.NULL else ListNames.legacyId(key),
            )
            template.put("listName", names[key].orEmpty())
            db.execSQL(
              "UPDATE series SET template = ? WHERE id = ?",
              arrayOf(template.toString(), id),
            )
          }
        }
      }
    val MIGRATION_2_3 =
      object : Migration(2, 3) {
        override fun migrate(db: SupportSQLiteDatabase) {
          db.execSQL("ALTER TABLE reminders ADD COLUMN segmentId TEXT DEFAULT NULL")
          db.execSQL("ALTER TABLE reminders ADD COLUMN nominalSlot TEXT DEFAULT NULL")
          db.execSQL("ALTER TABLE reminders ADD COLUMN exception INTEGER NOT NULL DEFAULT 0")
          db.execSQL("ALTER TABLE reminders ADD COLUMN skipped INTEGER NOT NULL DEFAULT 0")
          db.execSQL("ALTER TABLE creation_receipts ADD COLUMN sourceId TEXT DEFAULT NULL")
          db.execSQL(
            "CREATE TABLE IF NOT EXISTS series (id TEXT NOT NULL PRIMARY KEY, seriesId TEXT NOT NULL, template TEXT NOT NULL, rule TEXT NOT NULL, revision INTEGER NOT NULL, state TEXT NOT NULL, createdAtMs INTEGER NOT NULL)"
          )
          db.execSQL(
            "CREATE TABLE IF NOT EXISTS pending_series (operationId TEXT NOT NULL PRIMARY KEY, segmentId TEXT NOT NULL)"
          )
        }
      }
    val MIGRATION_1_2 =
      object : Migration(1, 2) {
        override fun migrate(db: SupportSQLiteDatabase) {
          val columns =
            mapOf(
              "notes" to "TEXT NOT NULL DEFAULT ''",
              "listName" to "TEXT NOT NULL DEFAULT ''",
              "mode" to "TEXT NOT NULL DEFAULT 'Alarm'",
              "definedAlarmAtMs" to "INTEGER DEFAULT NULL",
              "allDay" to "INTEGER NOT NULL DEFAULT 0",
              "zoneId" to "TEXT NOT NULL DEFAULT ''",
              "dueLinked" to "INTEGER NOT NULL DEFAULT 1",
              "alarmLinked" to "INTEGER NOT NULL DEFAULT 1",
              "deleted" to "INTEGER NOT NULL DEFAULT 0",
              "sound" to "TEXT NOT NULL DEFAULT 'remilo'",
              "vibration" to "INTEGER NOT NULL DEFAULT 0",
            )
          columns.forEach { (name, type) ->
            db.execSQL("ALTER TABLE reminders ADD COLUMN $name $type")
          }
          db.execSQL("UPDATE reminders SET definedAlarmAtMs = eventStartMs")
          db.execSQL("ALTER TABLE creation_receipts ADD COLUMN kind TEXT NOT NULL DEFAULT 'Create'")
          db.execSQL("ALTER TABLE history ADD COLUMN targetMs INTEGER DEFAULT NULL")
          mapOf(
              "mode" to "TEXT NOT NULL DEFAULT 'Alarm'",
              "sound" to "TEXT NOT NULL DEFAULT 'remilo'",
              "vibration" to "INTEGER NOT NULL DEFAULT 0",
              "snoozeMinutes" to "INTEGER NOT NULL DEFAULT 10",
              "eligible" to "INTEGER NOT NULL DEFAULT 1",
            )
            .forEach { (name, type) ->
              db.execSQL("ALTER TABLE pending_schedules ADD COLUMN $name $type")
            }
          db.execSQL(
            "CREATE TABLE IF NOT EXISTS settings (id TEXT NOT NULL PRIMARY KEY, revision INTEGER NOT NULL, snoozeMinutes INTEGER NOT NULL, tomorrowMorning INTEGER NOT NULL, tomorrowAfternoon INTEGER NOT NULL, tomorrowEvening INTEGER NOT NULL, sound TEXT NOT NULL, vibration INTEGER NOT NULL, theme TEXT NOT NULL, lastOperationId TEXT NOT NULL)"
          )
        }
      }

    internal val MIGRATIONS: Array<Migration> =
      arrayOf(
        MIGRATION_1_2,
        MIGRATION_2_3,
        MIGRATION_3_4,
        MIGRATION_4_5,
        MIGRATION_5_6,
        MIGRATION_13_14,
        MIGRATION_14_15,
        MIGRATION_15_16,
        MIGRATION_16_17,
        MIGRATION_17_18,
        object : Migration(18, 19) {
          override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("ALTER TABLE reminders ADD COLUMN details TEXT DEFAULT NULL")
            db.execSQL("ALTER TABLE series ADD COLUMN changes TEXT DEFAULT NULL")
          }
        },
        object : Migration(19, 20) {
          override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("ALTER TABLE settings ADD COLUMN trashDays INTEGER NOT NULL DEFAULT 30")
            db.execSQL("ALTER TABLE settings ADD COLUMN completedDays INTEGER NOT NULL DEFAULT 0")
            db.execSQL(
              "ALTER TABLE settings ADD COLUMN routineHistoryDays INTEGER NOT NULL DEFAULT 0"
            )
            db.execSQL("ALTER TABLE reminders ADD COLUMN retentionSinceMs INTEGER DEFAULT NULL")
            db.execSQL(
              "UPDATE reminders SET retentionSinceMs = ? WHERE deleted = 1",
              arrayOf(System.currentTimeMillis()),
            )
          }
        },
        object : Migration(20, 21) {
          override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("ALTER TABLE reminders ADD COLUMN seriesTrashId TEXT DEFAULT NULL")
            db.execSQL(
              "CREATE TABLE series_trash (id TEXT NOT NULL PRIMARY KEY, segmentId TEXT NOT NULL, fromSlot TEXT, atMs INTEGER NOT NULL, rules TEXT NOT NULL)"
            )
          }
        },
        object : Migration(21, 22) {
          override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL(
              "ALTER TABLE settings ADD COLUMN hideAlarmTitlesWhenLocked INTEGER NOT NULL DEFAULT 0"
            )
          }
        },
        *(6..12).map(::migrateEarlyContentTo18).toTypedArray(),
      )
  }
}
