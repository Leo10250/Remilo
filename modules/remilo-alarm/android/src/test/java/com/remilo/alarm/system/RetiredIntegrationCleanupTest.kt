package com.remilo.alarm.system

import android.app.Application
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Looper
import android.os.UserManager
import androidx.work.Configuration
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.testing.SynchronousExecutor
import androidx.work.testing.WorkManagerTestInitHelper
import java.util.concurrent.TimeUnit
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class RetiredIntegrationCleanupTest {
  class UnusedWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork() = error("The delayed fixture must never run")
  }

  @Test
  fun unlockedUpgradeRetiresOnlyLegacyWorkAndNotifications() {
    val app = RuntimeEnvironment.getApplication()
    val user = shadowOf(app.getSystemService(UserManager::class.java))
    user.setUserUnlocked(true)
    WorkManagerTestInitHelper.initializeTestWorkManager(
      app,
      Configuration.Builder().setExecutor(SynchronousExecutor()).build(),
    )
    val work = WorkManager.getInstance(app)
    val periodic =
      PeriodicWorkRequestBuilder<UnusedWorker>(1, TimeUnit.HOURS)
        .setInitialDelay(1, TimeUnit.HOURS)
        .build()
    val pending =
      OneTimeWorkRequestBuilder<UnusedWorker>().setInitialDelay(1, TimeUnit.HOURS).build()
    val widget =
      OneTimeWorkRequestBuilder<UnusedWorker>().setInitialDelay(1, TimeUnit.HOURS).build()
    work
      .enqueueUniquePeriodicWork(
        "remilo-calendar-periodic",
        ExistingPeriodicWorkPolicy.KEEP,
        periodic,
      )
      .result
      .get(5, TimeUnit.SECONDS)
    work
      .enqueueUniqueWork("remilo-calendar-pending", ExistingWorkPolicy.KEEP, pending)
      .result
      .get(5, TimeUnit.SECONDS)
    work
      .enqueueUniqueWork("local-widget", ExistingWorkPolicy.KEEP, widget)
      .result
      .get(5, TimeUnit.SECONDS)

    val notifications = app.getSystemService(NotificationManager::class.java)
    listOf("remilo-calendar-review-v1", "local-delivery").forEach {
      notifications.createNotificationChannel(
        NotificationChannel(it, it, NotificationManager.IMPORTANCE_LOW)
      )
    }
    notifications.notify(
      "calendar-review",
      600,
      Notification.Builder(app, "remilo-calendar-review-v1").build(),
    )
    notifications.notify("local", 600, Notification.Builder(app, "local-delivery").build())

    user.setUserUnlocked(false)
    RetiredIntegrationCleanup.remove(app)
    assertEquals(WorkInfo.State.ENQUEUED, work.getWorkInfoById(pending.id).get()?.state)
    assertNotNull(notifications.getNotificationChannel("remilo-calendar-review-v1"))

    user.setUserUnlocked(true)
    repeat(2) {
      RetiredIntegrationCleanup.remove(app)
      shadowOf(Looper.getMainLooper()).idle()
      assertEquals(WorkInfo.State.CANCELLED, work.getWorkInfoById(periodic.id).get()?.state)
      assertEquals(WorkInfo.State.CANCELLED, work.getWorkInfoById(pending.id).get()?.state)
      assertEquals(WorkInfo.State.ENQUEUED, work.getWorkInfoById(widget.id).get()?.state)
      assertNull(notifications.getNotificationChannel("remilo-calendar-review-v1"))
      assertNotNull(notifications.getNotificationChannel("local-delivery"))
      assertEquals(listOf("local"), notifications.activeNotifications.map { it.tag })
    }
  }
}
