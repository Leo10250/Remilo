import { rememberConfirmationFocus } from '../ui/confirmation-state';
import { queryRefresh } from '../domain/query-refresh';
import { errorText } from '../localization';
import { useLocalizedState, useTranslation } from '../localization/react';

import { useQueryClient } from '@tanstack/react-query';
import { usePreventRemove } from 'expo-router/react-navigation';
import { router, useLocalSearchParams } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import type { ImportPreview } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { backupDisplayName, RestoreOperation } from '../domain/restore';
import { retainedOriginParams, type OriginParams } from '../domain/navigation';
import { BackupContentsDisclosure } from '../ui/backup-contents';
import {
  ActionFeedback,
  ActionPair,
  BottomActionBar,
  Button,
  Choice,
  ConnectedGroup,
  Copy,
  Icon,
  ReadOnlyRow,
  RowSupport,
  SectionStack,
  SettingRow,
} from '../ui/components';
import { engine, nativeAvailable } from '../ui/native';
import { useAppearanceHold, useFontScaleOverride } from '../ui/theme';
import { useAppearanceConfirmation } from '../ui/confirmation';
import { SecondaryPage } from '../ui/secondary-page';
import { space } from '../ui/tokens';

type PreparedPreview = ImportPreview & { imageCount: number; fileName: string };

