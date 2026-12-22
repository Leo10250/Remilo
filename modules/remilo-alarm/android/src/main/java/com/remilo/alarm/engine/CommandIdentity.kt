package com.remilo.alarm.engine

import java.security.MessageDigest
import org.json.JSONObject

/** Preserve the existing routine identity format, including list order and explicit nulls. */
internal fun canonicalCommand(value: Any?): String =
  when (value) {
    is Map<*, *> ->
      value.entries
        .sortedBy { it.key.toString() }
        .joinToString(",", "{", "}") {
          JSONObject.quote(it.key.toString()) + ":" + canonicalCommand(it.value)
        }
    is List<*> -> value.joinToString(",", "[", "]") { canonicalCommand(it) }
    null -> "null"
    is String -> JSONObject.quote(value)
    else -> value.toString()
  }

/** Bind a CE receipt without retaining a second copy of private draft text. */
internal fun commandIdentity(command: Map<String, Any?>): String =
  "command-v1:" +
    MessageDigest.getInstance("SHA-256")
      .digest(canonicalCommand(command).toByteArray())
      .joinToString("") { "%02x".format(it) }
