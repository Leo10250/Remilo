package com.remilo.alarm.core

import org.junit.Assert.*
import org.junit.Test

class AlarmSoundsTest {
  @Test
  fun eachCycleCoversAllBundledSoundsAndDoesNotRepeatAtTheBoundary() {
    var played = ""
    var previous = ""
    repeat(100) {
      val cycle = mutableSetOf<String>()
      repeat(5) {
        val rotation = AlarmSounds.Rotation(played)
        val sound = rotation.draw()
        assertNotEquals(previous, sound)
        assertTrue(cycle.add(sound))
        played = rotation.after(sound)
        assertEquals(cycle.toList(), played.split(','))
        previous = sound
      }
      assertEquals(setOf("remilo", "daybreak", "bamboo", "crystal", "beacon"), cycle)
    }
  }
}
