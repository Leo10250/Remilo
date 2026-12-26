package com.remilo.alarm.presentation

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.Shader
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.accessibility.AccessibilityManager
import android.widget.ScrollView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.ExpoView

class DockContinuationModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("RemiloDockContinuation")
    View(DockContinuationView::class) {
      Prop("canvasColor") { view: DockContinuationView, value: String ->
        view.canvasColor = Color.parseColor(value)
      }
      Prop("controlTop") { view: DockContinuationView, value: Float ->
        view.controlTop = value * view.resources.displayMetrics.density
      }
      Prop("above") { view: DockContinuationView, value: Boolean -> view.above = value }
      Prop("viewportId") { view: DockContinuationView, value: String ->
        view.viewportId = value
      }
    }
  }
}

internal object DockGeometry {
  fun midpoint(height: Int, top: Float) = (height + top) / 2f

  fun revealDelta(top: Int, bottom: Int, viewport: Int): Int =
    when {
      viewport <= 0 || bottom <= top || bottom - top > viewport -> 0
      top < 0 -> top
      bottom > viewport -> bottom - viewport
      else -> 0
    }
}

/**
 * Draw only the strip beyond the scroll viewport. The real list retains all focus, input,
 * accessibility, pull-to-refresh and end-of-content geometry.
 */
class DockContinuationView(context: Context, appContext: AppContext) :
  ExpoView(context, appContext) {
  private val continuation = DockContinuation(this)

  var viewportId: String?
    get() = continuation.viewportId
    set(value) {
      continuation.viewportId = value
    }

  var canvasColor: Int
    get() = continuation.canvasColor
    set(value) {
      continuation.canvasColor = value
    }

  var controlTop: Float
    get() = continuation.controlTop
    set(value) {
      continuation.controlTop = value
    }

  var above: Boolean
    get() = continuation.above
    set(value) {
      continuation.above = value
    }

  init {
    setWillNotDraw(false)
    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    isFocusable = false
    isClickable = false
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    viewTreeObserver.addOnPreDrawListener(continuation)
  }

  override fun onDetachedFromWindow() {
    if (viewTreeObserver.isAlive) viewTreeObserver.removeOnPreDrawListener(continuation)
    continuation.detach()
    super.onDetachedFromWindow()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    continuation.updateShader()
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    continuation.draw(canvas)
  }
}

internal class DockContinuation(private val host: View) : ViewTreeObserver.OnPreDrawListener {
  private var source: ScrollView? = null
  private val origin = IntArray(2)
  private val offset = IntArray(2)
  private var previousY = Int.MIN_VALUE
  private var previousHeight = -1
  private var previousViewport = -1
  private val accessibility = host.context.getSystemService(AccessibilityManager::class.java)
  private var lastTarget: View? = null
  private val bounds = Rect()
  private val fade = Paint()
  var viewportId: String? = null
    set(value) {
      if (field == value) return
      field = value
      source = null
      lastTarget = null
      host.invalidate()
    }

  var controlTop = 0f
    set(value) {
      field = value
      updateShader()
    }

  var above = false
    set(value) {
      if (field == value) return
      field = value
      detach()
      updateShader()
    }

  var canvasColor = Color.TRANSPARENT
    set(value) {
      field = value
      updateShader()
    }

  fun detach() {
    source = null
    lastTarget = null
  }

  fun updateShader() {
    val height = host.height
    if (height <= controlTop) {
      fade.shader = null
      host.invalidate()
      return
    }
    val color = canvasColor and 0xffffff
    // Keep the gap clear, then fade under the inner half of the controls.
    // Clamp to solid canvas from the midpoint through the outer corners.
    val middle = DockGeometry.midpoint(height, controlTop)
    fade.shader =
      LinearGradient(
        0f,
        if (above) height - controlTop else controlTop,
        0f,
        if (above) height - middle else middle,
        intArrayOf(0, 41, 128, 214, 255).map { color or (it shl 24) }.toIntArray(),
        floatArrayOf(0f, 8f / 31, .5f, 23f / 31, 1f),
        Shader.TileMode.CLAMP,
      )
    host.invalidate()
  }

  private fun spokenTarget(view: View): View? {
    if (view.isAccessibilityFocused) return view
    if (view is ViewGroup) {
      for (i in 0 until view.childCount) {
        spokenTarget(view.getChildAt(i))?.let {
          return it
        }
      }
    }
    return null
  }

  // ScrollView normally reveals only the focused descendant (often a checkbox).
  // Reveal its cell once per focus move, without fighting subsequent manual scrolling.
  private fun revealFocus(scroll: ScrollView, content: View) {
    val target =
      if (accessibility?.isTouchExplorationEnabled == true) spokenTarget(content)
      else content.findFocus()
    if (target === lastTarget) return
    lastTarget = target
    if (target == null || target === content) return
    var cell: View = target
    while (cell.parent !== content) cell = cell.parent as? View ?: return
    val reveal = if (cell.height <= scroll.height) cell else target
    reveal.getDrawingRect(bounds)
    scroll.offsetDescendantRectToMyCoords(reveal, bounds)
    val delta =
      DockGeometry.revealDelta(
        bounds.top - scroll.scrollY,
        bounds.bottom - scroll.scrollY,
        scroll.height,
      )
    if (delta != 0) scroll.scrollBy(0, delta)
  }

  override fun onPreDraw(): Boolean {
    val old = source
    val scroll =
      if (host.isShown)
        viewportId?.let { id ->
          (old?.takeIf { it.tag == id && it.isShown && it.isAttachedToWindow }
              ?: (host.rootView.findViewWithTag<View>(id) as? ScrollView))
            ?.takeIf { it.isShown && it.width == host.width && it.height > 0 && aligned(it) }
        }
      else null
    source = scroll
    val content = scroll?.getChildAt(0)
    // The dock already owns focus reveal. The upper edge is purely decorative.
    if (!above && scroll != null && content != null) revealFocus(scroll, content)
    else lastTarget = null
    val y = scroll?.scrollY ?: 0
    val h = content?.height ?: 0
    val viewport = scroll?.height ?: 0
    if (
      old !== scroll ||
        previousY != y ||
        previousHeight != h ||
        previousViewport != viewport ||
        content?.isDirty == true
    ) {
      previousY = y
      previousHeight = h
      previousViewport = viewport
      host.invalidate()
    }
    return true
  }

  private fun aligned(scroll: ScrollView): Boolean {
    host.getLocationInWindow(origin)
    scroll.getLocationInWindow(offset)
    val gap =
      if (above) offset[1] - origin[1] - host.height else origin[1] - offset[1] - scroll.height
    return origin[0] == offset[0] && kotlin.math.abs(gap) <= 1
  }

  fun draw(canvas: Canvas) {
    val width = host.width
    val height = host.height
    val scroll = source ?: return
    val content = scroll.getChildAt(0) ?: return
    if (fade.shader == null) return
    if (above && scroll.scrollY <= 0) return
    if (!above && scroll.scrollY + scroll.height >= content.height) return
    val saved = canvas.save()
    canvas.clipRect(0, 0, width, height)
    canvas.translate(
      (offset[0] - origin[0] + content.left).toFloat(),
      (offset[1] - origin[1] + content.top - scroll.scrollY).toFloat(),
    )
    content.draw(canvas)
    canvas.restoreToCount(saved)
    canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), fade)
  }
}
