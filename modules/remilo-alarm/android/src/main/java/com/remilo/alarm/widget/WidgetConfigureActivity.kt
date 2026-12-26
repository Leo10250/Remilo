package com.remilo.alarm.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.glance.appwidget.compose
import androidx.lifecycle.lifecycleScope
import com.remilo.alarm.presentation.AtmosphereTokens
import com.remilo.alarm.presentation.L10n
import com.remilo.alarm.presentation.NativeMessages
import com.remilo.alarm.presentation.remiloTypography
import kotlinx.coroutines.launch

class WidgetConfigureActivity : ComponentActivity() {
  private var number = AppWidgetManager.INVALID_APPWIDGET_ID
  private var restored = false

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    restored = savedInstanceState != null
    setResult(RESULT_CANCELED)
    number =
      intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
    if (
      !WidgetWork.unlocked(this) ||
        number != AppWidgetManager.INVALID_APPWIDGET_ID && !WidgetWork.supported(this, number)
    ) {
      finish()
      return
    }
    setContent { Setup() }
    lifecycleScope.launch { WidgetPickerPreview.update(this@WidgetConfigureActivity) }
  }

  @Composable
  private fun Setup() {
    var loaded by remember { mutableStateOf(false) }
    var mode by rememberSaveable {
      mutableStateOf(if (intent.hasExtra("routineId")) "Routine" else "Today")
    }
    var routineId by rememberSaveable { mutableStateOf(intent.getStringExtra("routineId")) }
    var revision by rememberSaveable { mutableLongStateOf(0L) }
    var plans by remember { mutableStateOf<List<Map<String, Any?>>>(emptyList()) }
    var preview by remember { mutableStateOf<WidgetSnapshot?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var renderedPreview by remember { mutableStateOf<android.widget.RemoteViews?>(null) }
    var previewFailed by remember { mutableStateOf(false) }
    var previewAttempt by remember { mutableIntStateOf(0) }
    var expandedPreview by rememberSaveable { mutableStateOf(false) }
    var previewWidth by remember { mutableStateOf(300.dp) }
    val previewDensity = LocalDensity.current
    var appearance by remember {
      mutableStateOf<com.remilo.alarm.core.AppearancePolicy.Resolved?>(null)
    }
    androidx.activity.compose.BackHandler(enabled = busy) {
      /* Save retains its captured configuration until acknowledged. */
    }
    fun text(value: String) = L10n.text(this, value)
    fun text(message: L10n.Message) = L10n.text(this, message)
    fun chooseMode(value: String) {
      if (busy) return
      routineId = WidgetSetup.routineSelection(value, routineId, plans)
      mode = value
    }
    suspend fun refresh() {
      plans = widgetRequest(this) { it.widgetPlans() }
      routineId = WidgetSetup.routineSelection(mode, routineId, plans)
      val selectedMode = mode
      val selectedRoutine = routineId
      // Appearance is real; sample content is deliberately independent of private
      // titles, today's rest state, and whether this installation has any content.
      val base =
        widgetRequest(this) { it.widgetSnapshot(-1, false) }
          .copy(date = java.time.LocalDate.now().toString())
      if (mode != selectedMode || routineId != selectedRoutine) return
      preview =
        WidgetSetup.example(
          this,
          selectedMode,
          base,
          selectedRoutine != null || selectedMode == "Routine",
          plans.firstOrNull { it["id"] == selectedRoutine }?.get("presentationPreset") as? String
            ?: "General",
        )
      error = null
    }
    LaunchedEffect(Unit) {
      try {
        appearance =
          widgetRequest(this@WidgetConfigureActivity) { it.widgetPreview("Today", null).appearance }
        if (number != AppWidgetManager.INVALID_APPWIDGET_ID && !restored) {
          val config =
            widgetRequest(this@WidgetConfigureActivity) { it.widgetConfiguration(number) }
          if (config.revision > 0) {
            mode = config.mode
            routineId = config.routineId
            revision = config.revision
          }
        }
        refresh()
        loaded = true
      } catch (_: Exception) {
        loaded = plans.isNotEmpty()
        error = "Could not load the widget. Refresh to try again."
      }
    }
    LaunchedEffect(mode, routineId, loaded) {
      if (loaded)
        try {
          refresh()
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
          throw cancelled
        } catch (_: Exception) {
          error = "This view changed. Review the refreshed routine."
        }
    }
    val previewHeight =
      WidgetSizing.previewHeight(
        this@WidgetConfigureActivity,
        preview,
        expandedPreview,
        previewDensity.fontScale,
      )
    LaunchedEffect(preview, previewHeight, previewWidth, previewAttempt) {
      val snapshot = preview ?: return@LaunchedEffect
      previewFailed = false
      try {
        renderedPreview =
          WidgetRender(snapshot)
            .compose(this@WidgetConfigureActivity, size = DpSize(previewWidth, previewHeight.dp))
      } catch (cancelled: kotlinx.coroutines.CancellationException) {
        throw cancelled
      } catch (_: Exception) {
        renderedPreview = null
        previewFailed = true
      }
    }
    val roles =
      (preview?.appearance ?: appearance)?.let {
        AtmosphereTokens.containedColors(it.atmosphere, it.brightness)
      }
        ?: AtmosphereTokens.containedColors(
          "sky",
          if ((resources.configuration.uiMode and 48) == 32) "dark" else "light",
        )
    val dark =
      (preview?.appearance ?: appearance)?.brightness == "dark" ||
        appearance == null && (resources.configuration.uiMode and 48) == 32
    val colors =
      if (dark)
        darkColorScheme(
          primary = Color(roles.primary),
          onPrimary = Color(roles.onPrimary),
          surface = Color(roles.surface),
          onSurface = Color(roles.onSurface),
          background = Color(roles.canvas),
          onBackground = Color(roles.onSurface),
          onSurfaceVariant = Color(roles.onSurfaceVariant),
          surfaceVariant = Color(roles.container),
          outline = Color(roles.outline),
          error = Color(roles.error),
          secondaryContainer = Color(roles.selectedSurface),
          onSecondaryContainer = Color(roles.selectedInk),
        )
      else
        lightColorScheme(
          primary = Color(roles.primary),
          onPrimary = Color(roles.onPrimary),
          surface = Color(roles.surface),
          onSurface = Color(roles.onSurface),
          background = Color(roles.canvas),
          onBackground = Color(roles.onSurface),
          onSurfaceVariant = Color(roles.onSurfaceVariant),
          surfaceVariant = Color(roles.container),
          outline = Color(roles.outline),
          error = Color(roles.error),
          secondaryContainer = Color(roles.selectedSurface),
          onSecondaryContainer = Color(roles.selectedInk),
        )
    SideEffect {
      androidx.core.view.WindowCompat.getInsetsController(window, window.decorView).apply {
        isAppearanceLightStatusBars = !dark
        isAppearanceLightNavigationBars = !dark
      }
    }
    MaterialTheme(colorScheme = colors, typography = remiloTypography()) {
      val missingRoutine = loaded && routineId != null && plans.none { it["id"] == routineId }
      Scaffold(
        containerColor = Color(roles.canvas),
        bottomBar = {
          Column(
            Modifier.fillMaxWidth()
              .background(Color(roles.canvas))
              .navigationBarsPadding()
              .imePadding()
              .padding(AtmosphereTokens.spaceGutter.dp),
            verticalArrangement = Arrangement.spacedBy(AtmosphereTokens.spaceSm.dp),
          ) {
            Button(
              enabled =
                loaded && !busy && (mode == "Today" || routineId != null) && !missingRoutine,
              modifier = Modifier.fillMaxWidth().heightIn(min = AtmosphereTokens.action.dp),
              shape = RoundedCornerShape(AtmosphereTokens.shapeRoundAction.dp),
              colors =
                ButtonDefaults.buttonColors(
                  disabledContainerColor = Color(roles.disabledSurface),
                  disabledContentColor = Color(roles.disabledInk),
                ),
              onClick = {
                busy = true
                error = null
                lifecycleScope.launch {
                  try {
                    if (number != AppWidgetManager.INVALID_APPWIDGET_ID) {
                      widgetRequest(this@WidgetConfigureActivity) {
                        it.configureWidget(number, mode, routineId, revision)
                      }
                      WidgetWork.request(this@WidgetConfigureActivity)
                      setResult(
                        RESULT_OK,
                        Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, number),
                      )
                      finish()
                    } else {
                      val manager = AppWidgetManager.getInstance(this@WidgetConfigureActivity)
                      if (!manager.isRequestPinAppWidgetSupported)
                        error = "Add Remilo from your home screen's Widgets menu."
                      else {
                        val token =
                          widgetRequest(this@WidgetConfigureActivity) {
                            it.captureWidgetPin(mode, routineId)
                          }
                        val callback =
                          PendingIntent.getBroadcast(
                            this@WidgetConfigureActivity,
                            0,
                            Intent(this@WidgetConfigureActivity, WidgetPinReceiver::class.java)
                              .setData(android.net.Uri.parse("remilo-widget-pin://$token"))
                              .putExtra("token", token),
                            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
                          )
                        if (
                          manager.requestPinAppWidget(
                            ComponentName(
                              this@WidgetConfigureActivity,
                              RemiloWidgetReceiver::class.java,
                            ),
                            null,
                            callback,
                          )
                        )
                          finish()
                        else error = "Add Remilo from your home screen's Widgets menu."
                      }
                    }
                  } catch (_: Exception) {
                    error = "This view changed. Close setup and try again."
                  } finally {
                    busy = false
                  }
                }
              },
            ) {
              Text(
                text(
                  if (number == AppWidgetManager.INVALID_APPWIDGET_ID) NativeMessages.widget_add()
                  else NativeMessages.m_1509f561f241()
                ),
                style = MaterialTheme.typography.labelLarge,
              )
            }
            OutlinedButton(
              enabled = !busy,
              onClick = { finish() },
              shape = RoundedCornerShape(AtmosphereTokens.shapeRoundAction.dp),
              modifier = Modifier.fillMaxWidth().heightIn(min = AtmosphereTokens.action.dp),
            ) {
              Text(text(NativeMessages.m_19766ed6ccb2()))
            }
          }
        },
      ) { insets ->
        Column(
          Modifier.padding(insets)
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(AtmosphereTokens.spaceGutter.dp),
          verticalArrangement = Arrangement.spacedBy(AtmosphereTokens.spaceMd.dp),
        ) {
          Text(
            text(NativeMessages.widget_name()),
            style = MaterialTheme.typography.headlineMedium,
            modifier = Modifier.semantics { heading() },
          )
          error?.let { problem ->
            Text(
              text(problem),
              color = colors.error,
              style = MaterialTheme.typography.bodyMedium,
              modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            )
            FilledTonalButton(
              onClick = {
                lifecycleScope.launch {
                  try {
                    refresh()
                    loaded = true
                    error = null
                  } catch (_: Exception) {
                    error = "This view changed. Close setup and try again."
                  }
                }
              },
              enabled = !busy,
              modifier = Modifier.heightIn(min = AtmosphereTokens.target.dp),
            ) {
              Text(text(NativeMessages.widget_refresh()))
            }
          }
          // Keep the initial choice in reach on short or magnified displays.
          // Switching sizes must not move the controls to a new section.
          val configuration = androidx.compose.ui.platform.LocalConfiguration.current
          val showPreviewFirst =
            configuration.screenHeightDp >= 760 && previewDensity.fontScale <= 1.3f
          val previewSection: @Composable () -> Unit = {
            SetupHeading(text(NativeMessages.m_324b134f57c7()))
            Row(
              Modifier.fillMaxWidth()
                .selectableGroup()
                .background(
                  Color(roles.container),
                  RoundedCornerShape(AtmosphereTokens.shapeRoundAction.dp),
                )
                .padding(4.dp),
              verticalAlignment = Alignment.CenterVertically,
            ) {
              listOf(
                  NativeMessages.widget_preview_compact(),
                  NativeMessages.widget_preview_expanded(),
                )
                .forEachIndexed { index, label ->
                  val active = expandedPreview == (index == 1)
                  val ink = Color(if (active) roles.onPrimary else roles.onSurface)
                  Surface(
                    shape = RoundedCornerShape(AtmosphereTokens.shapeRoundAction.dp),
                    color = if (active) Color(roles.primary) else Color.Transparent,
                    contentColor = ink,
                    modifier = Modifier.weight(1f),
                  ) {
                    Column(
                      Modifier.heightIn(min = AtmosphereTokens.target.dp)
                        .selectable(
                          selected = active,
                          enabled = !busy,
                          role = Role.RadioButton,
                          onClick = { expandedPreview = index == 1 },
                        )
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                      horizontalAlignment = Alignment.CenterHorizontally,
                      verticalArrangement = Arrangement.Center,
                    ) {
                      Text(
                        text(label),
                        style = MaterialTheme.typography.labelLarge,
                        textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                      )
                      Spacer(
                        Modifier.padding(top = 2.dp)
                          .size(16.dp, 2.dp)
                          .background(if (active) ink else Color.Transparent)
                      )
                    }
                  }
                }
            }
            Text(
              text(NativeMessages.widget_example_label()),
              style = MaterialTheme.typography.bodyMedium,
              color = Color(roles.onSurfaceVariant),
            )
            Box(
              Modifier.fillMaxWidth().height(previewHeight.dp).onSizeChanged {
                previewWidth = with(previewDensity) { it.width.toDp() }
              }
            ) {
              renderedPreview?.let { remote ->
                AndroidView(
                  modifier =
                    Modifier.fillMaxSize().semantics {
                      contentDescription =
                        preview?.session?.get("title") as? String
                          ?: text(NativeMessages.widget_today_reminders())
                    },
                  factory = {
                    android.widget.FrameLayout(it).apply {
                      isEnabled = false
                      importantForAccessibility =
                        android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
                    }
                  },
                  update = { host ->
                    host.removeAllViews()
                    host.addView(
                      remote.apply(host.context, host),
                      android.widget.FrameLayout.LayoutParams(
                        android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                        android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                      ),
                    )
                    fun inert(view: android.view.View) {
                      view.isEnabled = false
                      view.isClickable = false
                      if (view is android.view.ViewGroup)
                        for (i in 0 until view.childCount) inert(view.getChildAt(i))
                    }
                    inert(host)
                  },
                )
              }
              if (renderedPreview == null)
                Surface(
                  shape = androidx.compose.foundation.shape.RoundedCornerShape(16.dp),
                  color = Color(roles.surface),
                  modifier = Modifier.fillMaxSize(),
                ) {
                  Column(
                    Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                  ) {
                    Text(
                      text(
                        if (previewFailed || error != null) NativeMessages.widget_preview_error()
                        else NativeMessages.widget_preview_loading()
                      ),
                      style = MaterialTheme.typography.bodyLarge,
                    )
                    if (previewFailed)
                      FilledTonalButton(
                        onClick = { previewAttempt++ },
                        modifier = Modifier.heightIn(min = AtmosphereTokens.target.dp),
                      ) {
                        Text(text(NativeMessages.widget_refresh()))
                      }
                  }
                }
            }
            Text(
              text(NativeMessages.widget_size_hint()),
              style = MaterialTheme.typography.bodyMedium,
            )
          }
          if (showPreviewFirst) previewSection()
          SetupHeading(text(NativeMessages.widget_choose()))
          Column(
            Modifier.selectableGroup(),
            verticalArrangement = Arrangement.spacedBy(AtmosphereTokens.spaceConnected.dp),
          ) {
            listOf(
                Triple(
                  "Today",
                  NativeMessages.m_2b065c7c9ce4(),
                  NativeMessages.widget_today_hint(),
                ),
                Triple(
                  "Routine",
                  NativeMessages.widget_focus(),
                  NativeMessages.widget_routine_hint(),
                ),
              )
              .forEachIndexed { index, (value, label, description) ->
                SetupChoice(
                  label = text(label),
                  detail = text(description),
                  selected = mode == value,
                  enabled = !busy,
                  shape = connectedShape(index, 2),
                  roles = roles,
                  onClick = { chooseMode(value) },
                )
              }
          }
          SetupHeading(text(NativeMessages.routine_title()))
          if (missingRoutine) {
            Text(text(NativeMessages.widget_unavailable()), color = colors.error)
            if (plans.isNotEmpty()) Text(text(NativeMessages.widget_choose_routine_help()))
          }
          if (loaded && plans.isEmpty()) Text(text(NativeMessages.widget_create_hint()))
          val sources =
            (if (mode == "Today") listOf(null to text(NativeMessages.widget_no_routine()))
            else emptyList()) + plans.map { (it["id"] as String?) to (it["title"] as String) }
          Column(
            Modifier.selectableGroup(),
            verticalArrangement = Arrangement.spacedBy(AtmosphereTokens.spaceConnected.dp),
          ) {
            sources.forEachIndexed { index, (sourceId, name) ->
              SetupChoice(
                label = name,
                selected = routineId == sourceId,
                enabled = !busy,
                roles = roles,
                onClick = { if (!busy) routineId = sourceId },
                shape = connectedShape(index, sources.size),
              )
            }
          }
          if (!showPreviewFirst) previewSection()
        }
      }
    }
  }

  private fun connectedShape(index: Int, count: Int) =
    RoundedCornerShape(
      topStart =
        (if (index == 0) AtmosphereTokens.shapeGroup else AtmosphereTokens.shapeConnectedInner).dp,
      topEnd =
        (if (index == 0) AtmosphereTokens.shapeGroup else AtmosphereTokens.shapeConnectedInner).dp,
      bottomStart =
        (if (index == count - 1) AtmosphereTokens.shapeGroup
          else AtmosphereTokens.shapeConnectedInner)
          .dp,
      bottomEnd =
        (if (index == count - 1) AtmosphereTokens.shapeGroup
          else AtmosphereTokens.shapeConnectedInner)
          .dp,
    )
}

