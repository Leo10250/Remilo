import { useLocale } from '../localization/react';
import { requireNativeView } from 'expo';
import { useFocusEffect } from 'expo-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
  type ReactNode,
  type RefObject,
  type ComponentRef,
  type ComponentProps,
} from 'react';
import {
  Animated,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type HostInstance,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
  type ViewProps,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { readRootSnapshot, writeRootSnapshot } from '../domain/navigation';
import { inlineKeyboardActions, revealRange } from '../domain/form-geometry';
import { useReducedMotion } from './motion';
import { useRouteFocus } from './route-focus';
import { SheetBodyContext } from './sheet-surface';
import { space } from './tokens';
type Geometry = {
  imeVisible: boolean;
  overlap: number;
  field: number;
  hasCaret: boolean;
  caretTop: number;
  caretBottom: number;
  hasViewport: boolean;
  viewportTop: number;
  viewportHeight: number;
  viewportScrollY: number;
  shouldReveal: boolean;
};
const NativeGeometry =
  Platform.OS === 'android'
    ? requireNativeView<
        ViewProps & { onGeometry: (event: NativeSyntheticEvent<Geometry>) => void }
      >('RemiloFormGeometry')
    : null;
const FormFocus = createContext<(top: number, bottom: number) => void>(() => {});
export const useRevealInput = () => useContext(FormFocus);
type FieldGroup = { field: number; height: number; inputCenter: number };
const FocusedGroup = createContext<RefObject<FieldGroup | null> | null>(null);
export const useFocusedGroup = () => useContext(FocusedGroup);

type ViewportScroll = {
  getNativeScrollRef: () => HostInstance | null | undefined;
  scrollTo: (options: { y: number; animated: boolean }) => void;
};
export type ViewportListProps<Item> = Pick<
  ComponentProps<typeof Animated.FlatList<Item>>,
  | 'data'
  | 'keyExtractor'
  | 'ItemSeparatorComponent'
  | 'initialNumToRender'
  | 'maxToRenderPerBatch'
  | 'windowSize'
  | 'removeClippedSubviews'
  | 'ListHeaderComponent'
  | 'ListEmptyComponent'
  | 'renderItem'
  | 'ListFooterComponentStyle'
  | 'ListFooterComponent'
>;
/** Shared usable region for forms and custom virtualized pages such as search. */
export function WindowGeometryRegion({
  children,
  onGeometry,
  fill = true,
  docked = false,
}: PropsWithChildren<{
  onGeometry?: (data: Geometry, insetGrowth: number) => void;
  fill?: boolean;
  docked?: boolean;
}>) {
  'use no memo';
  useLocale();
  const { focused } = useRouteFocus();
  const insets = useSafeAreaInsets(),
    [geometry, setGeometry] = useState({ imeVisible: false, overlap: 0 });
  const bottomInset = ({ imeVisible, overlap }: typeof geometry) =>
    docked ? 0 : imeVisible ? overlap : insets.bottom;
  const paddingBottom = bottomInset(geometry);
  return (
    <View
      collapsable={false}
      style={{
        ...(fill ? { flex: 1 } : { flexShrink: 1 }),
        paddingBottom,
      }}
    >
      {NativeGeometry && focused && (
        <NativeGeometry
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          onGeometry={(event) => {
            const data = event.nativeEvent;
            setGeometry((previous) =>
              previous.imeVisible === data.imeVisible && previous.overlap === data.overlap
                ? previous
                : { imeVisible: data.imeVisible, overlap: data.overlap },
            );
            // The measured scroll height still includes the space the keyboard
            // is about to take. Move the footer in the same render as the inset.
            onGeometry?.(data, Math.max(0, bottomInset(data) - paddingBottom));
          }}
        />
      )}
      {children}
    </View>
  );
}
export function FormViewport<Item>({
  children,
  footer,
  inlineFooter,
  scrollKey,
  scrollReady = true,
  scrollResetToken,
  fill = true,
  contentStyle,
  virtualList,
  docked,
  viewportTestID,
}: PropsWithChildren<{
  footer?: ReactNode;
  /** Unwrapped actions to put after the content if the pinned footer would
   * obscure the decision, or leave no usable editor above the keyboard. */
  inlineFooter?: { when: 'overflow' | 'keyboard'; actions: ReactNode };
  scrollKey?: string;
  scrollReady?: boolean;
  scrollResetToken?: number;
  fill?: boolean;
  contentStyle?: ViewProps['style'];
  virtualList?: ViewportListProps<Item>;
  docked?: boolean;
  viewportTestID?: string;
}>) {
  'use no memo';
  useLocale();
  const scroll = useRef<ViewportScroll>(null),
    offset = useRef(0),
    content = useRef(0),
    viewport = useRef({ top: 0, height: 0 });
  const [initialOffset] = useState(() =>
    scrollKey ? readRootSnapshot(scrollKey + ':scroll', 0) : 0,
  );
  const targetOffset = useRef(initialOffset),
    active = useRef(false);
  const [contentOffset] = useState(() => ({ x: 0, y: initialOffset }));
  const restored = useRef(false),
    reduced = useReducedMotion();
  const sheet = useContext(SheetBodyContext);
  const sheetScroll = sheet?.scroll;
  const sheetOffset = sheet?.scrollY;
  const latestGeometry = useRef<Geometry | null>(null);
  const focusedGroup = useRef<FieldGroup | null>(null);
  const [inline, setInline] = useState(false);
  const bodyHeight = useRef<number | null>(null);
  const footerHeight = useRef(0);
  const checkContentFit = () => {
    if (
      inlineFooter?.when === 'overflow' &&
      bodyHeight.current !== null &&
      content.current > bodyHeight.current + 1
    ) {
      // Stay inline for the rest of this decision. Switching back after the
      // controls move would cause a layout loop and reset keyboard focus.
      setInline(true);
    }
  };
  const measure = useCallback(
    (after?: () => void) =>
      scroll.current
        ?.getNativeScrollRef()
        ?.measureInWindow((_x: number, y: number, _width: number, height: number) => {
          viewport.current = { top: y, height };
          after?.();
        }),
    [],
  );
  const reveal = useCallback(
    (top: number, bottom: number) => {
      const { top: start, height } = viewport.current;
      if (!height) return;
      // Newly inserted feedback can finish layout before onContentSizeChange.
      // The scroll view itself clamps to its actual content in that frame.
      const y = revealRange(top, bottom, start, height, offset.current, Infinity);
      if (Math.abs(y - offset.current) > 1) scroll.current?.scrollTo({ y, animated: !reduced });
    },
    [reduced],
  );
  const restore = useCallback(() => {
    if (
      !active.current ||
      !scrollKey ||
      !scrollReady ||
      restored.current ||
      !content.current ||
      !viewport.current.height
    )
      return;
    if (content.current < viewport.current.height - 1) return;
    const y = Math.min(
      targetOffset.current,
      Math.max(0, content.current - viewport.current.height),
    );
    restored.current = true;
    offset.current = y;
    // Applying the same initial contentOffset again may produce no native scroll event.
    sheetOffset?.set(y);
    scroll.current?.scrollTo({ y, animated: false });
  }, [scrollKey, scrollReady, sheetOffset]);
  const revealCaret = useCallback(() => {
    const data = latestGeometry.current;
    if (!active.current || !data?.hasCaret || !data.hasViewport || data.viewportHeight < 1) return;
    const y = revealRange(
      data.caretTop,
      data.caretBottom,
      data.viewportTop,
      data.viewportHeight,
      data.viewportScrollY,
      content.current,
      focusedGroup.current?.field === data.field ? focusedGroup.current : undefined,
    );
    if (Math.abs(y - data.viewportScrollY) > 1) {
      offset.current = y;
      scroll.current?.scrollTo({ y, animated: false });
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      active.current = true;
      restored.current = false;
      targetOffset.current = scrollKey ? readRootSnapshot(scrollKey + ':scroll', 0) : 0;
      measure(restore);
      return () => {
        active.current = false;
      };
    }, [scrollKey, measure, restore]),
  );
  const previousReset = useRef({ key: scrollKey, token: scrollResetToken });
  useEffect(() => {
    const previous = previousReset.current;
    previousReset.current = { key: scrollKey, token: scrollResetToken };
    if (previous.token === scrollResetToken || scrollResetToken == null || !active.current) return;
    const y =
      previous.key !== scrollKey && scrollKey ? readRootSnapshot(scrollKey + ':scroll', 0) : 0;
    targetOffset.current = y;
    offset.current = y;
    restored.current = false;
    if (scrollKey) writeRootSnapshot(scrollKey + ':scroll', y);
    scroll.current?.scrollTo({ y, animated: false });
    measure(restore);
  }, [scrollResetToken, scrollKey, measure, restore]);
  const rememberScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!event.nativeEvent.layoutMeasurement.height) return;
      offset.current = event.nativeEvent.contentOffset.y;
      if (active.current && scrollKey && scrollReady && restored.current)
        writeRootSnapshot(scrollKey + ':scroll', offset.current);
    },
    [scrollKey, scrollReady],
  );
  const scrollProps: ScrollViewProps = {
    testID: viewportTestID,
    style: fill ? { flex: 1 } : { flexShrink: 1 },
    contentOffset,
    // Leave text-to-text taps alone. A deliberate scroll ends typing, while a
    // handled tap still reaches its control the first time.
    keyboardDismissMode: sheet && !virtualList ? 'on-drag' : 'none',
    keyboardShouldPersistTaps: 'handled',
    contentContainerStyle: contentStyle,
    onLayout: (event) => {
      bodyHeight.current = event.nativeEvent.layout.height;
      checkContentFit();
      measure(restore);
    },
    onContentSizeChange: (_, height) => {
      content.current = height;
      checkContentFit();
      measure(restore);
    },
    onScroll: rememberScroll,
    scrollEventThrottle: 16,
  };
  const attachScroll = useCallback(
    (node: ComponentRef<typeof Animated.ScrollView> | null) => {
      scroll.current = node && typeof node === 'object' && 'scrollTo' in node ? node : null;
      sheetScroll?.(scroll.current?.getNativeScrollRef());
    },
    [sheetScroll],
  );
  const attachList = useCallback(
    (node: Animated.FlatList<Item> | null) => {
      scroll.current = node && {
        getNativeScrollRef: () => {
          const native = node.getNativeScrollRef();
          return native && 'measureInWindow' in native ? native : null;
        },
        scrollTo: ({ y, animated }) => node.scrollToOffset({ offset: y, animated }),
      };
      sheetScroll?.(scroll.current?.getNativeScrollRef());
    },
    [sheetScroll],
  );
  const Footer = sheet ? Pressable : View;
  const contents = (
    <>
      <FormFocus.Provider value={reveal}>
        <View
          style={fill ? { flex: 1, overflow: 'hidden' } : { flexShrink: 1, overflow: 'hidden' }}
        >
          {virtualList ? (
            <Animated.FlatList<Item>
              {...virtualList}
              {...scrollProps}
              contentContainerStyle={[scrollProps.contentContainerStyle, { gap: 0 }]}
              ref={attachList}
            />
          ) : (
            <Animated.ScrollView ref={attachScroll} {...scrollProps}>
              {children}
              {inline &&
                (inlineFooter?.when === 'keyboard' ? (
                  // The action bar already provides its side and bottom insets.
                  <View style={{ marginHorizontal: -space.gutter, marginBottom: -space.gutter }}>
                    {inlineFooter.actions}
                  </View>
                ) : (
                  inlineFooter?.actions
                ))}
            </Animated.ScrollView>
          )}
        </View>
      </FormFocus.Provider>
      {footer && !inline && (
        <Footer
          accessible={false}
          focusable={false}
          onPress={sheet ? () => Keyboard.dismiss() : undefined}
          onLayout={(event) => {
            footerHeight.current = event.nativeEvent.layout.height;
            measure();
          }}
        >
          {footer}
        </Footer>
      )}
    </>
  );
  const observe = (data: Geometry, insetGrowth: number) => {
    latestGeometry.current = data;
    if (inlineFooter?.when === 'keyboard') {
      const next = inlineKeyboardActions(
        inline,
        data.imeVisible,
        data.hasViewport ? data.viewportHeight : undefined,
        footerHeight.current,
        insetGrowth,
      );
      if (next !== inline) setInline(next);
    }
    if (data.shouldReveal) requestAnimationFrame(revealCaret);
  };
  // Sheets shrink to their content; pages fill their already-resized window.
  return (
    <WindowGeometryRegion fill={fill} onGeometry={observe} docked={docked}>
      <FocusedGroup.Provider value={focusedGroup}>{contents}</FocusedGroup.Provider>
    </WindowGeometryRegion>
  );
}
