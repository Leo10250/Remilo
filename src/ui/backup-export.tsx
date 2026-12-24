import { File } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { BackupSaveStatus } from '../../modules/remilo-alarm/src/RemiloAlarmModule';
import type { HandoffTicket } from '../domain/handoff';
import { useTranslation } from '../localization/react';
import { ActionFeedback, Button, Copy, RowSupport, SettingRow } from './components';
import { useAppearanceConfirmation } from './confirmation';
import { useRevealInput } from './form-viewport';
import { usePageHandoff } from './handoff';
import { engine, nativeAvailable } from './native';
import { restoreControlFocus } from './route-focus';
import { space } from './tokens';

type Operation = 'prepare' | 'share' | 'save';
type Prepared = { file: File; bytes: number; previous?: boolean };
type Result = {
  status:
    | 'createFailed'
    | 'expired'
    | 'idle'
    | 'ready'
    | 'unavailable'
    | 'shareFailed'
    | 'returned'
    | BackupSaveStatus;
  prepared?: Prepared;
};

const feedback = {
  idle: undefined,
  prepare: { key: 'm_580447a9d871', tone: 'muted' },
  share: { key: 'm_7f84c3c63516', tone: 'muted' },
  save: { key: 'backup_saving_copy', tone: 'muted' },
  ready: { key: 'backup_ready', tone: 'success' },
  createFailed: { key: 'm_ce0a2a599e4d', tone: 'danger' },
  expired: { key: 'backup_expired', tone: 'warning' },
  unavailable: { key: 'm_0798a52ef16b', tone: 'warning' },
  shareFailed: { key: 'm_81d4cad2c628', tone: 'danger' },
  returned: { key: 'm_c764a0c6727b', tone: 'muted' },
  saved: { key: 'backup_copy_saved', tone: 'success' },
  cancelled: { key: 'backup_copy_cancelled', tone: 'muted' },
  expiredAfterPicker: { key: 'backup_copy_expired', tone: 'warning' },
  saveUnavailable: { key: 'backup_copy_picker_unavailable', tone: 'warning' },
  providerUnavailable: { key: 'backup_copy_provider_unavailable', tone: 'warning' },
  writeFailed: { key: 'backup_copy_write_failed', tone: 'danger' },
  closeFailed: { key: 'backup_copy_close_failed', tone: 'warning' },
  saveInterrupted: { key: 'backup_copy_interrupted', tone: 'warning' },
} as const;

export function useBackupExport() {
  const t = useTranslation();
  const confirm = useAppearanceConfirmation();
  const [result, setResult] = useState<Result>();
  const [operation, setOperation] = useState<Operation>();
  const running = useRef<Operation | undefined>(undefined);
  const { scope, commit } = usePageHandoff(() => setOperation(running.current));
  const [interrupted, setInterrupted] = useState(false);
  useEffect(() => {
    if (!nativeAvailable) return;
    let mounted = true;
    void engine()
      .wasBackupSaveInterrupted()
      .then(
        (value) => {
          if (mounted && !running.current) setInterrupted(value);
        },
        () => {},
      );
    return () => {
      mounted = false;
    };
  }, []);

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
      const previous = result?.prepared && { ...result.prepared, previous: true };
      setResult(previous ? { status: 'idle', prepared: previous } : undefined);
      try {
        const { uri, bytes } = await engine().prepareBackupExport();
        return { status: 'ready', prepared: { file: new File(uri), bytes } };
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
  const save = () => {
    const prepared = result?.prepared;
    if (!prepared) return;
    return run('save', async (ticket) => {
      try {
        if (!prepared.file.exists) return { status: 'expired' };
        if (!scope.markOpened(ticket)) return;
        setResult({ status: 'idle', prepared });
        const status = await engine().saveBackupCopy(prepared.file.uri, prepared.bytes);
        if (status === 'expiredAfterPicker') return { status };
        if (status === 'saved') commit(ticket, () => setInterrupted(false));
        return { status, prepared };
      } catch {
        return { status: 'saveInterrupted', prepared };
      }
    });
  };
  return {
    operation,
    result,
    request,
    create,
    share,
    save,
    interrupted,
    isRunning: () => !!running.current,
    scope,
  };
}

export function BackupExportRow({ backup }: { backup: ReturnType<typeof useBackupExport> }) {
  const t = useTranslation();
  const { operation, result, request, create, share, save, interrupted, scope } = backup;
  const panel = useRef<View>(null);
  const action = useRef<View>(null);
  const shareAction = useRef<View>(null);
  const returnToShare = useRef(false);
  const reveal = useRevealInput();
  useEffect(() => {
    if (!operation && (!result || result.status === 'idle')) return;
    // A new result can fall below the viewport, especially at large text sizes.
    const frame = requestAnimationFrame(() => {
      panel.current?.measureInWindow((_x, top, _width, height) => {
        if (!scope.active()) return;
        reveal(top, top + height);
        const target = returnToShare.current
          ? (shareAction.current ?? action.current)
          : action.current;
        if (!operation && target) restoreControlFocus(target);
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [operation, result, reveal, scope]);

  const retry = result?.status === 'createFailed';
  const expired = result?.status === 'expired' || result?.status === 'expiredAfterPicker';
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
        {interrupted && result?.status !== 'saveInterrupted' && (
          <ActionFeedback message={t('backup_copy_interrupted')} tone="warning" />
        )}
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
                  label={t(result.prepared.previous ? 'backup_save_previous' : 'backup_save_copy')}
                  variant={retry ? 'outlined' : 'primary'}
                  onPress={() => {
                    returnToShare.current = false;
                    void save();
                  }}
                />
                <Button
                  buttonRef={shareAction}
                  label={shareLabel}
                  accessibilityHint={t('backup_temporary')}
                  variant="outlined"
                  onPress={() => {
                    returnToShare.current = true;
                    void share();
                  }}
                />
              </>
            )}
          </View>
        )}
      </RowSupport>
    </View>
  );
}
