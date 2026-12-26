package com.remilo.alarm.system

import android.graphics.BitmapFactory
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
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
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.remilo.alarm.R
import com.remilo.alarm.core.AlarmPresentationPolicy
import com.remilo.alarm.data.AlertRecord
import com.remilo.alarm.engine.AlarmEngine
import com.remilo.alarm.presentation.AtmosphereTokens
import com.remilo.alarm.presentation.L10n
import com.remilo.alarm.presentation.NativeMessages
import java.text.DateFormat
import java.text.FieldPosition
import java.util.Date
import java.util.TimeZone
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

internal fun alarmColorScheme(roles: AtmosphereTokens.Roles, dark: Boolean) =
  (if (dark) darkColorScheme() else lightColorScheme()).copy(
    primary = Color(roles.primary),
    onPrimary = Color(roles.onPrimary),
    background = Color(roles.canvas),
    onBackground = Color(roles.onSurface),
    surface = Color(roles.surface),
    onSurface = Color(roles.onSurface),
    onSurfaceVariant = Color(roles.onSurfaceVariant),
    surfaceVariant = Color(roles.container),
    outline = Color(roles.outline),
    error = Color(roles.error),
  )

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
  onSceneVisible: (Boolean) -> Unit = {},
) {
  val timeFormat = rememberDeviceTimeFormat()
  val density = LocalDensity.current
  val insets = WindowInsets.safeDrawing
  val top = insets.asPaddingValues().calculateTopPadding()
  val bottom = insets.asPaddingValues().calculateBottomPadding()
  var footerHeight by remember { mutableIntStateOf(0) }
  val members = current?.members.orEmpty()
  val single = members.singleOrNull()
  val disabled = busy || unconfirmed
  Surface(color = Color(roles.canvas), modifier = Modifier.fillMaxSize()) {
    BoxWithConstraints(
      Modifier.fillMaxSize()
        .windowInsetsPadding(insets.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom))
    ) {
      val screenHeight = maxHeight + bottom
      val compact = screenHeight < 660.dp || maxWidth < 350.dp || density.fontScale > 1.25f
      val showBulk = AlarmPresentationPolicy.canShowOrdinaryBulk(members.map { it.first.profile })
      val hasFooter = single != null || showBulk || progress != null || error != null
      val together =
        hasFooter &&
          with(density) { footerHeight.toDp() } +
            top +
            (AtmosphereTokens.nativeSingle + AtmosphereTokens.spaceSm).dp > maxHeight
      val footer: @Composable () -> Unit = {
        if (hasFooter) {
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
            compact,
          )
        }
      }
      val body: @Composable () -> Unit = {
        refreshError?.let {
          Box(Modifier.padding(top = top).padding(AtmosphereTokens.spaceGutter.dp)) {
            RefreshBanner(it, disabled, roles, onRetry)
          }
        }
        val safeTop = if (refreshError == null) top else 0.dp
        if (single != null) {
          key(single.first.occurrenceId) {
            SingleAlarm(
              single.second,
              single.first.targetMs,
              timeFormat,
              current!!.state == "Active",
              roles,
              compact,
              safeTop,
              screenHeight,
              error == null && progress == null && refreshError == null,
              onSceneVisible,
            )
          }
        } else {
          AlarmList(current, disabled, roles, timeFormat, safeTop, onAction)
        }
      }
      if (together) {
        // Let the controls themselves scroll only if they would consume the entire viewport.
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
          body()
          footer()
        }
      } else {
        Column(Modifier.fillMaxSize()) {
          val viewport = Modifier.weight(1f).fillMaxWidth()
          if (single == null || refreshError != null) {
            key(current?.id) {
              Column(viewport.verticalScroll(rememberScrollState())) { body() }
            }
          } else Box(viewport) { body() }
          footer()
        }
      }
    }
  }
}

