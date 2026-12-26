package com.remilo.alarm.system

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import com.remilo.alarm.core.RoutinePolicy
import com.remilo.alarm.data.AlertRecord
import com.remilo.alarm.engine.AlarmEngine
import com.remilo.alarm.presentation.AtmosphereTokens
import com.remilo.alarm.presentation.L10n
import com.remilo.alarm.presentation.NativeMessages
import com.remilo.alarm.presentation.remiloTypography
import java.time.LocalDate
import java.time.ZoneId
import org.junit.After
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class, qualifiers = "w420dp-h940dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class AlarmControlsScreenTest {
  @get:Rule val compose = createEmptyComposeRule()
  private lateinit var host: ActivityController<ComponentActivity>
  private val target =
    LocalDate.of(2026, 6, 12)
      .atTime(7, 30)
      .atZone(ZoneId.systemDefault())
      .toInstant()
      .toEpochMilli()
  private val first = AlertRecord("one", target, 7, "Alerting")
  private val initial =
    AlarmEngine.SessionSnapshot(
      "session",
      "Active",
      listOf(first to "Water the plants"),
      "light",
      "sunrise",
      observedAtMs = target + 120000,
    )
  private var snapshot by mutableStateOf(initial)
  private var busy by mutableStateOf(false)
  private var failed by mutableStateOf(false)
  private var refresh by mutableStateOf(false)
  private val actions = mutableListOf<Pair<AlarmControlAction, AlertRecord?>>()
  private var retries = 0
  @Volatile private var scene = false

  @Test
  fun usesLocalFacesAndSurvivesMissingFonts() {
    val assets = org.robolectric.RuntimeEnvironment.getApplication().assets
    val fonts = com.remilo.alarm.presentation.RemiloFonts(assets)
    val fallback = androidx.compose.ui.text.font.FontFamily.SansSerif
    for (name in listOf("RemiloTitle", "RemiloText", "RemiloClock")) {
      assertNotEquals(fallback, fonts.face(name))
      assertSame(fonts.face(name), fonts.face(name))
    }
    assertEquals(fallback, fonts.face("missing-face"))
  }

  @After
  fun close() {
    if (::host.isInitialized) {
      PresentationLanguage.update(host.get(), "en")
      host.pause().stop().destroy()
    }
  }

  private fun show(
    small: Boolean = false,
    scale: Float = 1f,
    chinese: Boolean = false,
    full: Boolean = false,
  ) {
    host = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    PresentationLanguage.update(
      host.get(),
      if (chinese) "zh-Hans" else "en",
      uses24HourClock = full,
    )
    host.get().setContent {
      CompositionLocalProvider(LocalDensity provides Density(1f, scale)) {
        val roles = AtmosphereTokens.containedColors(snapshot.atmosphere, snapshot.theme)
        MaterialTheme(
          colorScheme = alarmColorScheme(roles, snapshot.theme == "dark"),
          typography = remiloTypography(),
        ) {
          Box(Modifier.size(if (small) 320.dp else 390.dp, if (small) 568.dp else 844.dp)) {
            AlarmControlsScreen(
              snapshot,
              busy,
              if (failed) "Could not confirm this action. Retry the same action." else null,
              { action, record -> actions.add(action to record) },
              { retries++ },
              roles,
              progress =
                if (busy) L10n.text(NativeMessages.m_0ecd3e28afdc(snapshot.members.first().second))
                else null,
              refreshError = if (refresh) "Could not refresh alarm controls." else null,
              unconfirmed = failed,
              onSceneVisible = { scene = it },
            )
          }
        }
      }
    }
    host.windowFocusChanged(true)
    compose.waitForIdle()
  }

  @Test
  fun renderedAlarmActionsUseTheCapturedPalette() {
    show()
    for (language in listOf("en", "zh-Hans")) {
      compose.runOnIdle { PresentationLanguage.update(host.get(), language) }
      for (sceneId in listOf("plain", "sunrise", "sky", "evening", "night")) for (mode in
        listOf("light", "dark")) {
        val roles = AtmosphereTokens.colors(sceneId, mode)
        val pair = initial.copy(theme = mode, atmosphere = sceneId)
        val second = first.copy(occurrenceId = "two", targetMs = target + 60000)
        val routine = first.copy(profile = RoutinePolicy.PROFILE, expiresAtMs = target + 3600000)
        val group = pair.copy(members = pair.members + (second to "Bring lunch"))
        val cases =
          mapOf(
            "single" to pair,
            "group" to group,
            "routine" to pair.copy(members = listOf(routine to "Morning stretches")),
            "private" to group.copy(hideAlarmTitlesWhenLocked = true).forWindow(host.get(), true),
          )
        for ((name, data) in cases) {
          compose.runOnIdle { snapshot = data }
          compose.waitForIdle()
          if (sceneId != "plain" && (name == "single" || name == "routine"))
            compose.waitUntil(5000) { scene }
          if (name == "private") {
            compose.onNodeWithText("Water the plants").assertDoesNotExist()
            compose.onNodeWithText("Bring lunch").assertDoesNotExist()
          }
          compose.runOnIdle {
            captureControls(host.get(), "$language-$sceneId-$mode-$name", roles.primary.toInt())
          }
        }
      }
    }
  }

  private fun button(text: String) = compose.onNode(hasText(text) and hasClickAction())

  private fun clock() =
    compose.onNodeWithContentDescription(
      L10n.text(
        NativeMessages.ringing_target_time(
          TimeDisplayPreferences.formatter().format(java.util.Date(target))
        )
      )
    )

  @Test
  fun plainReleasesTheLandscapeAndKeepsTheSameAlarmControlsInBothModes() {
    show()
    compose.waitUntil(5000) { scene }
    for (theme in listOf("light", "dark")) {
      compose.runOnIdle { snapshot = initial.copy(theme = theme, atmosphere = "plain") }
      compose.waitForIdle()
      assertNull(AtmosphereTokens.containedColors("plain", theme).drawableName)
      assertFalse(scene)
      compose.onNodeWithText("Water the plants").assertIsDisplayed()
      clock().assertIsDisplayed()
      button("Mark as done").assertHeightIsAtLeast(64.dp).assertIsDisplayed()
      button("Postpone").assertHeightIsAtLeast(64.dp).assertIsDisplayed()
    }
  }

  @Test
  fun allCapturedScenesKeepTheTargetAboveStableOrdinaryActions() {
    show()
    val done = button("Mark as done")
    val later = button("Postpone")
    for (atmosphere in listOf("sunrise", "sky", "evening", "night")) for (theme in
      listOf("light", "dark")) {
      compose.runOnIdle { snapshot = initial.copy(theme = theme, atmosphere = atmosphere) }
      compose.waitForIdle()
      compose.waitUntil(5000) { scene }
      val title = compose.onNodeWithText("Water the plants").assertIsDisplayed()
      val time = clock().assertIsDisplayed()
      assertTrue(title.getUnclippedBoundsInRoot().bottom <= time.getUnclippedBoundsInRoot().top)
      assertTrue(time.getUnclippedBoundsInRoot().bottom <= done.getUnclippedBoundsInRoot().top)
      done.assertHeightIsAtLeast(64.dp).assertIsDisplayed()
      later.assertHeightIsAtLeast(64.dp).assertIsDisplayed()
    }
    val top = done.getUnclippedBoundsInRoot().top
    val shortTop = compose.onNodeWithText("Water the plants").getUnclippedBoundsInRoot().top
    val medium = "Water the plants on the balcony before leaving for the weekend"
    compose.runOnIdle { snapshot = initial.copy(members = listOf(first to medium)) }
    compose.waitForIdle()
    compose.waitUntil(5000) { scene }
    val mediumTop = compose.onNodeWithText(medium).getUnclippedBoundsInRoot().top
    assertTrue(mediumTop < shortTop)

    val long =
      "Water the plants on the balcony, move the herbs into the shade, refill the watering can and leave the spare key with Natalie while we’re away for the weekend"
    compose.runOnIdle { snapshot = initial.copy(members = listOf(first to long)) }
    compose.waitForIdle()
    compose.waitUntil(5000) { scene }
    val longTop = compose.onNodeWithText(long).assertIsDisplayed().getUnclippedBoundsInRoot().top
    assertTrue(longTop < mediumTop)
    assertEquals(top, done.getUnclippedBoundsInRoot().top)

    done.performClick()
    later.performClick()
    compose.runOnIdle {
      assertEquals(
        listOf(AlarmControlAction.CompleteDelivery to first, AlarmControlAction.Postpone to first),
        actions,
      )
    }
  }

  @Test
  fun narrowLargeTextScrollsTheTitleIndependentlyOfTimeAndActions() {
    val title = "给阳台上的花浇水，把薄荷搬到阴凉处，出门前记得关好窗户。".repeat(5)
    snapshot = initial.copy(members = listOf(first to title), theme = "dark", atmosphere = "night")
    show(small = true, scale = 2f, chinese = true, full = true)
    compose.onNodeWithText(title).assertIsDisplayed()
    val time = compose.onNodeWithContentDescription("闹钟时间：07:30").assertIsDisplayed()
    val done = button("标记为完成").assertIsDisplayed()
    val original = listOf(time, done).map { it.getUnclippedBoundsInRoot() }
    assertFalse(scene)

    val scroll = compose.onNode(hasScrollAction())
    val range = scroll.fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange]
    assertEquals(0f, range.value(), 0f)
    assertTrue(range.maxValue() > 0)
    scroll.performSemanticsAction(SemanticsActions.ScrollBy) { assertTrue(it(0f, 10000f)) }
    compose.waitForIdle()
    assertEquals(range.maxValue(), range.value(), 1f)
    assertEquals(original, listOf(time, done).map { it.getUnclippedBoundsInRoot() })

    button(L10n.text(NativeMessages.postpone_action())).assertHeightIsAtLeast(64.dp).performClick()
    compose.runOnIdle { assertEquals(AlarmControlAction.Postpone to first, actions.single()) }
  }

  @Test
  fun shortScreenKeepsTheSunAndFreesItsSpaceForRecovery() {
    show(small = true, chinese = true)
    compose.waitUntil(5000) { scene }
    compose.onNodeWithContentDescription("闹钟时间：上午7:30").assertIsDisplayed()

    compose.runOnIdle { failed = true }
    button(L10n.text(NativeMessages.m_94d292cade49())).assertIsDisplayed().performClick()
    compose.runOnIdle {
      assertFalse(scene)
      assertEquals(1, retries)
    }
  }

  @Test
  fun retryAndRefreshStayReachableAndDoNotDuplicateAnUnconfirmedAction() {
    snapshot = initial.redacted("Reminder")
    failed = true
    show(small = true, scale = 1.5f)
    compose.onNodeWithText("Water the plants", substring = true).assertDoesNotExist()
    compose.onNodeWithText("Reminder").assertIsDisplayed()
    button("Mark as done").assertIsNotEnabled()
    button("Postpone").assertIsNotEnabled()

    button(L10n.text(NativeMessages.m_94d292cade49())).assertHeightIsAtLeast(48.dp).performClick()
    compose.runOnIdle {
      assertEquals(1, retries)
      failed = false
      busy = true
    }
    button("Mark as done").assertIsNotEnabled()
    compose.onNodeWithText(L10n.text(NativeMessages.m_0ecd3e28afdc("Reminder"))).assertIsDisplayed()
    compose.runOnIdle {
      busy = false
      refresh = true
    }
    button("Refresh controls").performScrollTo().performClick()
    compose.runOnIdle {
      assertEquals(2, retries)
      assertTrue(actions.isEmpty())
    }
  }

  @Test
  fun oversizedFeedbackAndButtonsRemainReachableInOneViewport() {
    val routine = first.copy(profile = RoutinePolicy.PROFILE, expiresAtMs = target + 60000)
    snapshot = initial.copy(members = listOf(routine to "Routine"))
    failed = true
    show(small = true, scale = 2f)
    val dismiss = button(L10n.text(NativeMessages.routine_alarm_dismiss()))
    dismiss.performScrollTo().assertIsDisplayed().assertIsNotEnabled()
    val retry = button(L10n.text(NativeMessages.m_94d292cade49()))
    retry.performScrollTo().assertIsDisplayed().performClick()
    compose.runOnIdle {
      assertEquals(1, retries)
      assertTrue(actions.isEmpty())
    }
  }

  @Test
  fun groupedActionsKeepTheirCountAndRoutineControlsStaySeparate() {
    val second = first.copy(occurrenceId = "two", targetMs = target + 60000)
    snapshot = initial.copy(members = initial.members + (second to "Bring lunch"))
    show(small = true, full = true)
    compose.onNodeWithText("2 alarms ringing").assertIsDisplayed()

    button(L10n.text(NativeMessages.m_47a6585d63ac(2))).performClick()
    button(L10n.text(NativeMessages.postpone_all_action(2))).performClick()
    val routine = first.copy(profile = RoutinePolicy.PROFILE, expiresAtMs = target + 3600000)
    compose.runOnIdle {
      assertEquals(
        listOf(AlarmControlAction.DoneAll to null, AlarmControlAction.PostponeAll to null),
        actions,
      )
      snapshot = initial.copy(members = listOf(routine to "Morning stretches"))
    }
    button("Mark as done").assertDoesNotExist()
    button("Postpone").assertDoesNotExist()

    button(L10n.text(NativeMessages.routine_alarm_start()))
      .assertHeightIsAtLeast(64.dp)
      .performClick()
    button(L10n.text(NativeMessages.m_ba743825e921(routine.snoozeMinutes))).performClick()
    button(L10n.text(NativeMessages.routine_alarm_dismiss()))
      .assertHeightIsAtLeast(48.dp)
      .performClick()
    compose.runOnIdle {
      assertEquals(
        listOf(
          AlarmControlAction.StartRoutine,
          AlarmControlAction.RoutineSnooze,
          AlarmControlAction.DismissRoutine,
        ),
        actions.drop(2).map { it.first },
      )
      assertTrue(actions.drop(2).all { it.second == routine })
      snapshot =
        initial.copy(members = listOf(routine.copy(expiresAtMs = target + 120000) to "Routine"))
    }
    button(L10n.text(NativeMessages.m_ba743825e921(routine.snoozeMinutes))).assertIsNotEnabled()
  }

  @Test
  fun relockedMixedGroupUsesNumberedSpokenActionsForTheSameMembers() {
    val routine =
      first.copy(
        occurrenceId = "two",
        generation = 9,
        profile = RoutinePolicy.PROFILE,
        expiresAtMs = target + 3600000,
      )
    val visible =
      initial.copy(
        members = initial.members + (routine to "Private routine title"),
        hideAlarmTitlesWhenLocked = true,
      )
    snapshot = visible
    show(small = true, scale = 1.8f, chinese = true, full = true)
    compose.runOnIdle { snapshot = visible.forWindow(host.get(), true) }
    compose.onNodeWithText("Water the plants").assertDoesNotExist()
    compose.onNodeWithText("Private routine title").assertDoesNotExist()
    val ordinary = L10n.text(NativeMessages.alarm_private_member(1))
    val routineLabel = L10n.text(NativeMessages.alarm_private_member(2))
    val dismiss = L10n.text(NativeMessages.routine_alarm_dismiss())
    compose
      .onNodeWithContentDescription(
        L10n.text(
          NativeMessages.postpone_member_accessibility(
            ordinary,
            L10n.text(NativeMessages.m_b22fd07a194a()),
          )
        )
      )
      .performScrollTo()
      .performClick()
    compose
      .onNodeWithContentDescription(
        L10n.text(NativeMessages.routine_alarm_member_action(dismiss, routineLabel))
      )
      .performScrollTo()
      .performClick()
    compose.runOnIdle {
      assertEquals(
        listOf(AlarmControlAction.Postpone to first, AlarmControlAction.DismissRoutine to routine),
        actions,
      )
    }
  }
}

// As with WidgetRenderTest, keep only synthetic renders in the ignored module build.
internal fun captureControls(host: ComponentActivity, name: String, action: Int) {
  val content = host.findViewById<android.view.View>(android.R.id.content)
  val bitmap =
    android.graphics.Bitmap.createBitmap(
      content.width,
      content.height,
      android.graphics.Bitmap.Config.ARGB_8888,
    )
  try {
    content.draw(android.graphics.Canvas(bitmap))
    val file = java.io.File("build/alarm-captures/$name.png")
    file.parentFile?.mkdirs()
    file.outputStream().use { bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
    val pixels = IntArray(bitmap.width * bitmap.height)
    bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
    assertTrue("Expected a filled action in $name", pixels.count { it == action } > 1000)
  } finally {
    bitmap.recycle()
  }
}
