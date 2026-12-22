import { it, expect, vi } from 'vitest';
import { confirmationActions, ConfirmationState } from './confirmation-state';
it.each([
  ['neutral', 'neutral'],
  ['destructive', 'danger'],
  ['default', 'primary'],
] as const)('keeps original callback identities after stacking a %s action', (style, variant) => {
  const commit = vi.fn(),
    cancel = vi.fn();
  const state = new ConfirmationState();
  state.present(Symbol(), 'Review', undefined, [
    { style: 'cancel', onPress: cancel },
    { style, onPress: commit },
  ]);
  const entry = state.getSnapshot()!;
  const actions = confirmationActions(state.content(entry).buttons);
  expect(actions.map((a) => [a.index, a.variant])).toEqual([
    [1, variant],
    [0, 'outlined'],
  ]);
  state.choose(entry.id, actions[0].index);
  state.choose(entry.id, actions[0].index);
  expect(commit).toHaveBeenCalledOnce();
  expect(cancel).not.toHaveBeenCalled();
});
