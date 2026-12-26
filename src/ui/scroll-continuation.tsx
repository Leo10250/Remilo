import { requireNativeView } from 'expo';
import { useIsFocused } from 'expo-router';
import { Platform, type ViewProps, type ViewStyle } from 'react-native';

export type ContinuationProps = {
  viewportId: string;
  above: boolean;
  inset: number;
  canvasColor: string;
  style: ViewStyle;
};

const Edge =
  Platform.OS === 'android'
    ? requireNativeView<
        ViewProps & { viewportId: string; above: boolean; controlTop: number; canvasColor: string }
      >('RemiloDockContinuation')
    : null;

/** Only paint the adjacent strip. All input and focus belong to the real viewport. */
export function ScrollContinuation({ inset, ...props }: ContinuationProps) {
  const focused = useIsFocused();
  if (!Edge || !focused) return null;
  return (
    <Edge
      {...props}
      controlTop={inset}
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      aria-hidden
    />
  );
}
