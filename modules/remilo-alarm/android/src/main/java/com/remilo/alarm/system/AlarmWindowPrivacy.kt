package com.remilo.alarm.system

import android.app.KeyguardManager
import android.content.Context
import android.os.UserManager

internal object AlarmWindowPrivacy {
  /** null covers both Direct Boot and an unavailable observation. */
  fun locked(context: Context): Boolean? = runCatching {
    if (context.getSystemService(UserManager::class.java)?.isUserUnlocked != true) return null
    val keyguard = context.getSystemService(KeyguardManager::class.java) ?: return null
    keyguard.isKeyguardLocked || keyguard.isDeviceLocked
  }
    .getOrNull()

  fun revealsTitles(locked: Boolean?, hideWhenLocked: Boolean?): Boolean =
    locked != null && hideWhenLocked != null && (!locked || !hideWhenLocked)
}
