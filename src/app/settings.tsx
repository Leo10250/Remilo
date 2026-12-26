import { t } from '../localization';
import { useTranslation } from '../localization/react';
import { keepClockTogether } from '../domain/time-display';
import { useTimeFormatting, useTimeDisplay } from '../ui/time-display';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { WidgetSetupRow } from '../ui/widget-setup';
import type { AppSettings } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { normalizeAtmosphere } from '../domain/appearance';
import {
  creationOrigin,
  retainedOriginParams,
  rootKey,
  secondaryOriginRoute,
  type OriginParams,
} from '../domain/navigation';
import {
  atmosphereNames,
  permissionSummary,
  preferenceRecoveryOwner,
  type preferenceGroups,
} from '../domain/settings-presentation';
import {
  BottomActionBar,
  Button,
  Choice,
  ConnectedGroup,
  Copy,
  Field,
  QueryState,
  RowSupport,
  SectionStack,
  SettingRow,
  Sheet,
  Status,
  Toggle,
} from '../ui/components';
import { nativeAvailable, preferences, useCapabilities, useSettings } from '../ui/native';
import { PreferenceFeedback, PreferenceProgress } from '../ui/preference-feedback';
import { SoundPicker } from '../ui/sound-picker';
import { BackupContentsDisclosure } from '../ui/backup-contents';
import { BackupExportRow, useBackupExport } from '../ui/backup-export';
import { CleanupSetting } from '../ui/cleanup-setting';
import { useChildRouteReturnFocus } from '../ui/route-focus';
import { SecondaryPage } from '../ui/secondary-page';

type SettingsChild =
  '/alarm-check' | '/appearance' | '/backup' | '/diagnostics' | '/tomorrow-shortcuts';