@Composable
private fun AlarmList(
  current: AlarmEngine.SessionSnapshot?,
  busy: Boolean,
  roles: AtmosphereTokens.Roles,
  timeFormat: DateFormat,
  top: Dp,
  onAction: (AlarmControlAction, AlertRecord?) -> Unit,
) {
  val members = current?.members.orEmpty()
  AlarmBrand(Color(roles.onSurface), top, compact = true)
  Column(
    Modifier.fillMaxWidth().padding(AtmosphereTokens.spaceGutter.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(AtmosphereTokens.spaceMd.dp),
  ) {
    if (current == null) {
      CircularProgressIndicator()
      Text(L10n.text(NativeMessages.m_ef3765955e59()))
    } else if (members.isEmpty()) Text(L10n.text(NativeMessages.m_79527b2274c6()))
    else {
      Text(
        if (current.state == "Active") L10n.text(NativeMessages.m_a4a311697a61(members.size))
        else L10n.text(NativeMessages.m_66ddb200ef99(members.size)),
        style = MaterialTheme.typography.headlineLarge,
        fontWeight = FontWeight.SemiBold,
        textAlign = TextAlign.Center,
        color = Color(roles.onSurface),
        modifier = Modifier.semantics { heading() },
      )
      val titleCounts = members.groupingBy { it.second }.eachCount()
      members.forEachIndexed { index, (record, title) ->
        key(record.occurrenceId) {
          Surface(
            shape = RoundedCornerShape(AtmosphereTokens.alarmGutter.dp),
            color = Color(roles.surface),
          ) {
            Column(
              Modifier.fillMaxWidth().padding(AtmosphereTokens.spaceGutter.dp),
              verticalArrangement = Arrangement.spacedBy(AtmosphereTokens.spaceGutter.dp),
            ) {
              FlowRow(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalArrangement = Arrangement.spacedBy(AtmosphereTokens.spaceXs.dp),
                itemVerticalAlignment = Alignment.CenterVertically,
              ) {
                Text(
                  title,
                  style = MaterialTheme.typography.titleMedium,
                  fontWeight = FontWeight.SemiBold,
                  color = Color(roles.onSurface),
                  modifier =
                    Modifier.padding(end = AtmosphereTokens.spaceSm.dp).semantics { heading() },
                )
                AlarmClock(
                  record.targetMs,
                  timeFormat,
                  roles,
                  AtmosphereTokens.typeHeading,
                  grouped = true,
                )
              }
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
  compact: Boolean,
) {
  Surface(color = Color(roles.canvas), modifier = modifier.fillMaxWidth()) {
    Column(
      Modifier.padding(
        if (compact) AtmosphereTokens.spaceGutter.dp else AtmosphereTokens.alarmGutter.dp
      ),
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
        colors =
          ButtonDefaults.outlinedButtonColors(
            containerColor = Color(roles.surface),
            contentColor = Color(roles.primary),
            disabledContainerColor = Color(roles.disabledSurface),
            disabledContentColor = Color(roles.disabledInk),
          ),
        border =
          androidx.compose.foundation.BorderStroke(
            1.dp,
            Color(if (!busy && snoozeAllowed) roles.primary else roles.disabledInk),
          ),
        shape = RoundedCornerShape(AtmosphereTokens.shapeRoundAction.dp),
        modifier =
          Modifier.fillMaxWidth().heightIn(min = minimum.dp).semantics {
            if (grouped) contentDescription = description(snooze)
          },
      ) {
        Text(snooze, textAlign = TextAlign.Center)
      }
      if (!snoozeAllowed)
        Text(
          L10n.text(NativeMessages.routine_snooze_day_end()),
          color = Color(roles.onSurfaceVariant),
          style = MaterialTheme.typography.bodyMedium,
        )
      FilledTonalButton(
        onClick = { onAction(AlarmControlAction.DismissRoutine, record) },
        enabled = !busy,
        shape = RoundedCornerShape(AtmosphereTokens.shapeRoundAction.dp),
        colors =
          ButtonDefaults.filledTonalButtonColors(
            containerColor = Color(roles.container),
            contentColor = Color(roles.onSurface),
            disabledContainerColor = Color(roles.disabledSurface),
            disabledContentColor = Color(roles.disabledInk),
          ),
        modifier =
          Modifier.fillMaxWidth().heightIn(min = AtmosphereTokens.target.dp).semantics {
            if (grouped) contentDescription = description(dismiss)
          },
      ) {
        Text(dismiss, textAlign = TextAlign.Center)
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
      textAlign = TextAlign.Center,
      style = MaterialTheme.typography.labelLarge,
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
      textAlign = TextAlign.Center,
      style = MaterialTheme.typography.labelLarge,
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
      textAlign = TextAlign.Center,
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
private fun SingleAlarm(
  title: String,
  targetMs: Long,
  timeFormat: DateFormat,
  active: Boolean,
  roles: AtmosphereTokens.Roles,
  compact: Boolean,
  top: Dp,
  screenHeight: Dp,
  allowScene: Boolean,
  onSceneVisible: (Boolean) -> Unit,
) {
  BoxWithConstraints(Modifier.fillMaxWidth()) {
    val density = LocalDensity.current
    val measurer = rememberTextMeasurer()
    val chinese = PresentationLanguage.language == "zh-Hans"
    val gutter = if (compact) AtmosphereTokens.spaceGutter.dp else AtmosphereTokens.alarmGutter.dp
    val gap = if (compact) 10.dp else AtmosphereTokens.spaceGutter.dp
    val headline = MaterialTheme.typography.headlineLarge
    fun titleStyle(size: Int, long: Boolean) =
      headline.copy(
        fontSize = size.sp,
        lineHeight =
          (size *
              when {
                chinese -> 1.32f
                long -> 1.22f
                else -> 1.16f
              })
            .sp,
        fontWeight = if (long || chinese) FontWeight.SemiBold else FontWeight(650),
        letterSpacing =
          when {
            chinese -> 0.sp
            long -> (-.022).em
            else -> (-.033).em
          },
        textAlign = if (long) TextAlign.Start else TextAlign.Center,
        lineBreak = if (long) LineBreak.Paragraph else LineBreak.Heading,
      )
    fun measure(style: TextStyle, inset: Dp) =
      measurer.measure(
        title,
        style,
        constraints =
          Constraints(
            maxWidth = with(density) { (maxWidth - inset * 2).roundToPx().coerceAtLeast(1) }
          ),
      )
    // Count actual shaped lines, including Han, hard breaks and accessibility scaling.
    val shortStyle =
      titleStyle(
        if (compact) AtmosphereTokens.alarmCompactTitle else AtmosphereTokens.alarmTitle,
        false,
      )
    val short = measure(shortStyle, gutter)
    val long = short.lineCount > 4
    val inset = if (!long) gutter else if (compact) 18.dp else AtmosphereTokens.spaceLg.dp
    val style =
      if (long)
        titleStyle(
          when {
            maxWidth < 350.dp -> AtmosphereTokens.alarmNarrowLongTitle
            compact -> AtmosphereTokens.alarmCompactTitle
            else -> AtmosphereTokens.alarmLongTitle
          },
          true,
        )
      else shortStyle
    val titleLayout = if (long) measure(style, inset) else short
    val clockSize =
      when {
        long && maxWidth < 350.dp -> AtmosphereTokens.alarmNarrowLongTitle
        compact -> AtmosphereTokens.alarmCompactTime
        else -> AtmosphereTokens.alarmTime
      }
    val clockHeight = with(density) { (clockSize * 1.2f).sp.toDp() }
    val brandHeight =
      top + with(density) { (if (compact) 24 else 27).sp.toDp() } + if (compact) 4.dp else 14.dp
    val readingHeight =
      with(density) { titleLayout.size.height.toDp() } + gap + clockHeight + gap * 2
    val minScene = maxOf(maxWidth * AtmosphereTokens.alarmSceneMinAspect, brandHeight * 2.5f)
    val scene =
      minOf(
        screenHeight * AtmosphereTokens.alarmSceneHeight,
        maxWidth * AtmosphereTokens.alarmSceneMaxAspect,
        maxHeight - readingHeight - if (compact) 14.dp else 30.dp,
      )
    val useScene =
      allowScene &&
        active &&
        density.fontScale < 1.8f &&
        constraints.hasBoundedHeight &&
        scene >= minScene
    val artwork = rememberAlarmArtwork(if (useScene) sceneResource(roles.drawableName) else null)
    val bitmap = artwork.bitmap
    if (bitmap != null) {
      DisposableEffect(Unit) {
        onSceneVisible(true)
        onDispose { onSceneVisible(false) }
      }
    }
    val fixed =
      constraints.hasBoundedHeight &&
        maxHeight >=
          brandHeight +
            clockHeight +
            gap * 3 +
            with(density) { style.lineHeight.toDp() + if (active) 0.dp else 24.sp.toDp() }
    val container =
      when {
        fixed -> Modifier.fillMaxSize()
        constraints.hasBoundedHeight -> Modifier.fillMaxSize().verticalScroll(rememberScrollState())
        else -> Modifier.fillMaxWidth()
      }
    Column(container) {
      // Reserve the crop while decoding so the title appears in its final position immediately.
      Box(
        Modifier.fillMaxWidth()
          .heightIn(min = if (artwork.loading || bitmap != null) scene else 0.dp)
      ) {
        if (bitmap != null) SceneArtwork(bitmap, roles, Modifier.matchParentSize())
        AlarmBrand(Color(if (bitmap != null) roles.headerInk else roles.onSurface), top, compact)
      }
      Column(
        (if (fixed) Modifier.weight(1f) else Modifier)
          .fillMaxWidth()
          .padding(horizontal = inset, vertical = gap),
        horizontalAlignment = if (long) Alignment.Start else Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(gap, Alignment.CenterVertically),
      ) {
        val scroll = rememberScrollState()
        val titleModifier =
          if (fixed) Modifier.weight(1f, fill = false).scrollingTitle(scroll, roles) else Modifier
        Text(
          title,
          style = style,
          color = Color(roles.onSurface),
          modifier = titleModifier.fillMaxWidth().semantics { heading() },
        )
        if (!active)
          Text(
            L10n.text(NativeMessages.m_aa3e565dfaa9()),
            style = MaterialTheme.typography.bodyMedium,
            color = Color(roles.onSurfaceVariant),
          )
        AlarmClock(targetMs, timeFormat, roles, clockSize)
      }
    }
  }
}

private fun Modifier.scrollingTitle(scroll: ScrollState, roles: AtmosphereTokens.Roles) =
  drawWithCache {
    val canvas = Color(roles.canvas)
    val clear = canvas.copy(alpha = 0f)
    val fade = minOf(28.dp.toPx(), size.height / 5)
    val above = Brush.verticalGradient(listOf(canvas, clear), endY = fade)
    val below = Brush.verticalGradient(listOf(clear, canvas), startY = size.height - fade)
    onDrawWithContent {
      drawContent()
      if (scroll.maxValue > 0) {
        if (scroll.value > 0) drawRect(above)
        if (scroll.value < scroll.maxValue) drawRect(below)
        val thumb =
          (size.height * size.height / (size.height + scroll.maxValue)).coerceIn(
            minOf(size.height, 16.dp.toPx()),
            size.height,
          )
        val y = (size.height - thumb) * scroll.value / scroll.maxValue
        val x = size.width + 6.dp.toPx()
        drawLine(
          Color(roles.outline),
          Offset(x, y),
          Offset(x, y + thumb),
          3.dp.toPx(),
          StrokeCap.Round,
        )
      }
    }
  }
  .verticalScroll(scroll)

@Composable
private fun AlarmBrand(ink: Color, top: Dp, compact: Boolean) {
  Row(
    Modifier.fillMaxWidth().padding(top = top + if (compact) 4.dp else 14.dp),
    horizontalArrangement =
      Arrangement.spacedBy(AtmosphereTokens.spaceXs.dp, Alignment.CenterHorizontally),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Icon(painterResource(R.drawable.ic_remilo_notification), null, Modifier.size(24.dp), tint = ink)
    Text(
      "Remilo",
      style = MaterialTheme.typography.titleMedium,
      color = ink,
      fontSize = (if (compact) 17 else 19).sp,
      lineHeight = (if (compact) 24 else 27).sp,
    )
  }
}

@Composable
private fun AlarmClock(
  targetMs: Long,
  format: DateFormat,
  roles: AtmosphereTokens.Roles,
  size: Int,
  grouped: Boolean = false,
) {
  val periodFamily = MaterialTheme.typography.labelLarge.fontFamily
  val clock =
    remember(format, targetMs, periodFamily) {
      val period = FieldPosition(DateFormat.Field.AM_PM)
      val value = format.format(Date(targetMs), StringBuffer(), period).toString()
      buildAnnotatedString {
        append(value)
        if (period.beginIndex > 0) {
          addStyle(
            SpanStyle(fontFamily = periodFamily, fontSize = (if (grouped) .73f else .6f).em),
            period.beginIndex,
            period.endIndex,
          )
        }
      }
    }
  val ink = Color(roles.onSurfaceVariant)
  val description = L10n.text(NativeMessages.ringing_target_time(clock.text))
  BoxWithConstraints(Modifier.clearAndSetSemantics { contentDescription = description }) {
    val density = LocalDensity.current
    val measurer = rememberTextMeasurer()
    val style =
      MaterialTheme.typography.displaySmall.copy(
        letterSpacing = (-.025).em,
        color = ink,
      )
    val gap = if (grouped) 6.dp else AtmosphereTokens.spaceMd.dp
    val glyph = with(density) { (size * if (grouped) 1.04f else .66f).sp.toDp() }
    val available = with(density) { (maxWidth - gap - glyph).toPx() }
    val required =
      measurer.measure(clock, style.copy(fontSize = size.sp), softWrap = false).size.width
    val fit = ((available - 1f) / required.coerceAtLeast(1)).coerceIn(0f, 1f)
    val font = (size * fit).coerceAtLeast(AtmosphereTokens.typeBody.toFloat())
    Row(
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(gap),
    ) {
      if (available > 0) AlarmGlyph(ink, glyph)
      Text(clock, style = style, fontSize = font.sp, lineHeight = (font * 1.2f).sp)
    }
  }
}

@Composable
private fun AlarmGlyph(ink: Color, dimension: Dp) {
  Canvas(Modifier.size(dimension)) {
    val unit = size.minDimension / 24
    val stroke = unit * 1.85f
    fun line(x: Float, y: Float, toX: Float, toY: Float) =
      drawLine(
        ink,
        Offset(x * unit, y * unit),
        Offset(toX * unit, toY * unit),
        stroke,
        StrokeCap.Round,
      )
    drawCircle(ink, 8.2f * unit, Offset(12 * unit, 13 * unit), style = Stroke(stroke))
    line(12f, 8.7f, 12f, 13.3f)
    line(12f, 13.3f, 15.15f, 15.25f)
    line(2.2f, 6.1f, 6.1f, 2.65f)
    line(17.9f, 2.65f, 21.8f, 6.1f)
    line(6.8f, 19.5f, 5.4f, 21.15f)
    line(17.2f, 19.5f, 18.6f, 21.15f)
  }
}

private fun sceneResource(name: String?): Int? =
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

private data class AlarmArtwork(val bitmap: ImageBitmap? = null, val loading: Boolean = false)

@Composable
private fun rememberAlarmArtwork(resource: Int?): AlarmArtwork {
  if (resource == null) return AlarmArtwork()
  val resources = LocalContext.current.resources
  return key(resources, resource) {
    produceState(AlarmArtwork(loading = true)) {
        value =
          withContext(Dispatchers.IO) {
            try {
              AlarmArtwork(BitmapFactory.decodeResource(resources, resource)?.asImageBitmap())
            } catch (_: Exception) {
              AlarmArtwork()
            } catch (_: OutOfMemoryError) {
              AlarmArtwork()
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
  modifier: Modifier,
) {
  val night = roles.drawableName?.startsWith("remilo_scene_night_") == true
  val cropAlignment =
    remember(roles) {
      object : Alignment {
        override fun align(
          size: IntSize,
          space: IntSize,
          layoutDirection: LayoutDirection,
        ): IntOffset {
          // Keep the moon inside the right edge when a tall crop cuts off both sides.
          val focalX =
            if (night)
              maxOf(
                roles.heroX,
                AtmosphereTokens.alarmNightMoonX -
                  (.5f - AtmosphereTokens.alarmNightMoonInset) * space.width /
                    size.width.coerceAtLeast(1),
              )
            else roles.heroX
          val focalY = if (night && space.height < size.height) roles.compactY else roles.heroY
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
  val scrim = Color(roles.headerScrim)
  val paper = Color(roles.canvas)
  val gradient =
    remember(roles) {
      Brush.verticalGradient(
        0f to scrim.copy(alpha = roles.headerScrimAlpha),
        .16f to scrim.copy(alpha = roles.headerScrimAlpha * .93f),
        .39f to scrim.copy(alpha = 0f),
        .66f to paper.copy(alpha = 0f),
        .75f to paper.copy(alpha = .14f),
        .92f to paper.copy(alpha = .82f),
        1f to paper,
      )
    }
  Image(
    bitmap = bitmap,
    contentDescription = null,
    modifier =
      modifier.drawWithContent {
        drawContent()
        drawRect(gradient)
      },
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
    PresentationLanguage.uses24HourClock,
  ) {
    TimeDisplayPreferences.formatter(zone)
  }
}
