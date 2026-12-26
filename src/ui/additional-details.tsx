import { keepClockTogether } from '../domain/time-display';
import { type RefObject } from 'react';
import { StyleSheet, View } from 'react-native';
import type {
  ReminderDraft,
  AdditionalDetails,
} from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { savedDetails } from '../domain/editor-draft';
import { useTranslation } from '../localization/react';
import {
  ActionFeedback,
  BottomActionBar,
  Button,
  ConnectedGroup,
  Copy,
  DateField,
  Field,
  IconButton,
  Sheet,
} from './components';
import { DetailLine } from './schedule';
import { useTheme } from './theme';
import { useTimeFormatting } from './time-display';
import { shape, space } from './tokens';

export function hasInformation(record: ReminderDraft) {
  return !!record.notes || Object.keys(savedDetails(record)).length > 0;
}

type Props = {
  record: ReminderDraft;
  target: number;
  visible: boolean;
  onClose: () => void;
  returnFocusRef: RefObject<View | null>;
  edit?: () => void;
  update?: (value: Partial<ReminderDraft>) => void;
  disabled?: boolean;
  onResolvingChange?: (active: boolean) => void;
};
export function AdditionalDetailsSheet({
  record,
  target,
  visible,
  onClose,
  returnFocusRef,
  edit,
  update,
  disabled,
  onResolvingChange,
}: Props) {
  const t = useTranslation();
  const colors = useTheme();
  const { scheduleDateTime, formatDate } = useTimeFormatting();
  const details = savedDetails(record);
  const { startMs, endMs, legacy } = details;
  const invalid = startMs != null && endMs != null && endMs <= startMs;
  const zone = record.zoneId;
  const field = (key: 'startMs' | 'endMs' | 'deadlineMs', label: string) => {
    const value = details[key];
    if (!update)
      return value != null ? (
        <DetailLine label={label} value={keepClockTogether(scheduleDateTime(value, zone))} />
      ) : null;
    const change = (next?: number) => {
      const replacement: AdditionalDetails = { ...details };
      if (next == null) delete replacement[key];
      else replacement[key] = next;
      update({ details: replacement });
    };
    return (
      <View key={key} style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <DateField
            label={label}
            value={value ?? (key === 'endMs' ? (startMs ?? target) + 1800000 : target)}
            zoneId={zone}
            emptyLabel={value == null ? t('additional_add') : undefined}
            accessibilityLabel={value == null ? t('details_add', { field: label }) : label}
            onChange={change}
            onResolvingChange={onResolvingChange}
            disabled={disabled}
          />
        </View>
        {value != null && (
          <>
            <View
              aria-hidden
              pointerEvents="none"
              style={{
                width: StyleSheet.hairlineWidth,
                height: 24,
                backgroundColor: colors.border,
              }}
            />
            <IconButton
              label={t('details_remove', { field: label })}
              icon="remove_circle_outline"
              disabled={disabled}
              onPress={() => change()}
            />
          </>
        )}
      </View>
    );
  };
  const start = field('startMs', t('fact_start'));
  const end = field('endMs', t('fact_end'));
  const deadline = field('deadlineMs', t('fact_deadline'));
  const duration = invalid ? (
    <ActionFeedback tone="danger" message={t('details_invalid')} />
  ) : (
    startMs != null &&
    endMs != null && (
      <DetailLine
        label={t('fact_duration')}
        value={
          (endMs - startMs) % 3600000 === 0
            ? t('details_hours', { count: (endMs - startMs) / 3600000 })
            : endMs - startMs < 60000
              ? t('details_under_minute')
              : t('details_minutes', {
                  minutes: String(Math.round((endMs - startMs) / 6000) / 10),
                })
        }
      />
    )
  );
  const group = {
    backgroundColor: colors.surface,
    borderRadius: shape.group,
    padding: space.md,
    gap: space.xs,
  };
  return (
    <Sheet
      purpose="form"
      title={t('additional_details')}
      visible={visible}
      returnFocusRef={returnFocusRef}
      onClose={onClose}
      actions={
        edit && (
          <IconButton icon="edit" label={t('details_edit')} disabled={disabled} onPress={edit} />
        )
      }
      footer={
        update && (
          <BottomActionBar>
            <View style={{ flex: 1 }}>
              <Button label={t('details_done')} disabled={disabled || invalid} onPress={onClose} />
            </View>
          </BottomActionBar>
        )
      }
    >
      {!!record.title && <Copy heading>{record.title}</Copy>}
      <Copy muted>
        {t(record.mode === 'None' ? 'details_task' : 'details_header_time', {
          time:
            record.mode === 'None' && record.allDay
              ? formatDate(target, zone)
              : keepClockTogether(scheduleDateTime(target, zone)),
        })}
      </Copy>
      {update ? (
        <>
          <ConnectedGroup>
            {start}
            {end}
            {deadline}
          </ConnectedGroup>
          {duration}
          <Field
            label={t('m_8a7525b1492f')}
            multiline
            value={record.notes}
            editable={!disabled}
            onChangeText={(notes) => update({ notes })}
            maxLength={10000}
          />
        </>
      ) : (
        (!!record.notes || start || end || deadline) && (
          <View style={group}>
            {start}
            {end}
            {duration}
            {deadline}
            {!!record.notes && (
              <>
                <Copy muted>{t('m_8a7525b1492f')}</Copy>
                <Copy>{record.notes}</Copy>
              </>
            )}
          </View>
        )
      )}
      {legacy && (
        <View style={group}>
          <Copy heading>{t('saved_schedule')}</Copy>
          <Copy muted>{t('legacy_hint')}</Copy>
          <DetailLine
            label={t('fact_start')}
            value={scheduleDateTime(legacy.eventStartMs, legacy.zoneId)}
          />
          <DetailLine
            label={t('fact_end')}
            value={scheduleDateTime(legacy.eventEndMs, legacy.zoneId)}
          />
          <DetailLine
            label={t('m_9071738f1459')}
            value={scheduleDateTime(legacy.dueAtMs, legacy.zoneId)}
          />
          <DetailLine
            label={t('p7_alert_time')}
            value={scheduleDateTime(legacy.alarmAtMs, legacy.zoneId)}
          />
          <DetailLine label={t('m_b9fe1464783e')} value={legacy.zoneId} />
          {legacy.allDay && <Copy>{t('m_5770b00a6ef5')}</Copy>}
          <DetailLine
            label={t('saved_due_link')}
            value={t(legacy.dueLinked ? 'details_linked' : 'details_unlinked')}
          />
          <DetailLine
            label={t('saved_alarm_link')}
            value={t(legacy.alarmLinked ? 'details_linked' : 'details_unlinked')}
          />
        </View>
      )}
    </Sheet>
  );
}
