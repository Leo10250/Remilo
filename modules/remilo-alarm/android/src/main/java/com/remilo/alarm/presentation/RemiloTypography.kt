package com.remilo.alarm.presentation

import android.content.res.AssetManager
import android.graphics.Typeface
import androidx.compose.material3.Typography
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontSynthesis
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.remilo.alarm.system.PresentationLanguage

// The APK's asset manager is available before unlock, without starting React Native.
internal class RemiloFonts(private val assets: AssetManager) {
  private val faces = mutableMapOf<String, FontFamily>()

  fun face(name: String): FontFamily =
    faces.getOrPut(name) {
      try {
        FontFamily(Typeface.createFromAsset(assets, "fonts/$name.ttf"))
      } catch (_: RuntimeException) {
        // Even an incomplete installation must leave the alarm controls readable.
        FontFamily.SansSerif
      }
    }
}

@Composable
internal fun remiloTypography(): Typography {
  val assets = LocalContext.current.applicationContext.assets
  val chinese = PresentationLanguage.language == "zh-Hans"
  val fonts = remember(assets) { RemiloFonts(assets) }
  return remember(fonts, chinese) {
    fun style(role: AtmosphereTokens.TextRole) =
      TextStyle(
        fontFamily = fonts.face(role.family),
        fontSize = role.size.sp,
        fontSynthesis = FontSynthesis.None,
        fontWeight = if (chinese) FontWeight(role.hanWeight) else FontWeight.Normal,
        lineHeight = (if (chinese) role.hanLineHeight else role.lineHeight).sp,
        letterSpacing = 0.sp,
      )
    val detail = style(AtmosphereTokens.detailRole)
    val value = style(AtmosphereTokens.valueRole)
    val heading = style(AtmosphereTokens.headingRole)
    Typography(
      // The clock and single alarm title are resized against the measured space.
      displaySmall = value.copy(fontFamily = fonts.face(AtmosphereTokens.clockFamily)),
      headlineLarge =
        detail.copy(
          fontSize = (if (chinese) AtmosphereTokens.chineseDisplaySize else 28).sp,
          lineHeight = (if (chinese) AtmosphereTokens.chineseDisplayLineHeight else 36).sp,
        ),
      headlineMedium = style(AtmosphereTokens.sheetRole),
      titleLarge = detail,
      titleMedium = heading,
      titleSmall = style(AtmosphereTokens.labelRole),
      bodyLarge = style(AtmosphereTokens.bodyRole),
      bodyMedium = value,
      bodySmall = value,
      labelLarge = style(AtmosphereTokens.actionRole),
      labelMedium = value,
      labelSmall = value,
    )
  }
}
