import { t, ownedMessage } from '../localization';
import type {
  Command,
  CommandResult,
  HistoryTarget,
} from '../../modules/remilo-alarm/src/RemiloAlarm.types';

export type BulkKind = 'Reopen' | 'Delete' | 'UndoDelete' | 'Purge';
export type BulkEntry = Readonly<{
  id: string;
  title: string;
  revision: number;
  operationId: string;
  routineFamilyId?: string;
  seriesSegmentId?: string;
}>;
export type BulkJob = Readonly<{ id: string; kind: BulkKind; entries: readonly BulkEntry[] }>;
export type BulkOutcome = Readonly<{ entry: BulkEntry; result: CommandResult }>;
export type BulkProgress = {
  total: number;
  confirmed: number;
  rejected: number;
  pending: number;
  deliveryProblems: number;
};

/** Only a fully acknowledged job can release the selection. Rejections stay in the results. */
export function settledBulkRemovals(job: BulkJob, outcomes: readonly BulkOutcome[]) {
  if (outcomes.length !== job.entries.length) return undefined;
  return new Set(
    outcomes.filter(({ result }) => result.status !== 'Rejected').map(({ entry }) => entry.id),
  );
}

export function bulkTargetRevision(item: HistoryTarget) {
  return item.routineFamily?.revision ?? item.revision;
}

export function canBulkAct(kind: BulkKind, item: HistoryTarget) {
  if (kind === 'UndoDelete' || kind === 'Purge') return item.deleted;
  if (item.deleted || (!item.completed && !item.skipped) || item.routineFamily) return false;
  return kind === 'Delete' || !item.routine;
}

export function sameBulkTarget(captured: HistoryTarget, current: HistoryTarget | undefined) {
  return (
    !!current &&
    captured.id === current.id &&
    captured.routineFamily?.id === current.routineFamily?.id &&
    captured.seriesFamily?.segmentId === current.seriesFamily?.segmentId &&
    bulkTargetRevision(captured) === bulkTargetRevision(current)
  );
}

/** A captured ID may be absent only until its page has been seen. A new row
 * with the same total never substitutes for a missing member of the capture. */
export function reviewHistorySelection(
  selection: ReadonlyMap<string, HistoryTarget>,
  loaded: ReadonlyMap<string, HistoryTarget>,
  unseen: ReadonlySet<string>,
  hasNextPage: boolean,
  total: number | undefined,
) {
  const changedTarget = (item: HistoryTarget) => {
    const row = loaded.get(item.id);
    return row ? !sameBulkTarget(item, row) : !hasNextPage || !unseen.has(item.id);
  };
  const checked = (item: HistoryTarget) => {
    const target = selection.get(item.id);
    return !!target && sameBulkTarget(target, item);
  };
  let count = 0;
  for (const item of selection.values()) if (!changedTarget(item)) count++;
  const selectionChanged = count !== selection.size;
  const allSelected =
    count > 0 && count === total && !selectionChanged && [...loaded.values()].every(checked);
  return { checked, count, changedTarget, selectionChanged, allSelected };
}

/** Freeze a selection, including matching targets beyond the visible page. */
export function captureBulk(
  kind: BulkKind,
  items: readonly HistoryTarget[],
  id: () => string,
): BulkJob {
  const unique = [...new Map(items.map((item) => [item.id, item])).values()];
  if (!unique.length) throw new Error(t('m_26893cdf630d'));
  if (unique.some((item) => !canBulkAct(kind, item))) throw new Error(t('m_1babc510c7d1'));
  const identifiers = new Set<string>();
  const nextId = () => {
    const value = id();
    if (!value.trim() || value.length > 200 || identifiers.has(value))
      throw new Error(t('m_41dc300e7f45'));
    identifiers.add(value);
    return value;
  };
  const jobId = nextId();
  return Object.freeze({
    id: jobId,
    kind,
    entries: Object.freeze(
      unique.map((item) =>
        Object.freeze({
          id: item.id,
          title: item.title,
          revision: bulkTargetRevision(item),
          operationId: nextId(),
          ...(item.routineFamily ? { routineFamilyId: item.routineFamily.id } : {}),
          ...(item.seriesFamily ? { seriesSegmentId: item.seriesFamily.segmentId } : {}),
        }),
      ),
    ),
  });
}

