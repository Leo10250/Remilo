import { queryRefresh } from '../domain/query-refresh';
import { errorText, t } from '../localization';
import { useLocalizedState, useTranslation } from '../localization/react';
import { useQueryClient } from '@tanstack/react-query';
import { usePreventRemove } from 'expo-router/react-navigation';
import { useIsFocused } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import type { Occurrence } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { commandFeedback, type Tone } from '../domain/actions';
import { BulkOperation, bulkSummary, captureBulk, type BulkKind } from '../domain/bulk-actions';
import { ActionFeedback, Button, Copy, Sheet } from './components';

import { useAppearanceConfirmation } from './confirmation';
import { engine } from './native';
import { useAppearanceHold } from './theme';

export function useBulkActions(onSettled: () => void) {
  const focused = useIsFocused();
  const client = useQueryClient(),
    confirm = useAppearanceConfirmation();
  const [, render] = useState(0);
  const [operation] = useState(
    () =>
      new BulkOperation(
        (command) => engine().applyCommand(command),
        () => render((value) => value + 1),
      ),
  );
  const running = useRef(false),
    [busy, setBusy] = useState(false),
    [guarded, setGuarded] = useState(false);
  const [feedback, setFeedback] = useLocalizedState<{ message: string; tone: Tone }>();
  const isGuarded = () => running.current || operation.pending;
  useAppearanceHold(focused && (busy || guarded));
  usePreventRemove(busy || guarded, () => confirm(t('m_23086d3325ff'), t('m_1bd8d6b3194a')));
  const perform = async (kind?: BulkKind, items?: readonly Occurrence[]) => {
    if (running.current || (kind && operation.pending)) return;
    const captured = operation.pending
      ? operation.job
      : kind && items
        ? captureBulk(kind, items, () => engine().createOperationId())
        : undefined;
    if (!captured) return;
    running.current = true;
    setBusy(true);
    setGuarded(true);
    setFeedback(undefined);
    try {
      await operation.run(captured);
      const progress = operation.progress;
      if (!progress.pending) onSettled();
      setFeedback({
        message: bulkSummary(captured, progress),
        tone: progress.rejected || progress.deliveryProblems ? 'warning' : 'success',
      });
    } catch {
      setFeedback({
        message: bulkSummary(captured, operation.progress),
        tone: 'danger',
      });
    } finally {
      running.current = false;
      setBusy(false);
      setGuarded(operation.pending);
      render((value) => value + 1);
      queryRefresh(client).request();
    }
  };
  return {
    busy,
    guarded,
    isGuarded,
    job: operation.job,
    progress: operation.progress,
    outcomes: operation.outcomes,
    feedback,
    execute: (kind: BulkKind, items: readonly Occurrence[]) => {
      void perform(kind, items).catch((error) =>
        setFeedback({ message: errorText(error, t('m_6be9e53a9315')), tone: 'danger' }),
      );
    },
    retry: () => {
      void perform();
    },
    clear: () => {
      if (!isGuarded()) {
        operation.clear();
        setFeedback(undefined);
      }
    },
  };
}

export function BulkRecovery({
  action,
  body = false,
}: {
  action: ReturnType<typeof useBulkActions>;
  body?: boolean;
}) {
  'use no memo';
  const t = useTranslation();

  const [results, showResults] = useState(false),
    failures = action.outcomes.filter((outcome) => outcome.result.status === 'Rejected');
  const unresolved =
    action.guarded && !action.busy ? action.job?.entries[action.outcomes.length] : undefined;
  if (body)
    return (
      <View style={{ gap: 12 }}>
        <ActionFeedback
          message={
            action.feedback?.message ??
            t('m_749ef70283cd', {
              arg0: String(action.outcomes.length),
              arg1: String(action.progress.total),
            })
          }
          tone={action.feedback?.tone}
        />
        {unresolved && (
          <Copy heading>
            {t('pending_confirmation', {
              position: String(action.outcomes.length + 1),
              name: unresolved.title,
            })}
          </Copy>
        )}
      </View>
    );
  if (action.guarded) {
    const remaining = action.progress.pending - 1;
    return (
      <>
        {unresolved && remaining > 0 && (
          <Copy>{t('retry_remaining', { count: String(remaining) })}</Copy>
        )}
        <Button
          label={
            action.busy
              ? t('m_23e39291d613')
              : t(remaining > 0 ? 'retry_continue' : 'p8_retry_item')
          }
          busy={action.busy}
          disabled={!unresolved}
          onPress={action.retry}
        />
      </>
    );
  }
  return (
    <>
      <ActionFeedback message={action.feedback?.message} tone={action.feedback?.tone} />
      {!action.guarded && !!failures.length && (
        <Button
          label={t('m_0bf454f67353')}
          variant="secondary"
          onPress={() => {
            if (!action.isGuarded()) showResults(true);
          }}
        />
      )}
      <Sheet title={t('m_61bfc95a906c')} visible={results} onClose={() => showResults(false)}>
        {action.job && <Copy>{bulkSummary(action.job, action.progress)}</Copy>}
        {failures.map((outcome) => (
          <View key={outcome.entry.id} style={{ gap: 4, padding: 16 }}>
            <Copy>{outcome.entry.title}</Copy>
            <Copy muted size={14}>
              {commandFeedback(outcome.result, t('m_a7f851a6a9e6')).message}
            </Copy>
          </View>
        ))}
      </Sheet>
    </>
  );
}
