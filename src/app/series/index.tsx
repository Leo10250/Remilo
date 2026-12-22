import { keepClockTogether } from '../../domain/time-display';
import { useRouteFocus } from '../../ui/route-focus';
import { typography } from '../../ui/tokens';
import { useTranslation } from '../../localization/react';
import { ownedMessage } from '../../localization';

import { useTimeFormatting } from '../../ui/time-display';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import type { RepeatFamily } from '../../../modules/remilo-alarm/src/RemiloAlarm.types';
import {
  ConnectedGroup,
  Copy,
  Page,
  QueryState,
  SectionStack,
  SettingRow,
} from '../../ui/components';
import { engine, nativeAvailable } from '../../ui/native';
import { repeatLabel } from '../../ui/recurrence';
import { ContainedBrowseHeader, ContainedSegments } from '../../ui/contained-agenda';
import { RootMore, RootNotice, useDestinationNavigation } from '../../ui/navigation';
import { originParams } from '../../domain/navigation';
import { useRootState } from '../../ui/root-state';

export default function Repeats() {
  'use no memo';
  const t = useTranslation();
  const { shortDateTime } = useTimeFormatting();
  const [state, setState] = useRootState<RepeatFamily['state']>('repeats:state', 'Active');
  const back = useDestinationNavigation({ kind: 'repeats' });
  const { focused } = useRouteFocus();
  const query = useQuery({
    queryKey: ['repeat-families'],
    queryFn: () => engine().queryRepeatFamilies(),
    enabled: focused && nativeAvailable,
  });
  const items = query.data?.filter((family) => family.state === state) ?? [];
  return (
    <Page
      containedControls
      title={t('m_92ee0233f013')}
      onBack={back}
      scrollKey={'repeats:' + state}
      contained
      scrollReady={!query.isLoading}
      header={
        <ContainedBrowseHeader
          childTitle
          singleMenu
          back
          title={t('m_92ee0233f013')}
          onBack={back}
          actions={<RootMore origin={{ kind: 'repeats' }} />}
        />
      }
      footer={<RootNotice />}
    >
      <SectionStack>
        <ContainedSegments
          entries={
            [
              { value: 'Active', label: ownedMessage('Active') },
              { value: 'Paused', label: ownedMessage('Paused') },
              { value: 'Ended', label: t('m_7cdc804e6996') },
            ] as const
          }
          value={state}
          disabled={!nativeAvailable}
          onChange={setState}
        />
        <QueryState
          loading={query.isLoading && nativeAvailable}
          error={query.error}
          empty={!items.length}
          emptyMessage={
            !nativeAvailable
              ? t('m_f53ace288490')
              : t(
                  state === 'Active'
                    ? 'p8_no_active_repeats'
                    : state === 'Paused'
                      ? 'p8_no_paused_repeats'
                      : 'p8_no_ended_repeats',
                )
          }
          onRetry={() => void query.refetch()}
        />
        {!!items.length && (
          <ConnectedGroup>
            {items.map((family) => {
              const next = family.upcoming[0],
                series = family.current;
              const nextLabel = next
                ? (state === 'Paused' ? t('m_f04891cf0248') : t('m_cd447acb4270')) +
                  keepClockTogether(
                    shortDateTime(
                      next.mode === 'None' ? next.eventStartMs : next.alarmAtMs,
                      next.zoneId ?? series.rule.zoneId ?? undefined,
                    ),
                  )
                : state === 'Ended'
                  ? t('m_c4aba4adaad7')
                  : '';
              return (
                <SettingRow
                  key={family.seriesId}
                  intent="navigation"
                  icon="repeat"
                  label={series.template.title}
                  value={repeatLabel(series.rule)}
                  description={nextLabel || undefined}
                  statusLabel={t('ui_repeat_unfinished_count', { count: family.unfinishedCount })}
                  supporting={
                    <Copy muted size={typography.supporting}>
                      {t('ui_repeat_unfinished_count', { count: family.unfinishedCount })}
                    </Copy>
                  }
                  onPress={() =>
                    router.push({
                      pathname: '/series/[id]',
                      params: {
                        id: series.id,
                        seriesId: family.seriesId,
                        ...originParams({ kind: 'repeats' }),
                      },
                    })
                  }
                />
              );
            })}
          </ConnectedGroup>
        )}
        {state !== 'Active' && (
          <Copy muted size={14}>
            {state === 'Paused'
              ? t('m_6a458b78ef8b') + ' ' + t('m_521080947082')
              : t('m_16ec9a74e6b4') + ' ' + t('m_211931fb9ac8')}
          </Copy>
        )}
      </SectionStack>
    </Page>
  );
}
