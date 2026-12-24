import { queryRefresh } from '../domain/query-refresh';
import { t, ownedMessage, errorText, type MessageKey } from '../localization';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Alarm from '../../modules/remilo-alarm/src/RemiloAlarmModule';
import type { Command, CommandResult } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { useEffect, useSyncExternalStore } from 'react';
import { Preferences } from '../domain/preferences';
import { useRouteFocus } from './route-focus';

export function engine() {
  if (!Alarm) throw new Error(t('m_c9da6a4a8999'));
  return Alarm;
}
export class CommandError extends Error {
  field?: string;
  code?: string;
  constructor(result: CommandResult) {
    super(
      result.errorMessageKey
        ? ownedMessage({ key: result.errorMessageKey as MessageKey, args: result.errorMessageArgs })
        : errorText({ code: result.errorCode, message: result.errorMessage }, t('m_064837cfb680')),
    );
    this.field = result.errorField;
    this.code = result.errorCode;
  }
}
export async function apply(command: Command) {
  const clean = Object.fromEntries(
    Object.entries(command).filter(([, value]) => value !== undefined),
  ) as Command;
  const result = await engine().applyCommand(clean);
  if (result.status === 'Rejected') throw new CommandError(result);
  return result;
}
export function useCommand() {
  const client = useQueryClient();
  return useMutation({ mutationFn: apply, onSettled: () => queryRefresh(client).request() });
}
export function useSettings() {
  const { focused } = useRouteFocus();
  const query = useQuery({
    queryKey: ['settings'],
    queryFn: () => engine().getSettings(),
    enabled: !!Alarm && focused,
  });
  const state = useSyncExternalStore(
    preferences.subscribe,
    preferences.snapshot,
    preferences.snapshot,
  );
  useEffect(() => {
    if (query.data) preferences.prime(query.data);
  }, [query.data]);
  return {
    ...query,
    data: state.data ?? query.data,
    confirmed: state.confirmed ?? query.data,
    saving: state.saving,
    saveError: state.error ? ownedMessage(state.error) : undefined,
    preferenceFields: state.fields ?? [],
  };
}
export const preferences = new Preferences({
  read: () => engine().getSettings(),
  id: () => engine().createOperationId(),
  write: async (job) => {
    await apply({
      ...job.patch,
      kind: 'Settings',
      expectedRevision: job.revision,
      operationId: job.operationId,
    });
  },
});
export function useCapabilities(enabled = true) {
  const { focused } = useRouteFocus();
  return useQuery({
    queryKey: ['capabilities'],
    queryFn: () => engine().getCapabilities(),
    staleTime: 60_000,
    enabled: !!Alarm && enabled && focused,
  });
}
export const nativeAvailable = !!Alarm;
