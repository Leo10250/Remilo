import { describe, expect, it, vi } from 'vitest';
import type { CommandResult } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { testAlarmClock, TestAlarmOperation } from './test-alarm';

it('retries a pending native registration with the original operation ID', async () => {
  const schedule = vi
    .fn()
    .mockResolvedValueOnce({ status: 'Pending' })
    .mockResolvedValueOnce({ status: 'Scheduled' });
  const id = vi.fn(() => 'pending-test');
  const operation = new TestAlarmOperation({ id, schedule });
  await operation.run();
  expect(operation.pending).toBe(true);
  await operation.run();
  expect(operation.pending).toBe(false);
  expect(id).toHaveBeenCalledTimes(1);
  expect(schedule.mock.calls).toEqual([['pending-test'], ['pending-test']]);
});

describe('identified native Test alarm', () => {
  it('retains the same identity after a lost reply, then allocates a new deliberate test', async () => {
    let next = 0;
    const schedule = vi
      .fn<(id: string) => Promise<CommandResult>>()
      .mockRejectedValueOnce(new Error('Reply lost'))
      .mockResolvedValueOnce({ status: 'Applied', retry: true })
      .mockResolvedValueOnce({ status: 'Scheduled' });
    const operation = new TestAlarmOperation({ id: () => `test-${++next}`, schedule });
    await expect(operation.run()).rejects.toThrow('Reply lost');
    expect(operation.pending).toBe(true);
    await operation.run();
    expect(operation.pending).toBe(false);
    await operation.run();
    expect(schedule.mock.calls.map(([id]) => id)).toEqual(['test-1', 'test-1', 'test-2']);
  });
  it('coalesces simultaneous presses and releases definitive rejection', async () => {
    let resolve!: (result: CommandResult) => void;
    const schedule = vi.fn(
      () =>
        new Promise<CommandResult>((done) => {
          resolve = done;
        }),
    );
    const operation = new TestAlarmOperation({ id: () => 'test-1', schedule });
    const first = operation.run();
    expect(operation.run()).toBe(first);
    expect(schedule).toHaveBeenCalledTimes(1);
    resolve({ status: 'Rejected', errorCode: 'INVALID_OPERATION_ID' });
    await first;
    expect(operation.pending).toBe(false);
  });
});

it('displays the confirmed native target after a minute boundary with seconds', () => {
  const at = Date.UTC(2027, 0, 1, 13, 29, 54) + 15000;
  expect(testAlarmClock(at, 'en-US', false, 'UTC')).toMatch(/1:30:09. PM|1:30:09\sPM/);
  expect(testAlarmClock(at, 'zh-CN', true, 'UTC')).toBe('13:30:09');
});
