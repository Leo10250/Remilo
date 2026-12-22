package com.remilo.alarm.presentation

import org.junit.Assert.assertEquals
import org.junit.Test

class DockGeometryTest {
  @Test
  fun fadeStartsAtTheMeasuredControlMidpointExcludingTheGap() {
    assertEquals(35f, DockGeometry.midpoint(66, 4f), 0f)
    assertEquals(70f, DockGeometry.midpoint(132, 8f), 0f)
    assertEquals(48f, DockGeometry.midpoint(91, 5f), 0f)
  }

  @Test
  fun focusMovesOnlyEnoughToUncoverTheRow() {
    assertEquals(0, DockGeometry.revealDelta(0, 400, 400))
    assertEquals(1, DockGeometry.revealDelta(275, 401, 400))
    assertEquals(-12, DockGeometry.revealDelta(-12, 125, 400))
    assertEquals(0, DockGeometry.revealDelta(32, 132, 400))
    assertEquals(0, DockGeometry.revealDelta(-12, 450, 400))
    assertEquals(0, DockGeometry.revealDelta(0, 82, 0))
  }
}
