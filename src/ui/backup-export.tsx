import { File } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { HandoffTicket } from '../domain/handoff';
import { useTranslation } from '../localization/react';
import { ActionFeedback, Button, Copy, RowSupport, SettingRow } from './components';
import { useAppearanceConfirmation } from './confirmation';
import { useRevealInput } from './form-viewport';
import { usePageHandoff } from './handoff';
import { engine, nativeAvailable } from './native';
import { restoreControlFocus } from './route-focus';
import { space } from './tokens';

type Operation = 'prepare' | 'share';
type Prepared = { file: File; previous?: boolean };
type Result =
  | { status: 'createFailed'; prepared?: Prepared }
  | { status: 'expired'; prepared?: undefined }
  | { status: 'idle' | 'ready' | 'unavailable' | 'shareFailed' | 'returned'; prepared: Prepared };

const feedback = {
  idle: undefined,
  prepare: { key: 'm_580447a9d871', tone: 'muted' },
  share: { key: 'm_7f84c3c63516', tone: 'muted' },
  ready: { key: 'backup_ready', tone: 'success' },
  createFailed: { key: 'm_ce0a2a599e4d', tone: 'danger' },
  expired: { key: 'backup_expired', tone: 'warning' },
  unavailable: { key: 'm_0798a52ef16b', tone: 'warning' },
  shareFailed: { key: 'm_81d4cad2c628', tone: 'danger' },
  returned: { key: 'm_c764a0c6727b', tone: 'muted' },
} as const;

export function useBackupExport() {
  const t = useTranslation();
  const confirm = useAppearanceConfirmation();
  const [result, setResult] = useState<Result>();
  const [operation, setOperation] = useState<Operation>();
  const running = useRef<Operation | undefined>(undefined);
  const { scope, commit } = usePageHandoff(() => setOperation(running.current));

  const run = async (
    next: Operation,
    task: (ticket: HandoffTicket) => Promise<Result | undefined>,
  ) => {
    if (running.current) return;
    const ticket = scope.capture();
    if (!scope.canLaunch(ticket)) return;
    running.current = next;
    setOperation(next);
    try {
      const outcome = await task(ticket);
      if (outcome) commit(ticket, () => setResult(outcome));
    } finally {
      running.current = undefined;
      if (scope.active()) setOperation(undefined);
    }
  };

  const create = () =>
    run('prepare', async () => {
      // An interrupted preparation may never publish a result. Retire the old
      // success message now, keeping its file explicitly labeled as previous.
      const file = result?.prepared?.file;
      const previous = file && { file, previous: true };
      setResult(previous ? { status: 'idle', prepared: previous } : undefined);
      try {
        const { uri } = await engine().prepareBackupExport();
        return { status: 'ready', prepared: { file: new File(uri) } };
      } catch {
        return { status: 'createFailed', prepared: previous };
      }
    });
  const request = () => {
    if (running.current || !scope.active()) return;
    confirm(t('backup_create_title'), t('backup_create_message'), [
      { text: t('m_19766ed6ccb2'), style: 'cancel' },
      { text: t('backup_create'), onPress: create },
    ]);
  };
  const share = () => {
    const prepared = result?.prepared;
    if (!prepared) return;
    return run('share', async (ticket) => {
      setResult({ status: 'idle', prepared });
      try {
        const available = await Sharing.isAvailableAsync();
        if (!scope.canLaunch(ticket)) return;
        if (!prepared.file.exists) return { status: 'expired' };
        if (!available) return { status: 'unavailable', prepared };
        if (!scope.markOpened(ticket)) return;
        await Sharing.shareAsync(prepared.file.uri, {
          mimeType: 'application/zip',
          dialogTitle: t('m_746212ed7cd6'),
        });
        return { status: 'returned', prepared };
      } catch {
        return { status: 'shareFailed', prepared };
      }
    });
  };
  return { operation, result, request, create, share, isRunning: () => !!running.current, scope };
}

export function BackupExportRow({ backup }: { backup: ReturnType<typeof useBackupExport> }) {
  const t = useTranslation();
  const { operation, result, request, create, share, scope } = backup;
  const panel = useRef<View>(null);
  const action = useRef<View>(null);
  const reveal = useRevealInput();
  useEffect(() => {
    if (!operation && (!result || result.status === 'idle')) return;
    // A new result can fall below the viewport, especially at large text sizes.
    const frame = requestAnimationFrame(() => {
      panel.current?.measureInWindow((_x, top, _width, height) => {
        if (!scope.active()) return;
        reveal(top, top + height);
        if (!operation && action.current) restoreControlFocus(action.current);
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [operation, result, reveal, scope]);

  const retry = result?.status === 'createFailed';
  const expired = result?.status === 'expired';
  const status = operation ?? result?.status;
  const notice = status && feedback[status];
  const shareLabel = result?.prepared?.previous
    ? t('backup_share_previous')
    : result?.status === 'returned'
      ? t('m_6b88c0d8044d')
      : t('backup_share');
  return (
    <View>
      <SettingRow
        intent="action"
        icon="upload"
        label={t('m_d6dfd0f08280')}
        description={t('ui_export_backup_description')}
        disabled={!!operation || !nativeAvailable}
        onPress={request}
      />
      <RowSupport>
        <Copy muted size={14}>
          {t('ui_export_backup_privacy')}
        </Copy>
        {status && (
          <View ref={panel} collapsable={false} style={{ gap: space.sm }}>
            {notice && (
              <ActionFeedback loading={!!operation} message={t(notice.key)} tone={notice.tone} />
            )}
            {!operation && (retry || expired) && (
              <Button
                buttonRef={action}
                label={retry ? t('backup_retry') : t('backup_create')}
                onPress={retry ? create : request}
              />
            )}
            {!operation && result?.prepared && (
              <>
                <Copy muted size={14}>
                  {t('backup_temporary')}
                </Copy>
                <Button
                  buttonRef={retry ? undefined : action}
                  label={shareLabel}
                  accessibilityHint={t('backup_temporary')}
                  variant={retry ? 'outlined' : 'primary'}
                  onPress={share}
                />
              </>
            )}
          </View>
        )}
      </RowSupport>
    </View>
  );
}
