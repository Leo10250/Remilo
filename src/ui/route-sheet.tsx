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
import { SheetSurface } from './sheet-surface';
import { confirmations } from './confirmation-state';
import { useRouteFocus } from './route-focus';
import { useFontScaleOverride } from './theme';
import { space } from './tokens';

const SheetFooter =
  Platform.OS === 'android' ? requireNativeView<ViewProps>('RemiloFormGeometry', 'Footer') : View;

const RouteMotion = createContext<{
  progress: SharedValue<number>;
  nested: boolean;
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
  const routes = navigation.getState()?.routes ?? [];
  const previous = routes[routes.findIndex((route) => route.key === key) - 1];
  const nested = !!previous && sheetRoutes.includes(previous.name);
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
    <RouteMotion.Provider value={{ progress, leave, finish, nested }}>
      <View
        style={{ flex: 1, opacity: focused ? 1 : 0 }}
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
  inset = 20,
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
  const { header, scrollingTitle } = useSheetHeader({
    title,
    actions,
    ink: colors.ink,
    onBack: motion?.nested ? onClose : undefined,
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
            marginTop: scale >= 1.6 || (!editor && height < 580) ? space.xs : inset,
            flex: editor ? 1 : undefined,
            flexShrink: 1,
            overflow: 'hidden',
            backgroundColor: colors.surface,
          }}
        >
          <FormViewport
            fill={editor}
            footer={footer && <SheetFooter>{footer}</SheetFooter>}
            inlineFooter={
              editor && footer
                ? {
                    when: 'keyboard',
                    // The action bar already supplies its own side and bottom insets.
                    actions: (
                      <View
                        style={{ marginHorizontal: -space.gutter, marginBottom: -space.gutter }}
                      >
                        {footer}
                      </View>
                    ),
                  }
                : undefined
            }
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
