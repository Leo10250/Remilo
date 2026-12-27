import {
  createContext,
  useContext,
  useLayoutEffect,
  useReducer,
  useRef,
  type ComponentPropsWithRef,
  type ReactElement,
} from 'react';
import { Keyboard, Pressable, StyleSheet, TextInput, View, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector, State } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  createAnimatedComponent,
  Easing,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedStyle,
  useDerivedValue,
  useScrollOffset,
  useSharedValue,
  withTiming,
  type AnimatedRef,
  type SharedValue,
} from 'react-native-reanimated';
import { SafeAreaView, type Edges } from 'react-native-safe-area-context';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { confirmations } from './confirmation-state';
import { contained } from './contained-style';
import { useRouteFocus, useWebInert } from './route-focus';
import { sheetDragDirection, shouldDismissSheet } from './sheet-drag';
import { exitProgress, sheetExit, sheetMotion } from './sheet-motion';
import { SheetExit } from './sheet-presence';
import { space } from './tokens';

const AnimatedSurface = createAnimatedComponent(SafeAreaView);
type Layer = {
  progress: SharedValue<number>;
  extent: Readonly<SharedValue<number>>;
  reveal: number;
};
type Cover = (change: { layer: Layer; open: boolean }) => void;
/** Transparent stack screens are siblings. Modal sheets inherit the same link from React. */
export type SheetRouteLink = {
  stack: Map<string, Cover>;
  key: string;
  parentKey?: string;
  depth: number;
};
function changeLayers(layers: Layer[], { layer, open }: Parameters<Cover>[0]) {
  return open ? [...layers, layer] : layers.filter((current) => current !== layer);
}

/** Leave a heading visible between tall sheets. In compact windows keep room for input. */
export function sheetFrame(height: number, largeText: boolean, depth: number, inset = 20) {
  const reveal = height < 620 || largeText ? Math.min(20, height * 0.05) : 72;
  return { reveal, top: (largeText ? space.xs : inset) + depth * reveal };
}

// A successful child action can dismiss the entire stack. Animate descendants
// out together, but only the outer owner removes the retained tree.
const exitWithParent = () => {};

