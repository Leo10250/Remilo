import { useTranslation } from '../localization/react';

import { useState, type RefObject } from 'react';
import { View } from 'react-native';
import type {
  Occurrence,
  ContentCommand,
  SeriesRemovalCommand,
} from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { Button, Copy, Sheet, Choice } from './components';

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
  const reset = () => {
    setScope('Delete');
    onCancel();
  };
  return (
    <Sheet
      purpose="form"
      contained
      returnFocusRef={returnFocusRef}
      title={recurring ? t('series_trash_scope') : t('m_b9348a0ffde3')}
      visible={!!item}
      onClose={reset}
      returnFocusWhen={returnFocusWhen}
    >
      {item && <Copy heading>{item.title}</Copy>}
      {recurring ? (
        <>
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
          {item.followingInTrash && <Copy muted>{t('series_trash_locked')}</Copy>}
          <View accessibilityLiveRegion="polite">
            <Copy muted>
              {scope === 'Delete'
                ? t('m_d24f58583752')
                : scope === 'TrashSeries'
                  ? t('series_trash_help')
                  : t('series_following_help')}
            </Copy>
          </View>
        </>
      ) : (
        <Copy>{t('m_13a483f418fc')}</Copy>
      )}
      <View style={{ gap: 8 }}>
        <Button
          label={t('m_9adcdf33dce1')}
          icon="delete"
          variant="danger"
          onPress={() => {
            onConfirm(recurring ? scope : 'Delete');
            setScope('Delete');
          }}
        />
        <Button label={t('m_4c8d1b0c497f')} variant="outlined" onPress={reset} />
      </View>
    </Sheet>
  );
}
