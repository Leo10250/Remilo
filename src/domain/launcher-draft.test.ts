import { expect, it, vi } from 'vitest';
import { LauncherDraft } from './launcher-draft';

const unlocked = { unlocked: true, activeSessionId: '' };
const read = async () => unlocked;
const clear = () => false;

it('waits for the initial dock, coalesces repeated arrivals and accepts a new visit after Back', async () => {
  const gate = new LauncherDraft();
  const open = vi.fn();
  const available = () => true;
  const wake = vi.fn();
  const stop = gate.onAttach(wake);
  expect(gate.attached).toBe(false);
  const leave = gate.attach({ available, open });
  expect(wake).toHaveBeenCalledOnce();
  expect(gate.attached).toBe(true);
  stop();
  await Promise.all([gate.request(read, clear), gate.request(read, clear)]);
  await gate.request(read, clear);
  expect(open).toHaveBeenCalledOnce();
  leave();
  await gate.request(read, clear);
  gate.attach({ available, open });
  expect(open).toHaveBeenCalledOnce();
  await gate.request(read, clear);
  expect(open).toHaveBeenCalledTimes(2);
  expect(wake).toHaveBeenCalledOnce();
});

it('respects the dock guard, confirmations, nested sheets and unavailable or ringing sessions', async () => {
  const gate = new LauncherDraft();
  let enabled = false;
  const open = vi.fn();
  gate.attach({ open, available: () => enabled });
  const probe = vi.fn(read);
  await gate.request(probe, clear);
  enabled = true;
  await gate.request(probe, () => true);
  const outer = gate.holdSheet();
  const inner = gate.holdSheet();
  inner();
  await gate.request(probe, clear);
  outer();
  expect(probe).not.toHaveBeenCalled();
  await gate.request(async () => ({ ...unlocked, unlocked: false }), clear);
  await gate.request(async () => ({ ...unlocked, activeSessionId: 'ringing' }), clear);
  await gate.request(async () => {
    throw new Error('unavailable');
  }, clear);
  expect(open).not.toHaveBeenCalled();
  await gate.request(read, clear);
  expect(open).toHaveBeenCalledOnce();
});

it.each(['blur', 'destination', 'sheet', 'command', 'confirmation', 'background'])(
  'drops a stale read on %s, even if another dock is ready',
  async (change) => {
    const gate = new LauncherDraft();
    const open = vi.fn();
    let blocked = false,
      available = true;
    const detach = gate.attach({ open, available: () => available });
    const pending = gate.request(read, () => blocked);
    if (change === 'blur') detach();
    if (change === 'destination') {
      detach();
      gate.attach({ open, available: () => true });
    }
    if (change === 'sheet') gate.holdSheet()();
    if (change === 'command') available = false;
    if (change === 'confirmation') blocked = true;
    if (change === 'background') gate.invalidate();
    await pending;
    expect(open).not.toHaveBeenCalled();
  },
);
