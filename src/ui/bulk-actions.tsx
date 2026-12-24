import { queryRefresh } from '../domain/query-refresh';
import { useTranslation } from '../localization/react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useState, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import type { HistoryTarget } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { commandFeedback } from '../domain/actions';
import { BulkOperation, bulkSummary, captureBulk, type BulkKind } from '../domain/bulk-actions';
import { ActionFeedback, ActionPair, Button, Copy, Sheet } from './components';
import { engine } from './native';

// The job outlives any one History route, including an unresolved native reply.
const listeners = new Set<() => void>();
let busy = false,
  done = 0,
  failed = false;
let timeout: ReturnType<typeof setTimeout> | undefined;
function publish() {
  current = snapshot();
  listeners.forEach((listener) => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const operation = new BulkOperation(
  (command) => engine().applyCommand(command),
  publish,
  async (id, commands) => {
    const prefix = operation.outcomes.length;
    const subscription = engine().addListener('onHistoryProgress', (event) => {
      if (event.id === id) {
        done = prefix + event.done;
        publish();
      }
    });
    try {
      return await engine().applyHistoryBatch(id, commands);
    } finally {
      subscription.remove();
    }
  },
);
export const historyOperationPending = () => busy || operation.pending;
const isGuarded = () =>
  historyOperationPending() ||
  !!operation.progress.rejected ||
  !!operation.progress.deliveryProblems;
function clear() {
  if (busy || operation.pending) return;
  clearTimeout(timeout);
  failed = false;
  operation.clear();
}
async function perform(client: QueryClient, kind?: BulkKind, items?: readonly HistoryTarget[]) {
  if (busy || (kind ? isGuarded() : !operation.pending)) return;
  clearTimeout(timeout);
  busy = true;
  failed = false;
  done = kind ? 0 : operation.outcomes.length;
  try {
    let job = operation.job;
    if (kind && items) {
      const key = engine().createOperationId();
      let child = 0;
      job = captureBulk(kind, items, () => key + ':' + child++);
    }
    if (!job) return;
    const result = operation.run(job);
    publish();
    await result;
    if (!operation.progress.rejected && !operation.progress.deliveryProblems)
      timeout = setTimeout(clear, 4000);
  } catch {
    failed = true;
  } finally {
    busy = false;
    publish();
    queryRefresh(client).request();
  }
}
function snapshot() {
  return {
    busy,
    done,
    failed,
    job: operation.job,
    guarded: isGuarded(),
    outcomes: operation.outcomes,
    progress: operation.progress,
  };
}
let current = snapshot();
const getSnapshot = () => current;
export function useBulkActions() {
  const client = useQueryClient();
  const state = useSyncExternalStore(subscribe, getSnapshot);
  return {
    ...state,
    execute: (kind: BulkKind, items: readonly HistoryTarget[]) => void perform(client, kind, items),
    retry: () => void perform(client),
    clear,
  };
}
export function BulkRecovery({ action }: { action: ReturnType<typeof useBulkActions> }) {
  'use no memo';
  const t = useTranslation();
  const [results, showResults] = useState(false);
  const { job, progress, outcomes } = action;
  if (action.busy)
    return (
      <ActionFeedback
        message={t('history_progress', { done: action.done, total: progress.total })}
      />
    );
  const unresolved = job?.entries[outcomes.length];
  const failures = outcomes.filter(({ result }) =>
    ['Rejected', 'Pending', 'Blocked'].includes(result.status),
  );
  return (
    <>
      <ActionFeedback
        message={job ? bulkSummary(job, progress) : t('m_6be9e53a9315')}
        tone={action.failed ? 'danger' : failures.length ? 'warning' : 'success'}
      />
      {unresolved && (
        <>
          <Copy>
            {t('pending_confirmation', {
              position: String(outcomes.length + 1),
              name: unresolved.title,
            })}
          </Copy>
          {progress.pending > 1 && (
            <Copy>{t('retry_remaining', { count: String(progress.pending - 1) })}</Copy>
          )}
          <Button
            label={t(progress.pending > 1 ? 'retry_continue' : 'p8_retry_item')}
            onPress={action.retry}
          />
        </>
      )}
      {!unresolved && (!!failures.length || action.failed) && (
        <ActionPair>
          {!!failures.length && (
            <Button
              label={t('m_aff0766a5290')}
              variant="secondary"
              onPress={() => showResults(true)}
            />
          )}
          <Button label={t('m_48845bff334a')} variant="outlined" onPress={clear} />
        </ActionPair>
      )}
      <Sheet
        purpose="form"
        title={t('m_61bfc95a906c')}
        visible={results}
        onClose={() => showResults(false)}
      >
        {job && <Copy>{bulkSummary(job, progress)}</Copy>}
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
