package com.remilo.alarm.presentation

import android.app.Activity
import android.app.Application
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.view.View
import android.widget.FrameLayout
import android.widget.ScrollView
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class, qualifiers = "mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class DockContinuationTest {
  @Test
  fun upperEdgeFollowsTheAdjacentRowAndFadesOutBeforeTheTitle() {
    Robolectric.buildActivity(Activity::class.java).setup().use { controller ->
      val activity = controller.get()
      val root = FrameLayout(activity)
      activity.setContentView(root)
      val header = View(activity)
      val content =
        FrameLayout(activity).apply {
          minimumHeight = 900
          setBackgroundColor(Color.RED)
          addView(
            View(activity).apply { setBackgroundColor(Color.BLUE) },
            FrameLayout.LayoutParams(390, 12).apply { topMargin = 88 },
          )
        }
      val scroll =
        ScrollView(activity).apply {
          tag = "agenda-viewport"
          addView(content)
        }
      root.addView(header, FrameLayout.LayoutParams(390, 60))
      root.addView(scroll, FrameLayout.LayoutParams(390, 400).apply { topMargin = 60 })
      root.measure(
        View.MeasureSpec.makeMeasureSpec(390, View.MeasureSpec.EXACTLY),
        View.MeasureSpec.makeMeasureSpec(460, View.MeasureSpec.EXACTLY),
      )
      root.layout(0, 0, 390, 460)
      val edge =
        DockContinuation(header).apply {
          canvasColor = Color.WHITE
          controlTop = 12f
          above = true
          viewportId = "agenda-viewport"
        }
      val bitmap = Bitmap.createBitmap(390, 60, Bitmap.Config.ARGB_8888)
      fun paint() {
        bitmap.eraseColor(Color.TRANSPARENT)
        edge.onPreDraw()
        edge.draw(Canvas(bitmap))
      }
      paint()
      assertEquals(Color.TRANSPARENT, bitmap.getPixel(50, 59))
      scroll.scrollTo(0, 100)
      paint()
      // 12 px gap, 48 px controls. The inner half fades from y=48 to y=24.
      assertEquals(Color.BLUE, bitmap.getPixel(50, 59))
      assertEquals(Color.BLUE, bitmap.getPixel(50, 48))
      assertEquals(255, Color.red(bitmap.getPixel(50, 47)))
      assertTrue(Color.green(bitmap.getPixel(50, 47)) < 10)
      assertTrue(Color.green(bitmap.getPixel(50, 36)) in 110..145)
      for (y in 0 until 24) assertEquals(Color.WHITE, bitmap.getPixel(50, y))
      scroll.scrollTo(0, 500)
      paint()
      assertEquals(Color.RED, bitmap.getPixel(50, 59))
      scroll.offsetTopAndBottom(4)
      paint()
      assertEquals(Color.TRANSPARENT, bitmap.getPixel(50, 59))
      scroll.offsetTopAndBottom(-4)
      edge.viewportId = "hidden-viewport"
      paint()
      assertEquals(Color.TRANSPARENT, bitmap.getPixel(50, 59))
      bitmap.recycle()
    }
  }

  @Test
  fun regularAndNarrowDocksDrawOnlyTheSelectedViewport() {
    Robolectric.buildActivity(Activity::class.java).setup().use { controller ->
      val activity = controller.get()
      val root = FrameLayout(activity)
      activity.setContentView(root)
      val colors =
        linkedMapOf(
          "agenda-viewport" to Color.RED,
          "lists-viewport" to Color.GREEN,
          "completed-viewport" to Color.BLUE,
          "trash-viewport" to Color.MAGENTA,
        )

      for (width in listOf(390, 320)) {
        root.removeAllViews()
        val sources = colors.mapValues { (id, color) ->
          ScrollView(activity).apply {
            tag = id
            addView(
              View(activity).apply {
                minimumHeight = 700
                setBackgroundColor(color)
              }
            )
            root.addView(this, FrameLayout.LayoutParams(width, 400))
          }
        }
        val footerHeight = if (width == 390) 66 else 90
        val footer = View(activity)
        root.addView(
          footer,
          FrameLayout.LayoutParams(width, footerHeight).apply { topMargin = 400 },
        )
        val dock = DockContinuation(footer)
        root.measure(
          View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
          View.MeasureSpec.makeMeasureSpec(400 + footerHeight, View.MeasureSpec.EXACTLY),
        )
        root.layout(0, 0, width, 400 + footerHeight)
        dock.canvasColor = Color.WHITE
        dock.controlTop = 4f
        val bitmap = Bitmap.createBitmap(width, footerHeight, Bitmap.Config.ARGB_8888)
        fun paint() {
          bitmap.eraseColor(Color.TRANSPARENT)
          dock.onPreDraw()
          dock.draw(Canvas(bitmap))
        }
        for ((id, color) in colors) {
          dock.viewportId = id
          paint()
          assertEquals(color, bitmap.getPixel(width / 2, 1))
          val middle = (footerHeight + 4) / 2
          val blend = bitmap.getPixel(width / 2, (middle + 4) / 2)
          assertTrue(minOf(Color.red(blend), Color.green(blend), Color.blue(blend)) in 110..145)
          for (y in middle until footerHeight) {
            assertEquals(Color.WHITE, bitmap.getPixel(width / 2, y))
          }
        }
        sources.getValue("trash-viewport").scrollTo(0, 700)
        paint()
        assertEquals(Color.TRANSPARENT, bitmap.getPixel(width / 2, 1))
        dock.viewportId = "lists-viewport"
        val lists = sources.getValue("lists-viewport")
        lists.offsetTopAndBottom(-8)
        paint()
        assertEquals(Color.TRANSPARENT, bitmap.getPixel(width / 2, 1))
        lists.offsetTopAndBottom(8)
        paint()
        assertEquals(Color.GREEN, bitmap.getPixel(width / 2, 1))
        dock.viewportId = "missing-viewport"
        paint()
        assertEquals(Color.TRANSPARENT, bitmap.getPixel(width / 2, 1))
        bitmap.recycle()
      }
    }
  }
}
