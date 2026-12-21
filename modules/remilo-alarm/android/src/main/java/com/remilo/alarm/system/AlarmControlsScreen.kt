package com.remilo.alarm.system

import android.graphics.BitmapFactory
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.remilo.alarm.R
import com.remilo.alarm.core.AlarmPresentationPolicy
import com.remilo.alarm.data.AlertRecord
import com.remilo.alarm.engine.AlarmEngine
import com.remilo.alarm.presentation.AtmosphereTokens
import com.remilo.alarm.presentation.L10n
import com.remilo.alarm.presentation.NativeMessages
import java.text.DateFormat
import java.util.Date
import java.util.TimeZone
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

internal enum class AlarmControlAction(val commandKind: String) {
  CompleteDelivery("CompleteDelivery"),
  StartRoutine("StartRoutine"),
  DismissRoutine("DismissRoutineAlarm"),
  RoutineSnooze("SnoozeRoutineAlarm"),
  Postpone("Postpone"),
  DoneAll("DoneAll"),
  PostponeAll("PostponeAll"),
}

/**
 * Rendering only. Native observation, guarded actions and confirmed dismissal stay in the activity.
 */
@Composable
internal fun AlarmControlsScreen(
  current: AlarmEngine.SessionSnapshot?,
  busy: Boolean,
  error: String?,
  onAction: (AlarmControlAction, AlertRecord?) -> Unit,
  onRetry: () -> Unit,
  roles: AtmosphereTokens.Roles,
  progress: String? = null,
  refreshError: String? = null,
  unconfirmed: Boolean = false,
) {
  val density = LocalDensity.current
  val scroll = rememberScrollState()
  var footerHeight by remember { mutableIntStateOf(0) }
  val members = current?.members.orEmpty()
  val single = members.size == 1
  Surface(color = Color(roles.canvas), modifier = Modifier.fillMaxSize()) {
    BoxWithConstraints(Modifier.fillMaxSize().safeDrawingPadding()) {
      // Measured footer is a sibling of the form viewport. At extreme heights it
      // joins one accessible scroller instead of clipping targets or overlapping cards.
      val footerOverflows =
        with(density) { footerHeight.toDp() } >
          maxHeight - (AtmosphereTokens.nativeSingle + AtmosphereTokens.spaceSm).dp
      val art =
        when {
          footerOverflows || density.fontScale >= 1.8f || maxHeight < 440.dp -> 0.dp
          single && maxHeight < 560.dp -> 0.dp
          single -> AtmosphereTokens.secondary.dp
          density.fontScale < 1.3f -> AtmosphereTokens.secondary.dp
          else -> 0.dp
        }
      val body: @Composable () -> Unit = {
        AlarmBody(current, busy || unconfirmed, roles, art, onAction, refreshError, onRetry)
      }
      val footer: @Composable () -> Unit = {
        AlarmFooter(
          current,
          busy,
          error,
          progress,
          roles,
          onAction,
          onRetry,
          Modifier.onSizeChanged { footerHeight = it.height },
          unconfirmed,
        )
      }
      if (footerOverflows) {
        Column(Modifier.fillMaxSize().verticalScroll(scroll)) {
          body()
          footer()
        }
      } else {
        Column(Modifier.fillMaxSize()) {
          Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll)) {
            body()
          }
          footer()
        }
      }
    }
  }
}

