import { describe, expect, it, vi } from 'vitest';
import type {
  CommandResult,
  Command,
  Occurrence,
} from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import {
  BulkOperation,
  bulkSummary,
  captureBulk,
  reviewHistorySelection,
  sameBulkTarget,
  settledBulkRemovals,
} from './bulk-actions';
import { loadedRecords } from './browse-projection';

describe('History selection across pages', () => {
  const page = (...items: Occurrence[]) => new Map(items.map((item) => [item.id, item]));
  it('keeps unseen captures until the last page but never infers all from the count', () => {
    const a = item('a'),
      b = item('b'),
      c = item('c');
    const selected = page(a, b);
    const unseen = new Set(['b']);
    expect(reviewHistorySelection(selected, page(a), unseen, true, 2).allSelected).toBe(true);
    expect(reviewHistorySelection(selected, page(a, c), unseen, true, 2).allSelected).toBe(false);
    const review = reviewHistorySelection(selected, page(a, c), unseen, false, 2);
    expect(review).toMatchObject({ count: 1, selectionChanged: true, allSelected: false });
    expect(review.checked(c)).toBe(false);
    expect(review.changedTarget(b)).toBe(true);
    expect(reviewHistorySelection(selected, page(a, b), unseen, false, 2).allSelected).toBe(true);
  });
  it('requires a fresh selection after a revision change or a previously seen record disappears', () => {
    const a = item('a'),
      b = item('b'),
      newer = item('b', { revision: 99 });
    const selected = page(a, b);
    const result = reviewHistorySelection(selected, page(a, newer), new Set(), false, 2);
    expect(result.checked(newer)).toBe(false);
    expect(result.selectionChanged).toBe(true);
    expect(reviewHistorySelection(selected, page(a), new Set(), true, 2).selectionChanged).toBe(
      true,
    );
  });
});

const item = (id: string, extra: Partial<Occurrence> = {}) =>
  ({
    id,
    title: id,
    revision: 7,
    completed: true,
    skipped: false,
    deleted: false,
    ...extra,
  }) as Occurrence;
const ids = () => {
  let next = 0;
  return () => `operation-${++next}`;
};

