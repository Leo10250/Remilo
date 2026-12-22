package com.remilo.alarm.data

import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import org.json.JSONObject

/** Only used in credential storage. An absent document is an older, unclassified schedule. */
internal object PrivateDetails {
  private val times = setOf("startMs", "endMs", "deadlineMs")
  private val flags = setOf("allDay", "dueLinked", "alarmLinked")
  private val saved = setOf("eventStartMs", "eventEndMs", "dueAtMs", "alarmAtMs")

  private fun time(value: Any): Long {
    require(
      value is Number && value.toDouble() in 0.0..8640000000000000.0 && value.toDouble() % 1 == 0.0
    )
    return value.toLong()
  }

  fun encode(obj: JSONObject): String {
    require(obj.keys().asSequence().all { it in times || it == "legacy" })
    times.filter(obj::has).forEach { obj.put(it, time(obj.get(it))) }
    if (obj.has("startMs") && obj.has("endMs"))
      require(obj.getLong("endMs") > obj.getLong("startMs"))
    if (obj.has("legacy")) {
      val legacy = obj.getJSONObject("legacy")
      require(legacy.keys().asSequence().toSet() == saved + flags + "zoneId")
      flags.forEach { require(legacy.get(it) is Boolean) }
      saved.forEach { time(legacy.get(it)) }
      require(legacy.get("zoneId") is String && legacy.getString("zoneId").length <= 100)
      ZoneId.of(legacy.getString("zoneId"))
      require(legacy.getLong("eventEndMs") > legacy.getLong("eventStartMs"))
    }
    return obj.toString()
  }

  fun decode(json: String): Map<String, Any> {
    val obj = JSONObject(json)
    return obj.keys().asSequence().associateWith { key ->
      if (key == "legacy") {
        val legacy = obj.getJSONObject(key)
        legacy.keys().asSequence().associateWith {
          if (it in saved) legacy.getLong(it) else legacy.get(it)
        }
      } else obj.getLong(key)
    }
  }

  /**
   * Apply an explicit replacement, including an empty object. Old schedule evidence is immutable.
   */
  fun edited(old: ReminderRecord?, command: Map<String, Any?>): String? {
    if (!command.containsKey("details")) return old?.details
    val input = command["details"]
    require(input is Map<*, *>)
    val obj = JSONObject(input)
    if (old != null) {
      obj.remove("legacy")
      val legacy =
        old.details?.let { JSONObject(it).optJSONObject("legacy") }
          ?: if (old.details == null)
            JSONObject(
              BackupCodec.record(old).filterKeys { it in saved || it in flags || it == "zoneId" }
            )
          else null
      if (legacy != null) obj.put("legacy", legacy)
    }
    return encode(obj)
  }

  /**
   * Repeat supplied civil facts by nominal day. Never derive any operational instant from these.
   */
  fun shift(json: String?, from: LocalDateTime, to: LocalDateTime, zone: ZoneId): String? {
    val days = ChronoUnit.DAYS.between(from.toLocalDate(), to.toLocalDate())
    if (json == null || days == 0L) return json
    val obj = JSONObject(json)
    fun move(o: JSONObject, key: String, z: ZoneId) {
      if (o.has(key))
        o.put(
          key,
          Instant.ofEpochMilli(o.getLong(key))
            .atZone(z)
            .toLocalDateTime()
            .plusDays(days)
            .atZone(z)
            .toInstant()
            .toEpochMilli(),
        )
    }
    val duration =
      if (obj.has("startMs") && obj.has("endMs")) obj.getLong("endMs") - obj.getLong("startMs")
      else null
    times.forEach { move(obj, it, zone) }
    if (duration != null) obj.put("endMs", obj.getLong("startMs") + duration)
    obj.optJSONObject("legacy")?.let { legacy ->
      val elapsed = legacy.getLong("eventEndMs") - legacy.getLong("eventStartMs")
      saved.forEach { move(legacy, it, ZoneId.of(legacy.getString("zoneId"))) }
      if (!legacy.getBoolean("allDay"))
        legacy.put("eventEndMs", legacy.getLong("eventStartMs") + elapsed)
    }
    return obj.toString()
  }

  // A following edit is a private, field-specific change at an original slot, never a new rule.
  fun validateChanges(obj: JSONObject, lists: Set<String>): String {
    require(obj.length() <= 10000)
    obj.keys().forEach { key ->
      require(LocalDateTime.parse(key).toString() == key)
      val change = obj.getJSONObject(key)
      change.keys().forEach { field ->
        when (field) {
          "notes" -> require(change.get(field) is String && change.getString(field).length <= 10000)
          "title" ->
            require(
              change.get(field) is String &&
                change.getString(field).isNotBlank() &&
                change.getString(field).length <= 200
            )
          "listId" -> require(change.isNull(field) || change.get(field) in lists)
          "details" -> encode(change.getJSONObject(field))
          else -> error("Unknown series field")
        }
      }
    }
    return obj.toString()
  }

  fun remap(json: String?, resolve: (String) -> String?): String? = json?.let {
    val obj = JSONObject(it)
    obj.keys().forEach { key ->
      val change = obj.getJSONObject(key)
      if (!change.isNull("listId"))
        change.put("listId", resolve(change.getString("listId")) ?: JSONObject.NULL)
    }
    obj.toString()
  }
}
