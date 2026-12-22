import { useLocale } from '../localization/react';
import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
// Older internal links return safely to the Agenda root.
export default function Collections() {
  'use no memo';
  useLocale();
  useFocusEffect(
    useCallback(() => {
      router.dismissTo('/');
    }, []),
  );
  return null;
}
