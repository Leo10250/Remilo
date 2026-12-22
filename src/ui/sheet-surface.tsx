import type { PropsWithChildren, ReactElement } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  createAnimatedComponent,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView, type Edges } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { confirmations } from './confirmation-state';
import { contained } from './contained-style';
import { useRouteFocus } from './route-focus';
import { shouldDismissSheet } from './sheet-drag';
import { space } from './tokens';

const AnimatedSurface = createAnimatedComponent(SafeAreaView);

/** Attach the gesture to the heading only, leaving scroll and text selection to the body. */
export function usePullToDismiss(dismiss: (() => void) | undefined, reduced: boolean) {
  const offset = useSharedValue(0);
  const motion = useAnimatedStyle(() => ({ transform: [{ translateY: offset.get() }] }));
  const drag = Gesture.Pan()
    .enabled(!!dismiss)
    .maxPointers(1)
    .activeOffsetY(8)
    .failOffsetY(-8)
    .failOffsetX([-20, 20])
    .onUpdate((event) => {
      if (!reduced) offset.set(Math.max(0, event.translationY));
    })
    .onEnd((event, success) => {
      if (dismiss && shouldDismissSheet(event, success)) scheduleOnRN(dismiss);
      // A busy action or unsaved draft can keep the sheet mounted after Close.
      offset.set(reduced ? 0 : withTiming(0, { duration: 160 }));
    });
  return { drag, motion };
}

export function SheetSurface({
  header,
  gripColor,
  backdropLabel,
  onClose,
  reduced,
  edges = [],
  style,
  children,
}: PropsWithChildren<{
  header: ReactElement;
  gripColor?: string;
  backdropLabel?: string;
  onClose: () => void;
  reduced: boolean;
  edges?: Edges;
  style: ViewStyle;
}>) {
  const { isFocused } = useRouteFocus();
  const dismiss = () => {
    if (isFocused() && !confirmations.getSnapshot()) onClose();
  };
  const { drag, motion } = usePullToDismiss(dismiss, reduced);

  return (
    <>
      <Pressable
        accessible={!!backdropLabel}
        aria-hidden={!backdropLabel}
        tabIndex={backdropLabel ? 0 : -1}
        accessibilityLabel={backdropLabel}
        accessibilityRole={backdropLabel ? 'button' : undefined}
        onPress={dismiss}
        style={[StyleSheet.absoluteFill, { backgroundColor: contained.scrim }]}
      />
      <AnimatedSurface
        edges={edges}
        accessibilityViewIsModal
        style={[style, !!gripColor && styles.rounded, motion]}
      >
        <GestureDetector gesture={drag}>
          <View>
            {gripColor && (
              <View aria-hidden style={[styles.grip, { backgroundColor: gripColor }]} />
            )}
            {header}
          </View>
        </GestureDetector>
        {children}
      </AnimatedSurface>
    </>
  );
}

const styles = StyleSheet.create({
  rounded: {
    borderTopLeftRadius: contained.layout.sheetRadius,
    borderTopRightRadius: contained.layout.sheetRadius,
  },
  grip: {
    alignSelf: 'center',
    marginTop: space.sm,
    width: contained.layout.sheetGripWidth,
    height: contained.layout.sheetGripHeight,
    borderRadius: contained.layout.sheetGripHeight / 2,
  },
});
