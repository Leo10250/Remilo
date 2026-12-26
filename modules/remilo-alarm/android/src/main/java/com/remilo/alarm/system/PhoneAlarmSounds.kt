package com.remilo.alarm.system

import android.content.ContentResolver
import android.content.ContentUris
import android.net.Uri
import android.provider.MediaStore.Audio.Media
import java.security.MessageDigest
import java.text.Collator
import java.util.Base64

/**
 * Only Android's internal, alarm-eligible sounds. Never trust a supplied URI or persist a
 * MediaStore row number (it can be reused after an update or restore).
 */
internal object PhoneAlarmSounds {
  data class Tone(val id: String, val title: String, val uri: Uri)

  // Fit the existing 20-character sound field. The filename stays on this phone.
  private fun key(fileName: String): String {
    val digest = MessageDigest.getInstance("SHA-256").digest(fileName.toByteArray())
    return "android:" + Base64.getUrlEncoder().withoutPadding().encodeToString(digest.copyOf(9))
  }

  /** null means the provider is unavailable, e.g. before first unlock. */
  fun read(resolver: ContentResolver): List<Tone>? =
    try {
      val collection = Media.INTERNAL_CONTENT_URI
      resolver
        .query(
          collection,
          arrayOf(Media._ID, Media.DISPLAY_NAME, Media.TITLE, Media.IS_ALARM),
          "${Media.IS_ALARM} != 0",
          null,
          null,
        )
        ?.use { rows ->
          val tones = mutableListOf<Tone>()
          while (rows.moveToNext()) {
            if (rows.isNull(0) || rows.getInt(3) == 0) continue
            val name = rows.getString(1)?.takeIf { it.isNotBlank() } ?: continue
            val title =
              rows.getString(2)?.trim().orEmpty().ifEmpty { name.substringBeforeLast('.') }
            tones.add(
              Tone(key(name), title, ContentUris.withAppendedId(collection, rows.getLong(0)))
            )
          }
          // Ambiguous matches must fall back, never pick a different row arbitrarily.
          tones.groupBy { it.id }.values.mapNotNull { it.singleOrNull() }
        }
    } catch (_: Exception) {
      null
    }

  fun choices(resolver: ContentResolver): List<Map<String, String>>? {
    val collator = Collator.getInstance()
    return read(resolver)
      ?.sortedWith { a, b -> collator.compare(a.title, b.title) }
      ?.map { mapOf("id" to it.id, "title" to it.title) }
  }
}
