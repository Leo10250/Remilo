package com.remilo.alarm.system

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.unit.dp
import com.remilo.alarm.core.DeliverySnapshot
import com.remilo.alarm.core.PostponeDraft
import com.remilo.alarm.core.RoutinePolicy
import com.remilo.alarm.data.AlertRecord
import com.remilo.alarm.engine.AlarmEngine
import com.remilo.alarm.presentation.AtmosphereTokens
import com.remilo.alarm.presentation.L10n
import com.remilo.alarm.presentation.NativeMessages
import com.remilo.alarm.presentation.remiloTypography
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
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
import org.robolectric.shadows.ShadowDialog

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class, qualifiers = "w360dp-h800dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class AlarmModalHostTest {
  @get:Rule val compose = createEmptyComposeRule()
  private var controller: ActivityController<ComponentActivity>? = null

  @After
  fun closeHost() {
    controller?.pause()?.stop()?.destroy()
  }

  private fun host(content: @Composable () -> Unit): ComponentActivity {
    val owner = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    controller = owner
    var inputMode: InputModeManager? = null
    return owner.get().also { activity ->
      activity.setShowWhenLocked(true)
      activity.setContent {
        inputMode = LocalInputModeManager.current
        content()
      }
      // setup() makes the Activity visible but does not deliver this window event.
      // Keyboard focus requests require the same focused host window as on device.
      owner.windowFocusChanged(true)
      compose.runOnIdle {
        assertTrue(requireNotNull(inputMode).requestInputMode(InputMode.Keyboard))
      }
    }
  }

  @Test
  fun tiedMembersHaveDistinctActionsAndKeepTheirRecordIdentity() {
    val first = AlertRecord("first", 1000, 1, "Alerting")
    val second =
      first.copy(occurrenceId = "second", profile = RoutinePolicy.PROFILE, expiresAtMs = 900000)
    val snapshot =
      AlarmEngine.SessionSnapshot(
        "session",
        "Active",
        listOf(first to "Twin", second to "Twin"),
        "dark",
        "sky",
      )
    val hits = mutableListOf<Pair<AlarmControlAction, String?>>()
    host {
      MaterialTheme(typography = remiloTypography()) {
        AlarmControlsScreen(
          snapshot,
          false,
          null,
          { action, record -> hits.add(action to record?.occurrenceId) },
          {},
          AtmosphereTokens.containedColors("sky", "dark"),
        )
      }
    }
    fun checkMember(index: Int, vararg actions: AlarmControlAction) {
      val title = L10n.text(NativeMessages.repeated_reminder_title("Twin", index))
      val buttons =
        compose.onAllNodes(hasClickAction() and hasContentDescription(title, substring = true))
      buttons.assertCountEquals(actions.size)
      actions.forEachIndexed { i, action ->
        buttons[i].performScrollTo().performClick()
        compose.runOnIdle {
          assertEquals(action to snapshot.members[index - 1].first.occurrenceId, hits.single())
          hits.clear()
        }
      }
    }
    // Ordinary completion and Postpone must never acquire the routine via a bulk button.
    compose.onAllNodes(hasClickAction()).assertCountEquals(5)
    checkMember(1, AlarmControlAction.CompleteDelivery, AlarmControlAction.Postpone)
    checkMember(
      2,
      AlarmControlAction.StartRoutine,
      AlarmControlAction.RoutineSnooze,
      AlarmControlAction.DismissRoutine,
    )
  }

  @Test
  fun chooserStaysInTheAlarmWindowAndFencesBackgroundAccessibilityAndKeyboardFocus() {
    var open by mutableStateOf(false)
    val backgroundFocus = FocusRequester()
    host {
      MaterialTheme(typography = remiloTypography()) {
        AlarmModalFrame(
          open,
          content = {
            // Deliberately enabled: the frame must fence focus even if a caller misses its busy
            // flag.
            Button(onClick = { open = true }, modifier = Modifier.focusRequester(backgroundFocus)) {
              Text("Background done")
            }
          },
          modal = {
            AlarmPostponeSheet(
              true,
              false,
              "Postpone choices",
              AtmosphereTokens.colors("sky", "light"),
              onClose = { open = false },
              onBackChoices = {},
            ) {
              Button(onClick = {}, modifier = Modifier.fillMaxWidth().heightIn(min = 64.dp)) {
                Text("15 minutes")
              }
              Button(onClick = { open = false }) { Text("Close choices") }
            }
          },
        )
      }
    }
    compose.onNodeWithText("Background done").performSemanticsAction(
      SemanticsActions.RequestFocus
    ) {
      assertTrue(it())
    }
    compose.onNodeWithText("Background done").performClick()
    compose.onNodeWithText("15 minutes").assertIsDisplayed()
    compose.onNodeWithText("Background done").assertDoesNotExist()
    compose.onNodeWithText("15 minutes").performSemanticsAction(SemanticsActions.RequestFocus) {
      assertTrue(it())
    }
    compose.runOnIdle { assertFalse(backgroundFocus.requestFocus()) }
    compose.onNodeWithText("15 minutes").assertIsFocused()
    assertNull(ShadowDialog.getLatestDialog())
    compose.onNodeWithText("Close choices").performClick()
    compose.onNodeWithText("Background done").assertIsDisplayed().assertIsFocused()
    assertNull(ShadowDialog.getLatestDialog())
  }

  @Test
  fun unknownBackCannotDismissAndCustomBackReturnsToVisibleChoices() {
    var open by mutableStateOf(true)
    var canDismiss by mutableStateOf(false)
    var custom by mutableStateOf(true)
    var closeCount = 0
    var backCount = 0
    val activity = host {
      MaterialTheme(typography = remiloTypography()) {
        AlarmModalFrame(
          open,
          content = { Text("Alarm controls") },
          modal = {
            AlarmPostponeSheet(
              canDismiss,
              custom,
              "Postpone choices",
              AtmosphereTokens.colors("sky", "light"),
              onClose = {
                closeCount++
                open = false
              },
              onBackChoices = {
                backCount++
                custom = false
              },
            ) {
              Text(if (custom) "Custom date and time" else "Preset choices")
            }
          },
        )
      }
    }
    compose.onNodeWithText("Custom date and time").assertIsDisplayed()
    compose.runOnIdle { activity.onBackPressedDispatcher.onBackPressed() }
    compose.onNodeWithText("Custom date and time").assertIsDisplayed()
    assertEquals(0, closeCount)
    assertEquals(0, backCount)
    compose.runOnIdle { canDismiss = true }
    compose.runOnIdle { activity.onBackPressedDispatcher.onBackPressed() }
    compose.onNodeWithText("Preset choices").assertIsDisplayed()
    assertEquals(1, backCount)
    assertEquals(0, closeCount)
    compose.runOnIdle { activity.onBackPressedDispatcher.onBackPressed() }
    compose.onNodeWithText("Alarm controls").assertIsDisplayed()
    assertEquals(1, closeCount)
  }

  @Test
  fun zeroPeekCollapseDismissesInsteadOfLeavingAnInvisibleModal() {
    var open by mutableStateOf(true)
    host {
      MaterialTheme(typography = remiloTypography()) {
        AlarmModalFrame(
          open,
          content = { Text("Alarm controls") },
          modal = {
            AlarmPostponeSheet(
              true,
              false,
              "Postpone choices",
              AtmosphereTokens.colors("sky", "light"),
              onClose = { open = false },
              onBackChoices = {},
            ) {
              Text("Preset choices")
            }
          },
        )
      }
    }
    compose.onNodeWithText("Preset choices").assertIsDisplayed()
    compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.Collapse)).performSemanticsAction(
      SemanticsActions.Collapse
    ) {
      it()
    }
    compose.onNodeWithText("Alarm controls").assertIsDisplayed()
    assertNull(ShadowDialog.getLatestDialog())
  }

  @Test
  fun selectedPresetAndCommitUseTheSessionPrimary() {
    var open by mutableStateOf(true)
    val now = System.currentTimeMillis()
    var draft by
      mutableStateOf(
        PostponeDraft(
          "session",
          listOf(DeliverySnapshot.Member("ordinary", 4)),
          false,
          "UTC",
          "15",
          now + 900_000,
          now,
          tomorrowMinutes = listOf(600, 840, 1020),
        )
      )
    var confirmations = 0
    var unconfirmed by mutableStateOf(false)
    var retries = 0
    val fields = mutableListOf<String>()
    val clock =
      SimpleDateFormat("h:mm a", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }
    var pair by mutableStateOf("sky" to "light")
    val activity = host {
      val roles = AtmosphereTokens.colors(pair.first, pair.second)
      MaterialTheme(
        colorScheme = alarmColorScheme(roles, pair.second == "dark"),
        typography = remiloTypography(),
      ) {
        AlarmModalFrame(
          open,
          content = {
            AlarmControlsScreen(
              AlarmEngine.SessionSnapshot(
                "session",
                "Active",
                listOf(AlertRecord("ordinary", now, 4, "Alerting") to "Water the plants"),
                pair.second,
                pair.first,
              ),
              false,
              null,
              { _, _ -> error("Background action") },
              {},
              roles,
            )
          },
          modal = {
            PostponeChooser(
              draft,
              "Water the plants",
              true,
              false,
              unconfirmed,
              null,
              roles,
              onClose = { open = false },
              onChoice = { if (it == "custom") draft = draft.beginCustom(now) },
              onConfirm = {
                confirmations++
                unconfirmed = true
              },
              onRetry = { retries++ },
              onBackChoices = { draft = draft.copy(picker = null) },
              onPickField = { fields.add(it) },
              clockFormat = clock,
              minutesClockFormat = clock,
            )
          },
        )
      }
    }
    try {
      for (language in listOf("en", "zh-Hans")) {
        compose.runOnIdle { PresentationLanguage.update(activity, language) }
        for (scene in listOf("plain", "sunrise", "sky", "evening", "night")) for (mode in
          listOf("light", "dark")) {
          for (custom in listOf(false, true)) {
            compose.runOnIdle {
              pair = scene to mode
              draft = if (custom) draft.beginCustom(now) else draft.copy(picker = null)
            }
            compose.waitForIdle()
            if (!custom) {
              val close = if (language == "en") "Close Postpone alert" else "关闭推迟提醒"
              compose.onNodeWithContentDescription(close).assertIsDisplayed()
            }
            compose.runOnIdle {
              captureControls(
                activity,
                "$language-$scene-$mode-" + if (custom) "custom" else "choices",
                AtmosphereTokens.colors(scene, mode).primary.toInt(),
              )
            }
          }
        }
      }
      assertEquals(0, confirmations)
      assertEquals(0, retries)
      assertTrue(fields.isEmpty())
    } finally {
      PresentationLanguage.update(activity, "en")
    }
  }

  @Test
  fun actualChooserShowsPresetAndConfirmationAndKeepsCustomReachableInTheHostWindow() {
    var open by mutableStateOf(true)
    val now = System.currentTimeMillis()
    var draft by
      mutableStateOf(
        PostponeDraft(
          "session",
          listOf(DeliverySnapshot.Member("ordinary", 4)),
          false,
          "UTC",
          "15",
          now + 900_000,
          now,
          tomorrowMinutes = listOf(600, 840, 1020),
        )
      )
    var confirmations = 0
    var unconfirmed by mutableStateOf(false)
    var retries = 0
    val fields = mutableListOf<String>()
    val clock =
      SimpleDateFormat("h:mm a", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }
    host {
      MaterialTheme(typography = remiloTypography()) {
        AlarmModalFrame(
          open,
          content = { Text("Alarm controls") },
          modal = {
            PostponeChooser(
              draft,
              "Reminder",
              true,
              false,
              unconfirmed,
              null,
              AtmosphereTokens.colors("sky", "light"),
              onClose = { open = false },
              onChoice = { if (it == "custom") draft = draft.beginCustom(now) },
              onConfirm = {
                confirmations++
                unconfirmed = true
              },
              onRetry = { retries++ },
              onBackChoices = { draft = draft.copy(picker = null) },
              onPickField = { fields.add(it) },
              clockFormat = clock,
              minutesClockFormat = clock,
            )
          },
        )
      }
    }
    compose.onNodeWithText("15 min").assertIsDisplayed()
    compose.onNodeWithText("Postpone", useUnmergedTree = true).assertIsDisplayed()
    compose.onNodeWithText("Custom").performScrollTo().assertIsDisplayed()
    compose.onNodeWithText("Postpone", useUnmergedTree = true).assertIsDisplayed()
    compose.onNodeWithText("Custom").performClick()
    val date = compose.onNodeWithContentDescription("Date, ", substring = true)
    val time = compose.onNodeWithContentDescription("Time, ", substring = true)
    date.assertIsDisplayed().performClick()
    time.assertIsDisplayed().performClick()
    assertEquals(listOf("date", "time"), fields)
    compose.onNodeWithContentDescription("Back").assertIsDisplayed().performClick()
    compose.onNodeWithText("Custom").performScrollTo().performClick()
    compose.onNodeWithText("Back to choices").performClick()
    assertEquals(0, confirmations)
    compose.onNodeWithText("Custom").performScrollTo().performClick()
    compose.onNodeWithText("Postpone", useUnmergedTree = true).performClick()
    compose.onNodeWithText("Custom").assertDoesNotExist()
    compose.onNodeWithText("Back to choices").assertDoesNotExist()
    date.assertIsNotEnabled()
    time.assertIsNotEnabled()
    compose.onNodeWithText("Retry postponement").performClick()
    assertEquals(1, confirmations)
    assertEquals(1, retries)
    assertNull(ShadowDialog.getLatestDialog())
  }
}
