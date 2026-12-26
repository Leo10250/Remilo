package com.remilo.alarm.widget

import android.appwidget.AppWidgetManager
import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.*
import androidx.glance.action.*
import androidx.glance.appwidget.*
import androidx.glance.appwidget.action.*
import androidx.glance.appwidget.components.CircleIconButton
import androidx.glance.layout.*
import androidx.glance.semantics.contentDescription
import androidx.glance.semantics.semantics
import androidx.glance.text.*
import androidx.glance.unit.ColorProvider
import com.remilo.alarm.presentation.AtmosphereTokens
import com.remilo.alarm.presentation.L10n
import com.remilo.alarm.presentation.NativeMessages
import com.remilo.alarm.presentation.exerciseTargetText

/** Production RemoteViews composition shared by launcher, setup and native render tests. */
@Composable
internal fun WidgetContent(
  snapshot: WidgetSnapshot,
  preview: Boolean = false,
  fontScale: Float = 1f,
  staticCollections: Boolean = preview,
) {
  val context = LocalContext.current
  val size = LocalSize.current
  val roles =
    AtmosphereTokens.containedColors(snapshot.appearance.atmosphere, snapshot.appearance.brightness)
  val ink = ColorProvider(Color(roles.onSurface))
  val muted = ColorProvider(Color(roles.onSurfaceVariant))
  val accent = ColorProvider(Color(roles.primary))
  val onAccent = ColorProvider(Color(roles.onPrimary))
  fun label(text: String) = L10n.text(context, text)
  val agenda = actionStartActivity(widgetOpen(context, ""))
  val setup =
    actionStartActivity(
      Intent(context, WidgetConfigureActivity::class.java)
        .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, snapshot.id)
    )
  val session = snapshot.session?.takeUnless { it["deleted"] == true }
  @Suppress("UNCHECKED_CAST")
  val steps = session?.get("steps") as? List<Map<String, Any?>> ?: emptyList()
  val step = steps.firstOrNull { it["completed"] != true }
  val route =
    snapshot.configuration.routineId?.let {
      "routine-session?id=${Uri.encode(it)}&date=${snapshot.date}" +
        (step?.get("id")?.let { id -> "&stepId=${Uri.encode(id.toString())}" } ?: "")
    }
  val openRoutine = route?.let { actionStartActivity(widgetOpen(context, it)) } ?: setup
  val weekday = WidgetText.weekday(context, snapshot.date)
  val fullDate = WidgetText.date(context, snapshot.date)
  val state = session?.get("state") as? String
  val general = session?.get("presentationPreset") == "General"
  val title =
    session?.get("title") as? String
      ?: label(
        if (snapshot.configuration.routineId != null) "Routine unavailable" else "Today's reminders"
      )
  val total = (session?.get("totalCount") as? Number)?.toInt()?.coerceAtLeast(0) ?: 0
  val done = ((session?.get("completedCount") as? Number)?.toInt() ?: 0).coerceIn(0, total)
  val outcome =
    L10n.text(
      context,
      when (state) {
        "Rest" ->
          if (general) NativeMessages.routine_no_schedule_today() else NativeMessages.routine_rest()
        "Paused" -> NativeMessages.routine_paused()
        "Skipped" -> NativeMessages.widget_skipped_today()
        "Completed" -> NativeMessages.widget_completed_today()
        "Upcoming" -> NativeMessages.widget_not_started()
        "NotCompleted" -> NativeMessages.routine_not_completed()
        "PartiallyCompleted" -> NativeMessages.routine_partial()
        else -> NativeMessages.widget_done_count(done, total)
      },
    )
  val separator =
    if (com.remilo.alarm.system.PresentationLanguage.language == "zh-Hans") "，" else ", "
  val countLabel = L10n.text(context, NativeMessages.widget_reminder_count(snapshot.total))
  val feedback = snapshot.actionFeedback
  val busy = feedback?.busy == true
  val hasRecovery = snapshot.retryToken != null || snapshot.notice != null
  val expanded = size.height >= 440.dp && fontScale <= 1.2f
  val hasFooter = hasRecovery || snapshot.configuration.mode == "Today"
  val minimumHeight = WidgetSizing.minimumHeight(context, snapshot, fontScale).dp
  val minimumWidth = WidgetSizing.minimumWidth(snapshot, fontScale).dp
  val summary =
    size.width < minimumWidth ||
      size.height < maxOf(WidgetSizing.compactHeight(snapshot).dp, minimumHeight) ||
      fontScale >= 1.6f ||
      fontScale > 1.2f && size.height < 440.dp
  val selected = snapshot.configuration.routineId != null
  val needsSetup = !snapshot.configured || selected && session == null
  val activeExercise =
    step != null &&
      session?.get("ended") != true &&
      state !in setOf("Rest", "Skipped", "Upcoming", "Paused")
  val nextStep = widgetNextExercise(snapshot)
  val nextLabel = nextStep?.let {
    L10n.text(context, NativeMessages.widget_next(it["name"] as? String ?: ""))
  }
  val bottomActions = !expanded && bottomAlignedFocusActions(snapshot)
  val actionHeight = (48 * fontScale.coerceAtLeast(1f)).dp
  val primaryHeight = (56 * fontScale.coerceAtLeast(1f)).dp
  @Composable
  fun copy(
    text: String,
    supporting: Boolean = false,
    lines: Int = 1,
    // Glance renders real text in the launcher, which resolves the font family.
    font: Int =
      if (supporting) AtmosphereTokens.valueRole.size else AtmosphereTokens.labelRole.size,
    modifier: GlanceModifier = GlanceModifier,
    medium: Boolean = false,
  ) {
    Text(
      text,
      modifier,
      TextStyle(
        color = if (supporting) muted else ink,
        fontSize = font.sp,
        fontWeight = if (medium) FontWeight.Medium else FontWeight.Normal,
      ),
      maxLines = lines,
    )
  }
  @Composable
  fun action(
    text: String,
    callback: Action,
    modifier: GlanceModifier,
    primary: Boolean = false,
    description: String = text,
    enabled: Boolean = true,
  ) {
    // Center an intrinsic-height label; do not stretch a TextView inside the action viewport.
    Box(
      modifier
        .then(
          if (primary)
            GlanceModifier.background(
              ImageProvider(com.remilo.alarm.R.drawable.widget_row_single),
              colorFilter =
                ColorFilter.tint(
                  if (enabled) accent else ColorProvider(Color(roles.disabledSurface))
                ),
            )
          else GlanceModifier
        )
        .then(if (preview || !enabled) GlanceModifier else GlanceModifier.clickable(callback))
        .padding(horizontal = 8.dp)
        .semantics { contentDescription = description },
      contentAlignment = Alignment.Center,
    ) {
      Text(
        text,
        style =
          TextStyle(
            color =
              if (!enabled) ColorProvider(Color(roles.disabledInk))
              else if (primary) onAccent else accent,
            fontSize = AtmosphereTokens.actionRole.size.sp,
            fontWeight = FontWeight.Medium,
          ),
        maxLines = 1,
      )
    }
  }
  @Composable
  fun undoControl() {
    val token = snapshot.undoToken
    val description =
      L10n.text(
        context,
        if (token != null) NativeMessages.widget_undo_completion_named(snapshot.undoName.orEmpty())
        else NativeMessages.widget_undo_unavailable(),
      )
    if (preview || busy || token == null || snapshot.retryToken != null) {
      AndroidRemoteViews(
        android.widget
          .RemoteViews(context.packageName, com.remilo.alarm.R.layout.widget_undo_disabled)
          .apply {
            setBoolean(com.remilo.alarm.R.id.widget_undo_disabled, "setEnabled", false)
            setContentDescription(com.remilo.alarm.R.id.widget_undo_disabled, description)
            // The disabled glyph is the same neutral ink at 38% opacity, not the
            // opaque disabled text role intended for a different container.
            setInt(
              com.remilo.alarm.R.id.widget_undo_disabled,
              "setColorFilter",
              roles.onSurfaceVariant.toInt(),
            )
            setInt(
              com.remilo.alarm.R.id.widget_undo_disabled,
              "setImageAlpha",
              if (preview && token != null && !busy && snapshot.retryToken == null) 255 else 97,
            )
          },
        GlanceModifier.size(actionHeight),
      )
    } else
      CircleIconButton(
        imageProvider = ImageProvider(com.remilo.alarm.R.drawable.widget_undo_frame),
        contentDescription = description,
        onClick =
          actionRunCallback<WidgetExerciseAction>(
            actionParametersOf(WidgetExerciseAction.TOKEN to token.orEmpty())
          ),
        modifier = GlanceModifier.size(actionHeight),
        backgroundColor = null,
        contentColor = muted,
      )
  }
  @Composable
  fun exerciseText() {
    Column(
      GlanceModifier.fillMaxWidth()
        .then(if (preview) GlanceModifier else GlanceModifier.clickable(openRoutine))
        .semantics {
          contentDescription =
            if (activeExercise)
              listOfNotNull(
                  feedback?.confirmation?.let { L10n.text(context, it) },
                  L10n.text(
                    context,
                    if (general) NativeMessages.routine_widget_step(steps.indexOf(step) + 1, total)
                    else NativeMessages.routine_widget_exercise(steps.indexOf(step) + 1, total),
                  ),
                  step!!["name"],
                  exerciseTargetText(context, step),
                )
                .joinToString(". ")
            else outcome
        }
    ) {
      if (activeExercise)
        copy(
          step!!["name"] as? String ?: "",
          font = AtmosphereTokens.headingRole.size,
          medium = true,
          lines = if (expanded) 2 else 1,
        )
      else copy(outcome, font = AtmosphereTokens.headingRole.size, medium = true, lines = 2)
      if (activeExercise)
        exerciseTargetText(context, step!!).takeIf { it.isNotEmpty() }?.let { copy(it, true) }
      else if (state == "Rest")
        copy(
          label(
            if (general) "There are no steps scheduled for this day."
            else "No exercises scheduled today."
          ),
          true,
          2,
        )
    }
  }
  @Composable
  fun footer() {
    val agendaAtEnd = selected && snapshot.configuration.mode == "Today" && !hasRecovery
    Row(
      GlanceModifier.fillMaxWidth().height(actionHeight),
      verticalAlignment = Alignment.Vertical.CenterVertically,
    ) {
      Box(
        GlanceModifier.defaultWeight()
          .fillMaxHeight()
          .then(
            when {
              preview -> GlanceModifier
              !agendaAtEnd && !hasRecovery && snapshot.configuration.mode == "Today" ->
                GlanceModifier.clickable(agenda)
              else -> GlanceModifier
            }
          ),
        contentAlignment = Alignment.CenterStart,
      ) {
        when {
          snapshot.notice != null -> copy(label(snapshot.notice), true, 2)
          snapshot.retryToken != null -> copy(label("Retry the same action"), true, 2)
          !agendaAtEnd && snapshot.configuration.mode == "Today" ->
            Text(
              L10n.text(context, NativeMessages.widget_agenda_count(snapshot.total)),
              style = TextStyle(color = accent, fontSize = AtmosphereTokens.valueRole.size.sp),
              maxLines = 1,
            )
        }
      }
      // Retry always binds the captured operation, never the newly displayed exercise.
      val retry = snapshot.retryToken
      if (retry != null)
        action(
          label("Retry"),
          actionRunCallback<WidgetExerciseAction>(
            actionParametersOf(WidgetExerciseAction.TOKEN to retry)
          ),
          GlanceModifier.width((80 * fontScale.coerceAtLeast(1f)).dp).fillMaxHeight(),
          description = label("Retry the same action"),
        )
      else if (snapshot.notice != null)
        action(
          label("Refresh"),
          actionRunCallback<WidgetRefreshAction>(),
          GlanceModifier.width((88 * fontScale.coerceAtLeast(1f)).dp).fillMaxHeight(),
        )
      else if (agendaAtEnd)
        Box(
          GlanceModifier.fillMaxHeight()
            .padding(start = 8.dp)
            .then(if (preview) GlanceModifier else GlanceModifier.clickable(agenda)),
          contentAlignment = Alignment.CenterEnd,
        ) {
          Text(
            L10n.text(context, NativeMessages.widget_agenda_count(snapshot.total)),
            style = TextStyle(color = accent, fontSize = AtmosphereTokens.valueRole.size.sp),
            maxLines = 1,
          )
        }
    }
  }
  @Composable
  fun reminder(row: Map<String, Any?>) {
    Column(
      GlanceModifier.fillMaxWidth()
        .height(WidgetSizing.reminderHeight(context, fontScale, expanded).dp)
        .padding(vertical = 8.dp)
        .then(
          if (preview) GlanceModifier
          else
            GlanceModifier.clickable(
              actionStartActivity(widgetOpen(context, "reminder/${row["id"]}"))
            )
        )
    ) {
      copy(row["title"] as? String ?: "", medium = true)
      Text(
        WidgetText.reminder(context, row),
        style =
          TextStyle(
            color = if (row["overdue"] == true) ColorProvider(Color(roles.warning)) else muted,
            fontSize = AtmosphereTokens.valueRole.size.sp,
          ),
        maxLines = 1,
      )
    }
  }
  Column(
    GlanceModifier.fillMaxSize()
      .appWidgetBackground()
      .background(ColorProvider(Color(roles.surface)))
      .cornerRadius(android.R.dimen.system_app_widget_background_radius)
      .padding(if (summary && fontScale >= 1.6f) 8.dp else 12.dp)
      .then(
        if (!preview && summary && !snapshot.locked)
          GlanceModifier.clickable(
            when {
              snapshot.retryToken != null ->
                actionRunCallback<WidgetExerciseAction>(
                  actionParametersOf(WidgetExerciseAction.TOKEN to snapshot.retryToken)
                )
              snapshot.failed || snapshot.notice != null -> actionRunCallback<WidgetRefreshAction>()
              needsSetup -> setup
              selected -> openRoutine
              else -> agenda
            }
          )
        else GlanceModifier
      )
      .semantics {
        contentDescription =
          when {
            snapshot.locked -> label("Unlock to view Remilo.")
            snapshot.retryToken != null ->
              title + separator + fullDate + separator + label("Retry the same action")
            snapshot.failed || snapshot.notice != null -> {
              val message =
                snapshot.notice?.let(::label)
                  ?: L10n.text(context, NativeMessages.widget_load_error())
              val joiner =
                when (message.lastOrNull()) {
                  '。',
                  '！',
                  '？' -> ""
                  '.',
                  '!',
                  '?' -> " "
                  else -> separator
                }
              if (summary) message + joiner + L10n.text(context, NativeMessages.widget_refresh())
              else message
            }
            summary && needsSetup ->
              title +
                separator +
                fullDate +
                separator +
                L10n.text(context, NativeMessages.widget_open_setup())
            else ->
              title +
                separator +
                fullDate +
                separator +
                (if (selected) outcome else countLabel) +
                if (summary)
                  separator +
                    L10n.text(
                      context,
                      if (selected) NativeMessages.widget_open_progress()
                      else NativeMessages.widget_open_agenda(),
                    )
                else ""
          }
      }
  ) {
    if (summary && (snapshot.locked || snapshot.failed || !snapshot.configured)) {
      if (fontScale < 1.2f) copy("Remilo", medium = true)
      copy(
        label(
          when {
            snapshot.locked -> "Unlock to view Remilo."
            snapshot.failed -> "Could not load the widget. Refresh to try again."
            else -> "Choose what to show"
          }
        ),
        true,
        if (fontScale >= 1.2f) 2 else 3,
      )
    } else if (summary && (snapshot.retryToken != null || snapshot.notice != null)) {
      copy(title)
      copy(
        label(
          if (snapshot.retryToken != null) "Retry the same action"
          else "This view changed. Review the refreshed routine."
        ),
        true,
        2,
      )
    } else if (summary) {
      // Keep authored names and full accessibility descriptions intact. A short
      // summary should still show an entire status when the expanded layout cannot fit.
      val available = size.width.value - if (fontScale >= 1.6f) 16 else 24
      fun compact(text: String, short: String, sp: Int = AtmosphereTokens.valueRole.size) =
        if (WidgetSizing.fitsSummary(context, text, sp, available)) text else short
      if (fontScale < 1.6f) copy(weekday, true)
      copy(
        if (session != null) title
        else
          compact(
            title,
            if (selected) L10n.text(context, NativeMessages.m_ca1844969742())
            else L10n.text(context, NativeMessages.m_2b065c7c9ce4()),
            AtmosphereTokens.labelRole.size,
          )
      )
      val status =
        when {
          session == null && selected ->
            compact(label("Choose routine"), L10n.text(context, NativeMessages.m_7013af4c42fe()))
          session == null -> {
            val count = compact(countLabel, snapshot.total.toString())
            if (snapshot.total == 0)
              compact(L10n.text(context, NativeMessages.widget_empty()), count)
            else count
          }
          state == "Rest" && general ->
            compact(outcome, L10n.text(context, NativeMessages.routine_not_scheduled()))
          state == "Rest" || state == "Paused" -> outcome
          state == "Skipped" ->
            compact(outcome, L10n.text(context, NativeMessages.routine_skipped()))
          state == "Completed" ->
            compact(outcome, L10n.text(context, NativeMessages.routine_completed()))
          state == "Upcoming" ->
            compact(outcome, L10n.text(context, NativeMessages.routine_upcoming()))
          state == "NotCompleted" ->
            compact(outcome, L10n.text(context, NativeMessages.ui_reminder_unfinished()))
          state == "PartiallyCompleted" -> compact(outcome, "$done/$total")
          else -> "$done/$total"
        }
      // Preserve the full spoken count above. When only the digits fit, give
      // them the same reminder mark as the larger layout if space permits.
      if (
        !selected &&
          session == null &&
          status == snapshot.total.toString() &&
          WidgetSizing.fitsSummary(context, status, AtmosphereTokens.valueRole.size, available - 26)
      ) {
        Row(
          GlanceModifier.fillMaxWidth(),
          verticalAlignment = Alignment.Vertical.CenterVertically,
        ) {
          Image(
            ImageProvider(com.remilo.alarm.R.drawable.ic_remilo_notification),
            null,
            GlanceModifier.size(20.dp),
            colorFilter = ColorFilter.tint(muted),
          )
          copy(status, true, modifier = GlanceModifier.padding(start = 6.dp))
        }
      } else copy(status, true)
    } else {
      Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.Vertical.CenterVertically) {
        Image(
          ImageProvider(com.remilo.alarm.R.drawable.ic_remilo_notification),
          null,
          GlanceModifier.size(20.dp),
          colorFilter = ColorFilter.tint(muted),
        )
        copy("Remilo", true, modifier = GlanceModifier.defaultWeight().padding(start = 6.dp))
        copy(weekday, true)
      }
      Spacer(GlanceModifier.height(if (selected && !expanded) 4.dp else 8.dp))
      when {
        snapshot.locked -> copy(label("Unlock to view Remilo."), lines = 2)
        snapshot.failed -> {
          copy(
            label(snapshot.notice ?: "Could not load the widget. Refresh to try again."),
            lines = 2,
          )
          action(
            label("Refresh"),
            actionRunCallback<WidgetRefreshAction>(),
            GlanceModifier.fillMaxWidth().height(actionHeight),
          )
        }
        !snapshot.configured ->
          action(
            label("Choose what to show"),
            setup,
            GlanceModifier.fillMaxWidth().height(primaryHeight),
            true,
          )
        else -> {
          if (selected) {
            // One surface; fixed content followed by a separately measured footer/list region.
            Column(GlanceModifier.fillMaxWidth()) {
              copy(title, font = AtmosphereTokens.sheetRole.size, medium = true)
              Spacer(GlanceModifier.height(if (expanded) 12.dp else 4.dp))
              if (session == null) {
                copy(label("Choose a routine to show its progress."), true, 2)
                Spacer(GlanceModifier.height(16.dp))
                action(
                  label("Choose routine"),
                  setup,
                  GlanceModifier.fillMaxWidth().height(primaryHeight),
                  true,
                )
              } else {
                if (total > 0) {
                  Row(
                    GlanceModifier.fillMaxWidth(),
                    verticalAlignment = Alignment.Vertical.CenterVertically,
                  ) {
                    Box(GlanceModifier.defaultWeight().padding(end = 8.dp)) {
                      WidgetRoutineProgress(done, total, roles.primary, roles.container)
                    }
                    Box(GlanceModifier.size(16.dp).padding(end = 2.dp)) {
                      if (feedback?.confirmation != null)
                        Image(
                          ImageProvider(com.remilo.alarm.R.drawable.widget_check),
                          L10n.text(context, feedback.confirmation),
                          GlanceModifier.fillMaxSize(),
                          colorFilter = ColorFilter.tint(accent),
                        )
                    }
                    copy(L10n.text(context, NativeMessages.widget_done_count(done, total)), true)
                  }
                  Spacer(GlanceModifier.height(if (expanded) 16.dp else 12.dp))
                }
                Row(
                  GlanceModifier.fillMaxWidth(),
                  verticalAlignment =
                    if (bottomActions) Alignment.Vertical.Bottom
                    else Alignment.Vertical.CenterVertically,
                ) {
                  Column(GlanceModifier.defaultWeight().padding(end = 12.dp)) {
                    if (bottomActions) {
                      Box(
                        GlanceModifier.fillMaxWidth()
                          .height(WidgetSizing.currentTextHeight(context, fontScale).dp),
                        contentAlignment = Alignment.CenterStart,
                      ) {
                        exerciseText()
                      }
                      Spacer(GlanceModifier.height(2.dp))
                      Box(
                        GlanceModifier.fillMaxWidth()
                          .height(WidgetSizing.nextLineHeight(context, snapshot, fontScale).dp),
                        contentAlignment = Alignment.CenterStart,
                      ) {
                        if (nextStep != null)
                          copy(
                            nextLabel.orEmpty(),
                            true,
                            modifier =
                              GlanceModifier.fillMaxWidth().semantics {
                                contentDescription = nextLabel.orEmpty()
                              },
                          )
                      }
                    } else exerciseText()
                  }
                  Row(
                    GlanceModifier.then(
                      if (bottomActions) GlanceModifier.height(primaryHeight) else GlanceModifier
                    ),
                    verticalAlignment = Alignment.Vertical.CenterVertically,
                  ) {
                    if (activeExercise) {
                      undoControl()
                      Spacer(GlanceModifier.width(8.dp))
                      Box(
                        GlanceModifier.width((80 * fontScale.coerceAtLeast(1f)).dp)
                          .height(primaryHeight)
                      ) {
                        snapshot.doneToken
                          ?.takeIf { snapshot.retryToken == null }
                          ?.let { token ->
                            action(
                              label(if (feedback?.saving == true) "Saving…" else "Done"),
                              actionRunCallback<WidgetExerciseAction>(
                                actionParametersOf(WidgetExerciseAction.TOKEN to token)
                              ),
                              GlanceModifier.fillMaxSize(),
                              true,
                              L10n.text(
                                context,
                                if (busy) NativeMessages.widget_saving_progress()
                                else
                                  NativeMessages.routine_mark_named(
                                    step!!["name"] as? String ?: ""
                                  ),
                              ),
                              enabled = !busy,
                            )
                          }
                      }
                    } else if (snapshot.undoToken != null && snapshot.retryToken == null) {
                      undoControl()
                      // Keep Undo in its established slot after the final completion.
                      Spacer(GlanceModifier.width((8 + 80 * fontScale.coerceAtLeast(1f)).dp))
                    } else
                      action(
                        label("View routine"),
                        openRoutine,
                        GlanceModifier.width((128 * fontScale.coerceAtLeast(1f)).dp)
                          .height(primaryHeight),
                      )
                  }
                }
              }
              if ((hasFooter || expanded) && !bottomActions) Spacer(GlanceModifier.height(8.dp))
            }
          } else {
            copy(title, font = AtmosphereTokens.sheetRole.size, medium = true)
            Spacer(GlanceModifier.height(12.dp))
          }
          // List space is bounded ABOVE the footer. Compact Today shows exactly one full row.
          if (snapshot.configuration.mode == "Today" && (!selected || expanded)) {
            Column(GlanceModifier.fillMaxWidth().defaultWeight()) {
              if (selected && expanded && nextStep != null) {
                copy(nextLabel.orEmpty(), true)
                Spacer(GlanceModifier.height(8.dp))
              }
              if (selected) copy(label("Today's reminders"), true)
              if (snapshot.reminders.isEmpty()) {
                copy(label("No reminders for today."), lines = 2)
                if (!selected)
                  copy(label("Today's and overdue reminders will appear here."), true, 2)
              } else if (!expanded) reminder(snapshot.reminders.first())
              else if (staticCollections)
                Column { snapshot.reminders.take(if (selected) 1 else 4).forEach { reminder(it) } }
              else
                androidx.glance.appwidget.lazy.LazyColumn(GlanceModifier.fillMaxSize()) {
                  snapshot.reminders.forEach { row -> item { reminder(row) } }
                }
            }
          } else if (expanded && snapshot.configuration.mode == "Routine") {
            Column(GlanceModifier.fillMaxWidth().defaultWeight()) {
              @Composable
              fun upcoming(row: Map<String, Any?>) {
                val destination =
                  snapshot.configuration.routineId?.let { id ->
                    actionStartActivity(
                      widgetOpen(
                        context,
                        "routine-session?id=${Uri.encode(id)}&date=${snapshot.date}&stepId=${Uri.encode(row["id"].toString())}",
                      )
                    )
                  } ?: openRoutine
                Column(
                  GlanceModifier.fillMaxWidth()
                    .height(64.dp)
                    .padding(vertical = 8.dp)
                    .then(if (preview) GlanceModifier else GlanceModifier.clickable(destination))
                ) {
                  val next = row === nextStep
                  copy(
                    if (next) nextLabel.orEmpty() else row["name"] as? String ?: "",
                    supporting = next,
                  )
                  copy(exerciseTargetText(context, row), true)
                }
              }
              val remaining =
                steps
                  .filter { it !== step && it["completed"] != true }
                  .takeIf { activeExercise }
                  .orEmpty()
              if (staticCollections) Column { remaining.take(2).forEach { upcoming(it) } }
              else
                androidx.glance.appwidget.lazy.LazyColumn(GlanceModifier.fillMaxSize()) {
                  remaining.forEach { row -> item { upcoming(row) } }
                }
            }
          }
          if (hasFooter) footer()
        }
      }
    }
  }
}
