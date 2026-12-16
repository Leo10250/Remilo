package com.remilo.alarm.widget

import android.content.Context
import com.remilo.alarm.presentation.L10n
import com.remilo.alarm.system.PresentationLanguage
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Date

internal object WidgetText {
  fun weekday(context: Context, value: String): String = runCatching {
    LocalDate.parse(value)
      .format(
        DateTimeFormatter.ofPattern(
          "EEEE",
          PresentationLanguage.context(context).resources.configuration.locales[0],
        )
      )
  }
    .getOrDefault("")

  fun date(context: Context, value: String): String = runCatching {
    LocalDate.parse(value)
      .format(
        DateTimeFormatter.ofLocalizedDate(FormatStyle.FULL)
          .withLocale(PresentationLanguage.context(context).resources.configuration.locales[0])
      )
  }
    .getOrDefault("")

  fun reminder(
    context: Context,
    row: Map<String, Any?>,
    now: Long = System.currentTimeMillis(),
  ): String {
    val localized = PresentationLanguage.context(context)
    fun time(value: Any?): String =
      (value as? Number)
        ?.toLong()
        ?.let { android.text.format.DateFormat.getTimeFormat(context).format(Date(it)) }
        .orEmpty()
    fun dated(value: Any?): String =
      (value as? Number)
        ?.toLong()
        ?.let {
          java.text.DateFormat.getDateInstance(
              java.text.DateFormat.MEDIUM,
              localized.resources.configuration.locales[0],
            )
            .format(Date(it)) + " · " + time(value)
        }
        .orEmpty()
    if (row["mode"] == "None" && row["overdue"] != true)
      return if (row["allDay"] == true) L10n.text(localized, "All day")
      else time(row["eventStartMs"])
    val target = row["agendaAtMs"] ?: row["nextAlertMs"] ?: row["alarmAtMs"] ?: row["eventStartMs"]
    if (row["overdue"] != true) return time(target)
    val boundary = dated(row["overdueAtMs"])
    val label = L10n.text(localized, "Overdue") + " · " + boundary
    val next = (row["nextAlertMs"] as? Number)?.toLong()
    return if (
      row["mode"] != "None" &&
        row["deliveryState"] == "Scheduled" &&
        next != null &&
        next > now &&
        next != row["overdueAtMs"]
    )
      label + " · " + L10n.text(localized, "Next alert: ${dated(next)}")
    else label
  }
}
