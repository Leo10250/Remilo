import { ConfirmationDialog } from './confirmation-dialog';
import { useModalReturnFocus } from './route-focus';
import { useReducedMotion } from './motion';
import { useAppearanceHold } from './theme';
import { useTranslation } from '../localization/react';

import { useState, type RefObject } from 'react';
import { View } from 'react-native';
import type {
  Occurrence,
  ContentCommand,
  SeriesRemovalCommand,
} from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { ActionPair, Button, Copy, Sheet, Choice, ConnectedGroup } from './components';

export type TrashScope = 'Delete' | 'TrashFollowing' | 'TrashSeries';
export function trashCommand(
  item: Occurrence,
  kind: TrashScope,
  operationId: string,
): ContentCommand | SeriesRemovalCommand {
  if (kind === 'Delete')
    return { kind, operationId, occurrenceId: item.id, expectedRevision: item.revision };
  return {
    kind,
    operationId,
    segmentId: item.segmentId!,
    expectedRevision: item.familyRevision!,
    sourceOccurrenceId: item.id,
    expectedOccurrenceRevision: item.revision,
  };
}
/** The parent holds the displayed occurrence and revision until confirmation. */
export function TrashConfirmation({
  item,
  returnFocusRef,
  returnFocusWhen,
  onCancel,
  onConfirm,
}: {
  item: Occurrence | null;
  returnFocusRef?: RefObject<View | null>;
  returnFocusWhen?: () => boolean;
  onCancel: () => void;
  onConfirm: (scope: TrashScope) => void;
}) {
  'use no memo';
  const t = useTranslation();
  const [scope, setScope] = useState<TrashScope>('Delete');
  const recurring = !!item?.segmentId && !item.routine;
  const cancelsAlert =
    !!item &&
    item.mode !== 'None' &&
    !item.completed &&
    !item.skipped &&
    (item.nextAlertMs != null || ['Alerting', 'Notified'].includes(item.deliveryState));
  const reset = () => {
    setScope('Delete');
    onCancel();
  };
  const { visible } = useModalReturnFocus(
    !!item && !recurring,
    returnFocusRef,
    returnFocusWhen,
    useReducedMotion(),
  );
  useAppearanceHold(visible);
  if (visible && item) {
    return (
      <ConfirmationDialog
        content={{
          title: t('m_b9348a0ffde3'),
          message: [item.title, t(cancelsAlert ? 'm_13a483f418fc' : 'trash_restore_hint')].join(
            '\n\n',
          ),
          buttons: [
            { text: t('m_9adcdf33dce1'), style: 'neutral' },
            { text: t('m_19766ed6ccb2'), style: 'cancel' },
          ],
        }}
        dismiss={reset}
        onChoose={(index) => (index === 0 ? onConfirm('Delete') : reset())}
      />
    );
  }
  return (
    <Sheet
      purpose="form"
      returnFocusRef={returnFocusRef}
      title={t('series_trash_scope')}
      visible={recurring}
      onClose={reset}
      returnFocusWhen={returnFocusWhen}
    >
      {item && <Copy heading>{item.title}</Copy>}
      {recurring && (
        <>
          <ConnectedGroup radioGroup>
            <Choice
              label={t('m_f1f3c6717092')}
              selected={scope === 'Delete'}
              onPress={() => setScope('Delete')}
            />
            <Choice
              label={t('m_3374941b0ba2')}
              selected={scope === 'TrashFollowing'}
              disabled={item.followingInTrash}
              onPress={() => setScope('TrashFollowing')}
            />
            <Choice
              label={t('m_b76950f065f0')}
              selected={scope === 'TrashSeries'}
              disabled={item.followingInTrash}
              onPress={() => setScope('TrashSeries')}
            />
          </ConnectedGroup>
          {item.followingInTrash && <Copy muted>{t('series_trash_locked')}</Copy>}
          <View accessibilityLiveRegion="polite">
            <Copy muted>
              {scope === 'Delete'
                ? t(cancelsAlert ? 'm_d24f58583752' : 'trash_occurrence_hint')
                : scope === 'TrashSeries'
                  ? t('series_trash_help')
                  : t('series_following_help')}
            </Copy>
          </View>
        </>
      )}
      <ActionPair primaryLast>
        <Button label={t('m_19766ed6ccb2')} variant="outlined" onPress={reset} />
        <Button
          label={t('m_9adcdf33dce1')}
          icon="delete"
          variant="neutral"
          onPress={() => {
            onConfirm(scope);
            setScope('Delete');
          }}
        />
      </ActionPair>
    </Sheet>
  );
}
