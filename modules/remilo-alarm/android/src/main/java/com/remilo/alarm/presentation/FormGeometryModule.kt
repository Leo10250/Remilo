package com.remilo.alarm.presentation

import android.content.Context
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.WindowInsets
import android.view.WindowInsetsAnimation
import android.view.WindowManager
import android.view.accessibility.AccessibilityManager
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.EditText
import android.widget.ScrollView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.roundToInt

/** UI-only observer. It has no engine, persistence, text payload or inset ownership. */
class FormGeometryModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("RemiloFormGeometry")
    View(FormGeometryView::class) { Events("onGeometry") }
    View(FormFooterView::class) { Name("Footer") }
    AsyncFunction("focusControl") { tag: Int ->
        val view = runCatching { appContext.findView<View>(tag) }.getOrNull()
        if (view == null || !view.isAttachedToWindow || !view.isShown || !view.hasWindowFocus())
          return@AsyncFunction false
        val manager = view.context.getSystemService(AccessibilityManager::class.java)
        if (manager?.isTouchExplorationEnabled != true || !view.isEnabled)
          return@AsyncFunction false
        var ancestor: View? = view
        while (ancestor != null) {
          if (
            ancestor.importantForAccessibility ==
              View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
          )
            return@AsyncFunction false
          ancestor = ancestor.parent as? View
        }
        // TYPE_VIEW_FOCUSED reports input focus. TalkBack requires accessibility focus.
        view.isAccessibilityFocused ||
          view.performAccessibilityAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS, null)
      }
      .runOnQueue(Queues.MAIN)
  }
}

/** Only for a full-height sheet whose footer rests against the bottom window inset. */
class FormFooterView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  init {
    setWindowInsetsAnimationCallback(FooterKeyboardAnimation(this))
  }

  // Yoga lays out the notice and action bar, including stacked buttons.
  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit

  override fun onDetachedFromWindow() {
    translationY = 0f
    super.onDetachedFromWindow()
  }
}

// A sheet's slide or drag moves the entire form. Android includes that translation
// in window coordinates, but it is neither keyboard overlap nor a viewport resize.
internal fun View.ancestorSlideY(): Int {
  var offset = 0f
  var ancestor = parent as? View
  while (ancestor != null) {
    offset += ancestor.translationY
    ancestor = ancestor.parent as? View
  }
  return offset.roundToInt()
}

internal class FooterKeyboardAnimation(private val footer: View) :
  WindowInsetsAnimation.Callback(DISPATCH_MODE_CONTINUE_ON_SUBTREE) {
  private val position = IntArray(2)
  private val windowManager = footer.context.getSystemService(WindowManager::class.java)

  override fun onProgress(
    insets: WindowInsets,
    runningAnimations: MutableList<WindowInsetsAnimation>,
  ): WindowInsets {
    if (runningAnimations.any { it.typeMask and WindowInsets.Type.ime() != 0 }) {
      // React lays out the final viewport once. Its commit can land on any frame,
      // so correct the actual footer position on the UI thread, including that frame.
      val windowHeight = windowManager.currentWindowMetrics.bounds.height()
      val inset = insets.getInsets(WindowInsets.Type.ime() or WindowInsets.Type.systemBars()).bottom
      footer.getLocationInWindow(position)
      val bottom = position[1] - footer.ancestorSlideY() + footer.height
      footer.translationY += windowHeight - inset - bottom
    }
    return insets
  }

  override fun onEnd(animation: WindowInsetsAnimation) {
    if (animation.typeMask and WindowInsets.Type.ime() != 0) footer.translationY = 0f
  }
}

// A fixed search field is a sibling of the results. Its caret stays on screen
// while the list moves and must never cause the list to scroll back to it.
internal fun ScrollView.focusedCaretField(): EditText? = findFocus() as? EditText