describe('captured collection batches', () => {
  it('retries only unacknowledged native commands with the original group and occurrence revisions', async () => {
    const job = captureBulk(
      'Purge',
      [
        item('a', { deleted: true }),
        item('b', {
          deleted: true,
          seriesFamily: { segmentId: 'segment', count: 6, trashedAtMs: 42 },
        }),
        item('c', { deleted: true }),
      ],
      ids(),
    );
    const calls: Command[][] = [];
    const operation = new BulkOperation(vi.fn(), undefined, async (id, commands) => {
      expect(id).toBe(job.id);
      calls.push(commands);
      return calls.length === 1
        ? [{ status: 'Applied' }]
        : [{ status: 'Rejected', errorCode: 'STALE_REVISION' }, { status: 'Applied' }];
    });
    await expect(operation.run(job)).rejects.toThrow();
    expect(operation.progress).toMatchObject({ confirmed: 1, pending: 2 });
    await operation.run(job);
    expect(calls[1]).toEqual(calls[0].slice(1));
    expect(calls[1][0]).toEqual({
      kind: 'PurgeSeries',
      segmentId: 'segment',
      expectedRevision: 7,
      operationId: job.entries[1].operationId,
    });
    expect(operation.progress).toMatchObject({ confirmed: 2, pending: 0, rejected: 1 });
  });
  it.each([51, 151])(
    'keeps the first 50 of %i matches and retries only child 17',
    async (total) => {
      const matches = Array.from({ length: total }, (_, index) =>
        item(String(index + 1), { title: 'Same title', eventStartMs: 100 }),
      );
      const first = { items: matches.slice(0, 50) };
      const selected = new Set(loadedRecords([first]).map((row) => row.id));
      const loaded = loadedRecords([first, { items: matches.slice(49, 100) }]);
      expect(loaded.length).toBe(Math.min(total, 100));
      expect(selected.has('51')).toBe(false);
      const job = captureBulk(
        'Delete',
        loaded.filter((row) => selected.has(row.id)),
        ids(),
      );
      const calls: Command[] = [];
      const effects = new Set<string>();
      let loseReply = true;
      const operation = new BulkOperation(async (command) => {
        calls.push(command);
        effects.add(command.operationId);
        if ('occurrenceId' in command && command.occurrenceId === '17' && loseReply) {
          loseReply = false;
          throw new Error('Reply lost after commit');
        }
        return { status: 'Applied' };
      });
      await expect(operation.run(job)).rejects.toThrow('Reply lost');
      expect(operation.progress).toMatchObject({ confirmed: 16, pending: 34 });
      expect(calls).toHaveLength(17);
      await operation.run(job);
      expect(calls).toEqual(
        [...job.entries.slice(0, 17), ...job.entries.slice(16)].map((entry) => ({
          kind: 'Delete',
          occurrenceId: entry.id,
          expectedRevision: entry.revision,
          operationId: entry.operationId,
        })),
      );
      expect(effects.size).toBe(50);
      expect(new Set(job.entries.map((entry) => entry.id))).toEqual(selected);
    },
  );
  it('deduplicates the selection and freezes each native identity/revision before work', () => {
    const original = item('a'),
      job = captureBulk(
        'Reopen',
        [original, original, item('b', { completed: false, skipped: true })],
        ids(),
      );
    original.title = 'later title';
    original.revision++;
    expect(job.entries).toHaveLength(2);
    expect(job.entries[0]).toMatchObject({
      id: 'a',
      title: 'a',
      revision: 7,
      operationId: 'operation-2',
    });
    expect(new Set([job.id, ...job.entries.map((entry) => entry.operationId)]).size).toBe(3);
    expect(Object.isFrozen(job.entries[0])).toBe(true);
  });
  it('rejects an empty or ineligible mixed selection before issuing any native operation', () => {
    expect(() => captureBulk('Reopen', [], ids())).toThrow('Select at least one');
    expect(() =>
      captureBulk('Delete', [item('a'), item('b', { completed: false })], ids()),
    ).toThrow('selection changed');
    expect(() => captureBulk('UndoDelete', [item('a')], ids())).toThrow('selection changed');
    expect(() => captureBulk('Reopen', [item('a', { deleted: true })], ids())).toThrow(
      'selection changed',
    );
    const routine = item('dated', { routine: {} as NonNullable<Occurrence['routine']> });
    expect(() => captureBulk('Reopen', [item('a'), routine], ids())).toThrow('selection changed');
    expect(captureBulk('Delete', [routine], ids()).entries[0].id).toBe('dated');
    expect(() => captureBulk('Reopen', [item('a')], () => 'duplicate')).toThrow('identify');
  });
  it('coalesces rapid presses and serializes children without widening the captured set', async () => {
    let release!: (result: CommandResult) => void;
    const perform = vi
      .fn<(command: Command) => Promise<CommandResult>>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      )
      .mockResolvedValue({ status: 'Applied' });
    const operation = new BulkOperation(perform),
      job = captureBulk('Reopen', [item('a'), item('b')], ids());
    const first = operation.run(job),
      second = operation.run(captureBulk('Delete', [item('c')], ids()));
    expect(second).toBe(first);
    expect(perform).toHaveBeenCalledTimes(1);
    release({ status: 'Applied' });
    await first;
    expect(
      perform.mock.calls.map(([command]) => [
        command.kind,
        'occurrenceId' in command ? command.occurrenceId : '',
      ]),
    ).toEqual([
      ['Reopen', 'a'],
      ['Reopen', 'b'],
    ]);
    expect(operation.progress).toMatchObject({ confirmed: 2, pending: 0 });
  });
  it('pauses a lost reply and retries that exact committed child before unattempted children', async () => {
    const receipts = new Set<string>(),
      mutations: string[] = [],
      calls: Command[] = [];
    const perform = async (command: Command): Promise<CommandResult> => {
      calls.push(command);
      if (!receipts.has(command.operationId)) {
        receipts.add(command.operationId);
        mutations.push('occurrenceId' in command ? command.occurrenceId : '');
        if (('occurrenceId' in command ? command.occurrenceId : '') === 'b')
          throw new Error('Reply lost after commit');
      }
      return { status: 'Applied' };
    };
    const operation = new BulkOperation(perform),
      job = captureBulk('Reopen', [item('a'), item('b'), item('c')], ids());
    await expect(operation.run(job)).rejects.toThrow('Reply lost');
    expect(operation.progress).toMatchObject({ confirmed: 1, pending: 2 });
    operation.clear();
    expect(operation.job).toBe(job);
    await operation.run(captureBulk('Delete', [item('other')], ids()));
    expect(calls.map((command) => ('occurrenceId' in command ? command.occurrenceId : ''))).toEqual(
      ['a', 'b', 'b', 'c'],
    );
    expect(calls[1]).toEqual(calls[2]);
    expect(mutations).toEqual(['a', 'b', 'c']);
    expect(operation.progress).toMatchObject({ confirmed: 3, pending: 0 });
  });
  it('holds 50 selections through a lost reply and releases them with only confirmed IDs removed', async () => {
    const job = captureBulk(
      'Delete',
      Array.from({ length: 50 }, (_, i) => item(String(i + 1))),
      ids(),
    );
    const calls: Command[] = [];
    const operation = new BulkOperation(async (command) => {
      calls.push(command);
      if (calls.length === 17) throw new Error('lost');
      return { status: calls.length === 18 ? 'Rejected' : 'Applied' };
    });
    await expect(operation.run(job)).rejects.toThrow('lost');
    expect(settledBulkRemovals(job, operation.outcomes)).toBeUndefined();
    expect(operation.progress).toMatchObject({ confirmed: 16, pending: 34 });
    await operation.run(job);
    expect(calls[16]).toEqual(calls[17]);
    expect(settledBulkRemovals(job, operation.outcomes)).toEqual(
      new Set(job.entries.map((entry) => entry.id).filter((id) => id !== '17')),
    );
    expect(operation.outcomes[16].result.status).toBe('Rejected');
  });
  it('counts definitive rejections separately and retains their reasons while continuing the batch', async () => {
    const perform = vi
      .fn<(command: Command) => Promise<CommandResult>>()
      .mockResolvedValueOnce({
        status: 'Rejected',
        errorCode: 'STALE_REVISION',
        errorMessage: 'Reminder changed.',
      })
      .mockResolvedValueOnce({ status: 'Blocked' })
      .mockResolvedValueOnce({ status: 'Pending' });
    const operation = new BulkOperation(perform);
    await operation.run(captureBulk('Reopen', [item('a'), item('b'), item('c')], ids()));
    expect(operation.progress).toEqual({
      total: 3,
      confirmed: 2,
      rejected: 1,
      pending: 0,
      deliveryProblems: 2,
    });
    expect(operation.outcomes[0].result.errorMessage).toBe('Reminder changed.');
    operation.clear();
    expect(operation.job).toBeUndefined();
  });
  it('retains a rejection and a delivery warning through repeated uncertainty', async () => {
    const perform = vi
      .fn<(command: Command) => Promise<CommandResult>>()
      .mockResolvedValueOnce({ status: 'Rejected', errorCode: 'STALE_REVISION' })
      .mockResolvedValueOnce({ status: 'Pending' })
      .mockRejectedValueOnce(new Error('First reply lost'))
      .mockRejectedValueOnce(new Error('Second reply lost'))
      .mockResolvedValue({ status: 'Applied' });
    const job = captureBulk('Reopen', [item('a'), item('b'), item('c'), item('d')], ids());
    const operation = new BulkOperation(perform);
    await expect(operation.run(job)).rejects.toThrow('First reply lost');
    await expect(operation.run(job)).rejects.toThrow('Second reply lost');
    expect(operation.progress).toMatchObject({
      confirmed: 1,
      rejected: 1,
      pending: 2,
      deliveryProblems: 1,
    });
    await operation.run(job);
    await operation.run(job);
    expect(perform.mock.calls[2]).toEqual(perform.mock.calls[3]);
    expect(perform.mock.calls[2]).toEqual(perform.mock.calls[4]);
    expect(perform).toHaveBeenCalledTimes(6);
    expect(operation.outcomes.map((outcome) => outcome.result.status)).toEqual([
      'Rejected',
      'Pending',
      'Applied',
      'Applied',
    ]);
  });
  it('restores only deleted items using captured revisions and independent receipt identities', async () => {
    const perform = vi
      .fn<(command: Command) => Promise<CommandResult>>()
      .mockResolvedValue({ status: 'Applied' });
    const operation = new BulkOperation(perform),
      job = captureBulk(
        'UndoDelete',
        [
          item('a', { deleted: true }),
          item('b', { deleted: true, completed: false, skipped: true }),
        ],
        ids(),
      );
    await operation.run(job);
    expect(perform.mock.calls.map(([command]) => command)).toEqual(
      job.entries.map((entry) => ({
        kind: 'UndoDelete',
        occurrenceId: entry.id,
        expectedRevision: entry.revision,
        operationId: entry.operationId,
      })),
    );
  });
  it('permanently deletes only captured Trash items and retries an unknown child exactly', async () => {
    expect(() => captureBulk('Purge', [item('active')], ids())).toThrow('selection changed');
    const job = captureBulk(
      'Purge',
      [item('a', { deleted: true, completed: false }), item('b', { deleted: true })],
      ids(),
    );
    const calls: Command[] = [],
      receipts = new Set<string>();
    const operation = new BulkOperation(async (command) => {
      calls.push(command);
      if (!receipts.has(command.operationId)) {
        receipts.add(command.operationId);
        if (('occurrenceId' in command ? command.occurrenceId : '') === 'b')
          throw new Error('Reply lost after purge');
      }
      return { status: 'Applied' };
    });
    await expect(operation.run(job)).rejects.toThrow('Reply lost');
    expect(operation.progress).toMatchObject({ confirmed: 1, pending: 1 });
    await operation.run(job);
    expect(calls.map((command) => ('occurrenceId' in command ? command.occurrenceId : ''))).toEqual(
      ['a', 'b', 'b'],
    );
    expect(calls[1]).toEqual(calls[2]);
    expect(calls.every((command) => command.kind === 'Purge')).toBe(true);
    expect(bulkSummary(job, operation.progress)).toBe('2 of 2 permanently deleted.');
  });
  it('restores a mixed Trash selection using family commands for routines and occurrence commands for reminders', async () => {
    const routine = item('weekly', {
      deleted: true,
      routineFamily: { id: 'weekly', revision: 14 } as NonNullable<Occurrence['routineFamily']>,
    });
    const perform = vi
      .fn<(command: Command) => Promise<CommandResult>>()
      .mockResolvedValue({ status: 'Applied' });
    const operation = new BulkOperation(perform);
    await operation.run(
      captureBulk('UndoDelete', [routine, item('ordinary', { deleted: true })], ids()),
    );
    expect(perform.mock.calls[0][0]).toMatchObject({
      kind: 'RestoreRoutine',
      routineId: 'weekly',
      expectedRevision: 14,
    });
    expect(perform.mock.calls[1][0]).toMatchObject({
      kind: 'UndoDelete',
      occurrenceId: 'ordinary',
      expectedRevision: 7,
    });
  });
  it('requires review when a selected record disappears or its target revision changes', () => {
    const captured = item('a');
    expect(sameBulkTarget(captured, { ...captured })).toBe(true);
    expect(sameBulkTarget(captured, undefined)).toBe(false);
    expect(sameBulkTarget(captured, { ...captured, revision: captured.revision + 1 })).toBe(false);
  });
});

it('does not widen 49 selected identities when another page arrives or a revision changes', () => {
  const first = Array.from({ length: 50 }, (_, i) => item(String(i)));
  const selected = first.slice(1);
  const job = captureBulk('Delete', selected, ids());
  const refreshed = [...first, item('50')];
  refreshed[17] = item('17', { revision: 8 });
  expect(job.entries.map((entry) => entry.id)).toEqual(selected.map((entry) => entry.id));
  expect(job.entries).toHaveLength(49);
  expect(job.entries[16].revision).toBe(7);
  expect(sameBulkTarget(selected[16], refreshed[17])).toBe(false);
});
