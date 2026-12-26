import { useRouteFocus } from '../ui/route-focus';
import { useTranslation } from '../localization/react';
import { t, live } from '../localization';
import { useTimeFormatting } from '../ui/time-display';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import type { Tone } from '../domain/actions';
import { deviceZone } from '../domain/time';
import {
  retainedOriginParams,
  secondaryOriginRoute,
  type OriginParams,
} from '../domain/navigation';
import {
  ActionFeedback,
  Button,
  ConnectedGroup,
  Copy,
  Icon,
  QueryState,
  SectionStack,
  type IconName,
} from '../ui/components';
import { engine, nativeAvailable } from '../ui/native';
import { ZoneSummary } from '../ui/schedule';
import { ContainedText, useContainedColors } from '../ui/contained-style';
import { SecondaryPage } from '../ui/secondary-page';
import { space, typography } from '../ui/tokens';

const events: Record<string, { label: string; icon: IconName; tone: Tone }> = live(() => ({
  Done: { label: t('m_22a970d2e5b1'), icon: 'check_circle', tone: 'success' },
  Reopen: { label: t('m_53a4ae1c597a'), icon: 'undo', tone: 'muted' },
  UndoDelete: { label: t('m_5d561a1e3f17'), icon: 'undo', tone: 'muted' },
  Delete: { label: t('m_2d65f262cc64'), icon: 'delete', tone: 'danger' },
  Skip: { label: t('m_9151e9a2464d'), icon: 'cancel', tone: 'muted' },
  Create: { label: t('m_d70b9e24bca2'), icon: 'add', tone: 'muted' },
  Edit: { label: t('m_7117f0807129'), icon: 'edit', tone: 'muted' },
  Stop: { label: t('m_f36a51f323bf'), icon: 'stop', tone: 'muted' },
  StopAll: { label: t('m_f9435c3c51ce'), icon: 'stop', tone: 'muted' },
  Notified: { label: t('m_02e87bf90c4c'), icon: 'notifications', tone: 'muted' },
  Snooze: { label: t('m_88096584e4a8'), icon: 'snooze', tone: 'muted' },
  Postpone: { label: t('m_fd4879b3f653'), icon: 'schedule', tone: 'muted' },
  PauseSeries: { label: t('m_83e8432c0130'), icon: 'pause', tone: 'muted' },
  ResumeSeries: { label: t('m_b0bfe35718ef'), icon: 'play_arrow', tone: 'muted' },
  Missed: { label: t('m_14d64a9f7100'), icon: 'warning', tone: 'warning' },
  TimedOut: { label: t('m_ba0c9f7afee3'), icon: 'warning', tone: 'warning' },
  Interrupted: { label: t('m_a48a8f6a3fa3'), icon: 'warning', tone: 'warning' },
  Failed: { label: t('m_510ed464f04a'), icon: 'error', tone: 'danger' },
  Blocked: { label: t('m_4bf68dddf882'), icon: 'error', tone: 'danger' },
}));
export default function Activity() {
  'use no memo';
  const t = useTranslation();
  const { formatDate, formatTime, shortTime } = useTimeFormatting();
  const params = useLocalSearchParams<OriginParams & { id: string }>(),
    { id } = params;
  const { focused } = useRouteFocus();
  const query = useQuery({
    queryKey: ['occurrence', id],
    queryFn: () => engine().getOccurrence(id),
    enabled: focused && nativeAvailable,
  });
  const colors = useContainedColors();
  const zone = deviceZone();
  const entries = [...(query.data?.history ?? [])].sort((a, b) => b.atMs - a.atMs);
  const days = new Map<string, typeof entries>();
  for (const entry of entries) {
    const date = formatDate(entry.atMs, zone);
    const day = days.get(date);
    if (day) day.push(entry);
    else days.set(date, [entry]);
  }
  return (
    <SecondaryPage
      title={t('m_38da1505ca83')}
      onBack={() =>
        router.canGoBack()
          ? router.back()
          : router.replace(
              secondaryOriginRoute({ ...retainedOriginParams(params), originReminderId: id }),
            )
      }
    >
      <QueryState
        emptyIcon="history"
        loading={query.isLoading && nativeAvailable && !query.data}
        error={!query.data ? query.error : undefined}
        empty={!query.data && (!query.isLoading || !nativeAvailable)}
        emptyMessage={t('m_7f00c5392527')}
        onRetry={nativeAvailable ? () => void query.refetch() : undefined}
      />
      {query.data && (
        <SectionStack>
          <View style={{ gap: space.xs }}>
            <Copy heading size={typography.title}>
              {query.data.title}
            </Copy>
            {!!entries.length && (
              <ZoneSummary zoneId={zone} atMs={entries[0].atMs} prefix={t('m_8ddf33c9aaba')} />
            )}
          </View>
          {query.error && (
            <>
              <ActionFeedback message={t('m_602e5e5f720f')} tone="warning" />
              <Button
                label={t('m_942087cc2d41')}
                variant="secondary"
                onPress={() => void query.refetch()}
              />
            </>
          )}
          {!entries.length && <Copy muted>{t('m_aac7fb21009b')}</Copy>}
          {Array.from(days, ([day, history]) => (
            <ConnectedGroup key={day} title={day}>
              {history.map((entry, index) => {
                const event = Object.hasOwn(events, entry.kind)
                  ? events[entry.kind]
                  : {
                      label: t('m_51c8035f3e90'),
                      icon: 'history' as const,
                      tone: 'muted' as const,
                    };
                return (
                  <View
                    key={`${entry.atMs}:${entry.kind}:${index}`}
                    style={{
                      flexDirection: 'column',
                      gap: space.md,
                      paddingHorizontal: space.gutter,
                      paddingVertical: space.md,
                    }}
                  >
                    <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
                      <Icon name={event.icon} size={24} color={colors[event.tone]} />
                      <View style={{ flex: 1, minWidth: 0, gap: space.xs }}>
                        <ContainedText role="label" style={{ color: colors.ink }}>
                          {event.label}
                        </ContainedText>
                        <Copy muted size={typography.supporting}>
                          {shortTime(entry.atMs, zone)}
                        </Copy>
                      </View>
                    </View>
                    <View style={{ paddingStart: 24 + space.md }}>
                      {entry.targetMs != null && ['Snooze', 'Postpone'].includes(entry.kind) && (
                        <Copy muted size={typography.supporting}>
                          {t('m_a6e6d7148c57', { targetTime: formatTime(entry.targetMs, zone) })}
                        </Copy>
                      )}
                    </View>
                  </View>
                );
              })}
            </ConnectedGroup>
          ))}
        </SectionStack>
      )}
    </SecondaryPage>
  );
}
