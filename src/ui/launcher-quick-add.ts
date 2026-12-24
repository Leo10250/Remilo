import { useEffect } from 'react';
import { useSegments } from 'expo-router';
import { AppState } from 'react-native';
import Alarm from '../../modules/remilo-alarm/src/RemiloAlarmModule';
import { launcherDraft } from '../domain/launcher-draft';
import { confirmations } from './confirmation-state';
import { postponeOwnsPresentation } from './postpone-host';
import { historyOperationPending } from './bulk-actions';

/** Intake is independent of URLs and never redirects an existing route. */
export function LauncherQuickAdd() {
  const segments = useSegments();
  const inShell = !segments.length || segments[0] === '(shell)';
  useEffect(() => {
    const source = Alarm;
    if (!source) return;
    let active = AppState.currentState === 'active';
    const receive = () => {
      // Cold launch waits for the dock's actual registration, even after a startup retry.
      // A child (including an open editor) consumes the request without navigating.
      if (!active || (inShell && !launcherDraft.attached) || !source.takeQuickAdd() || !inShell)
        return;
      void launcherDraft.request(
        () => source.getCapabilities(),
        () =>
          !active ||
          !!confirmations.getSnapshot() ||
          postponeOwnsPresentation() ||
          historyOperationPending(),
      );
    };
    const signal = source.addListener('onQuickAdd', receive);
    const app = AppState.addEventListener('change', (state) => {
      active = state === 'active';
      if (active) receive();
      else launcherDraft.invalidate();
    });
    const stop = launcherDraft.onAttach(receive);
    receive();
    return () => {
      active = false;
      stop();
      signal.remove();
      app.remove();
      launcherDraft.invalidate();
    };
  }, [inShell]);
  return null;
}
