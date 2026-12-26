import type { TimeConversion } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { useTranslation } from '../localization/react';
import { allDayAlertDate } from '../domain/time';

import { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { DateField } from './components';
import { useFontScaleOverride } from './theme';
import { space } from './tokens';

/** Independent pickers share a row only while both targets have readable room. */
export function DateTimeFields({
  value,
  zoneId,
  timeMode = 'time',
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
  const stacked =
    timeMode === 'hidden' ||
    alertDate === 'otherYear' ||
    textScale >= 1.6 ||
    (availableWidth ?? width - space.gutter * 2) < 320 * textScale;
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
  return (
    <View
      onLayout={(event) => setAvailableWidth(event.nativeEvent.layout.width)}
      style={{ flexDirection: stacked ? 'column' : 'row', gap: space.sm }}
    >
      <View style={{ flex: stacked ? undefined : 1, minWidth: 0 }}>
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
      </View>
      {timeMode !== 'hidden' && (
        <View style={{ flex: stacked ? undefined : showAlertDate ? 1.7 : 1, minWidth: 0 }}>
          <DateField
            {...props}
            label={t(
              showAlertDate ? 'p7_alert_date_time' : alertDate ? 'p7_alert_time' : 'm_33b93476cf59',
            )}
            accessibilityLabel={labelPrefix ? labelPrefix + t('m_4a8f540240f1') : undefined}
            timeOnly={!showAlertDate}
            offerDateChange={alertDate === 'sameDay'}
          />
        </View>
      )}
    </View>
  );
}
