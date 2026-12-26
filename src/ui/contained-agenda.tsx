import { useMemo, useState, type Ref } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { Occurrence } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import {
  calendarDate,
  completionHint,
  modeLabel,
  stateLabel,
  reminderBrowsingPresentation,
  repeatSummary,
  scheduleDateTime,
  usesApproximateNotification,
} from '../domain/presentation';
import {
  agendaClock,
  agendaClockSamples,
  agendaClockText,
  agendaUses12HourClock,
  scheduleClockSamples,
  scheduleWidthSample,
  type TimeDisplayOptions,
} from '../domain/time-display';
import { agendaScheduleFit, type ScheduleMeasurement } from '../domain/agenda-fit';
import { civilAt, deviceZone } from '../domain/time';
import { useTranslation } from '../localization/react';
import { t } from '../localization';
import {
  contained,
  containedLayout as layout,
  ContainedButton,
  ContainedClock,
  ContainedIcon,
  ContainedText,
  TextWidthProbe,
  useContainedColors,
  useTextWidths,
  type TextWidthSample,
} from './contained-style';
import { useFontScaleOverride } from './theme';
import { useTimeDisplay } from './time-display';
import { RoutineProgress } from './routine-progress';
import { space } from './tokens';

export function ContainedHeading({
  title,
  count,
  expanded,
  overdue,
  onPress,
}: {
  title: string;
  count: number;
  expanded: boolean;
  overdue: boolean;
  onPress?: () => void;
}) {
  const colors = useContainedColors();
  const [focused, setFocused] = useState(false);
  const translate = useTranslation();
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : 'header'}
      accessibilityLabel={translate('agenda_group_count', { title, count })}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      accessibilityState={onPress ? { expanded } : undefined}
      accessible
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: pressed ? colors.track : colors.background,
        minHeight: layout.control + space.xs,
        borderWidth: 2,
        borderColor: focused ? colors.focus : 'transparent',
        paddingHorizontal: 0,
        paddingVertical: 4,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
      })}
    >
      <View
        style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}
      >
        <ContainedText
          role="heading"
          style={{ color: overdue ? colors.warning : colors.ink, flexShrink: 1 }}
        >
          {title}
        </ContainedText>
        <ContainedText
          role="scheduleLabel"
          style={{
            color: overdue ? colors.warning : colors.muted,
            backgroundColor: colors.count,
            borderRadius: 12,
            paddingHorizontal: 6,
            paddingVertical: 2,
          }}
        >
          {count}
        </ContainedText>
      </View>
      {onPress && (
        <ContainedIcon
          name={expanded ? 'expand_less' : 'expand_more'}
          color={colors.muted}
          size={18}
        />
      )}
    </Pressable>
  );
}

export function canUseContainedRow(item: Occurrence) {
  return !item.completed && !item.skipped && !item.deleted && !item.routineFamily;
}

function scheduleInstant(item: Occurrence) {
  return item.mode === 'None'
    ? item.eventStartMs
    : (item.agendaAtMs ?? item.nextAlertMs ?? item.alarmAtMs);
}

function containedSchedule(
  item: Occurrence,
  now: number,
  group: string,
  options: TimeDisplayOptions,
  zone: string,
) {
  const instant = scheduleInstant(item);
  const scheduleZone = item.mode === 'None' && item.allDay ? item.zoneId || zone : zone;
  return {
    clock:
      item.mode === 'None' && item.allDay
        ? t('m_34233e542b7b', undefined, options.resolvedLanguage)
        : agendaClock(instant, scheduleZone, options),
    date:
      civilAt(instant, scheduleZone).slice(0, 10) === group && group !== 'overdue'
        ? ''
        : calendarDate(instant, scheduleZone, now, options).replaceAll(' ', '\u00a0'),
  };
}

type ScheduleEnvironment = ReturnType<typeof useContainedSchedule>;
export type ContainedScheduleFit = ScheduleEnvironment['fit'];

