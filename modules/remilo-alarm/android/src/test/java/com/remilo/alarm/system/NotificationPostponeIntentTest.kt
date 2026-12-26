package com.remilo.alarm.system

import android.Manifest
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import com.remilo.alarm.R
import com.remilo.alarm.core.AppearancePolicy
import com.remilo.alarm.core.RoutinePolicy
import com.remilo.alarm.data.AlertRecord
import com.remilo.alarm.presentation.L10n
import com.remilo.alarm.presentation.NativeMessages
import org.json.JSONObject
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
class NotificationPostponeIntentTest {
  private val context: Context
    get() = RuntimeEnvironment.getApplication()

  private val appearance = AppearancePolicy.captured("sky", "light")

  private fun record(id: String = "ordinary", generation: Long = 7) =
    AlertRecord(id, 1000, generation, "Alerting", sessionId = "session")

  @Before
  fun setup() {
    shadowOf(context as Application).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
    PresentationLanguage.update(context, "en")
  }

  private fun request(handle: PendingIntent): JSONObject {
    assertTrue(handle.isImmutable)
    assertTrue(shadowOf(handle).isActivity)
    val intent = shadowOf(handle).savedIntent
    assertEquals(Intent.ACTION_VIEW, intent.action)
    assertEquals(context.packageName + ".MainActivity", intent.component!!.className)
    assertEquals(context.packageName, intent.component!!.packageName)
    val uri = intent.data!!
    assertEquals("remilo", uri.scheme)
    assertEquals("/", uri.path)
    assertTrue(uri.authority.isNullOrEmpty())
    assertEquals(setOf("postponeRequest"), uri.queryParameterNames)
    assertFalse(uri.toString().contains("Private title"))
    assertFalse(uri.toString().contains("private-notes"))
    return JSONObject(uri.getQueryParameter("postponeRequest")!!)
  }

  @Test
  fun completionAndPendingSnoozeUseTheResolvedLanguage() {
    PresentationLanguage.update(context, "zh-Hans")
    try {
      assertEquals("提醒已完成", L10n.text(context, completionFeedback(null)))
      assertEquals("3 项提醒已完成", L10n.text(context, completionFeedback(3)))
      assertTrue(L10n.text(context, NativeMessages.m_4de0046f02ad()).contains("稍后提醒"))
      assertTrue(L10n.text(context, NativeMessages.m_45e526025bd7("Read 今天")).contains("Read 今天"))
    } finally {
      PresentationLanguage.update(context, "en")
    }
  }

