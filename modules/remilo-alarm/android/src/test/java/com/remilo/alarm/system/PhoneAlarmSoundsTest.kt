package com.remilo.alarm.system

import android.app.Application
import android.content.ContentProvider
import android.content.ContentUris
import android.content.ContentValues
import android.database.MatrixCursor
import android.net.Uri
import android.provider.MediaStore.Audio.Media
import com.remilo.alarm.core.AlarmSounds
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowContentResolver

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class PhoneAlarmSoundsTest {
  private val resolver
    get() = RuntimeEnvironment.getApplication().contentResolver

  private var index = 12L
  private var title = "Morning"
  private var duplicate = false
  private var blocked = false

  @Before
  fun setUp() {
    ShadowContentResolver.registerProviderInternal(
      "media",
      object : ContentProvider() {
        override fun onCreate() = true

        override fun getType(uri: Uri): String? = null

        override fun insert(uri: Uri, values: ContentValues?): Uri? = error("read only")

        override fun delete(uri: Uri, selection: String?, args: Array<out String>?) =
          error("read only")

        override fun update(
          uri: Uri,
          values: ContentValues?,
          selection: String?,
          args: Array<out String>?,
        ) = error("read only")

        override fun query(
          uri: Uri,
          projection: Array<out String>?,
          selection: String?,
          args: Array<out String>?,
          sort: String?,
        ): MatrixCursor {
          assertEquals(Media.INTERNAL_CONTENT_URI, uri)
          assertEquals("${Media.IS_ALARM} != 0", selection)
          if (blocked) throw SecurityException()
          return MatrixCursor(requireNotNull(projection)).apply {
            addRow(arrayOf(index, "morning.ogg", title, 1))
            addRow(arrayOf(10, "message.ogg", "Message", 0))
            if (duplicate) addRow(arrayOf(900, "morning.ogg", "Another", 1))
          }
        }
      },
    )
  }

  @Test
  fun onlyInternalAlarmsAreSelectableAndIdsSurviveRenumberingAndLanguageChanges() {
    val choice = PhoneAlarmSounds.choices(resolver)!!.single()
    val id = choice.getValue("id")
    assertTrue(AlarmSounds.supports(id))
    assertTrue(AlarmSounds.isPhone(id))
    assertEquals(mapOf("title" to "Morning", "id" to id), choice)
    index = 44L
    title = "清晨"
    val tone = PhoneAlarmSounds.read(resolver)!!.single()
    assertEquals(id, tone.id)
    assertEquals(title, tone.title)
    assertEquals(ContentUris.withAppendedId(Media.INTERNAL_CONTENT_URI, index), tone.uri)
  }

  @Test
  fun ambiguousAndInaccessibleSoundsAreNeverResolvedToAnotherRow() {
    duplicate = true
    assertTrue(PhoneAlarmSounds.read(resolver)!!.isEmpty())
    blocked = true
    assertNull(PhoneAlarmSounds.choices(resolver))
    assertEquals("remilo", AlarmSounds.packagedName("android:Abc-_1234567"))
  }
}
