import { useTranslation } from '../localization/react';
import { useIsFocused } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';

import type { PreferencePatch } from '../domain/preferences';
import { ActionFeedback, Button, DelayedProgress } from './components';
import { preferences, useSettings } from './native';
import { useTheme } from './theme';

export function PreferenceProgress({ saving }: { saving: boolean }) {
  const t = useTranslation();
  const colors = useTheme();
  return (
    <View style={{ width: 24, height: 24, justifyContent: 'center' }}>
      {saving && (
        <DelayedProgress>
          <ActivityIndicator
            color={colors.accent}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={t('m_395207583eb8')}
            accessibilityLiveRegion="polite"
          />
        </DelayedProgress>
      )}
    </View>
  );
}

export function PreferenceFeedback({ fields }: { fields: (keyof PreferencePatch)[] }) {
  'use no memo';
  const t = useTranslation();
  const focused = useIsFocused();
  const settings = useSettings();
  if (
    !focused ||
    !settings.saveError ||
    !settings.preferenceFields.some((field) => fields.includes(field))
  )
    return null;
  return (
    <>
      <ActionFeedback message={settings.saveError} tone="danger" />
      <Button label={t('m_fafe71022b85')} variant="secondary" onPress={preferences.retry} />
    </>
  );
}
