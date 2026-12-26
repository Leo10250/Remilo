package com.remilo.alarm.system

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import com.remilo.alarm.core.CivilTime
import com.remilo.alarm.core.PostponeDraft
import com.remilo.alarm.core.PostponeTimePolicy
import com.remilo.alarm.presentation.AtmosphereTokens
import com.remilo.alarm.presentation.L10n
import com.remilo.alarm.presentation.NativeMessages
import java.text.DateFormat
import java.text.SimpleDateFormat
import java.time.LocalDateTime
import java.time.ZoneOffset
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive

/** Native presentation only: choosing a tile never changes delivery or the audio session. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PostponeChooser(
  draft: PostponeDraft,
  subject: String,
  ready: Boolean,
  busy: Boolean,
  unconfirmed: Boolean,
  error: String?,
  roles: AtmosphereTokens.Roles,
  onClose: () -> Unit,
  onChoice: (String) -> Unit,
  onConfirm: () -> Unit,
  onRetry: () -> Unit,
  onBackChoices: () -> Unit,
  onPickField: (String) -> Unit,
  clockFormat: DateFormat? = null,
  minutesClockFormat: DateFormat? = null,
) {
  val canDismiss = !busy && !unconfirmed
  var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
  val lifecycle = (LocalContext.current as? LifecycleOwner)?.lifecycle
  var foreground by
    remember(lifecycle) {
      mutableStateOf(lifecycle?.currentState?.isAtLeast(Lifecycle.State.STARTED) != false)
    }
  DisposableEffect(lifecycle) {
    val observer = LifecycleEventObserver { _, _ ->
      foreground = lifecycle?.currentState?.isAtLeast(Lifecycle.State.STARTED) != false
    }
    lifecycle?.addObserver(observer)
    onDispose { lifecycle?.removeObserver(observer) }
  }
  // Cosmetic validity only. The serialized native mutation validates again.
  LaunchedEffect(draft.targetMs, foreground) {
    if (!foreground) return@LaunchedEffect
    while (isActive) {
      now = System.currentTimeMillis()
      delay(1_000)
    }
  }
  val frozen = !ready || busy || unconfirmed || draft.stale
  val custom = draft.picker != null
  val customTime =
    remember(draft.zoneId, draft.picker) {
      draft.picker?.let { runCatching { CivilTime.fromLocal(draft.zoneId, it.local) }.getOrNull() }
    }
  val shownTarget =
    if (custom) (customTime?.get("instantMs") as? Number)?.toLong() else draft.targetMs
  val future = shownTarget != null && shownTarget > now
  val time = clockFormat ?: rememberDeviceTimeFormat(TimeZone.getTimeZone(draft.zoneId))
  val shortcutClock = minutesClockFormat ?: rememberDeviceTimeFormat(TimeZone.getTimeZone("UTC"))
  val date =
    remember(draft.zoneId, PresentationLanguage.localeTag) {
      DateFormat.getDateInstance(
          DateFormat.MEDIUM,
          Locale.forLanguageTag(PresentationLanguage.localeTag),
        )
        .apply {
          timeZone = TimeZone.getTimeZone(draft.zoneId)
        }
    }
  val target = shownTarget?.let { date.format(Date(it)) + " · " + time.format(Date(it)) } ?: "—"
  val tomorrow = (0..2).map { draft.tomorrowMinutes?.get(it) }
  data class Tile(
    val key: String,
    val label: String,
    val supporting: String? = null,
    val enabled: Boolean = true,
  )
  fun relativePreview(minutes: Int): String = runCatching {
    val instant =
      if (draft.selection == minutes.toString()) draft.targetMs
      else
        (PostponeTimePolicy.resolve(
              mapOf(
                "kind" to "Relative",
                "zoneId" to draft.zoneId,
                "referenceAtMs" to now,
                "minutes" to minutes,
              )
            )["instantMs"]
            as Number)
          .toLong()
    time.format(Date(instant))
  }
    .getOrDefault("—")
  val tiles =
    listOf(
      Tile("15", L10n.text(NativeMessages.postpone_15_minutes()), relativePreview(15)),
      Tile("30", L10n.text(NativeMessages.postpone_30_minutes()), relativePreview(30)),
      Tile("60", L10n.text(NativeMessages.postpone_one_hour()), relativePreview(60)),
      Tile(
        "1440",
        L10n.text(NativeMessages.postpone_one_day()),
        L10n.text(NativeMessages.postpone_24_hours()) + "\n" + relativePreview(1440),
      ),
    ) +
      tomorrow.mapIndexed { index, minutes ->
        Tile(
          "tomorrow-$index",
          L10n.text(NativeMessages.postpone_tomorrow()),
          minutes?.let { shortcutClock.format(Date(it * 60_000L)) } ?: "—",
          minutes != null,
        )
      } +
      Tile(
        "custom",
        L10n.text(NativeMessages.postpone_custom()),
        L10n.text(NativeMessages.postpone_date_time()),
      )

  val title =
    if (custom) L10n.text(NativeMessages.postpone_custom_date_time())
    else if (draft.all) L10n.text(NativeMessages.postpone_all_action(draft.members.size))
    else L10n.text(NativeMessages.m_a5200499d443())
  val cancelFocus = remember { FocusRequester() }
  val actionFocus = remember { FocusRequester() }
  val choicesScroll = rememberScrollState()
  val customScroll = rememberScrollState()
  val scroll = if (custom) customScroll else choicesScroll
  LaunchedEffect(custom) { if (custom) customScroll.scrollTo(0) }
  AlarmPostponeSheet(canDismiss, custom, title, roles, onClose, onBackChoices) {
    BoxWithConstraints(Modifier.fillMaxWidth()) {
      // Wait until the scaffold has composed its sheet and attached the focus targets.
      LaunchedEffect(custom) { if (canDismiss) cancelFocus.requestFocus() }
      LaunchedEffect(unconfirmed) { if (unconfirmed) actionFocus.requestFocus() }
      val density = LocalDensity.current
      val stackFields = density.fontScale >= 1.6f || maxWidth - 32.dp < 320.dp * density.fontScale
      val measurer = rememberTextMeasurer()
      val tileStyle = MaterialTheme.typography.titleSmall
      val supportStyle = MaterialTheme.typography.bodyMedium
      val proposedWidth =
        with(density) { ((maxWidth - 40.dp) / 2 - 48.dp).roundToPx() }.coerceAtLeast(1)
      val needsMoreWidth = tiles.any { tile ->
        measurer
          .measure(tile.label, tileStyle, constraints = Constraints(maxWidth = proposedWidth))
          .lineCount > 1 ||
          tile.supporting?.let {
            measurer
              .measure(it, supportStyle, constraints = Constraints(maxWidth = proposedWidth))
              .lineCount > 2
          } == true
      }
      val columns = if (density.fontScale >= 1.6f || needsMoreWidth) 1 else 2
      val labelWidth =
        with(density) { ((maxWidth - 32.dp - 8.dp * (columns - 1)) / columns - 48.dp).roundToPx() }
          .coerceAtLeast(1)
      val tallest = tiles.maxOf { tile ->
        measurer
          .measure(tile.label, tileStyle, constraints = Constraints(maxWidth = labelWidth))
          .size
          .height +
          (tile.supporting?.let {
            measurer
              .measure(it, supportStyle, constraints = Constraints(maxWidth = labelWidth))
              .size
              .height + with(density) { 4.dp.roundToPx() }
          } ?: 0)
      }
      val tileHeight =
        with(density) { tallest.toDp() + 24.dp }.coerceAtLeast(AtmosphereTokens.postponeTile.dp)
      var footerHeight by remember { mutableIntStateOf(0) }
      var headerHeight by remember { mutableIntStateOf(0) }
      val footerOverflows =
        density.fontScale >= 1.8f ||
          maxHeight < 440.dp ||
          with(density) { (headerHeight + footerHeight).toDp() } >
            maxHeight - AtmosphereTokens.nativeSingle.dp
      val header: @Composable () -> Unit = {
        Row(
          Modifier.fillMaxWidth()
            .onSizeChanged { headerHeight = it.height }
            .padding(start = if (custom) 4.dp else 16.dp, end = if (custom) 16.dp else 8.dp),
          verticalAlignment = Alignment.CenterVertically,
        ) {
          if (custom) {
            IconButton(
              enabled = canDismiss,
              onClick = onBackChoices,
              modifier =
                Modifier.defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
                  .focusRequester(cancelFocus)
                  .semantics { contentDescription = L10n.text(NativeMessages.m_76900f1bfd16()) },
            ) {
              Canvas(Modifier.size(20.dp)) {
                val ink = Color(if (canDismiss) roles.onSurface else roles.disabledInk)
                val tip = Offset(2.dp.toPx(), center.y)
                val stroke = 2.dp.toPx()
                drawLine(
                  ink,
                  tip,
                  Offset(size.width - 2.dp.toPx(), center.y),
                  stroke,
                  StrokeCap.Round,
                )
                drawLine(ink, tip, Offset(center.x, 2.dp.toPx()), stroke, StrokeCap.Round)
                drawLine(
                  ink,
                  tip,
                  Offset(center.x, size.height - 2.dp.toPx()),
                  stroke,
                  StrokeCap.Round,
                )
              }
            }
          }
          Text(
            title,
            style = MaterialTheme.typography.headlineMedium,
            modifier = Modifier.weight(1f).semantics { heading() },
          )
          if (!custom)
            IconButton(
              onClick = onClose,
              enabled = canDismiss,
              modifier =
                Modifier.defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
                  .focusRequester(cancelFocus)
                  .semantics {
                    contentDescription = L10n.text(NativeMessages.close_named_sheet(title))
                  },
            ) {
              Canvas(Modifier.size(14.dp)) {
                val ink = Color(if (canDismiss) roles.onSurface else roles.disabledInk)
                drawLine(
                  ink,
                  Offset.Zero,
                  Offset(size.width, size.height),
                  2.dp.toPx(),
                  StrokeCap.Round,
                )
                drawLine(
                  ink,
                  Offset(size.width, 0f),
                  Offset(0f, size.height),
                  2.dp.toPx(),
                  StrokeCap.Round,
                )
              }
            }
        }
      }
      val content: @Composable () -> Unit = {
        Column(
          Modifier.fillMaxWidth()
            .background(Color(roles.canvas))
            .padding(start = 16.dp, end = 16.dp, top = 12.dp),
          verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
          Text(
            if (draft.all) L10n.text(NativeMessages.postpone_group_subject(draft.members.size))
            else subject,
            style = MaterialTheme.typography.bodyLarge,
            fontWeight = FontWeight.Medium,
          )
          Text(
            if (draft.all) L10n.text(NativeMessages.postpone_scope_group(draft.members.size))
            else L10n.text(NativeMessages.postpone_scope_single()),
            style = MaterialTheme.typography.bodyMedium,
            color = Color(roles.onSurfaceVariant),
          )
          if (custom) {
            val nominal = runCatching { LocalDateTime.parse(draft.picker!!.local) }.getOrNull()
            val carrier = nominal?.toInstant(ZoneOffset.UTC)?.toEpochMilli()
            val locale = Locale.forLanguageTag(PresentationLanguage.localeTag)
            val customDate =
              remember(locale) {
                SimpleDateFormat(
                    android.text.format.DateFormat.getBestDateTimePattern(locale, "MMMd"),
                    locale,
                  )
                  .apply { timeZone = TimeZone.getTimeZone("UTC") }
              }
            val dateValue = carrier?.let { customDate.format(Date(it)) } ?: "—"
            val timeValue = carrier?.let { shortcutClock.format(Date(it)) } ?: "—"
            FlowRow(
              Modifier.fillMaxWidth(),
              maxItemsInEachRow = if (stackFields) 1 else 2,
              horizontalArrangement = Arrangement.spacedBy(8.dp),
              verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
              PostponeField(
                L10n.text(NativeMessages.m_99c40ab40592()),
                dateValue,
                !frozen,
                roles,
                Modifier.weight(1f),
              ) {
                onPickField("date")
              }
              PostponeField(
                L10n.text(NativeMessages.m_33b93476cf59()),
                timeValue,
                !frozen,
                roles,
                Modifier.weight(1f),
              ) {
                onPickField("time")
              }
            }
          } else
            Column(
              Modifier.fillMaxWidth().selectableGroup(),
              verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
              tiles.chunked(columns).forEach { row ->
                Row(
                  Modifier.fillMaxWidth().height(IntrinsicSize.Min),
                  horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                  row.forEach { tile ->
                    PostponeTile(
                      tile.label,
                      tile.supporting,
                      draft.selection == tile.key,
                      !frozen && tile.enabled,
                      tile.key == "custom",
                      roles,
                      Modifier.weight(1f).heightIn(min = tileHeight).fillMaxHeight(),
                    ) {
                      onChoice(tile.key)
                    }
                  }
                }
              }
            }
          if (!custom && draft.tomorrowMinutes == null)
            Text(
              L10n.text(NativeMessages.postpone_saved_times_locked()),
              style = MaterialTheme.typography.bodyMedium,
              color = Color(roles.onSurfaceVariant),
            )
          val adjustment = if (custom) customTime?.get("adjustment") else draft.adjustment
          if (adjustment != null && adjustment != "none")
            Text(
              L10n.text(
                if (adjustment == "gapForward") NativeMessages.m_d242331f3d81()
                else NativeMessages.m_9365adde07dc()
              ),
              style = MaterialTheme.typography.bodyMedium,
              color = Color(roles.onSurfaceVariant),
            )
          Spacer(Modifier.height(4.dp))
        }
      }
      val footer: @Composable () -> Unit = {
        Column(
          Modifier.fillMaxWidth().onSizeChanged { footerHeight = it.height }.padding(16.dp),
          verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
          Surface(
            color = Color(roles.canvas),
            shape = RoundedCornerShape(AtmosphereTokens.shapeGroup.dp),
          ) {
            Column(
              Modifier.fillMaxWidth().padding(12.dp).semantics {
                liveRegion = LiveRegionMode.Polite
              }
            ) {
              Text(
                if (draft.all) L10n.text(NativeMessages.postpone_next_group(draft.members.size))
                else L10n.text(NativeMessages.postpone_next_alert()),
                style = MaterialTheme.typography.bodyMedium,
                color = Color(roles.onSurfaceVariant),
              )
              Text(target, style = MaterialTheme.typography.bodyLarge)
              if (draft.zoneId != TimeZone.getDefault().id)
                Text(
                  L10n.text(NativeMessages.postpone_zone(draft.zoneId)),
                  style = MaterialTheme.typography.bodyMedium,
                  color = Color(roles.onSurfaceVariant),
                )
            }
          }
          val warning =
            when {
              draft.stale && !unconfirmed -> L10n.text(NativeMessages.postpone_stale())
              !future && !busy && !unconfirmed -> L10n.text(NativeMessages.postpone_future_time())
              else -> error?.let(L10n::text)
            }
          warning?.let {
            Text(
              it,
              color = Color(roles.error),
              style = MaterialTheme.typography.bodyMedium,
              modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            )
          }
          Button(
            onClick = if (unconfirmed) onRetry else onConfirm,
            enabled =
              !busy &&
                (unconfirmed ||
                  (ready && !draft.stale && future && (!custom || draft.picker?.step == "custom"))),
            shape = RoundedCornerShape(AtmosphereTokens.shapeRoundAction.dp),
            modifier =
              Modifier.fillMaxWidth()
                .heightIn(min = AtmosphereTokens.nativeSingle.dp)
                .focusRequester(actionFocus),
            contentPadding = PaddingValues(16.dp),
            colors =
              ButtonDefaults.buttonColors(
                containerColor = Color(roles.primary),
                contentColor = Color(roles.onPrimary),
                disabledContainerColor = Color(roles.disabledSurface),
                disabledContentColor = Color(roles.disabledInk),
              ),
          ) {
            Text(
              when {
                busy -> L10n.text(NativeMessages.postpone_submitting())
                unconfirmed ->
                  L10n.text(
                    NativeMessages.m_f28163c407f6(L10n.text(NativeMessages.m_46b8694afc7d()))
                  )
                draft.all -> L10n.text(NativeMessages.postpone_all_action(draft.members.size))
                else -> L10n.text(NativeMessages.postpone_action())
              },
              style = MaterialTheme.typography.titleMedium,
            )
          }
          if (custom && canDismiss)
            OutlinedButton(
              onClick = onBackChoices,
              enabled = canDismiss,
              modifier = Modifier.fillMaxWidth().heightIn(min = AtmosphereTokens.nativeSingle.dp),
              shape = RoundedCornerShape(AtmosphereTokens.shapeRoundAction.dp),
              colors = ButtonDefaults.outlinedButtonColors(contentColor = Color(roles.primary)),
              border = BorderStroke(1.dp, Color(roles.primary)),
            ) {
              Text(
                L10n.text(NativeMessages.postpone_back_choices()),
                style = MaterialTheme.typography.bodyLarge,
              )
            }
        }
      }
      if (footerOverflows)
        Column(Modifier.fillMaxSize().verticalScroll(scroll)) {
          header()
          content()
          footer()
        }
      else
        Column(Modifier.fillMaxWidth()) {
          header()
          Column(Modifier.weight(1f, fill = false).fillMaxWidth().verticalScroll(scroll)) {
            content()
          }
          footer()
        }
    }
  }
}

@Composable
private fun PostponeField(
  label: String,
  value: String,
  enabled: Boolean,
  roles: AtmosphereTokens.Roles,
  modifier: Modifier,
  onClick: () -> Unit,
) {
  Column(modifier, verticalArrangement = Arrangement.spacedBy(4.dp)) {
    Text(
      label,
      style = MaterialTheme.typography.bodyMedium,
      color = Color(roles.onSurfaceVariant),
      modifier = Modifier.clearAndSetSemantics {},
    )
    OutlinedButton(
      onClick = onClick,
      enabled = enabled,
      modifier =
        Modifier.fillMaxWidth().heightIn(min = 48.dp).semantics {
          contentDescription = L10n.text(NativeMessages.picker_field_value(label, value))
        },
      shape = RoundedCornerShape(AtmosphereTokens.shapeField.dp),
      border = BorderStroke(1.dp, Color(roles.outline)),
      contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
      colors = ButtonDefaults.outlinedButtonColors(contentColor = Color(roles.onSurface)),
    ) {
      Text(
        value,
        style = MaterialTheme.typography.bodyLarge,
        modifier = Modifier.weight(1f).clearAndSetSemantics {},
      )
      Canvas(Modifier.size(20.dp)) {
        val ink = Color(if (enabled) roles.onSurfaceVariant else roles.disabledInk)
        val tip = Offset(size.width * .5f, size.height * .63f)
        for (x in listOf(.25f, .75f)) {
          drawLine(
            ink,
            Offset(size.width * x, size.height * .38f),
            tip,
            2.dp.toPx(),
            StrokeCap.Round,
          )
        }
      }
    }
  }
}

@Composable
private fun PostponeTile(
  label: String,
  supporting: String?,
  selected: Boolean,
  enabled: Boolean,
  custom: Boolean,
  roles: AtmosphereTokens.Roles,
  modifier: Modifier,
  onClick: () -> Unit,
) {
  val shape = RoundedCornerShape(AtmosphereTokens.shapeField.dp)
  val ink =
    Color(if (!enabled) roles.disabledInk else if (selected) roles.onPrimary else roles.onSurface)
  val interaction =
    if (custom) Modifier.clickable(enabled = enabled, role = Role.Button, onClick = onClick)
    else
      Modifier.selectable(
        selected = selected,
        enabled = enabled,
        role = Role.RadioButton,
        onClick = onClick,
      )
  Box(
    modifier
      .heightIn(min = AtmosphereTokens.postponeTile.dp)
      .clip(shape)
      .background(
        Color(
          if (!enabled) roles.disabledSurface else if (selected) roles.primary else roles.surface
        )
      )
      .then(
        if (!selected && enabled) Modifier.border(1.dp, Color(roles.outline), shape) else Modifier
      )
      .then(interaction)
      .semantics(mergeDescendants = true) {
        if (custom && selected) stateDescription = L10n.text(NativeMessages.postpone_selected())
      }
      .padding(12.dp)
  ) {
    Column(
      Modifier.fillMaxWidth().padding(end = 24.dp).align(Alignment.CenterStart),
      verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
      Text(
        label,
        color = ink,
        style = MaterialTheme.typography.titleSmall,
      )
      supporting?.let {
        Text(
          it,
          color = if (selected || !enabled) ink else Color(roles.onSurfaceVariant),
          style = MaterialTheme.typography.bodyMedium,
        )
      }
    }
    if (selected)
      Canvas(Modifier.align(Alignment.TopEnd).size(20.dp)) {
        val stroke = 2.dp.toPx()
        drawLine(
          ink,
          Offset(size.width * .15f, size.height * .5f),
          Offset(size.width * .42f, size.height * .75f),
          stroke,
          StrokeCap.Round,
        )
        drawLine(
          ink,
          Offset(size.width * .42f, size.height * .75f),
          Offset(size.width * .85f, size.height * .25f),
          stroke,
          StrokeCap.Round,
        )
      }
    if (custom)
      Canvas(Modifier.align(Alignment.CenterEnd).size(20.dp)) {
        val stroke = 1.8.dp.toPx()
        drawLine(
          ink,
          Offset(size.width * .35f, size.height * .25f),
          Offset(size.width * .65f, size.height * .5f),
          stroke,
          StrokeCap.Round,
        )
        drawLine(
          ink,
          Offset(size.width * .65f, size.height * .5f),
          Offset(size.width * .35f, size.height * .75f),
          stroke,
          StrokeCap.Round,
        )
      }
  }
}
