import { useLocale } from '../../localization/react';
import { useLocalSearchParams } from 'expo-router';
import { AgendaScreen } from '../../screens/agenda';
export default function ListDestination() {
  'use no memo';
  useLocale();
  const { id, noList } = useLocalSearchParams<{ id: string; noList?: string }>();
  return (
    <AgendaScreen
      key={JSON.stringify([id, noList])}
      destination={{ kind: 'list', listId: noList === 'true' ? null : id }}
    />
  );
}
