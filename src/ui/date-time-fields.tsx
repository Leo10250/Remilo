import type { TimeConversion } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { useTranslation } from '../localization/react';
import { allDayAlertDate } from '../domain/time';

import { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { DateField, Toggle } from './components';
import { useFontScaleOverride } from './theme';
import { space } from './tokens';

/** Independent pickers share a row only while both targets have readable room. */
export function DateTimeFields({
  value,
  zoneId,
  timeMode = 'time',
  allDay,
  onChange,
  onError,
  disabled,
  labelPrefix,
  dateLabel,
  dateValue,
  dateZoneId,
  onDateChange,
  onResolvingChange,
  onAdjustment,
}: {
  value: number;
  zoneId: string;
  timeMode?: 'time' | 'allDayAlert' | 'hidden';
  allDay?: { value: boolean; onChange: (value: boolean) => void };
  onChange: (value: number) => void | Promise<void>;
  onError: (message: string) => void;
  disabled: boolean;
  labelPrefix?: string;
  dateLabel?: string;
  dateValue?: number;
  dateZoneId?: string;
  onDateChange?: (value: number) => void | Promise<void>;
  onResolvingChange?: (resolving: boolean) => void;
  onAdjustment?: (adjustment: TimeConversion['adjustment']) => void;
}) {
  'use no memo';
  const t = useTranslation();
  const scale = useFontScaleOverride(),
    { width, fontScale } = useWindowDimensions();
  const [availableWidth, setAvailableWidth] = useState<number | null>(null);
  const alertDate =
    timeMode === 'allDayAlert' ? allDayAlertDate(dateValue ?? value, value, zoneId) : undefined;
  const showAlertDate = alertDate === 'otherDay' || alertDate === 'otherYear';
  const textScale = Math.max(scale, fontScale);
  const room = (availableWidth ?? width - space.gutter * 2) / textScale;
  const showTime = timeMode !== 'hidden';
  // Keep the switch beside Time (or Date when silent). At large type give it
  // a full row so none of the three targets has to squeeze its label.
  const compactSwitch = !!allDay && room >= (showAlertDate ? 300 : 218) && textScale < 1.6;
  const stacked =
    showTime &&
    (alertDate === 'otherYear' ||
      textScale >= 1.6 ||
      room < (compactSwitch ? (showAlertDate ? 420 : 352) : 320));
  const props = {
    value,
    zoneId,
    onChange,
    onError,
    disabled,
    composer: true,
    includeYear: alertDate === 'otherYear',
    onResolvingChange,
    onAdjustment,
  };
  const toggle = allDay && (
    <Toggle
      label={t('m_34233e542b7b')}
      layout={compactSwitch ? 'field' : 'inline'}
      disabled={disabled}
      {...allDay}
    />
  );
  const date = (
    <DateField
      {...props}
      zoneId={dateZoneId ?? zoneId}
      value={dateValue ?? value}
      onChange={onDateChange ?? onChange}
      label={dateLabel ?? t('m_99c40ab40592')}
      accessibilityLabel={
        dateLabel ?? (labelPrefix ? labelPrefix + t('m_6bcf3616a17d') : undefined)
      }
      dateOnly
    />
  );
  return (
    <View
      onLayout={(event) => setAvailableWidth(event.nativeEvent.layout.width)}
      style={{ gap: space.sm }}
    >
      {stacked && date}
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>
        {!stacked && <View style={{ flex: 1, minWidth: 0 }}>{date}</View>}
        {showTime && (
          <View style={{ flex: showAlertDate && !stacked ? 1.7 : 1, minWidth: 0 }}>
            <DateField
              {...props}
              label={t(
                showAlertDate
                  ? 'p7_alert_date_time'
                  : alertDate
                    ? 'p7_alert_time'
                    : 'm_33b93476cf59',
              )}
              accessibilityLabel={labelPrefix ? labelPrefix + t('m_4a8f540240f1') : undefined}
              timeOnly={!showAlertDate}
              offerDateChange={alertDate === 'sameDay'}
            />
          </View>
        )}
        {compactSwitch && toggle}
      </View>
      {!compactSwitch && toggle}
    </View>
  );
}
