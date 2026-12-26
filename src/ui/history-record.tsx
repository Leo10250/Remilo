import { View } from 'react-native';
import { space } from './tokens';
import type { Ref } from 'react';
import type { Occurrence } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { historyAction, seriesTrashScope } from '../domain/presentation';
import { agendaClock, keepClockTogether } from '../domain/time-display';
import { deviceZone } from '../domain/time';
import { useTranslation } from '../localization/react';
import {
  ContainedButton,
  ContainedClock,
  ContainedIcon,
  ContainedText,
  contained,
  containedLayout,
  useContainedColors,
} from './contained-style';
import { useTimeDisplay, useTimeFormatting } from './time-display';

export function HistoryRecord({
  item,
  spokenTitle,
  checked,
  disabled,
  bodyRef,
  moreButtonRef,
  onPress,
  onSelect,
  onMore,
}: {
  item: Occurrence;
  spokenTitle: string;
  checked?: boolean;
  disabled: boolean;
  bodyRef: Ref<View>;
  moreButtonRef: Ref<View>;
  onPress: () => void;
  onSelect: () => void;
  onMore: () => void;
}) {
  const t = useTranslation();
  const colors = useContainedColors();
  const options = useTimeDisplay();
  const { formatDate, formatTime, reminderBrowsingPresentation } = useTimeFormatting();
  const zone = item.zoneId || deviceZone();
  const planned = item.routine || item.mode === 'None' ? item.eventStartMs : item.alarmAtMs;
  const day = item.routine
    ? formatDate(Date.parse(item.routine.date + 'T12:00:00Z'), 'UTC')
    : formatDate(planned, zone);
  const original =
    item.allDay && item.mode === 'None' ? t('m_34233e542b7b') : agendaClock(planned, zone, options);
  const action = historyAction(item);
  const status = item.seriesFamily
    ? seriesTrashScope(item.seriesFamily)
    : item.routineFamily
      ? t('routine_trash_days', { count: item.routineFamily.recordedDays })
      : item.deleted || !action
        ? reminderBrowsingPresentation(item).status?.label
        : undefined;
  const recorded =
    action &&
    t(
      action.kind === 'Delete'
        ? 'p8_deleted_at'
        : action.kind === 'Done'
          ? 'p8_completed_at'
          : 'p8_skipped_at',
      { time: formatTime(action.atMs) },
    );
  const progress =
    item.routine &&
    t('routine_progress', { done: item.routine.completedCount, total: item.routine.totalCount });
  const parts = [
    item.seriesFamily ? null : item.routineFamily ? t('routine_in_trash') : day,
    item.listName,
    status,
    progress,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: checked ? colors.selectedSurface : colors.surface,
        borderRadius: containedLayout.cardRadius,
      }}
    >
      <ContainedButton
        ref={bodyRef}
        tonal={checked}
        accessibilityRole={checked === undefined ? 'button' : 'checkbox'}
        accessibilityState={{ disabled, checked }}
        aria-checked={checked}
        accessibilityLabel={[
          spokenTitle,
          !item.routineFamily &&
            !item.seriesFamily &&
            t('p8_original_schedule', {
              time:
                item.routine || (item.allDay && item.mode === 'None')
                  ? day
                  : formatTime(planned, zone),
            }),
          item.listName,
          item.routineFamily && t('routine_in_trash'),
          status,
          recorded,
          progress,
        ]
          .filter(Boolean)
          .join(options.resolvedLanguage === 'zh-Hans' ? '，' : '. ')}
        disabled={disabled}
        onPress={onPress}
        // Keep the handler attached when the gesture changes this card into a checkbox.
        // Pressability consults the current handler to suppress the release press.
        onLongPress={onSelect}
        accessibilityActions={
          checked === undefined && !disabled
            ? [{ name: 'longpress', label: t('ui_history_select_record') }]
            : undefined
        }
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'longpress' && checked === undefined && !disabled)
            onSelect();
        }}
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: containedLayout.cardHeight,
          borderRadius: containedLayout.cardRadius,
          justifyContent: 'flex-start',
          flexDirection: 'row',
          ...(disabled && { backgroundColor: 'transparent' }),
          paddingVertical: containedLayout.cardInset,
          paddingLeft: space.md,
          paddingRight: space.xs,
          gap: 8,
        }}
      >
        {({ pressed }) => {
          const muted =
            pressed && checked && !disabled ? colors.tonalPressedInk.muted : colors.muted;
          return (
            <>
              {checked !== undefined && (
                <View
                  aria-hidden
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 6,
                    borderWidth: 1,
                    borderColor: colors.focus,
                    backgroundColor: checked ? colors.accent : 'transparent',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {checked && <ContainedIcon name="check" size={18} color={colors.accentInk} />}
                </View>
              )}
              <View
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                {!item.routineFamily && !item.seriesFamily && !item.routine && (
                  <View
                    style={{
                      minWidth: containedLayout.clockMin,
                      maxWidth: '100%',
                      alignItems: 'center',
                    }}
                  >
                    <ContainedClock clock={original} style={{ color: colors.ink }} />
                    <ContainedText role="scheduleLabel" style={{ color: muted }}>
                      {t('p8_original')}
                    </ContainedText>
                  </View>
                )}
                <View style={{ flexGrow: 1, flexBasis: 124, minWidth: 0, gap: space.xs }}>
                  <ContainedText role="title" style={{ color: colors.ink }}>
                    {item.title}
                  </ContainedText>
                  <ContainedText role="support" style={{ color: muted }}>
                    {parts}
                  </ContainedText>
                  {!!recorded && (
                    <ContainedText role="support" style={{ color: muted }}>
                      {keepClockTogether(recorded)}
                    </ContainedText>
                  )}
                </View>
              </View>
            </>
          );
        }}
      </ContainedButton>
      {checked === undefined && (
        <ContainedButton
          ref={moreButtonRef}
          accessibilityLabel={t('ui_more_actions', { name: spokenTitle })}
          disabled={disabled}
          onPress={onMore}
        >
          <ContainedIcon name="more_vert" size={contained.icon.header} color={colors.ink} />
        </ContainedButton>
      )}
    </View>
  );
}