  @Test
  fun ringingUsesTheSystemPaletteAndOnlyTheSingleTargetInEitherLanguage() {
    val target =
      java.time.LocalDate.of(2026, 6, 12)
        .atTime(19, 30)
        .atZone(java.time.ZoneId.systemDefault())
        .toInstant()
        .toEpochMilli()
    val alarm = record().copy(targetMs = target)
    val notifications = AlarmNotifications(context)
    for (scene in listOf("sunrise", "sky", "evening", "night")) {
      for (mode in listOf("light", "dark")) {
        val language = if (mode == "dark") "zh-Hans" else "en"
        val full = scene == "sky" || scene == "night"
        PresentationLanguage.update(context, language, uses24HourClock = full)
        val n =
          notifications.ringing(
            "session",
            listOf(alarm to "Private title"),
            AppearancePolicy.captured(scene, mode),
            atMs = target + 120000,
          )
        val time = if (full) "19:30" else if (language == "en") "7:30 PM" else "下午7:30"
        val subtitle = if (language == "en") "Remilo · $time alarm" else "Remilo · $time 的闹钟"
        for (version in listOf(n, n.publicVersion)) {
          assertEquals(target, version.`when`)
          assertEquals(Notification.COLOR_DEFAULT, version.color)
          assertFalse(version.extras.getBoolean(Notification.EXTRA_COLORIZED))
          assertFalse(version.extras.getBoolean(Notification.EXTRA_SHOW_WHEN))
          assertEquals(R.drawable.ic_remilo_notification, version.smallIcon.resId)
          assertNotNull(version.smallIcon.loadDrawable(context))
          assertEquals(
            "ic_agenda_${scene}_$mode",
            context.resources.getResourceEntryName(version.getLargeIcon().resId),
          )
          assertNotNull(version.getLargeIcon().loadDrawable(context))
          assertEquals(
            subtitle,
            version.extras
              .getCharSequence(Notification.EXTRA_TEXT)
              .toString()
              .replace('\u202f', ' ')
              .replace('\u00a0', ' '),
          )
        }
        assertFalse(n.publicVersion.extras.toString().contains("Private title"))
        assertEquals("Private title", n.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
        val group =
          notifications.ringing(
            "two",
            listOf(alarm to "Private title", record("other") to "Other title"),
            AppearancePolicy.captured(scene, mode),
          )
        for (version in listOf(group, group.publicVersion)) {
          assertEquals(n.getLargeIcon().resId, version.getLargeIcon().resId)
          assertEquals(R.drawable.ic_remilo_notification, version.smallIcon.resId)
          assertEquals(Notification.COLOR_DEFAULT, version.color)
          assertFalse(version.extras.getBoolean(Notification.EXTRA_SHOW_WHEN))
          assertEquals(
            if (language == "en") "2 reminders ringing" else "2 项提醒正在响铃",
            version.extras.getCharSequence(Notification.EXTRA_TITLE),
          )
          assertEquals(
            if (language == "en") "Remilo · alarm ringing" else "Remilo · 闹钟正在响铃",
            version.extras.getCharSequence(Notification.EXTRA_TEXT),
          )
          assertFalse(version.extras.toString().contains("Private title"))
          assertFalse(version.extras.toString().contains("Other title"))
        }
      }
    }
    PresentationLanguage.update(context, "en")
    val group =
      notifications.ringing("two", listOf(alarm to "A", record("other") to "B"), appearance)
    assertEquals("Remilo · alarm ringing", group.extras.getCharSequence(Notification.EXTRA_TEXT))
    assertFalse(group.extras.getBoolean(Notification.EXTRA_SHOW_WHEN))
  }

  @Test
  fun optionalArtworkCanBeAbsentWithoutChangingRingingContentOrActions() {
    val notifications = AlarmNotifications(context)
    val members = listOf(record() to "Private title", record("other") to "Other title")
    for (count in 1..2) {
      RuntimeEnvironment.setFontScale(1.25f)
      val withIcon = notifications.ringing("session", members.take(count), appearance)
      RuntimeEnvironment.setFontScale(2f)
      val withoutIcon = notifications.ringing("session", members.take(count), appearance)
      for ((shown, omitted) in
        listOf(withIcon to withoutIcon, withIcon.publicVersion to withoutIcon.publicVersion)) {
        assertNotNull(shown.getLargeIcon())
        assertNull(omitted.getLargeIcon())
        assertEquals(R.drawable.ic_remilo_notification, omitted.smallIcon.resId)
        assertEquals(shown.contentIntent, omitted.contentIntent)
        assertEquals(shown.visibility, omitted.visibility)
        if (count == 1) assertEquals(shown.`when`, omitted.`when`)
        assertEquals(
          shown.extras.getBoolean(Notification.EXTRA_SHOW_WHEN),
          omitted.extras.getBoolean(Notification.EXTRA_SHOW_WHEN),
        )
        for (key in listOf(Notification.EXTRA_TITLE, Notification.EXTRA_TEXT)) {
          assertEquals(shown.extras.getCharSequence(key), omitted.extras.getCharSequence(key))
        }
        assertEquals(
          shown.actions.map { it.title to it.actionIntent },
          omitted.actions.map { it.title to it.actionIntent },
        )
      }
    }
  }

  @Test
  fun ordinaryRingingPrivateAndPublicActionsOpenHomeWithSameCapturedRequest() {
    val notification =
      AlarmNotifications(context)
        .ringing("session", listOf(record() to "Private title"), appearance)
    assertEquals(1000L, notification.`when`)
    assertEquals(1000L, notification.publicVersion.`when`)
    assertEquals(
      listOf("Mark as done", "Postpone"),
      notification.actions.map { it.title.toString() },
    )
    assertEquals(
      listOf("Mark as done", "Postpone"),
      notification.publicVersion.actions.map { it.title.toString() },
    )
    val action = notification.actions[1].actionIntent
    assertEquals(action, notification.publicVersion.actions[1].actionIntent)
    val capture = request(action)
    assertEquals(
      setOf("kind", "occurrenceId", "expectedGeneration"),
      capture.keys().asSequence().toSet(),
    )
    assertEquals("Single", capture.getString("kind"))
    assertEquals("ordinary", capture.getString("occurrenceId"))
    assertEquals(7L, capture.getLong("expectedGeneration"))
    assertTrue(shadowOf(notification.actions[0].actionIntent).isBroadcast)
    assertEquals(AlarmNotifications.RINGING_CHANNEL, notification.channelId)
    assertEquals(
      AlarmActivity::class.java.name,
      shadowOf(notification.contentIntent).savedIntent.component!!.className,
    )
  }

  @Test
  fun notificationModeHasDirectPostponeWithoutAlarmAudioOrFullScreen() {
    val record = record().copy(mode = "Notification", state = "Notified")
    AlarmNotifications(context).regular(record, "Private title", appearance)
    val notification =
      context
        .getSystemService(NotificationManager::class.java)
        .activeNotifications
        .single()
        .notification
    assertEquals(1000L, notification.`when`)
    assertEquals(1000L, notification.publicVersion.`when`)
    assertEquals(
      listOf("Mark as done", "Postpone"),
      notification.actions.map { it.title.toString() },
    )
    assertEquals(
      notification.actions[1].actionIntent,
      notification.publicVersion.actions[1].actionIntent,
    )
    request(notification.actions[1].actionIntent)
    assertNull(notification.fullScreenIntent)
    assertEquals(AlarmNotifications.NOTIFICATION_CHANNEL, notification.channelId)
    assertNull(shadowOf(context as Application).nextStartedService)
  }

  @Test
  fun groupRequestFreezesOnlyShownMembersAndPostingNewGenerationDoesNotRewriteOldIntent() {
    val first = record("a/with?reserved&字", 1)
    val second = record("b", 2)
    val notification =
      AlarmNotifications(context)
        .ringing("session", listOf(second to "Private title", first to "private-notes"), appearance)
    assertEquals(
      listOf("Mark all as done (2)", "Postpone all"),
      notification.actions.map { it.title.toString() },
    )
    val old = notification.actions[1].actionIntent
    val capture = request(old)
    assertEquals(setOf("kind", "expectedSessionId", "members"), capture.keys().asSequence().toSet())
    assertEquals("Group", capture.getString("kind"))
    assertEquals("session", capture.getString("expectedSessionId"))
    val members = capture.getJSONArray("members")
    assertEquals(2, members.length())
    assertEquals(first.occurrenceId, members.getJSONObject(0).getString("occurrenceId"))
    assertEquals(1L, members.getJSONObject(0).getLong("expectedGeneration"))
    assertEquals("b", members.getJSONObject(1).getString("occurrenceId"))
    val later =
      AlarmNotifications(context)
        .ringing(
          "session",
          listOf(
            first.copy(generation = 3) to "Private title",
            second to "private-notes",
            record("later", 1) to "Later",
          ),
          appearance,
        )
    assertNotEquals(old, later.actions[1].actionIntent)
    assertEquals(2, request(old).getJSONArray("members").length())
    assertEquals(
      1L,
      request(old).getJSONArray("members").getJSONObject(0).getLong("expectedGeneration"),
    )
  }

  @Test
  fun attentionNotificationReplacesQuickSnoozeWithCapturedPostponeOnly() {
    AlarmNotifications(context).unresolved(record().copy(state = "TimedOut", sessionId = null))
    val notification =
      context
        .getSystemService(NotificationManager::class.java)
        .activeNotifications
        .single()
        .notification
    assertEquals(listOf("Postpone"), notification.actions.map { it.title.toString() })
    assertEquals("Single", request(notification.actions.single().actionIntent).getString("kind"))
    assertEquals(AlarmNotifications.ATTENTION_CHANNEL, notification.channelId)
  }

  @Test
  fun routineAndMixedNotificationsRetainExistingControlsAndCannotUseOrdinaryPostpone() {
    val routine =
      record("routine", 1).copy(profile = RoutinePolicy.PROFILE, expiresAtMs = 1_000_000)
    val notification =
      AlarmNotifications(context)
        .ringing("session", listOf(routine to "Routine title"), appearance, atMs = 1000)
    assertEquals(
      listOf("Start", "Snooze 10m", "Dismiss"),
      notification.actions.map { it.title.toString() },
    )
    val mixed =
      AlarmNotifications(context)
        .ringing(
          "session",
          listOf(routine to "Routine title", record() to "Private title"),
          appearance,
          atMs = 1000,
        )
    assertTrue(mixed.actions.isNullOrEmpty())
    assertTrue(mixed.publicVersion.actions.isNullOrEmpty())
    assertThrows(IllegalArgumentException::class.java) {
      NotificationPostponeIntent.single(context, routine)
    }
    assertThrows(IllegalArgumentException::class.java) {
      NotificationPostponeIntent.group(context, "session", listOf(record(), routine))
    }
    assertEquals(
      "com.remilo.alarm.routinesnooze",
      shadowOf(notification.actions[1].actionIntent).savedIntent.action,
    )
  }

  @Test
  fun routineNotificationActionsKeepTheirScopeAndDurationInBothPrivacyVariants() {
    val routine =
      record("routine", 3)
        .copy(profile = RoutinePolicy.PROFILE, snoozeMinutes = 25, expiresAtMs = 1_501_000)
    fun ring(atMs: Long) =
      AlarmNotifications(context)
        .ringing("session", listOf(routine to "Private title"), appearance, atMs = atMs)
    try {
      for (language in listOf("en", "zh-Hans")) {
        PresentationLanguage.update(context, language)
        val labels =
          if (language == "en") listOf("Start", "Snooze 25m", "Dismiss")
          else listOf("开始", "25 分钟后提醒", "关闭闹钟")
        val before = ring(999)
        val boundary = ring(1000)
        for (n in listOf(before, before.publicVersion)) {
          assertEquals(labels, n.actions.map { it.title.toString() })
          val (start, snooze, dismiss) = n.actions.map { shadowOf(it.actionIntent).savedIntent }
          assertEquals("routine", start.getStringExtra("startRoutineId"))
          assertEquals(3L, start.getLongExtra("startRoutineGeneration", -1))
          assertEquals("com.remilo.alarm.routinesnooze", snooze.action)
          assertEquals(25, snooze.getIntExtra("snoozeMinutes", -1))
          assertEquals("com.remilo.alarm.routinedismiss", dismiss.action)
          assertEquals("session", dismiss.getStringExtra("routineSessionId"))
        }
        for (n in listOf(boundary, boundary.publicVersion)) {
          assertEquals(listOf(labels.first(), labels.last()), n.actions.map { it.title.toString() })
        }
      }
    } finally {
      PresentationLanguage.update(context, "en")
    }
  }
}
