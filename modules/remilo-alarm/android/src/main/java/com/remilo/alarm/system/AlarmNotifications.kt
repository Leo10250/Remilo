package com.remilo.alarm.system

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import com.remilo.alarm.R
import com.remilo.alarm.core.AppearancePolicy
import com.remilo.alarm.data.AlertRecord
import com.remilo.alarm.presentation.AtmosphereTokens
import com.remilo.alarm.presentation.L10n
import com.remilo.alarm.presentation.NativeMessages
import java.util.Date

/** Silent channels: only the native service owns alarm audio. */
class AlarmNotifications(private val context: Context) {
  private val manager = context.getSystemService(NotificationManager::class.java)

  init {
    manager.createNotificationChannel(
      NotificationChannel(
          RINGING_CHANNEL,
          L10n.text(NativeMessages.m_377476ef4835()),
          NotificationManager.IMPORTANCE_HIGH,
        )
        .apply {
          description = L10n.text(NativeMessages.m_9add6a759fe0())
          setSound(null, null)
          enableVibration(false)
        }
    )
    manager.createNotificationChannel(
      NotificationChannel(
          ATTENTION_CHANNEL,
          L10n.text(NativeMessages.m_723c336ac598()),
          NotificationManager.IMPORTANCE_LOW,
        )
        .apply {
          description = L10n.text(NativeMessages.m_0c7e2c463f6b())
          setSound(null, null)
          enableVibration(false)
        }
    )
    manager.createNotificationChannel(
      NotificationChannel(
          ROUTINE_CHANNEL,
          L10n.text("Routine reminders"),
          NotificationManager.IMPORTANCE_LOW,
        )
        .apply {
          description = L10n.text("Quiet prompts for today's routine")
          setSound(null, null)
          enableVibration(false)
        }
    )
    manager.createNotificationChannel(
      NotificationChannel(
          NOTIFICATION_CHANNEL,
          L10n.text(NativeMessages.m_76706ab78dd6()),
          NotificationManager.IMPORTANCE_DEFAULT,
        )
        .apply {
          description = L10n.text(NativeMessages.m_3cf400513c5b())
          setSound(
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
            AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build(),
          )
        }
    )
  }

  fun ringing(
    sessionId: String,
    members: List<Pair<AlertRecord, String>>,
    appearance: AppearancePolicy.Resolved,
    atMs: Long = System.currentTimeMillis(),
  ): Notification {
    require(members.isNotEmpty()) { L10n.text(NativeMessages.m_a3e18f7210d9()) }
    val postpone =
      if (members.none { it.first.profile == com.remilo.alarm.core.RoutinePolicy.PROFILE }) {
        if (members.size == 1) NotificationPostponeIntent.single(context, members.single().first)
        else NotificationPostponeIntent.group(context, sessionId, members.map { it.first })
      } else null
    val subtitle =
      members.singleOrNull()?.let { (record, _) ->
        try {
          val time = TimeDisplayPreferences.formatter().format(Date(record.targetMs))
          L10n.text(NativeMessages.ringing_notification_time(time))
        } catch (_: RuntimeException) {
          // A device formatter failure must not prevent foreground-service startup.
          null
        }
      }
    val symbol =
      if (context.resources.configuration.fontScale > AtmosphereTokens.agendaSymbolMaxScale) null
      else
        AtmosphereTokens.agendaSymbol(appearance.atmosphere, appearance.brightness)?.let {
          Icon.createWithResource(context, it)
        }
    return ringingVariant(sessionId, members, appearance, false, atMs, postpone, subtitle, symbol)
  }