class FormGeometryView(context: Context, appContext: AppContext) :
  ExpoView(context, appContext), ViewTreeObserver.OnPreDrawListener {
  private val onGeometry by EventDispatcher()
  private var last: Map<String, Any>? = null
  private var previousField = 0
  private var previousStart = -1
  private var previousEnd = -1
  private var startIsActive = false
  private var revealSignature: FormGeometryPolicy.CaretSignature? = null

  private fun scrollWithin(view: View): ScrollView? {
    if (!view.isShown) return null
    if (view is ScrollView) return view
    if (view is ViewGroup)
      for (i in 0 until view.childCount) scrollWithin(view.getChildAt(i))?.let {
        return it
      }
    return null
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    viewTreeObserver.addOnPreDrawListener(this)
  }

  override fun onDetachedFromWindow() {
    if (viewTreeObserver.isAlive) viewTreeObserver.removeOnPreDrawListener(this)
    last = null
    revealSignature = null
    super.onDetachedFromWindow()
  }

  override fun onPreDraw(): Boolean {
    if (!isShown || !hasWindowFocus() || width == 0 || height == 0) return true
    val insets = ViewCompat.getRootWindowInsets(this) ?: return true
    val imeVisible = insets.isVisible(WindowInsetsCompat.Type.ime())
    val location = IntArray(2)
    getLocationOnScreen(location)
    val slide = ancestorSlideY()
    val density = resources.displayMetrics.density
    // Window metrics are not reduced by adjustResize. Subtracting from root.height
    // would count the keyboard twice in an already-resized Activity or Dialog.
    val windowBottom =
      context.getSystemService(WindowManager::class.java).currentWindowMetrics.bounds.bottom
    val overlapPx =
      FormGeometryPolicy.residualImeOverlap(
        imeVisible,
        windowBottom,
        insets.getInsets(WindowInsetsCompat.Type.ime()).bottom,
        location[1] - slide,
        height,
      )
    val overlap = overlapPx / density
    val viewport = (parent as? View)?.let(::scrollWithin)
    val input = viewport?.focusedCaretField()
    val data =
      mutableMapOf<String, Any>(
        "imeVisible" to imeVisible,
        "overlap" to overlap,
        "field" to (input?.id ?: 0),
        "hasCaret" to false,
        "caretTop" to 0f,
        "caretBottom" to 0f,
        "hasViewport" to false,
        "viewportTop" to 0f,
        "viewportHeight" to 0f,
        "viewportScrollY" to 0f,
        "shouldReveal" to false,
      )
    var scrollTopPx = 0
    var scrollOffsetPx = 0
    var scrollHeightPx = 0
    // Both caret and viewport use screen coordinates; RN window measurements can
    // have a different origin in inset/dialog windows. No text leaves this view.
    viewport?.let { scroll ->
      val point = IntArray(2)
      scroll.getLocationOnScreen(point)
      data["hasViewport"] = true
      scrollTopPx = point[1] - slide
      data["viewportTop"] = scrollTopPx / density
      data["viewportHeight"] = scroll.height / density
      scrollOffsetPx = scroll.scrollY
      scrollHeightPx = scroll.height
      data["viewportScrollY"] = scroll.scrollY / density
    }
    if (input != null && input.layout != null && input.selectionEnd >= 0) {
      val position = IntArray(2)
      input.getLocationOnScreen(position)
      val layout = input.layout
      if (input.id != previousField || input.selectionEnd != previousEnd) startIsActive = false
      else if (input.selectionStart != previousStart) startIsActive = true
      val endpoint = if (startIsActive) input.selectionStart else input.selectionEnd
      val line = layout.getLineForOffset(endpoint.coerceIn(0, input.length()))
      val origin = position[1] - slide + input.compoundPaddingTop - input.scrollY
      data["hasCaret"] = true
      data["caretTop"] = (origin + layout.getLineTop(line)) / density
      data["caretBottom"] = (origin + layout.getLineBottom(line)) / density
      // Parent scrolling changes screen coordinates but not the logical caret.
      // Keep fresh rectangles without pulling a deliberate scroll back to focus.
      val signature =
        FormGeometryPolicy.caretSignature(
          input.id,
          input.selectionStart,
          input.selectionEnd,
          origin + layout.getLineTop(line),
          origin + layout.getLineBottom(line),
          input.scrollY,
          scrollTopPx,
          scrollHeightPx,
          scrollOffsetPx,
          imeVisible,
          overlapPx,
        )
      data["shouldReveal"] = revealSignature != signature
      revealSignature = signature
      previousField = input.id
      previousStart = input.selectionStart
      previousEnd = input.selectionEnd
    } else revealSignature = null
    if (last != data) {
      last = data.toMap()
      onGeometry(data)
    }
    return true
  }
}