function appearanceSummary(settings: AppSettings) {
  return `${atmosphereNames[normalizeAtmosphere(settings.atmosphere)]} · ${settings.theme === 'system' ? t('m_5e4aca65d4a4') : settings.theme === 'light' ? t('m_dbcd5e7bb7a0') : t('m_60acc53f13a5')}`;
}
export default function Settings() {
  'use no memo';
  const t = useTranslation();
  const { shortDateTime, clockPreferenceLabel } = useTimeFormatting();
  const presentation = useTimeDisplay();
  const params = useLocalSearchParams<OriginParams>(),
    origin = creationOrigin(params),
    routeParams = retainedOriginParams(params);
  const query = useSettings(),
    caps = useCapabilities(),
    settings = query.data;
  const [languagePicker, setLanguagePicker] = useState(false),
    [snoozePicker, setSnoozePicker] = useState(false);
  const languageTrigger = useRef<View>(null),
    snoozeTrigger = useRef<View>(null);
  const returnTrigger = useRef<View | null>(null);
  const triggers = useRef<Partial<Record<SettingsChild, View | null>>>({});
  const returnFromChild = useChildRouteReturnFocus(returnTrigger);
  const backup = useBackupExport();
  const pending = !!backup.operation;
  const openChild = (pathname: SettingsChild) => {
    if (backup.isRunning()) return;
    returnTrigger.current = triggers.current[pathname] ?? null;
    returnFromChild();
    router.push({ pathname, params: routeParams });
  };
  const [minutes, setMinutes] = useState('10');
  const save = (patch: Partial<AppSettings>) => {
    if (!pending) preferences.change(patch);
  };
  const snoozeValid = /^\d+$/.test(minutes) && Number(minutes) >= 1 && Number(minutes) <= 1440;
  const preferenceOwner = preferenceRecoveryOwner(query.preferenceFields);
  const preferenceFeedback = (group: (typeof preferenceGroups)[number][0]) =>
    preferenceOwner?.[0] === group && query.saveError ? (
      <PreferenceFeedback fields={[...preferenceOwner[1]]} />
    ) : undefined;
  const permission = permissionSummary(caps.data, !!caps.error);
  const permissionRefreshError =
    caps.data && caps.error
      ? t('m_9f70c8e0c9ba', { arg0: String(shortDateTime(caps.data.observedAtMs)) })
      : undefined;
  return (
    <SecondaryPage
      title={t('m_74a883a037bc')}
      headerStatus={<PreferenceProgress saving={query.saving} />}
      scrollKey={`settings:${rootKey(origin)}`}
      scrollReady={!!settings || !query.isLoading}
      onBack={() =>
        router.canGoBack() ? router.back() : router.replace(secondaryOriginRoute(routeParams))
      }
    >
      <SectionStack>
        <QueryState
          loading={!settings && query.isLoading && nativeAvailable}
          error={!settings ? query.error : undefined}
          empty={!settings && !query.isLoading}
          emptyMessage={nativeAvailable ? t('m_de367fa1d4a6') : t('m_eb0582ac36eb')}
          onRetry={nativeAvailable ? () => void query.refetch() : undefined}
        />
        {!!settings && (
          <>
            <ConnectedGroup
              title={t('m_5fb7b58aa419')}
              footer={
                <>
                  <Copy muted size={14}>
                    {t('m_0cd7c6a99c15')}
                  </Copy>
                  {preferenceFeedback('defaults')}
                </>
              }
            >
              <SoundPicker
                key="sound"
                value={settings.sound}
                onChange={(sound) => save({ sound })}
                disabled={pending}
              />
              <Toggle
                key="vibration"
                icon="vibration"
                label={t('m_59e1fd02f6c2')}
                value={settings.vibration}
                disabled={pending}
                onChange={(vibration) => save({ vibration })}
              />
            </ConnectedGroup>
            <ConnectedGroup title={t('m_f21ec393fe6b')} footer={preferenceFeedback('postponement')}>
              <SettingRow
                intent="picker"
                key="snooze"
                icon="snooze"
                label={t('m_3f030a6921b9')}
                value={t('m_1c3c36c66261', { count: settings.snoozeMinutes })}
                disabled={pending}
                buttonRef={snoozeTrigger}
                onPress={() => {
                  setMinutes(String(settings.snoozeMinutes));
                  setSnoozePicker(true);
                }}
              />
              <SettingRow
                intent="navigation"
                key="shortcuts"
                icon="schedule"
                label={t('m_9b0f67429df4')}
                value={[
                  settings.tomorrowMorning,
                  settings.tomorrowAfternoon,
                  settings.tomorrowEvening,
                ]
                  .map((value) => keepClockTogether(clockPreferenceLabel(value)))
                  .join(' · ')}
                disabled={pending}
                buttonRef={(view) => {
                  triggers.current['/tomorrow-shortcuts'] = view;
                }}
                onPress={() => openChild('/tomorrow-shortcuts')}
              />
            </ConnectedGroup>
            <ConnectedGroup
              title={t('ui_app_preferences')}
              footer={preferenceFeedback('appearance') ?? preferenceFeedback('language')}
            >
              <SettingRow
                intent="navigation"
                key="appearance"
                icon="palette"
                label={t('m_3907fa7f8072')}
                value={appearanceSummary(settings)}
                disabled={pending}
                buttonRef={(view) => {
                  triggers.current['/appearance'] = view;
                }}
                onPress={() => openChild('/appearance')}
              />
              <SettingRow
                intent="picker"
                key="language"
                icon="language"
                label={t('m_a4fe65264ef7')}
                value={
                  settings.language === 'system'
                    ? t('m_b0459211f9f7')
                    : settings.language === 'en'
                      ? 'English'
                      : '简体中文'
                }
                disabled={pending}
                buttonRef={languageTrigger}
                onPress={() => setLanguagePicker(true)}
              />
            </ConnectedGroup>
          </>
        )}
        <ConnectedGroup title={t('ui_settings_tools')}>
          <SettingRow
            intent="navigation"
            key="permissions"
            icon="alarm"
            label={t('m_b7902c54f3ec')}
            value={nativeAvailable ? undefined : t('m_9abfcd6cc71c')}
            statusLabel={nativeAvailable ? permission.message : undefined}
            description={permissionRefreshError}
            supporting={
              nativeAvailable && (
                <Status
                  label={permission.message}
                  tone={caps.data && !permission.needsAttention ? 'success' : permission.tone}
                />
              )
            }
            disabled={pending}
            buttonRef={(view) => {
              triggers.current['/alarm-check'] = view;
            }}
            onPress={() => openChild('/alarm-check')}
          />
          <WidgetSetupRow
            key="widget"
            description={t('ui_widget_settings_description')}
            disabled={pending}
          />
        </ConnectedGroup>
        {query.confirmed && (
          <ConnectedGroup title={t('alarm_privacy_heading')} footer={preferenceFeedback('privacy')}>
            <View key="hide-alarm-titles">
              <Toggle
                label={t('alarm_privacy_hide_titles')}
                icon="lock"
                value={query.confirmed.hideAlarmTitlesWhenLocked}
                disabled={
                  pending ||
                  (query.preferenceFields.includes('hideAlarmTitlesWhenLocked') &&
                    (query.saving || !!query.saveError))
                }
                onChange={(hideAlarmTitlesWhenLocked) => save({ hideAlarmTitlesWhenLocked })}
              />
              <RowSupport>
                <Copy muted size={14}>
                  {t('alarm_privacy_explanation')}
                </Copy>
              </RowSupport>
            </View>
          </ConnectedGroup>
        )}
        {settings && (
          <ConnectedGroup title={t('cleanup_heading')} footer={preferenceFeedback('cleanup')}>
            <CleanupSetting field="trashDays" settings={settings} disabled={pending} save={save} />
            <CleanupSetting
              field="completedDays"
              settings={settings}
              disabled={pending}
              save={save}
            />
            <CleanupSetting
              field="routineHistoryDays"
              settings={settings}
              disabled={pending}
              save={save}
            />
          </ConnectedGroup>
        )}
        <ConnectedGroup title={t('m_3334fee2c77f')}>
          <BackupExportRow key="export" backup={backup} />
          <SettingRow
            intent="navigation"
            key="restore"
            icon="download"
            label={t('m_6da1c554212c')}
            description={t('ui_restore_backup_description')}
            disabled={pending}
            buttonRef={(view) => {
              triggers.current['/backup'] = view;
            }}
            onPress={() => openChild('/backup')}
          />
          <BackupContentsDisclosure key="contents" />
        </ConnectedGroup>
        <ConnectedGroup
          title={t('m_b79cac926e0b')}
          footer={
            <>
              <Copy>{t('m_f65890724d03')}</Copy>
              <Copy muted size={14}>
                {t('m_cf96192a609d')}
              </Copy>
            </>
          }
        >
          <SettingRow
            intent="navigation"
            key="diagnostics"
            icon="info"
            label={t('m_268f14bbfe11')}
            disabled={pending}
            buttonRef={(view) => {
              triggers.current['/diagnostics'] = view;
            }}
            onPress={() => openChild('/diagnostics')}
          />
        </ConnectedGroup>
        <Sheet
          purpose="picker"
          title={t('m_a4fe65264ef7')}
          visible={languagePicker}
          returnFocusRef={languageTrigger}
          onClose={() => setLanguagePicker(false)}
        >
          <ConnectedGroup radioGroup>
            <Choice
              label={t('m_b0459211f9f7')}
              description={
                settings?.language === 'system'
                  ? t('m_515c527078e9', {
                      arg0: presentation.resolvedLanguage === 'zh-Hans' ? '简体中文' : 'English',
                    })
                  : undefined
              }
              selected={settings?.language === 'system'}
              disabled={pending}
              onPress={() => {
                save({ language: 'system' });
                setLanguagePicker(false);
              }}
            />
            <Choice
              label="English"
              selected={settings?.language === 'en'}
              disabled={pending}
              onPress={() => {
                save({ language: 'en' });
                setLanguagePicker(false);
              }}
            />
            <Choice
              label="简体中文"
              selected={settings?.language === 'zh-Hans'}
              disabled={pending}
              onPress={() => {
                save({ language: 'zh-Hans' });
                setLanguagePicker(false);
              }}
            />
          </ConnectedGroup>
        </Sheet>
        <Sheet
          purpose="picker"
          title={t('m_3f030a6921b9')}
          visible={snoozePicker}
          returnFocusRef={snoozeTrigger}
          onClose={() => setSnoozePicker(false)}
          footer={
            <BottomActionBar>
              <View style={{ flex: 1 }}>
                <Button
                  label={t('m_27c124be1e8d')}
                  disabled={!snoozeValid || pending}
                  onPress={() => {
                    save({ snoozeMinutes: Number(minutes) });
                    setSnoozePicker(false);
                  }}
                />
              </View>
            </BottomActionBar>
          }
        >
          <Copy muted size={14}>
            {t('m_608a77cbf8bc')}
          </Copy>
          <ConnectedGroup radioGroup>
            {[5, 10, 15, 30].map((duration) => (
              <Choice
                key={duration}
                label={t('m_1c3c36c66261', { count: duration })}
                selected={settings?.snoozeMinutes === duration}
                disabled={pending}
                onPress={() => {
                  save({ snoozeMinutes: duration });
                  setSnoozePicker(false);
                }}
              />
            ))}
          </ConnectedGroup>
          <Field
            label={t('m_518075e750af')}
            value={minutes}
            keyboardType="number-pad"
            onChangeText={setMinutes}
            error={!snoozeValid ? t('m_da461edf6be4') : undefined}
          />
        </Sheet>
      </SectionStack>
    </SecondaryPage>
  );
}
