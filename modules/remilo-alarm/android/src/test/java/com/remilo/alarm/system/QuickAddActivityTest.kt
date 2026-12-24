package com.remilo.alarm.system

import android.app.ActivityManager
import android.app.Application
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.UserManager
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAppTask

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class QuickAddActivityTest {
  private val app = RuntimeEnvironment.getApplication()
  private val users = shadowOf(app.getSystemService(UserManager::class.java))

  private fun shortcut() =
    Intent(app, QuickAddActivity::class.java)
      .setAction("com.remilo.app.QUICK_ADD")
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)

  private fun launch(intent: Intent): Intent? {
    val controller = Robolectric.buildActivity(QuickAddActivity::class.java, intent).create()
    assertTrue(controller.get().isFinishing)
    return shadowOf(app).nextStartedActivity
  }

  @After
  fun reset() {
    users.setUserUnlocked(true)
    QuickAddRequests.take()
  }

  @Test
  fun coldStartDoesNotForwardContentOrTaskClearingAndWarmSignalsCoalesce() {
    val outgoing =
      requireNotNull(launch(shortcut().putExtra("title", "not a draft").putExtra("save", true)))
    assertEquals(Intent.ACTION_MAIN, outgoing.action)
    assertEquals(app.packageName + ".MainActivity", outgoing.component?.className)
    assertTrue(outgoing.hasCategory(Intent.CATEGORY_LAUNCHER))
    assertEquals(Intent.FLAG_ACTIVITY_NEW_TASK, outgoing.flags)
    assertNull(outgoing.extras)
    assertNull(outgoing.data)
    assertTrue(QuickAddRequests.take())
    assertFalse(QuickAddRequests.take())
    var signals = 0
    QuickAddRequests.observe { signals++ }
      .use {
        repeat(2) { launch(shortcut()) }
        assertEquals(1, signals)
        assertTrue(QuickAddRequests.take())
        assertFalse(QuickAddRequests.take())
      }
    launch(shortcut())
    assertEquals(1, signals)
    assertTrue(QuickAddRequests.take())
  }

  @Test
  fun aNativeChildResumesWithoutRelaunchingTheRootOrQueuingADraft() {
    val task = ShadowAppTask.newInstance()
    val manager = shadowOf(app.getSystemService(ActivityManager::class.java))
    shadowOf(task)
      .setTaskInfo(
        ActivityManager.RecentTaskInfo().apply {
          baseActivity = ComponentName(app.packageName, app.packageName + ".MainActivity")
          topActivity = ComponentName("android", "android.DocumentPicker")
          numActivities = 2
        }
      )
    manager.setAppTasks(listOf(task))
    try {
      assertNull(launch(shortcut()))
      assertTrue(shadowOf(task).hasMovedToFront())
      assertFalse(QuickAddRequests.take())
    } finally {
      manager.setAppTasks(emptyList())
    }
  }

  @Test
  fun noCaptureFromHistoryLinksUnrelatedActionsOrBeforeFirstUnlock() {
    assertNull(launch(shortcut().addFlags(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY)))
    assertNull(launch(shortcut().setData(Uri.parse("remilo:///edit?id=other"))))
    assertNull(launch(shortcut().setAction(Intent.ACTION_VIEW)))
    users.setUserUnlocked(false)
    assertNull(launch(shortcut()))
    assertFalse(QuickAddRequests.take())
  }
}