@Composable
private fun SetupHeading(label: String) {
  Text(
    label,
    style = MaterialTheme.typography.titleMedium,
    modifier = Modifier.semantics { heading() },
  )
}

@Composable
private fun SetupChoice(
  label: String,
  selected: Boolean,
  enabled: Boolean,
  shape: RoundedCornerShape,
  roles: AtmosphereTokens.Roles,
  onClick: () -> Unit,
  detail: String? = null,
) {
  val ink = if (selected) roles.selectedInk else roles.onSurface
  Surface(shape = shape, color = Color(if (selected) roles.selectedSurface else roles.surface)) {
    Row(
      Modifier.fillMaxWidth()
        .heightIn(min = AtmosphereTokens.target.dp)
        .selectable(
          selected = selected,
          enabled = enabled,
          role = Role.RadioButton,
          onClick = onClick,
        )
        .padding(AtmosphereTokens.spaceMd.dp),
      horizontalArrangement = Arrangement.spacedBy(AtmosphereTokens.spaceMd.dp),
      verticalAlignment = Alignment.CenterVertically,
    ) {
      RadioButton(selected = selected, onClick = null, enabled = enabled)
      Column(
        Modifier.weight(1f),
        verticalArrangement = Arrangement.spacedBy(AtmosphereTokens.spaceXs.dp),
      ) {
        Text(label, color = Color(ink), style = MaterialTheme.typography.titleSmall)
        detail?.let {
          Text(
            it,
            color = Color(if (selected) ink else roles.onSurfaceVariant),
            style = MaterialTheme.typography.bodyMedium,
          )
        }
      }
    }
  }
}
