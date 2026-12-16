package com.remilo.alarm.system

import android.app.NotificationManager
import android.content.Context
import android.os.UserManager
import androidx.work.WorkManager

/** Removes persisted Android work and notifications left by older installations. */
object RetiredIntegrationCleanup {
  fun remove(context: Context) {
    val app = context.applicationContext
    if (!app.getSystemService(UserManager::class.java).isUserUnlocked) return
    val state = app.getSharedPreferences("remilo-upgrades", Context.MODE_PRIVATE)
    val key = "calendar-retired"
    if (state.getBoolean(key, false)) return
    runCatching {
      val notifications = app.getSystemService(NotificationManager::class.java)
      notifications.cancel("calendar-review", 600)
      notifications.deleteNotificationChannel("remilo-calendar-review-v1")
      val work = WorkManager.getInstance(app)
      val periodic = work.cancelUniqueWork("remilo-calendar-periodic").result
      val pending = work.cancelUniqueWork("remilo-calendar-pending").result
      // A failed or interrupted cancellation gets another attempt at the next startup.
      periodic.addListener(
        {
          pending.addListener(
            {
              runCatching {
                periodic.get()
                pending.get()
                state.edit().putBoolean(key, true).apply()
              }
            },
            app.mainExecutor,
          )
        },
        app.mainExecutor,
      )
    }
  }
}
