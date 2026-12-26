package com.remilo.alarm.core

import com.remilo.alarm.R

internal object AlarmSounds {
  const val SHUFFLE = "shuffle"
  private val phoneId = Regex("android:[A-Za-z0-9_-]{12}")

  private val packaged =
    mapOf(
      "remilo" to R.raw.remilo_alarm,
      "daybreak" to R.raw.remilo_daybreak,
      "bamboo" to R.raw.remilo_bamboo,
      "crystal" to R.raw.remilo_crystal,
      "beacon" to R.raw.remilo_beacon,
    )

  fun isPhone(sound: String) = phoneId.matches(sound)

  fun isPackaged(sound: String?) = sound in packaged

  fun supports(sound: String) =
    sound == "system" || sound == SHUFFLE || isPackaged(sound) || isPhone(sound)

  fun packagedName(sound: String) = if (sound in packaged) sound else "remilo"

  fun resource(sound: String) = packaged.getValue(packagedName(sound))

  /**
   * Only confirmed playback advances the cycle. A full cycle remembers its last sound so that it
   * cannot be the first draw of the next one.
   */
  class Rotation(played: String = "") {
    private val history = played.split(',').filter(::isPackaged).distinct()
    private val current = if (history.size == packaged.size) emptyList() else history

    fun draw(): String =
      packaged.keys.filter { it !in current && it != history.lastOrNull() }.random()

    fun after(sound: String): String {
      require(isPackaged(sound))
      return (current + sound).joinToString(",")
    }
  }
}
