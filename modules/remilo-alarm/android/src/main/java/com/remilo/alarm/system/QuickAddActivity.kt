package com.remilo.alarm.system

import android.app.Activity
import android.app.ActivityManager
import android.content.ComponentName
import android.content.Intent
import android.os.Bundle
import android.os.UserManager
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.atomic.AtomicBoolean

/** The launcher starts this private activity as the shortcut publisher, in an isolated task. */
class QuickAddActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    try {
      if (
        savedInstanceState != null ||
          intent.action != "com.remilo.app.QUICK_ADD" ||
          intent.data != null ||
          intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0 ||
          !getSystemService(UserManager::class.java).isUserUnlocked
      )
        return

      val main = ComponentName(packageName, "$packageName.MainActivity")
      // Relaunching a singleTask root finishes activities above it, including document pickers.
      for (task in getSystemService(ActivityManager::class.java).appTasks) {
        val info = task.taskInfo ?: continue
        if (info.baseActivity == main && info.numActivities > 1 && info.topActivity != main) {
          task.moveToFront()
          return
        }
      }

      // Use an ordinary launch. Neither a URL nor any supplied extras/flags reach the editor.
      startActivity(Intent.makeMainActivity(main).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      QuickAddRequests.offer()
    } catch (_: IllegalArgumentException) {
      // A task can disappear between inspection and moveToFront. Never queue a late draft.
    } catch (_: SecurityException) {
      // A system launch restriction leaves the current task untouched.
    } finally {
      finish()
    }
  }
}

/** One process-only request survives a cold UI start. A wake-up is never itself a request. */
internal object QuickAddRequests {
  private val pending = AtomicBoolean()
  private val observers = CopyOnWriteArraySet<() -> Unit>()

  fun offer() {
    if (pending.compareAndSet(false, true)) observers.forEach { it() }
  }

  fun take() = pending.getAndSet(false)

  fun observe(listener: () -> Unit): AutoCloseable {
    observers.add(listener)
    return AutoCloseable { observers.remove(listener) }
  }
}
