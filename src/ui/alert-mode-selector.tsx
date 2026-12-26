import { textMetrics, lineHeightFor, shape, space, typography } from './tokens';
import { useTranslation } from '../localization/react';
import { t, live } from '../localization';
import { useState, type Ref } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import type { ReminderDraft } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { Choice, ConnectedGroup, Copy } from './components';
import { useContainedColors } from './contained-style';
import { useFontScaleOverride } from './theme';

type AlertMode = NonNullable<ReminderDraft['mode']>;
const choices: { value: AlertMode; label: string; description: string }[] = live(() => [
  { value: 'Alarm', label: t('m_f3b679573579'), description: t('m_f2ea6c52e05d') },
  {
    value: 'Notification',
    label: t('m_7d31b8331399'),
    description: t('m_8028ab0fb62f'),
  },
  {
    value: 'None',
    label: t('m_d1af410eb4d0'),
    description: t('m_960748eb41fa'),
  },
]);

export function ComposerAlertModes({
  value,
  onChange,
  disabled,
  selectedRef,
  showDescription = false,
}: {
  value: AlertMode;
  onChange: (value: AlertMode) => void;
  disabled: boolean;
  selectedRef?: Ref<View>;
  showDescription?: boolean;
}) {
  const t = useTranslation();
  const colors = useContainedColors();
  const scale = useFontScaleOverride();
  const { width, fontScale } = useWindowDimensions();
  const [focused, setFocused] = useState<AlertMode | null>(null);
  const stacked = width - space.gutter * 2 < 300 * Math.max(scale, fontScale);
  const label = t('m_ab30d609b7e2');
  if (showDescription)
    return (
      <View style={{ gap: space.sm }}>
        <ConnectedGroup radioGroup accessibilityLabel={label}>
          {choices.map((choice) => (
            <Choice
              key={choice.value}
              label={choice.label}
              icon={
                choice.value === 'Alarm'
                  ? 'alarm'
                  : choice.value === 'Notification'
                    ? 'notifications'
                    : 'alarm_off'
              }
              disabled={disabled}
              selected={choice.value === value}
              onPress={() => onChange(choice.value)}
            />
          ))}
        </ConnectedGroup>
        <Copy muted size={typography.supporting}>
          {choices.find((choice) => choice.value === value)?.description}
        </Copy>
      </View>
    );
  return (
    <View style={{ gap: space.xs }}>
      <Copy muted size={typography.supporting}>
        {label}
      </Copy>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={{
          flexDirection: stacked ? 'column' : 'row',
          padding: space.xs,
          gap: space.xs,
          backgroundColor: colors.track,
          borderRadius: stacked ? shape.field : shape.roundAction,
        }}
      >
        {choices.map((choice) => {
          const checked = choice.value === value;
          return (
            <Pressable
              key={choice.value}
              ref={checked ? selectedRef : undefined}
              accessibilityRole="radio"
              aria-checked={checked}
              accessibilityState={{ checked, disabled }}
              accessibilityHint={choice.description}
              disabled={disabled}
              onFocus={() => setFocused(choice.value)}
              onBlur={() => setFocused(null)}
              onPress={() => onChange(choice.value)}
              style={({ pressed }) => ({
                flex: stacked ? undefined : 1,
                minWidth: 0,
                minHeight: 48,
                padding: space.xs,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: stacked ? shape.field - 4 : shape.roundAction,
                borderWidth: 2,
                borderColor:
                  focused === choice.value || (pressed && checked && !disabled)
                    ? checked
                      ? colors.accentInk
                      : colors.focus
                    : 'transparent',
                backgroundColor: disabled
                  ? colors.disabledSurface
                  : checked
                    ? pressed
                      ? colors.primaryPressed
                      : colors.accent
                    : pressed
                      ? colors.trackPressed
                      : 'transparent',
              })}
            >
              {({ pressed }) => (
                <Text
                  style={{
                    color: disabled
                      ? colors.disabledInk
                      : checked
                        ? colors.accentInk
                        : pressed
                          ? colors.tonalPressedInk.muted
                          : colors.muted,
                    textDecorationLine: checked ? 'underline' : 'none',
                    textAlign: 'center',
                    fontSize: typography.supporting * scale,
                    lineHeight: lineHeightFor(typography.supporting) * scale,
                    ...textMetrics(typography.supporting, scale, '600'),
                  }}
                >
                  {choice.label}
                </Text>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
