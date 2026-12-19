import { useTranslation } from '../localization/react';
import type { RefObject } from 'react';

import { View } from 'react-native';
import type { Occurrence } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { ActionFeedback, Button, Copy, Sheet } from './components';

/** Parents capture the displayed identities/revisions before opening this sheet. */
export function PurgeConfirmation({
  items,
  changed = false,
  returnFocusRef,
  onCancel,
  onConfirm,
}: {
  items: readonly Occurrence[];
  changed?: boolean;
  returnFocusRef?: RefObject<View | null>;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  'use no memo';
  const t = useTranslation();
  const families = items.flatMap((item) => (item.routineFamily ? [item.routineFamily] : []));
  return (
    <Sheet
      contained
      title={items.length <= 1 ? t('m_c1b15a371248') : t('p8_purge_count', { count: items.length })}
      visible={items.length > 0}
      onClose={onCancel}
      returnFocusRef={returnFocusRef}
    >
      {items.length === 1 && <Copy heading>{items[0].title}</Copy>}
      <Copy>{families.length ? t('p8_purge_selected') : t('m_78136cc030b2')}</Copy>
      {families.length > 0 && (
        <Copy>
          {t('p8_purge_families', {
            families: families.length,
            days: families.reduce((total, family) => total + family.recordedDays, 0),
          })}
        </Copy>
      )}
      {items.some((item) => !!item.segmentId) && <Copy muted>{t('m_75f706a0f85d')}</Copy>}
      {changed && <ActionFeedback message={t('p8_selection_changed')} tone="warning" />}
      <View style={{ gap: 8, flexDirection: 'row', flexWrap: 'wrap' }}>
        <View style={{ flex: 1, flexBasis: 112 }}>
          <Button label={t('m_19766ed6ccb2')} variant="secondary" pill onPress={onCancel} />
        </View>
        <View style={{ flex: 1, flexBasis: 140 }}>
          <Button
            label={t('m_280b10c89cc4')}
            variant="danger"
            pill
            disabled={changed}
            onPress={onConfirm}
          />
        </View>
      </View>
    </Sheet>
  );
}