  private fun ringingVariant(
    sessionId: String,
    members: List<Pair<AlertRecord, String>>,
    appearance: AppearancePolicy.Resolved,
    public: Boolean,
    atMs: Long,
    postpone: PendingIntent?,
    subtitle: String?,
    symbol: Icon?,
  ): Notification {
    require(members.isNotEmpty()) { L10n.text(NativeMessages.m_a3e18f7210d9()) }
    val open =
      PendingIntent.getActivity(
        context,
        0,
        Intent(context, AlarmActivity::class.java)
          .setData(Uri.parse("remilo-alarm://session/$sessionId"))
          .putExtra("sessionId", sessionId)
          .putExtra("atmosphere", appearance.atmosphere)
          .putExtra("brightness", appearance.brightness),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    val builder =
      Notification.Builder(context, RINGING_CHANNEL)
        .apply {
          // Keep Android's target timestamp without duplicating the exact time with a relative age.
          members.singleOrNull()?.let { setWhen(it.first.targetMs).setShowWhen(subtitle == null) }
            ?: setShowWhen(false)
        }
        .setSmallIcon(R.drawable.ic_remilo_notification)
        .setContentTitle(
          if (members.size == 1)
            if (public) L10n.text(NativeMessages.m_31757bbfa17e()) else members.first().second
          else L10n.text(NativeMessages.m_1a0163c0e909(members.size))
        )
        .setContentText(subtitle ?: L10n.text(NativeMessages.m_924db4369164()))
        .setLargeIcon(symbol)
        .setCategory(Notification.CATEGORY_ALARM)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setVisibility(
          if (public) Notification.VISIBILITY_PUBLIC else Notification.VISIBILITY_PRIVATE
        )
        .setContentIntent(open)
    if (manager.canUseFullScreenIntent()) builder.setFullScreenIntent(open, true)
    if (members.size == 1) {
      val record = members.first().first
      if (record.profile == com.remilo.alarm.core.RoutinePolicy.PROFILE) {
        val start =
          PendingIntent.getActivity(
            context,
            0,
            Intent(context, AlarmActivity::class.java)
              .setData(
                Uri.parse(
                  "remilo-alarm://start/$sessionId/${record.occurrenceId}/${record.generation}"
                )
              )
              .putExtra("sessionId", sessionId)
              .putExtra("startRoutineId", record.occurrenceId)
              .putExtra("startRoutineGeneration", record.generation),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
          )
        builder.addAction(
          Notification.Action.Builder(
              null,
              L10n.text(NativeMessages.routine_notification_start()),
              start,
            )
            .build()
        )
        if (atMs + record.snoozeMinutes * 60_000L < record.expiresAtMs)
          builder.addAction(
            Notification.Action.Builder(
                null,
                L10n.text(NativeMessages.routine_notification_snooze(record.snoozeMinutes)),
                AlarmScheduler.capturedAction(context, "routinesnooze", record),
              )
              .build()
          )
        builder.addAction(
          Notification.Action.Builder(
              null,
              L10n.text(NativeMessages.routine_notification_dismiss()),
              AlarmScheduler.capturedAction(context, "routinedismiss", record),
            )
            .build()
        )
      } else {
        builder.addAction(
          Notification.Action.Builder(
              null,
              L10n.text(NativeMessages.m_62aa4b87cc52()),
              AlarmScheduler.capturedAction(context, "done", record),
            )
            .build()
        )
        builder.addAction(
          Notification.Action.Builder(
              null,
              L10n.text(NativeMessages.postpone_action()),
              requireNotNull(postpone),
            )
            .build()
        )
      }
    } else if (members.none { it.first.profile == com.remilo.alarm.core.RoutinePolicy.PROFILE }) {
      val records = members.map { it.first }
      builder.addAction(
        Notification.Action.Builder(
            null,
            L10n.text(NativeMessages.m_47a6585d63ac(members.size)),
            AlarmScheduler.capturedGroup(context, "doneall", sessionId, records),
          )
          .build()
      )
      builder.addAction(
        Notification.Action.Builder(
            null,
            L10n.text(NativeMessages.postpone_all_plain()),
            requireNotNull(postpone),
          )
          .build()
      )
    }
    if (!public)
      builder.setPublicVersion(
        ringingVariant(sessionId, members, appearance, true, atMs, postpone, subtitle, symbol)
      )
    return builder.build()
  }

  fun update(
    sessionId: String,
    members: List<Pair<AlertRecord, String>>,
    appearance: AppearancePolicy.Resolved,
  ) {
    if (allowed()) manager.notify(FOREGROUND_ID, ringing(sessionId, members, appearance))
  }

  fun unresolved(record: AlertRecord) {
    if (!allowed()) return
    manager.notify(
      record.occurrenceId,
      1,
      Notification.Builder(context, ATTENTION_CHANNEL)
        .setWhen(record.targetMs)
        .setShowWhen(true)
        .setSmallIcon(R.drawable.ic_remilo_notification)
        .setContentTitle(L10n.text(NativeMessages.m_a59e55ab8cc8()))
        .setContentText(
          when (record.state) {
            "Stopped" -> L10n.text(NativeMessages.m_f36a51f323bf())
            "TimedOut" -> L10n.text(NativeMessages.m_794eac3761f4())
            "Missed" ->
              if (record.mode == "Notification") L10n.text(NativeMessages.m_e634611aa858())
              else L10n.text(NativeMessages.m_5c12863b4f4d())
            "Interrupted" -> L10n.text(NativeMessages.m_a48a8f6a3fa3())
            else ->
              if (record.mode == "Notification") L10n.text(NativeMessages.m_08ec04b9786b())
              else L10n.text(NativeMessages.m_8d4ce3c39c9c())
          }
        )
        .setOnlyAlertOnce(true)
        .setVisibility(Notification.VISIBILITY_PRIVATE)
        .setContentIntent(openReminder(record.occurrenceId))
        .addAction(
          Notification.Action.Builder(
              null,
              L10n.text(NativeMessages.postpone_action()),
              NotificationPostponeIntent.single(context, record),
            )
            .build()
        )
        .build(),
    )
  }

  fun renamePosted(record: AlertRecord, title: String, appearance: AppearancePolicy.Resolved) {
    if (manager.activeNotifications.any { it.tag == record.occurrenceId && it.id == 1 })
      regular(record, title, appearance, onlyAlertOnce = true)
  }

  fun regular(
    record: AlertRecord,
    title: String,
    appearance: AppearancePolicy.Resolved,
    onlyAlertOnce: Boolean = false,
  ) {
    if (!allowed()) return
    val postpone = NotificationPostponeIntent.single(context, record)
    val public =
      Notification.Builder(context, NOTIFICATION_CHANNEL)
        .setWhen(record.targetMs)
        .setShowWhen(true)
        .setColor(
          AtmosphereTokens.containedColors(appearance.atmosphere, appearance.brightness)
            .primary
            .toInt()
        )
        .setSmallIcon(R.drawable.ic_remilo_notification)
        .setContentTitle(L10n.text(NativeMessages.m_31757bbfa17e()))
        .setContentText(L10n.text(NativeMessages.m_8e9b539451c6()))
        .setCategory(Notification.CATEGORY_REMINDER)
        .setOnlyAlertOnce(onlyAlertOnce)
        .setVisibility(Notification.VISIBILITY_PUBLIC)
        .setContentIntent(openReminder(record.occurrenceId))
        .addAction(
          Notification.Action.Builder(
              null,
              L10n.text(NativeMessages.m_62aa4b87cc52()),
              AlarmScheduler.capturedAction(context, "done", record),
            )
            .build()
        )
        .addAction(
          Notification.Action.Builder(null, L10n.text(NativeMessages.postpone_action()), postpone)
            .build()
        )
        .build()
    manager.notify(
      record.occurrenceId,
      1,
      Notification.Builder(context, NOTIFICATION_CHANNEL)
        .setWhen(record.targetMs)
        .setShowWhen(true)
        .setColor(
          AtmosphereTokens.containedColors(appearance.atmosphere, appearance.brightness)
            .primary
            .toInt()
        )
        .setSmallIcon(R.drawable.ic_remilo_notification)
        .setContentTitle(title)
        .setContentText(L10n.text(NativeMessages.m_8e9b539451c6()))
        .setCategory(Notification.CATEGORY_REMINDER)
        .setOnlyAlertOnce(onlyAlertOnce)
        .setVisibility(Notification.VISIBILITY_PRIVATE)
        .setPublicVersion(public)
        .setContentIntent(openReminder(record.occurrenceId))
        .addAction(
          Notification.Action.Builder(
              null,
              L10n.text(NativeMessages.m_62aa4b87cc52()),
              AlarmScheduler.capturedAction(context, "done", record),
            )
            .build()
        )
        .addAction(
          Notification.Action.Builder(null, L10n.text(NativeMessages.postpone_action()), postpone)
            .build()
        )
        .build(),
    )
  }

  fun routine(
    record: AlertRecord,
    title: String?,
    appearance: AppearancePolicy.Resolved,
    atMs: Long,
    onlyAlertOnce: Boolean = false,
  ) {
    if (!allowed() || record.expiresAtMs <= atMs) return
    fun variant(public: Boolean): Notification =
      Notification.Builder(context, ROUTINE_CHANNEL)
        .setWhen(record.targetMs)
        .setShowWhen(true)
        .setSmallIcon(R.drawable.ic_remilo_notification)
        .setColor(
          AtmosphereTokens.containedColors(appearance.atmosphere, appearance.brightness)
            .primary
            .toInt()
        )
        .setContentTitle(
          if (public || title == null) L10n.text(NativeMessages.routine_notification_title())
          else title
        )
        .setContentText(L10n.text(NativeMessages.routine_notification_body()))
        .setCategory(Notification.CATEGORY_REMINDER)
        .setOnlyAlertOnce(onlyAlertOnce)
        .setVisibility(
          if (public) Notification.VISIBILITY_PUBLIC else Notification.VISIBILITY_PRIVATE
        )
        .setContentIntent(openReminder(record.occurrenceId))
        .setAutoCancel(true)
        .setTimeoutAfter(record.expiresAtMs - atMs)
        .build()
    val private =
      Notification.Builder.recoverBuilder(context, variant(false))
        .setPublicVersion(variant(true))
        .build()
    manager.notify(record.occurrenceId, 1, private)
  }

  private fun openReminder(id: String): PendingIntent =
    PendingIntent.getActivity(
      context,
      0,
      Intent(
          Intent.ACTION_VIEW,
          Uri.Builder().scheme("remilo").authority("reminder").appendPath(id).build(),
        )
        .setPackage(context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

  fun clearAttention(id: String) = manager.cancel(id, 1)

  private fun allowed() =
    context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) ==
      PackageManager.PERMISSION_GRANTED

  companion object {
    const val RINGING_CHANNEL = "remilo-ringing-v1"
    const val ATTENTION_CHANNEL = "remilo-attention-v1"
    const val NOTIFICATION_CHANNEL = "remilo-notification-v1"
    const val ROUTINE_CHANNEL = "remilo-routines-v1"
    const val FOREGROUND_ID = 100
  }
}