export function useContainedSchedule(
  groups: readonly { key: string; data: readonly Occurrence[] }[] | undefined,
  now: number,
  available: number,
) {
  const options = useTimeDisplay();
  const translate = useTranslation();
  const { fontScale } = useWindowDimensions();
  const scale = useFontScaleOverride();
  const zone = options.deviceZoneId ?? deviceZone();
  const { localeTag, uses24HourClock, resolvedLanguage } = options;
  const enabled = !!groups;
  const dates = useMemo(() => {
    if (!groups?.length) return 'none';
    // Only non-calendar sections need a date. Check instants against a
    // conservative year window without formatting every overdue occurrence.
    const year = Number(civilAt(now, zone).slice(0, 4));
    const start = Date.UTC(year, 0, 2);
    const end = Date.UTC(year, 11, 31);
    let any = false;
    for (const group of groups) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(group.key)) continue;
      for (const item of group.data) {
        if (!canUseContainedRow(item)) continue;
        any = true;
        const instant = scheduleInstant(item);
        if (instant < start || instant >= end) return 'year';
      }
    }
    return any ? 'month' : 'none';
  }, [groups, now, zone]);
  const samples = useMemo(() => {
    const words: (TextWidthSample & { measurement?: ScheduleMeasurement })[] = [];
    if (!enabled) return words;
    const format = { localeTag, uses24HourClock, resolvedLanguage };
    words.push({ role: 'title', text: 'MMMMMMMM' });
    const clocks = agendaClockSamples(format);
    if (clocks.some((clock) => typeof clock !== 'string')) {
      // Some Intl implementations return different space characters from format()
      // and formatToParts(). Measure the actual original strings for the fallback.
      for (const text of scheduleClockSamples(format))
        words.push({ role: 'clock', text, measurement: 'original' });
      for (const clock of clocks)
        words.push({ role: 'clock', text: agendaClockText(clock), clock, measurement: 'refined' });
    } else {
      for (const clock of clocks)
        words.push({ role: 'clock', text: agendaClockText(clock), measurement: 'clock' });
    }
    if (agendaUses12HourClock(format))
      for (const text of scheduleClockSamples({ ...format, uses24HourClock: true }))
        words.push({ role: 'clock', text, measurement: 'reference' });
    words.push(
      { role: 'next', text: translate('ui_agenda_next') },
      { role: 'clock', text: translate('m_34233e542b7b') },
    );
    if (dates !== 'none') {
      // Ambiguous sections can span years. Bound work independently of page count.
      const date = new Intl.DateTimeFormat(localeTag ?? resolvedLanguage, {
        timeZone: 'UTC',
        year: dates === 'year' ? 'numeric' : undefined,
        month: 'short',
        day: 'numeric',
      });
      const monthSamples = new Set<string>();
      for (let month = 0; month < 12; month++)
        monthSamples.add(scheduleWidthSample(date.format(Date.UTC(2000, month, 20))));
      for (const text of monthSamples) words.push({ role: 'scheduleLabel', text });
      for (const text of [translate('m_2b065c7c9ce4'), translate('m_456a73bbcefb')])
        words.push({ role: 'scheduleLabel', text });
    }
    return words;
  }, [dates, enabled, localeTag, uses24HourClock, resolvedLanguage, translate]);
  const key = JSON.stringify([fontScale, scale, localeTag, samples]);
  const { widths, report } = useTextWidths(key, samples.length);
  const { column, aligned, clockInset, titleGap } = agendaScheduleFit(available, samples, widths);
  const fit = useMemo(
    () => ({ column, aligned, clockInset, titleGap, zone }),
    [column, aligned, clockInset, titleGap, zone],
  );
  return { samples, key, measure: report, fit, measured: !!widths };
}

export function ScheduleProbe({ environment }: { environment: ScheduleEnvironment }) {
  return (
    <TextWidthProbe
      key={environment.key}
      samples={environment.samples}
      onMeasure={environment.measure}
    />
  );
}

