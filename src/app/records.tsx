import { useLocalSearchParams, useFocusEffect, router } from 'expo-router';
import { useCallback } from 'react';
import { collectionKey, creationOrigin, rootRoute, type OriginParams } from '../domain/navigation';
import { RecordsContent } from '../screens/records';

export default function Records() {
  const params = useLocalSearchParams<OriginParams & { view?: string }>();
  const view = params.view === 'deleted' ? 'deleted' : 'completed';
  const origin = creationOrigin(params);
  if (origin.kind !== 'list') return <RootRecordsLink view={view} />;
  return <RecordsContent key={collectionKey(view, origin.listId)} view={view} origin={origin} />;
}

/** Shipped Records links keep their view. An existing shell is reused on warm entry. */
function RootRecordsLink({ view }: { view: 'completed' | 'deleted' }) {
  useFocusEffect(
    useCallback(() => {
      router.dismissTo(rootRoute({ kind: view === 'deleted' ? 'trash' : 'completed' }));
    }, [view]),
  );
  return null;
}