@Composable
private fun AlarmBody(
  current: AlarmEngine.SessionSnapshot?,
  busy: Boolean,
  roles: AtmosphereTokens.Roles,
  artHeight: androidx.compose.ui.unit.Dp,
  onAction: (AlarmControlAction, AlertRecord?) -> Unit,
  refreshError: String?,
  onRetry: () -> Unit,
) {
  val timeFormat = rememberDeviceTimeFormat()
  val members = current?.members.orEmpty()
  Column(Modifier.fillMaxWidth()) {
    val stateHeading =
      if (members.size > 1)
        if (current?.state == "Active") L10n.text(NativeMessages.m_a4a311697a61(members.size))
        else L10n.text(NativeMessages.m_66ddb200ef99(members.size))
      else null
    AlarmHeader(stateHeading, roles, artHeight)
    Column(
      Modifier.fillMaxWidth().padding(AtmosphereTokens.spaceGutter.dp),
      verticalArrangement = Arrangement.spacedBy(AtmosphereTokens.spaceMd.dp),
    ) {
      refreshError?.let { RefreshBanner(it, busy, roles, onRetry) }
      if (current == null) {
        CircularProgressIndicator()
        Text(L10n.text(NativeMessages.m_ef3765955e59()))
      } else if (members.isEmpty()) Text(L10n.text(NativeMessages.m_79527b2274c6()))
      else {
        val titleCounts = members.groupingBy { it.second }.eachCount()
        members.forEachIndexed { index, (record, title) ->
          key(record.occurrenceId) {
            Surface(
              shape = RoundedCornerShape(AtmosphereTokens.shapeGroup.dp),
              color = Color(roles.surface),
            ) {
              Column(
                Modifier.fillMaxWidth().padding(AtmosphereTokens.spaceGutter.dp),
                verticalArrangement = Arrangement.spacedBy(AtmosphereTokens.spaceSm.dp),
              ) {
                Row(
                  verticalAlignment = Alignment.CenterVertically,
                  modifier = Modifier.fillMaxWidth(),
                  horizontalArrangement =
                    Arrangement.spacedBy(AtmosphereTokens.spaceSm.dp, Alignment.CenterHorizontally),
                ) {
                  ReminderGlyph(Color(roles.onSurfaceVariant))
                  Text(
                    title,
                    style =
                      if (members.size > 1 && PresentationLanguage.language == "zh-Hans")
                        MaterialTheme.typography.headlineMedium
                      else MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.weight(1f, fill = false).semantics { heading() },
                  )
                }

                val state =
                  if (current.state == "Active") L10n.text(NativeMessages.m_1ce1890d9f80())
                  else L10n.text(NativeMessages.m_aa3e565dfaa9())
                if (members.size == 1 && current.state != "Active")
                  Text(
                    state,
                    style = MaterialTheme.typography.bodyMedium,
                    color = Color(roles.onSurfaceVariant),
                  )
                val time = timeFormat.format(Date(record.targetMs))
                if (members.size == 1) {
                  BoxWithConstraints(Modifier.fillMaxWidth()) {
                    val density = LocalDensity.current
                    val measurer = androidx.compose.ui.text.rememberTextMeasurer()
                    val clock = time.replace(' ', '\u00a0')
                    val style =
                      MaterialTheme.typography.displayMedium.copy(fontWeight = FontWeight.SemiBold)
                    val required =
                      measurer
                        .measure(
                          clock,
                          style.copy(fontSize = AtmosphereTokens.typeDisplay.sp),
                          softWrap = false,
                        )
                        .size
                        .width
                    val fit = with(density) { maxWidth.toPx() } / required.coerceAtLeast(1)
                    val size =
                      (AtmosphereTokens.typeDisplay * fit.coerceAtMost(1f)).coerceAtLeast(
                        AtmosphereTokens.typeBody.toFloat()
                      )
                    Text(
                      clock,
                      style = style,
                      fontSize = size.sp,
                      lineHeight = (size * 1.32f).sp,
                      color = Color(roles.onSurface),
                      modifier = Modifier.align(Alignment.Center),
                    )
                  }
                } else TimingRow(L10n.text(NativeMessages.m_eaf9eb2fb8f9()), time, roles)
                if (members.size > 1)
                  AlarmActions(
                    record,
                    if (titleCounts[title] == 1) title
                    else L10n.text(NativeMessages.repeated_reminder_title(title, index + 1)),
                    current.state,
                    busy,
                    roles,
                    AtmosphereTokens.nativeMember,
                    onAction,
                    current.observedAtMs,
                    grouped = true,
                  )
              }
            }
          }
        }
      }
    }
  }
}