export default function Backup() {
  'use no memo';
  const t = useTranslation();
  const params = useLocalSearchParams<OriginParams>();
  const client = useQueryClient();
  const confirm = useAppearanceConfirmation();
  const [phase, setPhase] = useState<'idle' | 'reading' | 'restoring'>('idle');
  const working = useRef(false);
  const [json, setJson] = useState('');
  const [preview, setPreview] = useState<PreparedPreview | null>(null);
  const [copies, setCopies] = useState<string[]>([]);
  const [previewLimit, setPreviewLimit] = useState(25);
  const [uncertain, setUncertain] = useState(false);
  const [fileError, setFileError] = useLocalizedState('');
  const [feedback, setFeedback] = useLocalizedState<{
    message: string;
    tone: 'success' | 'warning' | 'danger';
  }>();
  const [operation] = useState(
    () =>
      new RestoreOperation({
        id: () => engine().createOperationId(),
        restore: (job) => engine().applyPreparedImport(job.json, job.copies, job.operationId),
      }),
  );
  const stagedHandle = useRef(json);
  useEffect(() => {
    stagedHandle.current = json;
  }, [json]);
  useEffect(
    () => () => {
      if (stagedHandle.current && !operation.pending)
        void engine()
          .releasePreparedImport(stagedHandle.current)
          .catch(() => {});
    },
    [operation],
  );
  const { height, width, fontScale } = useWindowDimensions();
  const nameBudget = Math.max(
    10,
    Math.floor((width - 60) / (10 * Math.max(fontScale, useFontScaleOverride()))),
  );
  const displayName = backupDisplayName(preview?.fileName ?? '', nameBudget);
  const fileMessage = fileError ? 'file_retained' : 'file_current';
  const busy = phase !== 'idle';
  useAppearanceHold(busy || uncertain);
  usePreventRemove(busy || uncertain, () => {
    confirm(
      phase === 'reading' ? t('m_2fb20e11e66c') : t('m_9e03078b573e'),
      phase === 'reading' ? t('m_6ec07536b633') : t('m_1eec03248b74'),
    );
  });
  const choose = async () => {
    if (working.current || operation.pending) return;
    working.current = true;
    setPhase('reading');
    try {
      const selected = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        type: ['application/json', 'application/zip', 'text/plain', 'application/octet-stream'],
      });
      if (selected.canceled) return;
      const asset = selected.assets[0];
      const next = await engine().prepareBackupImport(asset.uri);
      if (json) void engine().releasePreparedImport(json);
      setFeedback(undefined);
      setJson(next.handle);
      setFileError('');
      setPreview({ ...next, fileName: asset.name });
      setCopies([]);
      setPreviewLimit(25);
    } catch {
      setFileError(preview ? t('m_8244869b563b') : t('m_3370f7ef5943'));
    } finally {
      working.current = false;
      setPhase('idle');
    }
  };
  const restore = async () => {
    if (working.current || !preview) return;
    working.current = true;
    setPhase('restoring');
    setFileError('');
    setFeedback(undefined);
    try {
      const result = await operation.run(json, copies);
      void engine().releasePreparedImport(json);
      setUncertain(false);
      setFeedback({
        message: result.retry
          ? t('m_3484304627a9')
          : t('m_a43a0dc77b1e', {
              arg0: String(result.added ?? 0),
              arg1: String(result.preserved ?? 0),
              arg2: String(result.blocked ? t('m_e6230f66090b') : ''),
            }),
        tone: result.blocked ? 'warning' : 'success',
      });
      setPreview(null);
      setJson('');
      setCopies([]);
      queryRefresh(client).request();
    } catch (error) {
      const pending = operation.pending;
      setUncertain(pending);
      setFeedback({
        message: pending ? t('m_83103fdb49c3') : errorText(error, t('m_bcfd006179ec')),
        tone: pending ? 'warning' : 'danger',
      });
    } finally {
      working.current = false;
      setPhase('idle');
    }
  };
  return (
    <SecondaryPage
      title={t('m_6da1c554212c')}
      onBack={() =>
        router.canGoBack()
          ? router.back()
          : router.replace({ pathname: '/settings', params: retainedOriginParams(params) })
      }
      footer={
        preview ? (
          <BottomActionBar>
            <View style={{ flex: 1, gap: space.sm }}>
              <ScrollView
                key={String(!!fileError) + String(uncertain) + json}
                style={{ maxHeight: Math.max(64, height * 0.2) }}
                keyboardShouldPersistTaps="handled"
              >
                {!!fileError && <ActionFeedback tone="danger" message={t('file_failed')} />}

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t(fileMessage, { name: preview.fileName })}
                  onPress={(event) => {
                    rememberConfirmationFocus(event.currentTarget);
                    confirm(t('ui_backup_file'), t(fileMessage, { name: preview.fileName }));
                  }}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    gap: space.sm,
                    minHeight: 48,
                    alignItems: 'center',
                    opacity: pressed ? 0.6 : 1,
                  })}
                >
                  <View style={{ flex: 1 }}>
                    <Copy muted size={14}>
                      {t(fileMessage, { name: displayName })}
                    </Copy>
                  </View>
                  <Icon name="info" size={20} />
                </Pressable>
                {(phase === 'restoring' || uncertain || feedback) && (
                  <ActionFeedback
                    loading={phase === 'restoring'}
                    message={phase === 'restoring' ? t('m_e9156b17f25a') : feedback?.message}
                    tone={phase === 'restoring' ? 'muted' : feedback?.tone}
                  />
                )}
              </ScrollView>
              <ActionPair primaryLast>
                <Button
                  label={t('m_f657ed08c403')}
                  variant="outlined"
                  disabled={busy || uncertain}
                  onPress={() => {
                    if (json) void engine().releasePreparedImport(json);
                    setPreview(null);
                    setJson('');
                    setCopies([]);
                    setFeedback(undefined);
                    setFileError('');
                  }}
                />
                <Button
                  label={
                    phase === 'restoring'
                      ? t('m_5a4918e0201c')
                      : uncertain
                        ? t('m_24be300a8083')
                        : t('m_6da1c554212c')
                  }
                  disabled={!nativeAvailable || busy}
                  onPress={() => {
                    if (uncertain) {
                      void restore();
                      return;
                    }
                    confirm(t('m_6da1c554212c'), t('restore_confirm', { name: preview.fileName }), [
                      { text: t('m_19766ed6ccb2'), style: 'cancel' },
                      {
                        text: t('m_6da1c554212c'),
                        onPress: () => {
                          if (stagedHandle.current === json) void restore();
                        },
                      },
                    ]);
                  }}
                />
              </ActionPair>
            </View>
          </BottomActionBar>
        ) : undefined
      }
    >
      <SectionStack>
        <View style={{ gap: space.sm }}>
          <Copy muted>{t('m_1034ca31a970')}</Copy>
          <Copy muted>{t('backup_photo_hint')}</Copy>
          {!nativeAvailable && <Copy muted>{t('m_fd7ada1a6f59')}</Copy>}
        </View>
        <ConnectedGroup title={t('ui_backup_file')}>
          <View key="choose">
            <SettingRow
              intent="action"
              label={preview ? t('m_3d56dc86536d') : t('m_5eba2dbd12f9')}
              icon="download"
              disabled={!nativeAvailable || busy || uncertain}
              onPress={() => void choose()}
            />
            {(phase === 'reading' || (!preview && fileError)) && (
              <RowSupport>
                <ActionFeedback
                  loading={phase === 'reading'}
                  message={phase === 'reading' ? t('m_e72fbb36b74a') : fileError}
                  tone={fileError ? 'danger' : 'muted'}
                />
              </RowSupport>
            )}
          </View>
          <BackupContentsDisclosure key="contents" />
        </ConnectedGroup>
        {!preview && feedback && <ActionFeedback message={feedback.message} tone={feedback.tone} />}
        {preview && (
          <>
            <ConnectedGroup title={t('ui_backup_restore_review')}>
              <View style={{ paddingTop: space.md }}>
                <RowSupport>
                  {preview.count > 0 && (
                    <Copy>{t('ui_backup_review_count', { count: preview.count })}</Copy>
                  )}
                  {!!preview.imageCount && (
                    <Copy muted>{t('backup_photos', { count: preview.imageCount })}</Copy>
                  )}
                  <Copy muted size={14}>
                    {t('m_6377003ff6b8')}
                  </Copy>
                  <Copy muted size={14}>
                    {t('m_55163370572c')}
                  </Copy>
                </RowSupport>
              </View>
            </ConnectedGroup>
            {!!preview.lists?.length && (
              <ConnectedGroup
                title={t('m_cd0502b3a59a', { arg0: String(preview.lists.length) })}
                footer={
                  <Copy muted size={14}>
                    {t('m_d028075f15ca')}
                  </Copy>
                }
              >
                {preview.lists.map((list) => (
                  <ReadOnlyRow
                    key={list.id}
                    label={list.name}
                    value={
                      list.restoredName !== list.name
                        ? t('m_488e1fe2c9c6', { arg0: String(list.restoredName) })
                        : list.conflict
                          ? t('m_60ab6223678c')
                          : t('m_e8bf5cca37b0')
                    }
                  />
                ))}
              </ConnectedGroup>
            )}
            <ConnectedGroup
              title={t('m_b13d60535b1f')}
              footer={
                <>
                  <Copy muted size={14}>
                    {t('m_63a3c9c9cac7')}
                  </Copy>
                  <Copy muted size={14}>
                    {t('m_dbcf624f9669')}
                  </Copy>
                </>
              }
            >
              {preview.items.slice(0, previewLimit).map((item) => (
                <View key={item.id} style={{ paddingTop: space.md }}>
                  <RowSupport>
                    <Copy heading>{item.title}</Copy>
                    <Copy muted size={14}>
                      {item.conflict ? t('m_1a3503399c91') : t('m_9e8f821a26a5')}
                    </Copy>
                    <Copy muted size={14}>
                      {item.futureAlert ? t('m_f2131f6ed0be') : t('m_ac8de684100b')}
                    </Copy>
                    {item.conflict &&
                      (busy || uncertain ? (
                        <Copy>
                          {copies.includes(item.id) ? t('m_e9aae96f529b') : t('m_ff3222a89b5a')}
                        </Copy>
                      ) : (
                        <View
                          accessibilityRole="radiogroup"
                          accessibilityLabel={t('m_6c0ea235fd27', { arg0: String(item.title) })}
                        >
                          <Choice
                            label={t('m_ff3222a89b5a')}
                            selected={!copies.includes(item.id)}
                            onPress={() =>
                              setCopies((current) => current.filter((id) => id !== item.id))
                            }
                          />
                          <Choice
                            label={t('m_e9aae96f529b')}
                            selected={copies.includes(item.id)}
                            onPress={() =>
                              setCopies((current) =>
                                current.includes(item.id) ? current : [...current, item.id],
                              )
                            }
                          />
                        </View>
                      ))}
                  </RowSupport>
                </View>
              ))}
            </ConnectedGroup>
            {previewLimit < preview.items.length && (
              <Button
                label={t('m_433dbdeec045')}
                variant="secondary"
                onPress={() => setPreviewLimit((current) => current + 25)}
              />
            )}
          </>
        )}
      </SectionStack>
    </SecondaryPage>
  );
}
