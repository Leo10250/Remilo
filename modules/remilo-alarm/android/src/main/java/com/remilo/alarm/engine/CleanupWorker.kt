package com.remilo.alarm.engine

import android.content.Context
import android.os.UserManager
import android.util.Log
import androidx.work.*
import com.remilo.alarm.data.ContentDao
import com.remilo.alarm.data.SettingsRecord
import java.time.Instant
import java.time.ZoneId
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine

internal object CleanupPolicy {
  val trashOptions = setOf(0, 7, 30, 90)
  val historyOptions = setOf(0, 30, 90, 180, 365)

  fun candidateIds(dao: ContentDao, at: Long): List<String> {
    val settings = dao.settings() ?: SettingsRecord()
    val today = Instant.ofEpochMilli(at).atZone(ZoneId.systemDefault()).toLocalDate()
    // A null cutoff cannot match. Never infer missing completion times from a due date.
    fun cutoff(days: Int, options: Set<Int>) =
      if (days > 0 && days in options) at - TimeUnit.DAYS.toMillis(days.toLong()) else null
    val routine = cutoff(settings.routineHistoryDays, historyOptions)
    return dao.cleanupCandidateIds(
      today.toString(),
      cutoff(settings.trashDays, trashOptions),
      cutoff(settings.completedDays, historyOptions),
      routine?.let { today.minusDays(settings.routineHistoryDays.toLong()).toString() },
      routine,
    )
  }
}

class CleanupWorker(context: Context, parameters: WorkerParameters) :
  CoroutineWorker(context, parameters) {
  companion object {
    fun schedule(context: Context, immediate: Boolean = false) {
      try {
        val manager = WorkManager.getInstance(context)
        manager.enqueueUniquePeriodicWork(
          "remilo-cleanup-daily",
          ExistingPeriodicWorkPolicy.KEEP,
          PeriodicWorkRequest.Builder(CleanupWorker::class.java, 1, TimeUnit.DAYS).build(),
        )
        if (immediate)
          manager.enqueueUniqueWork(
            "remilo-cleanup-now",
            ExistingWorkPolicy.REPLACE,
            OneTimeWorkRequest.Builder(CleanupWorker::class.java).build(),
          )
      } catch (_: IllegalStateException) {
        // Retried on unlocked recovery. Scheduling must not fail a committed preference.
        Log.w("Remilo", "Cleanup scheduling unavailable")
      }
    }
  }

  override suspend fun doWork(): Result {
    if (!applicationContext.getSystemService(UserManager::class.java).isUserUnlocked)
      return Result.retry()
    val engine = AlarmEngine.get(applicationContext)
    while (!isStopped) {
      val more =
        suspendCancellableCoroutine<Boolean?> { reply ->
          engine.request(
            { engine.cleanupBatch() },
            { reply.resume(it as Boolean) },
            { reply.resume(null) },
          )
        } ?: return Result.retry()
      if (!more) return Result.success()
    }
    return Result.retry()
  }
}