/** Each child keeps its own native receipt; a batch does not promise atomicity. */
export class BulkOperation {
  private current?: BulkJob;
  private acknowledged: BulkOutcome[] = [];
  private flight?: Promise<void>;
  constructor(
    private perform: (command: Command) => Promise<CommandResult>,
    private changed: () => void = () => {},
    private batch?: (jobId: string, commands: Command[]) => Promise<CommandResult[]>,
  ) {}
  get job() {
    return this.current;
  }
  get outcomes(): readonly BulkOutcome[] {
    return this.acknowledged.slice();
  }
  get progress(): BulkProgress {
    const confirmed = this.acknowledged.filter((outcome) => outcome.result.status !== 'Rejected');
    return {
      total: this.current?.entries.length ?? 0,
      confirmed: confirmed.length,
      rejected: this.acknowledged.length - confirmed.length,
      pending: (this.current?.entries.length ?? 0) - this.acknowledged.length,
      deliveryProblems: confirmed.filter((outcome) =>
        ['Blocked', 'Pending'].includes(outcome.result.status),
      ).length,
    };
  }
  get pending() {
    return this.progress.pending > 0;
  }
  clear() {
    if (!this.pending && !this.flight) {
      this.current = undefined;
      this.acknowledged = [];
      this.changed();
    }
  }
  run(job: BulkJob) {
    if (this.flight) return this.flight;
    if (!this.pending) {
      if (this.current?.id === job.id) return Promise.resolve();
      this.current = job;
      this.acknowledged = [];
    }
    this.flight = this.drain().finally(() => {
      this.flight = undefined;
    });
    return this.flight;
  }
  private async drain() {
    const job = this.current!;
    const command = (entry: BulkEntry): Command =>
      entry.seriesSegmentId
        ? {
            kind: job.kind === 'Purge' ? 'PurgeSeries' : 'RestoreSeries',
            segmentId: entry.seriesSegmentId,
            expectedRevision: entry.revision,
            operationId: entry.operationId,
          }
        : entry.routineFamilyId && job.kind !== 'Reopen'
          ? {
              kind:
                job.kind === 'UndoDelete'
                  ? 'RestoreRoutine'
                  : job.kind === 'Purge'
                    ? 'PurgeRoutine'
                    : 'TrashRoutine',
              routineId: entry.routineFamilyId,
              expectedRevision: entry.revision,
              operationId: entry.operationId,
            }
          : {
              kind: job.kind,
              occurrenceId: entry.id,
              expectedRevision: entry.revision,
              operationId: entry.operationId,
            };
    if (this.batch) {
      const remaining = job.entries.slice(this.acknowledged.length);
      const results = await this.batch(job.id, remaining.map(command));
      if (results.length > remaining.length) throw new Error(t('m_6be9e53a9315'));
      for (const [i, result] of results.entries()) {
        this.acknowledged.push({ entry: remaining[i], result });
      }
      this.changed();
      if (this.pending) throw new Error(t('m_6be9e53a9315'));
      return;
    }
    for (let index = this.acknowledged.length; index < job.entries.length; index++) {
      const entry = job.entries[index];
      const result = await this.perform(command(entry));
      // Promise rejection pauses at this exact child. Only a native Rejected
      // receipt definitively rules out mutation; acknowledged prefixes stay put.
      this.acknowledged.push(Object.freeze({ entry, result }));
      this.changed();
    }
  }
}

export function bulkSummary(job: BulkJob, progress: BulkProgress) {
  const verb =
    job.kind === 'Purge'
      ? t('m_5ff691eab766')
      : job.kind === 'Delete'
        ? t('m_0513da39748f')
        : job.kind === 'UndoDelete'
          ? 'restored'
          : 'reopened';
  let message = t('m_273aa84c5997', {
    arg0: String(progress.pending ? t('m_7ac31405dcef') : ''),
    arg1: String(progress.confirmed),
    arg2: String(progress.total),
    arg3: String(ownedMessage(verb)),
  });
  if (progress.rejected) message += t('m_e1537036b472', { arg0: String(progress.rejected) });
  if (progress.pending) message += t('m_edc575259835', { arg0: String(progress.pending) });
  if (progress.deliveryProblems)
    message += t('m_32cacee293c2', { arg0: String(progress.deliveryProblems) });
  return message;
}