@Composable
private fun AlarmHeader(
  stateHeading: String?,
  roles: AtmosphereTokens.Roles,
  artHeight: androidx.compose.ui.unit.Dp,
) {
  val bitmap =
    rememberAlarmArtwork(if (artHeight > 0.dp) sceneResource(roles.drawableName) else null)
  val hasArt = bitmap != null
  var textHeight by remember { mutableIntStateOf(0) }
  Box(Modifier.fillMaxWidth().heightIn(min = artHeight)) {
    if (bitmap != null) {
      SceneArtwork(
        bitmap,
        roles,
        artHeight <= AtmosphereTokens.secondary.dp,
        Modifier.matchParentSize(),
      )
      if (roles.headerScrimAlpha > 0f)
        Canvas(Modifier.matchParentSize()) {
          // Protect the actual label area, then fade back to unobscured scenery.
          // Alpha/ink are measured against the approved hero/compact derivatives.
          val baseline =
            (if (stateHeading == null) AtmosphereTokens.toolbar
              else AtmosphereTokens.toolbar + AtmosphereTokens.spaceGutter)
              .dp
              .toPx()
          val plateau =
            (if (textHeight > 0) textHeight.toFloat() else baseline).coerceAtMost(size.height)
          val scrim = Color(roles.headerScrim).copy(alpha = roles.headerScrimAlpha.toFloat())
          drawRect(scrim, size = Size(size.width, plateau))
          if (plateau < size.height)
            drawRect(
              Brush.verticalGradient(
                listOf(scrim, Color.Transparent),
                startY = plateau,
                endY = (plateau + AtmosphereTokens.spaceLg.dp.toPx()).coerceAtMost(size.height),
              ),
              topLeft = Offset(0f, plateau),
              size = Size(size.width, size.height - plateau),
            )
        }
    }
    Column(
      Modifier.align(Alignment.TopStart)
        .fillMaxWidth(if (hasArt) 0.65f else 1f)
        .onSizeChanged { textHeight = it.height }
        .padding(
          horizontal = AtmosphereTokens.spaceGutter.dp,
          vertical = AtmosphereTokens.spaceSm.dp,
        )
    ) {
      val ink = Color(if (hasArt) roles.headerInk else roles.onSurface)
      Text(
        "Remilo",
        style = MaterialTheme.typography.titleLarge,
        fontWeight = FontWeight.SemiBold,
        color = ink,
        modifier = Modifier.semantics { heading() },
      )
      stateHeading?.let {
        Text(
          it,
          style = MaterialTheme.typography.bodyLarge,
          color = ink,
          modifier = Modifier.semantics { heading() },
        )
      }
    }
  }
}

@Composable
private fun RefreshBanner(
  message: String,
  busy: Boolean,
  roles: AtmosphereTokens.Roles,
  onRetry: () -> Unit,
) {
  Surface(
    shape = RoundedCornerShape(AtmosphereTokens.shapeGroup.dp),
    color = Color(roles.surface),
    border = androidx.compose.foundation.BorderStroke(1.dp, Color(roles.error)),
  ) {
    Column(
      Modifier.fillMaxWidth().padding(AtmosphereTokens.spaceGutter.dp),
      verticalArrangement = Arrangement.spacedBy(AtmosphereTokens.spaceMd.dp),
    ) {
      Text(
        L10n.text(message),
        color = Color(roles.error),
        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
      )
      OutlinedButton(
        onClick = onRetry,
        enabled = !busy,
        shape = RoundedCornerShape(AtmosphereTokens.shapeAction.dp),
        modifier = Modifier.fillMaxWidth().heightIn(min = AtmosphereTokens.target.dp),
      ) {
        Text(L10n.text(NativeMessages.m_24873c1de2a9()))
      }
    }
  }
}