export function ContainedReminder({
  spokenTitle,
  item,
  now,
  group,
  fit,
  next,
  disabled,
  onOpen,
  onDone,
  doneButtonRef,
  onMore,
  moreButtonRef,
  bodyRef,
}: {
  spokenTitle: string;
  item: Occurrence;
  now: number;
  group: string;
  fit: ContainedScheduleFit;
  next: boolean;
  disabled: boolean;
  onOpen: () => void;
  onDone?: () => void;
  doneButtonRef?: Ref<View>;
  onMore: (overflow?: boolean) => void;
  moreButtonRef: Ref<View>;
  bodyRef: Ref<View>;
}) {
  const colors = useContainedColors();
  const opts = useTimeDisplay();
  const translate = useTranslation();
  const browsing = reminderBrowsingPresentation(item, now, { groupKey: group }, opts);
  const { clock, date } = containedSchedule(item, now, group, opts, fit.zone);
  const caption = next ? translate('ui_agenda_next') : date;
  const emphasis = next ? colors.next : browsing.overdue ? colors.warning : colors.ink;
  const repeat = repeatSummary(item) || (item.segmentId ? translate('m_c794c2de4bf4') : '');
  const due =
    item.details?.deadlineMs != null && scheduleInstant(item) > item.details.deadlineMs
      ? translate('deadline_risk', {
          time: scheduleDateTime(item.details.deadlineMs, item.zoneId || fit.zone, now, opts),
        })
      : '';
  const zoneLabel =
    item.zoneId && (item.zoneId !== fit.zone || item.repeatRule?.zoneMode === 'pinned')
      ? new Intl.DateTimeFormat(opts.localeTag, { timeZone: item.zoneId, timeZoneName: 'long' })
          .formatToParts(scheduleInstant(item))
          .find((part) => part.type === 'timeZoneName')?.value
      : undefined;
  const meta = [
    next && date,
    item.listName,
    repeat,
    item.exception && translate('m_57a9b5958b87'),
    modeLabel(item.mode, opts.resolvedLanguage),
    item.mode !== 'None' &&
      item.deliveryState !== 'Paused' &&
      (!browsing.status ||
        (browsing.overdue && ['Blocked', 'Notified', 'Pending'].includes(item.deliveryState))) &&
      stateLabel(item),
    usesApproximateNotification(item) && translate('notification_timing_warning'),
    zoneLabel && translate('ui_agenda_zone', { zone: zoneLabel }),
  ]
    .filter(Boolean)
    .join(' · ');
  const separator = opts.resolvedLanguage === 'zh-Hans' ? '，' : '. ';
  const completion = [spokenTitle, browsing.spokenTiming, item.listName]
    .filter(Boolean)
    .join(separator);
  const summary = [
    spokenTitle,
    next && translate('m_ac9a908af109'),
    browsing.spokenLabel,
    item.listName,
    repeat,
    due,
    zoneLabel && translate('ui_agenda_zone', { zone: zoneLabel }),
    item.exception && translate('m_57a9b5958b87'),
    item.routine &&
      translate('routine_progress', {
        done: item.routine.completedCount,
        total: item.routine.totalCount,
      }),
  ]
    .filter(Boolean)
    .join(separator);
  const [focused, setFocused] = useState(false);
  const [bodyPressed, setBodyPressed] = useState(false);
  return (
    <View
      style={{
        backgroundColor: bodyPressed ? colors.tonalPressed : colors.surface,
        minHeight: layout.cardHeight,
        borderRadius: layout.cardRadius,
        flexDirection: 'row',
        alignItems: 'center',
        paddingEnd: 6,
      }}
    >
      <Pressable
        ref={bodyRef}
        accessibilityRole="button"
        accessibilityLabel={translate('m_3b4c6a754231') + summary}
        accessibilityState={{ disabled }}
        accessibilityActions={[{ name: 'longpress', label: translate('m_3ddd2c824c07') }]}
        onAccessibilityAction={({ nativeEvent }) => {
          if (!disabled && nativeEvent.actionName === 'longpress') onMore();
        }}
        disabled={disabled}
        onPress={onOpen}
        onPressIn={() => setBodyPressed(true)}
        onPressOut={() => setBodyPressed(false)}
        onLongPress={() => onMore()}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{
          minHeight: layout.cardHeight,
          flex: 1,
          alignSelf: 'stretch',
          flexDirection: fit.aligned ? 'row' : 'column',
          justifyContent: 'center',
          alignItems: fit.aligned ? 'stretch' : 'flex-start',
          paddingStart: fit.aligned ? fit.clockInset : layout.cardInset,
          paddingEnd: 2,
          paddingVertical: layout.cardInset,
          borderWidth: 2,
          borderColor: 'transparent',
          gap: fit.aligned ? 0 : 4,
        }}
      >
        <View
          style={
            fit.aligned
              ? { width: fit.column, justifyContent: 'center', alignItems: 'center', flexShrink: 0 }
              : {
                  maxWidth: '100%',
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  columnGap: 8,
                }
          }
        >
          <ContainedClock
            clock={clock}
            style={{ color: emphasis, textAlign: fit.aligned ? 'center' : 'auto' }}
          />
          {!!caption && (
            <ContainedText
              role={next ? 'next' : 'scheduleLabel'}
              style={{
                color: next ? colors.next : colors.muted,
                textAlign: fit.aligned ? 'center' : 'auto',
              }}
            >
              {caption}
            </ContainedText>
          )}
        </View>
        {fit.aligned && (
          <View
            aria-hidden
            importantForAccessibility="no-hide-descendants"
            style={{
              width: layout.railWidth,
              marginVertical: layout.railInset - layout.cardInset,
              backgroundColor: next ? emphasis : bodyPressed ? colors.surface : colors.rail,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View
              style={{
                width: layout.nextHalo,
                height: layout.nextHalo,
                borderRadius: 99,
                backgroundColor: next
                  ? colors.selectedSurface
                  : bodyPressed
                    ? colors.tonalPressed
                    : colors.surface,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <View
                style={{
                  width: layout.dot,
                  height: layout.dot,
                  borderRadius: 99,
                  backgroundColor: next || browsing.overdue ? emphasis : colors.dot,
                }}
              />
            </View>
          </View>
        )}
        <View
          style={{
            ...(fit.aligned ? { flex: 1, marginStart: fit.titleGap } : { maxWidth: '100%' }),
            justifyContent: 'center',
            gap: space.xs,
          }}
        >
          <ContainedText role="title" style={{ color: colors.ink }}>
            {item.title}
          </ContainedText>
          <ContainedText role="support" style={{ color: colors.muted }}>
            {meta}
          </ContainedText>
          {!!due && (
            <ContainedText role="support" style={{ color: colors.muted }}>
              {due}
            </ContainedText>
          )}
          {!!browsing.status && (!browsing.overdue || group !== 'overdue') && (
            <ContainedText
              role="support"
              style={{
                color:
                  browsing.status.tone === 'danger'
                    ? colors.danger
                    : browsing.status.tone === 'warning'
                      ? colors.warning
                      : colors.muted,
              }}
            >
              {browsing.status.label}
            </ContainedText>
          )}
          {!!browsing.warning && (
            <ContainedText role="support" style={{ color: colors.danger }}>
              {browsing.warning}
            </ContainedText>
          )}
          {!!item.routine && (
            <RoutineProgress
              compact
              layout="inline"
              accessible={false}
              done={item.routine.completedCount}
              total={item.routine.totalCount}
            />
          )}
        </View>
      </Pressable>
      {onDone ? (
        <ContainedButton
          ref={doneButtonRef}
          style={bodyPressed ? { backgroundColor: 'transparent' } : undefined}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: false, disabled }}
          accessibilityLabel={translate('agenda_complete_occurrence', { summary: completion })}
          accessibilityHint={completionHint(item)}
          disabled={disabled}
          onPress={onDone}
        >
          <View
            aria-hidden
            style={{
              width: contained.icon.completion,
              height: contained.icon.completion,
              borderRadius: 99,
              borderWidth: 2,
              borderColor: disabled ? colors.disabledInk : colors.checkOutline,
            }}
          />
        </ContainedButton>
      ) : (
        <ContainedButton
          style={bodyPressed ? { backgroundColor: 'transparent' } : undefined}
          accessibilityLabel={translate('ui_more_actions', { name: spokenTitle })}
          disabled={disabled}
          ref={moreButtonRef}
          onPress={() => onMore(true)}
        >
          <ContainedIcon name="more_vert" size={contained.icon.header} color={colors.ink} />
        </ContainedButton>
      )}
      {focused && (
        <View
          pointerEvents="none"
          aria-hidden
          style={[
            StyleSheet.absoluteFill,
            { borderRadius: layout.cardRadius, borderWidth: 2, borderColor: colors.focus },
          ]}
        />
      )}
    </View>
  );
}