export const SheetBodyContext = createContext<{
  scroll: AnimatedRef;
  scrollY: SharedValue<number>;
  touchingField: SharedValue<boolean>;
  cover: Cover;
  depth: number;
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

function settle(progress: SharedValue<number>, reduced: boolean) {
  'worklet';
  progress.set(
    reduced
      ? 0
      : withTiming(0, {
          duration: sheetMotion.returnMs,
          easing: Easing.out(Easing.cubic),
        }),
  );
}

function usePull(
  dismiss: (() => void) | undefined,
  reduced: boolean,
  sheet: boolean,
  routeProgress?: SharedValue<number>,
  child?: Layer,
) {
  const height = useSharedValue(sheet ? 0 : 1);
  const localProgress = useSharedValue(sheet && !reduced ? 1 : 0);
  const progress = routeProgress ?? localProgress;
  const velocity = useSharedValue(0);
  const origin = useSharedValue(0);
  // Only lift a short parent when its child would overtake it. Move the panel
  // as a whole so its scroll offset, focus targets and layout stay intact.
  const extent = useDerivedValue(() => {
    if (!child) return height.get();
    const edge = (child.extent.get() + child.reveal) * (1 - child.progress.get());
    return Math.max(height.get(), edge);
  });
  const motion = useAnimatedStyle(() => ({
    opacity: height.get() || reduced ? 1 : 0,
    transform: [{ translateY: progress.get() * height.get() - (extent.get() - height.get()) }],
  }));
  return { height, progress, extent, velocity, origin, motion, dismiss, reduced };
}

function pullGesture({
  height,
  progress,
  velocity,
  origin,
  dismiss,
  reduced,
}: ReturnType<typeof usePull>) {
  return Gesture.Pan()
    .enabled(!!dismiss)
    .maxPointers(1)
    .onStart(() => {
      cancelAnimation(progress);
      origin.set(progress.get());
    })
    .onUpdate((event) => {
      if (!reduced)
        progress.set(Math.max(0, origin.get() + event.translationY / Math.max(1, height.get())));
    })
    .onEnd((event, success) => {
      if (dismiss && shouldDismissSheet(event, success)) {
        velocity.set(event.velocityY);
        scheduleOnRN(dismiss);
      } else settle(progress, reduced);
    });
}

function headerGesture(pull: ReturnType<typeof usePull>) {
  return pullGesture(pull).activeOffsetY(8).failOffsetY(-8).failOffsetX([-20, 20]);
}

/** Centered confirmations keep their native fade and title-only drag. */
export function usePullToDismiss(dismiss: (() => void) | undefined, reduced: boolean) {
  const pull = usePull(dismiss, reduced, false);
  return { drag: headerGesture(pull), motion: pull.motion };
}

export function SheetSurface({
  header,
  gripColor,
  backdropLabel,
  onClose,
  onExited,
  routeProgress,
  routeLink,
  reveal = 0,
  anchoredTop = false,
  covered = false,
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
  onExited?: () => void;
  routeProgress?: SharedValue<number>;
  routeLink?: SheetRouteLink;
  reveal?: number;
  anchoredTop?: boolean;
  covered?: boolean;
  reduced: boolean;
  edges?: Edges;
  style: ViewStyle;
}) {
  const { isFocused } = useRouteFocus();
  const parent = useContext(SheetBodyContext);
  const depth = routeLink?.depth ?? (parent ? parent.depth + 1 : 0);
  const coverParent = parent?.cover;
  const stack = routeLink?.stack;
  const key = routeLink?.key,
    parentKey = routeLink?.parentKey;
  const [layers, cover] = useReducer(changeLayers, []);
  const child = layers.at(-1);
  const inactive = !!child || covered;
  const closing = !!onExited;
  const panel = useWebInert(inactive || closing);
  const [attempt, checkDismissal] = useReducer((n: number) => n + 1, 0);
  const dismiss = () => {
    if (inactive || closing || !isFocused() || confirmations.getSnapshot()) return;
    onClose();
    // A controlled sheet can decline Close without changing any parent state.
    // Route removal is asynchronous and resolves through its navigation guard.
    if (!routeProgress) checkDismissal();
  };
  const pull = usePull(
    closing || inactive ? undefined : dismiss,
    reduced,
    true,
    routeProgress,
    child,
  );
  const { height, progress, extent, velocity, motion } = pull;
  useLayoutEffect(() => {
    if (key) stack?.set(key, cover);
    const attach = coverParent ?? (parentKey ? stack?.get(parentKey) : undefined);
    const layer = { progress, extent, reveal };
    attach?.({ layer, open: true });
    return () => {
      if (key) stack?.delete(key);
      attach?.({ layer, open: false });
    };
  }, [cover, coverParent, stack, key, parentKey, progress, extent, reveal]);
  const drag = headerGesture(pull);
  // The outermost sheet shades the screen once. Each child shades just the
  // panel beneath it, fading that shade in sync with the child's own gesture.
  const suppressShade = depth > 0 || covered;
  const shade = useAnimatedStyle(() => ({
    opacity: suppressShade ? 0 : Math.max(0, 1 - progress.get()),
  }));
  const panelShade = useAnimatedStyle(() => ({
    opacity: child && !covered ? Math.max(0, 1 - child.progress.get()) : 0,
  }));
  // A keyboard resize shortens a top-anchored editor without moving its top.
  // Keep the original travel distance until it settles, then use the latest
  // measurement for dragging and closing. Bottom-aligned sheets follow layout.
  const editorHeight = useSharedValue(0);
  useAnimatedReaction(
    () => anchoredTop && { size: editorHeight.get(), atRest: progress.get() === 0 },
    (frame) => {
      if (frame && (frame.atRest || frame.size > height.get())) height.set(frame.size);
    },
  );
  useAnimatedReaction(
    () => height.get(),
    (next, previous) => {
      if (next > 0 && !previous && !closing && !reduced && progress.get() === 1) {
        progress.set(
          withTiming(0, { duration: sheetMotion.enterMs, easing: Easing.out(Easing.cubic) }),
        );
      }
    },
  );
  const finish = useRef(onExited);
  useLayoutEffect(() => {
    finish.current = onExited;
  });
  const wasClosing = useRef(false);
  useLayoutEffect(() => {
    const interrupted = wasClosing.current;
    wasClosing.current = closing;
    if (!closing) {
      if (attempt || covered || interrupted || reduced) {
        velocity.set(0);
        settle(progress, reduced);
      }
      return;
    }
    if (reduced) {
      finish.current?.();
      return;
    }
    // Retire only this presentation. A rapid reopen invalidates the callback.
    let live = true;
    const complete = () => {
      if (live) finish.current?.();
      live = false;
    };
    scheduleOnUI(() => {
      'worklet';
      const distance = (1 - progress.get()) * height.get();
      const { duration, slope } = sheetExit(distance, velocity.get());
      velocity.set(0);
      if (distance < 1) {
        progress.set(1);
        scheduleOnRN(complete);
        return;
      }
      progress.set(
        withTiming(
          1,
          {
            duration,
            easing: (t) => {
              'worklet';
              return exitProgress(t, slope);
            },
          },
          (finished) => {
            if (finished) scheduleOnRN(complete);
          },
        ),
      );
    });
    return () => {
      live = false;
    };
  }, [attempt, closing, covered, height, progress, reduced, velocity]);
  const scroll = useAnimatedRef();
  const scrollY = useScrollOffset(scroll);
  const touchingField = useSharedValue(false);
  const start = useSharedValue({ x: 0, y: 0 });
  const bodyDrag = pullGesture(pull)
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
        pointerEvents={inactive ? 'none' : 'auto'}
        accessible={!inactive && !!backdropLabel}
        aria-hidden={inactive || !backdropLabel}
        tabIndex={!inactive && backdropLabel ? 0 : -1}
        accessibilityLabel={backdropLabel}
        accessibilityRole={backdropLabel ? 'button' : undefined}
        onPress={dismiss}
        style={StyleSheet.absoluteFill}
      >
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: contained.scrim }, shade]}
        />
      </Pressable>
      <AnimatedSurface
        ref={panel}
        edges={edges}
        onLayout={(event) =>
          (anchoredTop ? editorHeight : height).set(event.nativeEvent.layout.height)
        }
        pointerEvents={closing || inactive ? 'none' : 'auto'}
        aria-hidden={closing || inactive}
        importantForAccessibility={closing || inactive ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={inactive}
        accessibilityViewIsModal
        style={[style, !!gripColor && styles.rounded, motion]}
      >
        <GestureDetector gesture={drag}>
          <Pressable accessible={false} focusable={false} onPress={() => Keyboard.dismiss()}>
            {gripColor && (
              <View aria-hidden style={[styles.grip, { backgroundColor: gripColor }]} />
            )}
            {header}
          </Pressable>
        </GestureDetector>
        <SheetExit.Provider value={closing ? exitWithParent : undefined}>
          <SheetBodyContext.Provider value={{ scroll, scrollY, touchingField, cover, depth }}>
            <GestureDetector
              gesture={bodyDrag}
              touchAction="pan-y"
              userSelect="auto"
              enableContextMenu
            >
              {children}
            </GestureDetector>
          </SheetBodyContext.Provider>
        </SheetExit.Provider>
        {child && (
          <Animated.View
            pointerEvents="none"
            aria-hidden
            style={[
              StyleSheet.absoluteFill,
              !!gripColor && styles.rounded,
              { backgroundColor: contained.scrim },
              panelShade,
            ]}
          />
        )}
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
