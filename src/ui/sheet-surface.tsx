import { createContext, useContext, type ComponentPropsWithRef, type ReactElement } from 'react';
import { Pressable, StyleSheet, TextInput, View, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector, State } from 'react-native-gesture-handler';
import {
  createAnimatedComponent,
  useAnimatedRef,
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
  withTiming,
  type AnimatedRef,
  type SharedValue,
} from 'react-native-reanimated';
import { SafeAreaView, type Edges } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { confirmations } from './confirmation-state';
import { contained } from './contained-style';
import { useRouteFocus } from './route-focus';
import { sheetDragDirection, shouldDismissSheet } from './sheet-drag';
import { space } from './tokens';

const AnimatedSurface = createAnimatedComponent(SafeAreaView);
export const SheetBodyContext = createContext<{
  scroll: AnimatedRef;
  scrollY: SharedValue<number>;
  touchingField: SharedValue<boolean>;
} | null>(null);

/** Observe touches without claiming them, including the first touch on an unfocused input. */
export function SheetTextInput(props: ComponentPropsWithRef<typeof TextInput>) {
  const touching = useContext(SheetBodyContext)?.touchingField;
  const input = <TextInput {...props} />;
  if (!touching) return input;
  const observe = Gesture.Pan()
    .manualActivation(true)
    .onBegin(() => touching.set(true))
    .onFinalize(() => touching.set(false));
  return (
    <GestureDetector gesture={observe} touchAction="auto" userSelect="text" enableContextMenu>
      {input}
    </GestureDetector>
  );
}

function pullGesture(
  offset: SharedValue<number>,
  dismiss: (() => void) | undefined,
  reduced: boolean,
) {
  return Gesture.Pan()
    .enabled(!!dismiss)
    .maxPointers(1)
    .onUpdate((event) => {
      if (!reduced) offset.set(Math.max(0, event.translationY));
    })
    .onEnd((event, success) => {
      if (dismiss && shouldDismissSheet(event, success)) scheduleOnRN(dismiss);
      // A busy action or unsaved draft can keep the sheet mounted after Close.
      offset.set(reduced ? 0 : withTiming(0, { duration: 160 }));
    });
}

export function usePullToDismiss(dismiss: (() => void) | undefined, reduced: boolean) {
  const offset = useSharedValue(0);
  const motion = useAnimatedStyle(() => ({ transform: [{ translateY: offset.get() }] }));
  const drag = pullGesture(offset, dismiss, reduced)
    .activeOffsetY(8)
    .failOffsetY(-8)
    .failOffsetX([-20, 20]);
  return { drag, motion, offset };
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
}: {
  children: ReactElement;
  header: ReactElement;
  gripColor?: string;
  backdropLabel?: string;
  onClose: () => void;
  reduced: boolean;
  edges?: Edges;
  style: ViewStyle;
}) {
  const { isFocused } = useRouteFocus();
  const dismiss = () => {
    if (isFocused() && !confirmations.getSnapshot()) onClose();
  };
  const { drag, motion, offset } = usePullToDismiss(dismiss, reduced);
  const scroll = useAnimatedRef();
  const scrollY = useScrollOffset(scroll);
  const touchingField = useSharedValue(false);
  const start = useSharedValue({ x: 0, y: 0 });
  const bodyDrag = pullGesture(offset, dismiss, reduced)
    .manualActivation(true)
    .onTouchesDown((event, manager) => {
      'worklet';
      // A scroll that returns to the top must never turn into a dismissal.
      const touch = event.allTouches[0];
      if (event.numberOfTouches !== 1 || !touch || scrollY.get() > 0) return manager.fail();
      start.set({ x: touch.absoluteX, y: touch.absoluteY });
    })
    .onTouchesMove((event, manager) => {
      'worklet';
      if (event.state !== State.BEGAN) return;
      const touch = event.allTouches[0];
      if (!touch || touchingField.get() || scrollY.get() > 0) return manager.fail();
      const origin = start.get();
      const direction = sheetDragDirection(touch.absoluteX - origin.x, touch.absoluteY - origin.y);
      if (direction === 'pull') manager.activate();
      else if (direction === 'scroll') manager.fail();
    });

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
        <SheetBodyContext.Provider value={{ scroll, scrollY, touchingField }}>
          <GestureDetector
            gesture={bodyDrag}
            touchAction="pan-y"
            userSelect="auto"
            enableContextMenu
          >
            {children}
          </GestureDetector>
        </SheetBodyContext.Provider>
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
