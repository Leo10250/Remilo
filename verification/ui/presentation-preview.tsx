import { useState, type PropsWithChildren } from 'react';
import { useFonts } from 'expo-font';
import { PresentationProvider, useTheme } from '../../src/ui/theme';
import { ConfirmationPreview } from './confirmation-preview';

/** Opt-in web fixture only; capture review scale before in-app navigation changes the URL. */
export default function PresentationPreview({ children }: PropsWithChildren) {
  const colors = useTheme();
  const [fontScale] = useState(() => {
    const value =
      typeof window !== 'undefined'
        ? Number(new URLSearchParams(window.location.search).get('reviewScale'))
        : 0;
    return value >= 1 && value <= 2 ? value : undefined;
  });
  const [fontsReady, fontError] = useFonts({
    RemiloDisplay: require('../../android/app/src/main/assets/fonts/RemiloDisplay.ttf'),
    RemiloTitle: require('../../android/app/src/main/assets/fonts/RemiloTitle.ttf'),
    RemiloText: require('../../android/app/src/main/assets/fonts/RemiloText.ttf'),
    RemiloClock: require('../../android/app/src/main/assets/fonts/RemiloClock.ttf'),
    RemiloSymbols: require('../../android/app/src/main/assets/fonts/RemiloSymbols.ttf'),
  });
  const [reducedMotion] = useState(() =>
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('reviewMotion') === 'reduced'
      ? true
      : undefined,
  );
  const [width] = useState(() => {
    const value =
      typeof window !== 'undefined'
        ? Number(new URLSearchParams(window.location.search).get('reviewWidth'))
        : 0;
    return value >= 300 && value <= 1200 ? value : undefined;
  });
  if (fontError) throw fontError;
  if (!fontsReady) return null;
  return (
    <PresentationProvider colors={colors} fontScale={fontScale} reducedMotion={reducedMotion}>
      <div
        style={{
          display: 'flex',
          flex: 1,
          width: width ?? '100%',
          maxWidth: '100%',
          marginInline: 'auto',
          backgroundColor: colors.background,
        }}
      >
        <ConfirmationPreview>{children}</ConfirmationPreview>
      </div>
    </PresentationProvider>
  );
}
