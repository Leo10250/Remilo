import { View, useWindowDimensions } from 'react-native';
import { space } from './tokens';
import { useState, type Ref } from 'react';
import { useFontScaleOverride } from './theme';
import type { Occurrence } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { historyAction, isDateOnly, seriesTrashScope } from '../domain/presentation';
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
  const { width, fontScale } = useWindowDimensions();
  const scale = Math.max(fontScale, useFontScaleOverride());
  const [measured, setMeasured] = useState<number>();
  const spaceForText =
    (measured ?? width - 2 * containedLayout.gutter) -
    (checked === undefined ? containedLayout.control : 32) -
    space.md -
    space.xs;
  const stacked = spaceForText < (containedLayout.clockMin + 8 + 124) * scale;
  const { formatDate, formatTime, reminderBrowsingPresentation } = useTimeFormatting();
  const zone = item.zoneId || deviceZone();
  const planned = item.routine || item.mode === 'None' ? item.eventStartMs : item.alarmAtMs;
  const day = item.routine
    ? formatDate(Date.parse(item.routine.date + 'T12:00:00Z'), 'UTC')
    : formatDate(planned, zone);
  const dateOnly = isDateOnly(item);
  const original = dateOnly ? t('m_34233e542b7b') : agendaClock(planned, zone, options);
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
      onLayout={({ nativeEvent }) => setMeasured(nativeEvent.layout.width)}
      style={{
        flexDirection: 'row',
        alignItems: stacked ? 'flex-start' : 'center',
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
              time: dateOnly
                ? day + t('m_55181ae28147')
                : item.routine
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
          alignItems: stacked ? 'flex-start' : 'center',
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
          const clock = !item.routineFamily && !item.seriesFamily && !item.routine && (
            <ContainedClock clock={original} style={{ color: colors.ink }} />
          );
          const title = (
            <ContainedText role="title" style={{ color: colors.ink }}>
              {item.title}
            </ContainedText>
          );
          const details = (
            <>
              <ContainedText role="support" style={{ color: muted }}>
                {parts}
              </ContainedText>
              {!!recorded && (
                <ContainedText role="support" style={{ color: muted }}>
                  {keepClockTogether(recorded)}
                </ContainedText>
              )}
            </>
          );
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
              {stacked ? (
                <View style={{ flex: 1, minWidth: 0, gap: space.xs }}>
                  {title}
                  {clock}
                  {details}
                </View>
              ) : (
                <View
                  style={{
                    flex: 1,
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  {clock && (
                    <View
                      style={{
                        minWidth: containedLayout.clockMin,
                        maxWidth: '100%',
                        alignItems: 'center',
                      }}
                    >
                      {clock}
                    </View>
                  )}
                  <View style={{ flexGrow: 1, flexBasis: 124, minWidth: 0, gap: space.xs }}>
                    {title}
                    {details}
                  </View>
                </View>
              )}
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
