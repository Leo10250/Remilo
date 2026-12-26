import { space, typography } from './tokens';
import { useTranslation } from '../localization/react';
import { t, live } from '../localization';
import { type Ref } from 'react';
import { View } from 'react-native';
import type { ReminderDraft } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { Choice, ConnectedGroup, Copy } from './components';
import { SegmentPicker } from './segment-picker';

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
      <SegmentPicker
        entries={choices}
        value={value}
        onChange={onChange}
        disabled={disabled}
        label={label}
        selectedRef={selectedRef}
      />
    </View>
  );
}
