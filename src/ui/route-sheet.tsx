import { requireNativeView } from 'expo';
import { useNavigation, useRoute } from 'expo-router';
import { usePreventRemoveContext, type NavigationAction } from 'expo-router/react-navigation';
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type PropsWithChildren,
  type ReactNode,
} from 'react';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import { Platform, View, useWindowDimensions, type ViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from '../localization/react';
import { ControlSurface, useSheetHeader } from './components';
import { readingColumn } from './app-bar';
import { FormViewport } from './form-viewport';
import { useContainedColors } from './contained-style';
import { useReducedMotion } from './motion';
import { SheetSurface, sheetFrame, type SheetRouteLink } from './sheet-surface';
import { confirmations } from './confirmation-state';
import { useRouteFocus } from './route-focus';
import { useFontScaleOverride } from './theme';
import { space } from './tokens';

const SheetFooter =
  Platform.OS === 'android' ? requireNativeView<ViewProps>('RemiloFormGeometry', 'Footer') : View;

const RouteStack = createContext<SheetRouteLink['stack'] | null>(null);

export function SheetRouteStack({ children }: PropsWithChildren) {
  const [stack] = useState<SheetRouteLink['stack']>(() => new Map());
  return <RouteStack.Provider value={stack}>{children}</RouteStack.Provider>;
}

const RouteMotion = createContext<{
  progress: SharedValue<number>;
  link?: SheetRouteLink;
  leave: (action: NavigationAction) => void;
  finish?: () => void;
} | null>(null);

/** Keep a single pending removal across loading, editor and review renders.
 * Existing prevent-remove guards own the decision to discard or stay. */
export function SheetRoute({
  children,
  sheetRoutes,
}: PropsWithChildren<{ sheetRoutes: readonly string[] }>) {
  const navigation = useNavigation();
  const { focused } = useRouteFocus();
  const { key } = useRoute();
  const stack = useContext(RouteStack);
  const routes = navigation.getState()?.routes ?? [];
  const index = routes.findIndex((route) => route.key === key);
  let depth = 0;
  while (index > depth && sheetRoutes.includes(routes[index - depth - 1].name)) depth++;
  const parentKey = depth ? routes[index - 1].key : undefined;
  const link = stack ? { stack, key, parentKey, depth } : undefined;
  const reduced = useReducedMotion();
  const progress = useSharedValue(reduced ? 0 : 1);
  const [pending, setPending] = useState<NavigationAction>();
  if (pending && !focused) setPending(undefined);
  const leave = useCallback(
    (action: NavigationAction) => {
      if (!navigation.isFocused() || reduced) navigation.dispatch(action);
      else setPending((current) => current ?? action);
    },
    [navigation, reduced],
  );
  const finish =
    pending && focused
      ? () => {
          if (navigation.isFocused() && !confirmations.getSnapshot()) navigation.dispatch(pending);
          setPending(undefined);
        }
      : undefined;
  return (
    <RouteMotion.Provider value={{ progress, leave, finish, link }}>
      <View
        style={{ flex: 1 }}
        pointerEvents={focused ? 'auto' : 'none'}
        accessibilityElementsHidden={!focused}
        importantForAccessibility={focused ? 'auto' : 'no-hide-descendants'}
      >
        {children}
      </View>
    </RouteMotion.Provider>
  );
}

/** Only intercept removals while a real sheet is mounted. Redirects without a
 * visible surface must still work, including direct links into routine edits. */
function useSheetRemoval(reduced: boolean) {
  const navigation = useNavigation();
  const { key } = useRoute();
  const { preventedRoutes } = usePreventRemoveContext();
  const guarded = !!preventedRoutes[key]?.preventRemove;
  const motion = useContext(RouteMotion);
  useLayoutEffect(
    () =>
      navigation.addListener('beforeRemove', (event) => {
        if (event.defaultPrevented || !navigation.isFocused()) return;
        if (motion?.finish || confirmations.getSnapshot()) {
          event.preventDefault();
          return;
        }
        if (!motion || guarded || reduced) return;
        event.preventDefault();
        motion.leave(event.data.action);
      }),
    [navigation, guarded, reduced, motion],
  );
  return motion;
}

/** Resume the original, already reviewed action after an explicit Discard. */
export function useSheetDispatch() {
  const motion = useContext(RouteMotion);
  const navigation = useNavigation();
  return motion?.leave ?? navigation.dispatch;
}

/** An addressable Stack screen whose existing navigation guard owns every exit. */
export function RouteSheet({
  title,
  onClose,
  footer,
  actions,
  editor = false,
  inset,
  scrollKey,
  children,
}: PropsWithChildren<{
  title: string;
  onClose: () => void;
  footer?: ReactNode;
  actions?: ReactNode;
  editor?: boolean;
  inset?: number;
  scrollKey?: string;
}>) {
  const t = useTranslation();
  const colors = useContainedColors();
  const reduced = useReducedMotion();
  const motion = useSheetRemoval(reduced);
  const covered = !!useSyncExternalStore(
    confirmations.subscribe,
    confirmations.getSnapshot,
    confirmations.getSnapshot,
  );
  // Use the already measured root insets on the first frame of this transparent route.
  const safeArea = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const scale = Math.max(fontScale, useFontScaleOverride());
  const depth = motion?.link?.depth ?? 0;
  const { reveal, top } = sheetFrame(
    height,
    scale >= 1.6,
    depth,
    !editor && height < 580 ? space.xs : inset,
  );
  const { header, scrollingTitle } = useSheetHeader({
    title,
    actions,
    ink: colors.ink,
    onBack: depth ? onClose : undefined,
    onClose,
    closeLabel: t('p7_close_sheet'),
  });
  const sheet = (
    <ControlSurface.Provider value="form">
      <View
        style={{
          flex: 1,
          justifyContent: 'flex-end',
          paddingTop: safeArea.top,
          paddingLeft: safeArea.left,
          paddingRight: safeArea.right,
        }}
      >
        <SheetSurface
          routeProgress={motion?.progress}
          routeLink={motion?.link}
          reveal={reveal}
          anchoredTop={editor}
          onExited={motion?.finish}
          covered={covered}
          header={header}
          gripColor={colors.dot}
          onClose={onClose}
          reduced={reduced}
          style={{
            ...readingColumn,
            // The title stays anchored as the keyboard takes space from the scroll area.
            marginTop: top,
            flex: editor ? 1 : undefined,
            flexShrink: 1,
            overflow: 'hidden',
            backgroundColor: colors.surface,
          }}
        >
          <FormViewport
            fill={editor}
            footer={footer && <SheetFooter>{footer}</SheetFooter>}
            inlineFooter={editor && footer ? { when: 'keyboard', actions: footer } : undefined}
            scrollKey={scrollKey}
            contentStyle={{
              flexGrow: editor ? 1 : 0,
              padding: space.gutter,
              gap: space.md,
              backgroundColor: colors.background,
            }}
          >
            {scrollingTitle}
            {children}
          </FormViewport>
        </SheetSurface>
      </View>
    </ControlSurface.Provider>
  );
  return sheet;
}
