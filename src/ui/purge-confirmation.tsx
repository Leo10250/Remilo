import { useTranslation } from '../localization/react';
import type { View } from 'react-native';
import type { RefObject } from 'react';

import type { HistoryTarget } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { seriesTrashScope } from '../domain/presentation';
import { ActionFeedback, Button, ConfirmationSheet, Copy } from './components';

/** Parents capture the displayed identities/revisions before opening this sheet. */
export function PurgeConfirmation({
  items,
  scope,
  confirmLabel,
  changed = false,
  returnFocusRef,
  returnFocusWhen,
  onCancel,
  onConfirm,
}: {
  items: readonly HistoryTarget[];
  scope?: string;
  confirmLabel?: string;
  changed?: boolean;
  returnFocusRef?: RefObject<View | null>;
  returnFocusWhen?: () => boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  'use no memo';
  const t = useTranslation();
  const families = items.flatMap((item) => (item.routineFamily ? [item.routineFamily] : []));
  const grouped = items.length > 1 || items.some((item) => item.routineFamily || item.seriesFamily);
  return (
    <ConfirmationSheet
      confirm={
        <Button
          label={confirmLabel ?? t('m_280b10c89cc4')}
          variant="danger"
          disabled={changed}
          onPress={onConfirm}
        />
      }
      title={items.length <= 1 ? t('m_c1b15a371248') : t('p8_purge_count', { count: items.length })}
      visible={items.length > 0}
      onClose={onCancel}
      returnFocusWhen={returnFocusWhen}
      returnFocusRef={returnFocusRef}
    >
      {items.length === 1 ? (
        <Copy heading>{items[0].title}</Copy>
      ) : (
        scope && <Copy heading>{scope}</Copy>
      )}
      <Copy>{t(grouped ? 'p8_purge_selected' : 'm_78136cc030b2')}</Copy>
      {families.length > 0 && (
        <Copy>
          {t('p8_purge_families', {
            families: families.length,
            days: families.reduce((total, family) => total + family.recordedDays, 0),
          })}
        </Copy>
      )}
      {items.length === 1 && items[0].seriesFamily && (
        <Copy>{seriesTrashScope(items[0].seriesFamily)}</Copy>
      )}
      {items.some((item) => !!item.seriesFamily) && <Copy>{t('series_purge_help')}</Copy>}
      {items.some((item) => !!item.segmentId && !item.seriesFamily) && (
        <Copy muted>{t('m_75f706a0f85d')}</Copy>
      )}
      {changed && <ActionFeedback message={t('p8_selection_changed')} tone="warning" />}
    </ConfirmationSheet>
  );
}