@Composable
private fun AlarmFooter(
  current: AlarmEngine.SessionSnapshot?,
  busy: Boolean,
  error: String?,
  progress: String?,
  roles: AtmosphereTokens.Roles,
  onAction: (AlarmControlAction, AlertRecord?) -> Unit,
  onRetry: () -> Unit,
  modifier: Modifier,
  unconfirmed: Boolean,
) {
  Surface(color = Color(roles.canvas), modifier = modifier.fillMaxWidth()) {
    Column(
      Modifier.padding(AtmosphereTokens.spaceGutter.dp),
      verticalArrangement = Arrangement.spacedBy(AtmosphereTokens.spaceMd.dp),
    ) {
      progress?.let { message ->
        Text(
          message,
          color = Color(roles.onSurfaceVariant),
          modifier = Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
        )
      }
      error?.let {
        Text(
          L10n.text(it),
          color = Color(roles.error),
          modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        )
        OutlinedButton(
          onClick = onRetry,
          enabled = !busy,
          shape = RoundedCornerShape(AtmosphereTokens.shapeAction.dp),
          modifier = Modifier.fillMaxWidth().heightIn(min = AtmosphereTokens.target.dp),
        ) {
          Text(
            if (unconfirmed) L10n.text(NativeMessages.m_94d292cade49())
            else L10n.text(NativeMessages.m_24873c1de2a9())
          )
        }
      }
      val members = current?.members.orEmpty()
      if (members.size == 1) {
        val (record, title) = members.single()
        AlarmActions(
          record,
          title,
          current!!.state,
          busy || unconfirmed,
          roles,
          AtmosphereTokens.nativeSingle,
          onAction,
          current.observedAtMs,
        )
      } else if (AlarmPresentationPolicy.canShowOrdinaryBulk(members.map { it.first.profile })) {
        FilledAlarmButton(
          L10n.text(NativeMessages.m_47a6585d63ac(members.size)),
          L10n.text(NativeMessages.m_befa490a5b8a(members.size)),
          busy || unconfirmed,
          roles,
          AtmosphereTokens.nativeSingle,
          checkmark = true,
        ) {
          onAction(AlarmControlAction.DoneAll, null)
        }
        PostponeGroupButton(members.size, busy || unconfirmed, roles) {
          onAction(AlarmControlAction.PostponeAll, null)
        }
      }
    }
  }
}

@Composable
private fun AlarmActions(
  record: AlertRecord,
  title: String,
  state: String,
  busy: Boolean,
  roles: AtmosphereTokens.Roles,
  minimum: Int,
  onAction: (AlarmControlAction, AlertRecord?) -> Unit,
  observedAtMs: Long = System.currentTimeMillis(),
  grouped: Boolean = false,
) {
  if (record.profile == com.remilo.alarm.core.RoutinePolicy.PROFILE) {
    fun description(action: String) =
      if (grouped) L10n.text(NativeMessages.routine_alarm_member_action(action, title)) else action

    val start = L10n.text(NativeMessages.routine_alarm_start())
    val snooze = L10n.text(NativeMessages.m_ba743825e921(record.snoozeMinutes))
    val dismiss = L10n.text(NativeMessages.routine_alarm_dismiss())
    Column(
      Modifier.fillMaxWidth(),
      verticalArrangement = Arrangement.spacedBy(AtmosphereTokens.spaceMd.dp),
    ) {
      FilledAlarmButton(
        start,
        description(start),
        busy,
        roles,
        minimum,
      ) {
        onAction(AlarmControlAction.StartRoutine, record)
      }
      val snoozeAllowed = observedAtMs + record.snoozeMinutes * 60_000L < record.expiresAtMs
      OutlinedButton(
        onClick = { onAction(AlarmControlAction.RoutineSnooze, record) },
        enabled = !busy && snoozeAllowed,
        shape = RoundedCornerShape(AtmosphereTokens.shapeRoundAction.dp),
        modifier =
          Modifier.fillMaxWidth().heightIn(min = minimum.dp).semantics {
            if (grouped) contentDescription = description(snooze)
          },
      ) {
        Text(snooze)
      }
      if (!snoozeAllowed)
        Text(
          L10n.text(NativeMessages.routine_snooze_day_end()),
          color = Color(roles.onSurfaceVariant),
          style = MaterialTheme.typography.bodyMedium,
        )
      TextButton(
        onClick = { onAction(AlarmControlAction.DismissRoutine, record) },
        enabled = !busy,
        modifier =
          Modifier.fillMaxWidth().heightIn(min = AtmosphereTokens.target.dp).semantics {
            if (grouped) contentDescription = description(dismiss)
          },
      ) {
        Text(dismiss)
      }
    }
    return
  }
  val stateLabel =
    if (state == "Active") L10n.text(NativeMessages.m_b22fd07a194a())
    else L10n.text(NativeMessages.m_1827590dc0e9())
  val density = LocalDensity.current
  BoxWithConstraints(Modifier.fillMaxWidth()) {
    // The approved member row is compact at ordinary text size. Stack when text
    // or usable width needs more room, retaining both measured action minimums.
    val inline =
      minimum == AtmosphereTokens.nativeMember && maxWidth >= 280.dp && density.fontScale <= 1.15f
    if (inline)
      Row(
        Modifier.fillMaxWidth().height(IntrinsicSize.Min),
        horizontalArrangement = Arrangement.spacedBy(AtmosphereTokens.spaceMd.dp),
      ) {
        FilledAlarmButton(
          L10n.text(NativeMessages.m_62aa4b87cc52()),
          L10n.text(NativeMessages.m_f86d3dead362(title, stateLabel)),
          busy,
          roles,
          minimum,
          Modifier.weight(1f).fillMaxHeight(),
          compact = true,
          checkmark = true,
        ) {
          onAction(AlarmControlAction.CompleteDelivery, record)
        }
        PostponeAlarmButton(
          record,
          title,
          stateLabel,
          busy,
          roles,
          minimum,
          Modifier.weight(1f).fillMaxHeight(),
          compact = true,
          onAction = onAction,
        )
      }
    else
      Column(
        Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(AtmosphereTokens.spaceMd.dp),
      ) {
        FilledAlarmButton(
          L10n.text(NativeMessages.m_62aa4b87cc52()),
          L10n.text(NativeMessages.m_f86d3dead362(title, stateLabel)),
          busy,
          roles,
          minimum,
          checkmark = true,
        ) {
          onAction(AlarmControlAction.CompleteDelivery, record)
        }
        PostponeAlarmButton(record, title, stateLabel, busy, roles, minimum, onAction = onAction)
      }
  }
}

