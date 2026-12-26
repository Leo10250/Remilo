package com.remilo.alarm.presentation

import android.app.Activity
import android.app.Application
import android.graphics.Insets
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsAnimation
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ScrollView
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class FormViewportFocusTest {
  @Test
  fun simultaneousSheetAndKeyboardMotionKeepsSaveAttachedToItsForm() {
    Robolectric.buildActivity(Activity::class.java).setup().use { controller ->
      val activity = controller.get()
      val sheet = FrameLayout(activity)
      val form = FrameLayout(activity)
      val footer = View(activity)
      form.addView(footer)
      sheet.addView(form)
      activity.setContentView(sheet)
      val height = activity.windowManager.currentWindowMetrics.bounds.height()
      val animation = FooterKeyboardAnimation(footer)
      val ime = WindowInsetsAnimation(WindowInsets.Type.ime(), null, 250L)
      val position = IntArray(2)
      sheet.layout(0, 20, 300, height)
      sheet.getLocationInWindow(position)
      form.layout(0, 70, 300, height - position[1])
      fun frame(slide: Int, keyboard: Int, reserved: Int) {
        sheet.translationY = slide.toFloat()
        footer.layout(0, form.height - reserved - 60, 300, form.height - reserved)
        val insets =
          WindowInsets.Builder()
            .setInsets(WindowInsets.Type.ime(), Insets.of(0, 0, 0, keyboard))
            .build()
        animation.onProgress(insets, mutableListOf(ime))
        footer.getLocationInWindow(position)
        assertEquals(height - keyboard + slide, position[1] + footer.height)
        form.getLocationInWindow(position)
        assertEquals(
          keyboard,
          FormGeometryPolicy.residualImeOverlap(
            true,
            height,
            keyboard,
            position[1] - form.ancestorSlideY(),
            form.height,
          ),
        )
      }
      frame(310, 40, 24)
      frame(165, 110, 200)
      frame(40, 182, 200)
      frame(0, 200, 200)
      frame(110, 148, 24)
      animation.onEnd(ime)
      assertEquals(0f, footer.translationY, 0f)
    }
  }

  @Test
  fun footerTracksKeyboardFramesAcrossTheViewportResizeAndResetsAtTheEnd() {
    Robolectric.buildActivity(Activity::class.java).setup().use { controller ->
      val activity = controller.get()
      val footer = View(activity)
      activity.setContentView(footer)
      val height = activity.windowManager.currentWindowMetrics.bounds.height()
      val callback = FooterKeyboardAnimation(footer)
      val ime = WindowInsetsAnimation(WindowInsets.Type.ime(), null, 250L)
      val bars = WindowInsetsAnimation(WindowInsets.Type.navigationBars(), null, 100L)
      val position = IntArray(2)
      fun frame(keyboard: Int) {
        val insets =
          WindowInsets.Builder()
            .setInsets(WindowInsets.Type.navigationBars(), Insets.of(0, 0, 0, 24))
            .setInsets(WindowInsets.Type.ime(), Insets.of(0, 0, 0, keyboard))
            .build()
        assertSame(insets, callback.onProgress(insets, mutableListOf(ime, bars)))
        footer.getLocationInWindow(position)
        assertEquals(height - maxOf(24, keyboard), position[1] + footer.height)
      }
      footer.layout(0, height - 84, 300, height - 24)
      frame(0)
      frame(80)
      frame(80)
      footer.offsetTopAndBottom(-176)
      frame(120)
      frame(200)
      footer.offsetTopAndBottom(176)
      frame(110)
      callback.onEnd(bars)
      assertTrue(footer.translationY < 0f)
      callback.onEnd(ime)
      assertEquals(0f, footer.translationY, 0f)
    }
  }

  @Test
  fun fixedSearchFieldCannotPullResultsBackButNestedInputCanRevealItsCaret() {
    Robolectric.buildActivity(Activity::class.java).setup().use { controller ->
      val activity = controller.get()
      val root = FrameLayout(activity)
      val search = EditText(activity)
      val viewport = ScrollView(activity)
      val note = EditText(activity)
      root.addView(search)
      root.addView(viewport)
      viewport.addView(FrameLayout(activity).apply { addView(note) })
      activity.setContentView(root)

      assertTrue(search.requestFocus())
      assertSame(search, root.findFocus())
      assertNull(viewport.focusedCaretField())
      assertTrue(note.requestFocus())
      assertSame(note, viewport.focusedCaretField())
      assertTrue(search.requestFocus())
      assertNull(viewport.focusedCaretField())
    }
  }
}

class FormGeometryPolicyTest {
  @Test
  fun residualCompensationCountsOnlyTheOverlapLeftAfterActualResize() {
    assertEquals(0, FormGeometryPolicy.residualImeOverlap(true, 1000, 400, 100, 500))
    assertEquals(80, FormGeometryPolicy.residualImeOverlap(true, 1000, 400, 100, 580))
    assertEquals(400, FormGeometryPolicy.residualImeOverlap(true, 1000, 400, 100, 900))
    assertEquals(0, FormGeometryPolicy.residualImeOverlap(false, 1000, 400, 100, 900))
    assertEquals(0, FormGeometryPolicy.residualImeOverlap(true, 1000, 400, 100, 450))
  }

  private fun signature(
    top: Int = 460,
    bottom: Int = 488,
    offset: Int = 100,
    viewportTop: Int = 100,
    height: Int = 400,
    end: Int = 80,
    field: Int = 42,
    fieldScroll: Int = 0,
    overlap: Int = 0,
  ) =
    FormGeometryPolicy.caretSignature(
      field,
      80,
      end,
      top,
      bottom,
      fieldScroll,
      viewportTop,
      height,
      offset,
      true,
      overlap,
    )

  @Test
  fun parentScrollKeepsLogicalCaretIdentityWithoutPullingTheUserBackToFocus() {
    assertEquals(signature(), signature(top = 380, bottom = 408, offset = 180))
    assertEquals(signature(), signature(top = 540, bottom = 568, offset = 20))
  }

  @Test
  fun realCaretAndViewportChangesRequestAnotherReveal() {
    val before = signature()
    assertNotEquals(before, signature(top = 490, bottom = 518))
    assertNotEquals(before, signature(end = 81))
    assertNotEquals(before, signature(field = 43))
    assertNotEquals(before, signature(fieldScroll = 20))
    assertNotEquals(before, signature(viewportTop = 110))
    assertNotEquals(before, signature(height = 300))
    assertNotEquals(before, signature(overlap = 100))
  }
}
