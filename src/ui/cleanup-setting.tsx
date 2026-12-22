import { useRef, useState } from 'react';
import { View } from 'react-native';
import type { AppSettings } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { useTranslation } from '../localization/react';
import {
  BottomActionBar,
  Button,
  Choice,
  ConnectedGroup,
  Copy,
  SettingRow,
  Sheet,
} from './components';

const historyOptions = [0, 30, 90, 180, 365] as const;
const options = {
  trashDays: [0, 7, 30, 90],
  completedDays: historyOptions,
  routineHistoryDays: historyOptions,
} as const;

type Field = keyof typeof options;

export function CleanupSetting({
  field,
  settings,
  disabled,
  save,
}: {
  field: Field;
  settings: AppSettings;
  disabled: boolean;
  save: (patch: Partial<AppSettings>) => void;
}) {
  'use no memo';
  const t = useTranslation();
  const trigger = useRef<View>(null);
  const [draft, setDraft] = useState<number | null>(null);
  const [label, icon, help] = (
    {
      trashDays: [t('m_c560122ac470'), 'delete_forever', t('cleanup_trash_help')],
      completedDays: [t('cleanup_completed'), 'check_circle', t('cleanup_completed_help')],
      routineHistoryDays: [t('routine_history'), 'history', t('cleanup_routine_help')],
    } as const
  )[field];
  const duration = (count: number) =>
    count === 0 ? t('m_6300ef800bb8') : t('cleanup_after', { count });
  return (
    <>
      <SettingRow
        buttonRef={trigger}
        intent="picker"
        icon={icon}
        label={label}
        value={
          settings[field] === 0
            ? duration(0)
            : field === 'trashDays'
              ? t('cleanup_delete_after', { count: settings[field] })
              : t('cleanup_move_after', { count: settings[field] })
        }
        disabled={disabled}
        onPress={() => setDraft(settings[field])}
      />
      <Sheet
        purpose="picker"
        title={label}
        visible={draft !== null}
        onClose={() => setDraft(null)}
        returnFocusRef={trigger}
        footer={
          <BottomActionBar>
            <View style={{ flex: 1 }}>
              <Button
                label={t('m_1509f561f241')}
                disabled={disabled || draft === null || draft === settings[field]}
                onPress={() => {
                  if (draft === null) return;
                  save({ [field]: draft });
                  setDraft(null);
                }}
              />
            </View>
          </BottomActionBar>
        }
      >
        <Copy muted size={14}>
          {help}
        </Copy>
        <ConnectedGroup radioGroup>
          {options[field].map((days) => (
            <Choice
              key={days}
              label={duration(days)}
              selected={draft === days}
              disabled={disabled}
              onPress={() => setDraft(days)}
            />
          ))}
        </ConnectedGroup>
      </Sheet>
    </>
  );
}