@Composable
private fun PostponeAlarmButton(
  record: AlertRecord,
  title: String,
  stateLabel: String,
  busy: Boolean,
  roles: AtmosphereTokens.Roles,
  minimum: Int,
  modifier: Modifier = Modifier,
  compact: Boolean = false,
  onAction: (AlarmControlAction, AlertRecord?) -> Unit,
) {
  OutlinedButton(
    onClick = { onAction(AlarmControlAction.Postpone, record) },
    enabled = !busy,
    shape = RoundedCornerShape(AtmosphereTokens.shapeRoundAction.dp),
    colors =
      ButtonDefaults.outlinedButtonColors(
        containerColor = Color(roles.surface),
        contentColor = Color(roles.primary),
        disabledContentColor = Color(roles.disabledInk),
      ),
    border =
      androidx.compose.foundation.BorderStroke(
        1.dp,
        Color(if (busy) roles.disabledInk else roles.primary),
      ),
    contentPadding =
      PaddingValues(
        horizontal = (if (compact) AtmosphereTokens.spaceSm else AtmosphereTokens.spaceGutter).dp,
        vertical = AtmosphereTokens.spaceSm.dp,
      ),
    modifier =
      modifier.fillMaxWidth().heightIn(min = minimum.dp).semantics {
        contentDescription =
          L10n.text(NativeMessages.postpone_member_accessibility(title, stateLabel))
      },
  ) {
    Text(
      L10n.text(NativeMessages.postpone_action()),
      fontSize = AtmosphereTokens.typeBody.sp,
      lineHeight = AtmosphereTokens.spaceLg.sp,
    )
  }
}

