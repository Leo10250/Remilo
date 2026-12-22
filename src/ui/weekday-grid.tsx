import { useState, type ReactNode } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useTranslation } from '../localization/react';
import { shortDays, weekdayLayout } from '../domain/weekday-layout';
import { useFontScaleOverride } from './theme';

// Explicit rows keep fractional Yoga widths from wrapping Sunday on its own.
export function WeekdayGrid({ children }: { children: (day: number, label: string) => ReactNode }) {
  const t = useTranslation();
  const { width, fontScale } = useWindowDimensions();
  const [available, setAvailable] = useState(width - 32);
  const { counts, gap } = weekdayLayout(available, Math.max(fontScale, useFontScaleOverride()));
  return (
    <View onLayout={(event) => setAvailable(event.nativeEvent.layout.width)} style={{ gap }}>
      {counts.map((count, row) => {
        const fraction = count / counts[0];
        return (
          <View key={row} style={{ width: `${fraction * 100}%`, alignSelf: 'center' }}>
            <View
              style={{ flexDirection: 'row', gap, marginHorizontal: (gap * (1 - fraction)) / 2 }}
            >
              {Array.from({ length: count }, (_, column) => {
                const index = row * counts[0] + column;
                return children(index, t(shortDays[index]));
              })}
            </View>
          </View>
        );
      })}
    </View>
  );
}