@Composable
private fun PostponeGroupButton(
  count: Int,
  busy: Boolean,
  roles: AtmosphereTokens.Roles,
  onClick: () -> Unit,
) {
  OutlinedButton(
    onClick = onClick,
    enabled = !busy,
    shape = RoundedCornerShape(AtmosphereTokens.shapeRoundAction.dp),
    colors =
      ButtonDefaults.outlinedButtonColors(
        containerColor = Color(roles.surface),
        contentColor = Color(roles.primary),
        disabledContentColor = Color(roles.disabledInk),
      ),
    border =
      androidx.compose.foundation.BorderStroke(
        1.dp,
        Color(if (busy) roles.disabledInk else roles.primary),
      ),
    contentPadding =
      PaddingValues(
        horizontal = AtmosphereTokens.spaceGutter.dp,
        vertical = AtmosphereTokens.spaceSm.dp,
      ),
    modifier =
      Modifier.fillMaxWidth().heightIn(min = AtmosphereTokens.nativeSingle.dp).semantics {
        contentDescription = L10n.text(NativeMessages.postpone_all_action(count))
      },
  ) {
    Text(
      L10n.text(NativeMessages.postpone_all_action(count)),
      fontSize = AtmosphereTokens.typeBody.sp,
      lineHeight = AtmosphereTokens.spaceLg.sp,
    )
  }
}

@Composable
private fun FilledAlarmButton(
  label: String,
  description: String,
  busy: Boolean,
  roles: AtmosphereTokens.Roles,
  minimum: Int,
  modifier: Modifier = Modifier,
  compact: Boolean = false,
  checkmark: Boolean = false,
  onClick: () -> Unit,
) {
  Button(
    onClick = onClick,
    enabled = !busy,
    shape = RoundedCornerShape(AtmosphereTokens.shapeRoundAction.dp),
    contentPadding =
      PaddingValues(
        horizontal = (if (compact) AtmosphereTokens.spaceSm else AtmosphereTokens.spaceGutter).dp,
        vertical = AtmosphereTokens.spaceSm.dp,
      ),
    colors =
      ButtonDefaults.buttonColors(
        containerColor = Color(roles.primary),
        contentColor = Color(roles.onPrimary),
        disabledContainerColor = Color(roles.disabledSurface),
        disabledContentColor = Color(roles.disabledInk),
      ),
    modifier =
      modifier.fillMaxWidth().heightIn(min = minimum.dp).semantics {
        contentDescription = description
      },
  ) {
    if (checkmark) {
      Canvas(Modifier.size(24.dp)) {
        val ink = Color(if (busy) roles.disabledInk else roles.onPrimary)
        drawLine(
          ink,
          Offset(size.width * .2f, size.height * .5f),
          Offset(size.width * .42f, size.height * .72f),
          2.dp.toPx(),
          StrokeCap.Round,
        )
        drawLine(
          ink,
          Offset(size.width * .42f, size.height * .72f),
          Offset(size.width * .8f, size.height * .28f),
          2.dp.toPx(),
          StrokeCap.Round,
        )
      }
      Spacer(Modifier.width(AtmosphereTokens.spaceSm.dp))
    }
    Text(
      label,
      fontSize =
        (if (PresentationLanguage.language == "zh-Hans") AtmosphereTokens.typeBody
          else AtmosphereTokens.typeHeading)
          .sp,
      lineHeight =
        (if (PresentationLanguage.language == "zh-Hans") AtmosphereTokens.chineseBodyLineHeight
          else AtmosphereTokens.typeHeading + AtmosphereTokens.spaceSm)
          .sp,
    )
  }
}

@Composable
private fun TimingRow(label: String, value: String, roles: AtmosphereTokens.Roles) {
  Row(
    Modifier.fillMaxWidth(),
    horizontalArrangement = Arrangement.spacedBy(AtmosphereTokens.spaceSm.dp),
    verticalAlignment = Alignment.Top,
  ) {
    Text(
      L10n.text(label),
      style = MaterialTheme.typography.bodyMedium,
      color = Color(roles.onSurfaceVariant),
      modifier = Modifier.width(80.dp),
    )
    Text(
      value,
      style = MaterialTheme.typography.bodyLarge,
      color = Color(roles.onSurface),
      modifier = Modifier.weight(1f),
    )
  }
}

@Composable
private fun ReminderGlyph(color: Color) {
  Canvas(Modifier.size(28.dp)) {
    val stroke = 1.8.dp.toPx()
    drawCircle(color, radius = size.minDimension * 0.37f, style = Stroke(stroke))
    drawLine(color, center, Offset(center.x, size.height * 0.28f), stroke)
    drawLine(color, center, Offset(size.width * 0.68f, center.y), stroke)
  }
}

private fun sceneResource(name: String): Int? =
  when (name) {
    "remilo_scene_sunrise_light_v1" -> R.drawable.remilo_scene_sunrise_light_v1
    "remilo_scene_sunrise_dark_v1" -> R.drawable.remilo_scene_sunrise_dark_v1
    "remilo_scene_sky_light_v1" -> R.drawable.remilo_scene_sky_light_v1
    "remilo_scene_sky_dark_v1" -> R.drawable.remilo_scene_sky_dark_v1
    "remilo_scene_evening_light_v1" -> R.drawable.remilo_scene_evening_light_v1
    "remilo_scene_evening_dark_v1" -> R.drawable.remilo_scene_evening_dark_v1
    "remilo_scene_night_light_v2" -> R.drawable.remilo_scene_night_light_v2
    "remilo_scene_night_dark_v2" -> R.drawable.remilo_scene_night_dark_v2
    else -> null
  }

@Composable
private fun rememberAlarmArtwork(resource: Int?): ImageBitmap? {
  if (resource == null) return null
  val resources = LocalContext.current.resources
  return key(resources, resource) {
    produceState<ImageBitmap?>(null) {
        value =
          withContext(Dispatchers.IO) {
            try {
              BitmapFactory.decodeResource(resources, resource)?.asImageBitmap()
            } catch (_: Exception) {
              null
            } catch (_: OutOfMemoryError) {
              null
            }
          }
      }
      .value
  }
}

@Composable
private fun SceneArtwork(
  bitmap: ImageBitmap,
  roles: AtmosphereTokens.Roles,
  compact: Boolean,
  modifier: Modifier,
) {
  val focalX = if (compact) roles.compactX else roles.heroX
  val focalY = if (compact) roles.compactY else roles.heroY
  val cropAlignment =
    remember(focalX, focalY) {
      object : Alignment {
        override fun align(
          size: IntSize,
          space: IntSize,
          layoutDirection: LayoutDirection,
        ): IntOffset {
          // Focal values identify source pixels, rather than fractional alignment of
          // the crop overflow. This matches the app and the approved crop previews.
          val x =
            (space.width / 2f - size.width * focalX)
              .roundToInt()
              .coerceIn(minOf(0, space.width - size.width), 0)
          val y =
            (space.height / 2f - size.height * focalY)
              .roundToInt()
              .coerceIn(minOf(0, space.height - size.height), 0)
          return IntOffset(x, y)
        }
      }
    }
  Image(
    bitmap = bitmap,
    contentDescription = null,
    modifier = modifier,
    contentScale = ContentScale.Crop,
    alignment = cropAlignment,
  )
}

/** Observer follows this rendering owner, including Direct Boot without private reads. */
@Composable
internal fun rememberDeviceTimeFormat(
  zone: TimeZone = TimeZone.getDefault()
): java.text.DateFormat {
  val context = LocalContext.current
  var observation by remember { mutableIntStateOf(0) }
  DisposableEffect(context) {
    val subscription = runCatching {
      TimeDisplayPreferences.observe(context) {
        AlarmEngine.get(context).presentationChanged {
          android.os.Handler(android.os.Looper.getMainLooper()).post { observation++ }
        }
      }
    }
      .getOrNull()
    onDispose { subscription?.close() }
  }
  return remember(
    context,
    observation,
    zone.id,
    PresentationLanguage.localeTag,
    TimeDisplayPreferences.read(context)["uses24HourClock"],
  ) {
    java.text
      .SimpleDateFormat(
        android.text.format.DateFormat.getBestDateTimePattern(
          java.util.Locale.forLanguageTag(PresentationLanguage.localeTag),
          if (TimeDisplayPreferences.read(context)["uses24HourClock"] == true) "Hm" else "hm",
        ),
        java.util.Locale.forLanguageTag(PresentationLanguage.localeTag),
      )
      .apply { timeZone = zone }
  }
}
