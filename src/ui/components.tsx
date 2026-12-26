import type { TimeConversion } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import {
  contained,
  ContainedButton,
  ContainedIcon,
  ContainedText,
  containedTextStyle,
  TextWidthProbe,
  useContainedColors,
} from './contained-style';
import { textMetrics, lineHeightFor, typography, space, shape } from './tokens';
import type { Colors } from './colors';
import { useLocalizedState, useLocale, useTranslation } from '../localization/react';
import { t, ownedMessage, currentLanguage, type LocalizedMessage } from '../localization';
import { useTimeFormatting, useTimeDisplay } from './time-display';
import { keepClockTogether } from '../domain/time-display';

import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { SymbolView, unstable_getMaterialSymbolSourceAsync } from 'expo-symbols';
import { router } from 'expo-router';
import { restoreControlFocus, useModalReturnFocus, useRouteFocus } from './route-focus';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Children,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type PropsWithChildren,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Image,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  type TextInput,
  View,
  useWindowDimensions,
  type ImageSourcePropType,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SheetBodyContext, SheetSurface, SheetTextInput } from './sheet-surface';
import { SheetExit, SheetPresence } from './sheet-presence';
import {
  PresentationProvider,
  useAppearanceHold,
  useAtmosphere,
  useFoundationStyle,
  usePresentationState,
  useFontScaleOverride,
  useTheme,
} from './theme';
import { civilAt, deviceZone, mergeCivil, pickerCivil } from '../domain/time';
import { engine, nativeAvailable } from './native';
import type { Tone } from '../domain/actions';
import { useReducedMotion } from './motion';
import { FormViewport, useRevealInput, type ViewportListProps } from './form-viewport';
import { presentation } from './atmosphere.generated';
import { ScrollChromeProvider, usePageChrome, useScrollChrome } from './scroll-chrome';
import { headerScrimGeometry, headerTransition } from './header-transition';
import { scheduleSnackbarDismiss } from './snackbar-timeout';
import { confirmations, rememberConfirmationFocus } from './confirmation-state';
import { launcherDraft } from '../domain/launcher-draft';
import { disclosureAutoOpen } from './disclosure-state';

type ConnectedCorners = Pick<
  ViewStyle,
  | 'borderRadius'
  | 'borderTopLeftRadius'
  | 'borderTopRightRadius'
  | 'borderBottomLeftRadius'
  | 'borderBottomRightRadius'
>;
const ConnectedRowContext = createContext<ConnectedCorners | null>(null);
const StretchActionContext = createContext(false);
type SheetPurpose = 'commands' | 'picker' | 'form';
export const ControlSurface = createContext<'page' | SheetPurpose | null>(null);

function isSheet(surface: 'page' | SheetPurpose | null) {
  return surface !== null && surface !== 'page';
}

const PressedRowInk = createContext<Colors['tonalPressedInk'] | null>(null);

function useRowInk() {
  const colors = useTheme();
  return useContext(PressedRowInk) ?? colors;
}

/** Keep press feedback local to the target, including its supporting text and statuses. */
export function RowPressable({
  style,
  tonal,
  children,
  ...props
}: PropsWithChildren<
  Omit<ComponentProps<typeof Pressable>, 'style' | 'children'> & {
    style: ViewStyle;
    tonal?: boolean;
  }
>) {
  const colors = useTheme();
  const pressFill =
    style.backgroundColor === colors.selectedSurface
      ? colors.selectedPressed
      : tonal === false && !style.backgroundColor
        ? colors.canvasPressed
        : colors.tonalPressed;
  return (
    <Pressable
      {...props}
      style={({ pressed }) =>
        pressed && !props.disabled ? { ...style, backgroundColor: pressFill } : style
      }
    >
      {({ pressed }) => (
        <PressedRowInk.Provider value={pressed && !props.disabled ? colors.tonalPressedInk : null}>
          {children}
        </PressedRowInk.Provider>
      )}
    </Pressable>
  );
}

function RowLabel({
  label,
  color,
  destructive,
  prominent = false,
}: {
  label: string;
  color?: string;
  destructive?: boolean;
  prominent?: boolean;
}) {
  const colors = useRowInk();
  return (
    <ContainedText
      role={prominent ? 'heading' : 'label'}
      style={{ color: color ?? (destructive ? colors.danger : colors.ink) }}
    >
      {label}
    </ContainedText>
  );
}

function RowIcon({
  icon,
  compact = false,
  narrow,
  command = false,
  disabledInk,
  destructive = false,
}: {
  icon: IconName;
  compact?: boolean;
  narrow: boolean;
  command?: boolean;
  disabledInk?: string;
  destructive?: boolean;
}) {
  const colors = useRowInk();
  return (
    <Icon
      name={icon}
      size={(compact && !command) || narrow ? 20 : contained.row.glyph}
      color={disabledInk ?? (destructive ? colors.danger : colors.muted)}
    />
  );
}
export const useConnectedRowCorners = () => useContext(ConnectedRowContext);

function RowFocus({ corners }: { corners: ConnectedCorners }) {
  'use no memo';
  useLocale();
  const colors = useTheme();
  return (
    <View
      pointerEvents="none"
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, corners, { borderWidth: 2, borderColor: colors.accent }]}
    />
  );
}

export type IconName =
  | 'arrow_back'
  | 'settings'
  | 'search'
  | 'filter_list'
  | 'add'
  | 'repeat'
  | 'more_vert'
  | 'close'
  | 'check'
  | 'check_circle'
  | 'radio_button_unchecked'
  | 'remove_circle_outline'
  | 'expand_more'
  | 'expand_less'
  | 'chevron_right'
  | 'alarm'
  | 'notifications'
  | 'lock'
  | 'volume_up'
  | 'vibration'
  | 'snooze'
  | 'schedule'
  | 'palette'
  | 'download'
  | 'upload'
  | 'delete'
  | 'info'
  | 'warning'
  | 'error'
  | 'edit'
  | 'content_copy'
  | 'pause'
  | 'play_arrow'
  | 'event'
  | 'folder'
  | 'notes'
  | 'undo'
  | 'restart_alt'
  | 'refresh'
  | 'history'
  | 'stop'
  | 'menu'
  | 'language'
  | 'checklist'
  | 'format_list_numbered'
  | 'restore'
  | 'delete_forever'
  | 'task_alt'
  | 'cancel'
  | 'alarm_off'
  | 'hourglass_empty'
  | 'block'
  | 'notification_important'
  | 'medication'
  | 'eco'
  | 'fitness_center'
  | 'restaurant'
  | 'celebration'
  | 'book'
  | 'bedtime'
  | 'home'
  | 'link_off'
  | 'open_in_new'
  | 'image';
export function Icon({
  name,
  color,
  size = 24,
}: {
  name: IconName;
  color?: string;
  size?: number;
}) {
  'use no memo';
  useLocale();
  const colors = useTheme();
  return (
    <View
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, flexShrink: 0 }}
    >
      {Platform.OS === 'android' ? (
        <AndroidSymbol name={name} color={color ?? colors.muted} size={size} />
      ) : (
        <SymbolView
          name={{ android: name, web: name }}
          size={size}
          tintColor={color ?? colors.muted}
          style={{ width: size, height: size }}
          accessible={false}
        />
      )}
    </View>
  );
}
const symbolImages = new Map<string, Promise<ImageSourcePropType | null>>();
const ScenicChrome = createContext(false);
function AndroidSymbol({ name, color, size }: { name: IconName; color: string; size: number }) {
  'use no memo';
  useLocale();
  // SDK 57 SymbolView uses a scaling Text inside a fixed frame. Render the same
  // bundled Material glyph as an image so 200% text does not clip navigation icons.
  const key = name + ':' + color + ':' + size;
  const [loaded, setLoaded] = useState<{ key: string; source: ImageSourcePropType | null }>();
  useEffect(() => {
    let live = true;
    let image = symbolImages.get(key);
    if (!image) {
      image = unstable_getMaterialSymbolSourceAsync(name, size, color);
      symbolImages.set(key, image);
    }
    void image
      .then((source) => {
        if (live) setLoaded({ key, source });
      })
      .catch(() => {
        symbolImages.delete(key);
        if (live) setLoaded({ key, source: null });
      });
    return () => {
      live = false;
    };
  }, [key, name, color, size]);
  if (loaded?.key !== key) return null;
  return loaded.source ? (
    <Image accessible={false} source={loaded.source} style={{ width: size, height: size }} />
  ) : (
    <SymbolView
      name={{ android: name }}
      tintColor={color}
      size={size}
      style={{ width: size, height: size }}
    />
  );
}
export function IconButton({
  icon,
  label,
  onPress,
  disabled = false,
  destructive = false,
  emphasized = false,
  expanded,
  buttonRef,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  emphasized?: boolean;
  destructive?: boolean;
  expanded?: boolean;
  buttonRef?: Ref<View>;
}) {
  'use no memo';
  useLocale();
  const colors = useTheme();
  const foundation = useFoundationStyle(),
    state = usePresentationState(),
    scenic = useContext(ScenicChrome),
    [focused, setFocused] = useState(false);
  const c = foundation?.colors;
  return (
    <Pressable
      ref={buttonRef}
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-expanded={expanded}
      disabled={disabled}
      accessibilityState={{ disabled, ...(expanded !== undefined ? { expanded } : {}) }}
      onFocus={(event) => {
        rememberConfirmationFocus(event.currentTarget);
        setFocused(true);
      }}
      onBlur={() => setFocused(false)}
      onPress={(event) => {
        rememberConfirmationFocus(event.currentTarget);
        onPress();
      }}
      style={({ pressed }) => ({
        minWidth: 48,
        minHeight: 48,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 24,
        backgroundColor:
          !disabled && (pressed || state === 'pressed')
            ? scenic
              ? colors.ink + '20'
              : colors.tonalPressed
            : 'transparent',
        borderWidth: 2,
        borderColor:
          focused || state === 'focused'
            ? scenic
              ? colors.ink
              : (c?.focus ?? colors.accent)
            : 'transparent',
      })}
    >
      <Icon
        name={icon}
        color={
          !scenic && disabled
            ? (c?.disabledInk ?? colors.muted)
            : destructive
              ? colors.danger
              : emphasized
                ? colors.accent
                : colors.ink
        }
      />
    </Pressable>
  );
}
export function Copy({
  children,
  muted = false,
  size = typography.body,
  heading = false,
}: PropsWithChildren<{ muted?: boolean; size?: number; heading?: boolean }>) {
  const colors = useRowInk();
  const role = heading
    ? size === typography.title
      ? 'detail'
      : size === typography.heading
        ? 'heading'
        : 'action'
    : size === typography.supporting
      ? 'value'
      : 'body';
  const scale = useFontScaleOverride();
  const exact = contained.type[role].size === size;
  return (
    <ContainedText
      role={role}
      accessibilityRole={heading ? 'header' : undefined}
      style={{
        color: muted ? colors.muted : colors.ink,
        ...(!exact && { fontSize: size * scale, lineHeight: lineHeightFor(size) * scale }),
      }}
    >
      {children}
    </ContainedText>
  );
}
export function Heading({ children }: PropsWithChildren) {
  return (
    <Copy heading size={typography.heading}>
      {children}
    </Copy>
  );
}
const actionIconSize = 20;
export function Button({
  label,
  onPress,
  disabled = false,
  guarded = false,
  variant = 'primary',
  icon,
  busy = false,
  accessibilityLabel,
  accessibilityHint,
  buttonRef,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Block a conflicting tap during a local draft conversion without flashing a save state. */
  guarded?: boolean;
  variant?: 'primary' | 'secondary' | 'neutral' | 'danger' | 'outlined' | 'dangerOutline';
  icon?: IconName;
  busy?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  buttonRef?: Ref<View>;
}) {
  'use no memo';
  useLocale();
  const colors = useTheme(),
    scale = useFontScaleOverride();
  const foundation = useFoundationStyle(),
    state = usePresentationState(),
    stretch = useContext(StretchActionContext),
    [focused, setFocused] = useState(false);

  const filled = variant === 'primary' || variant === 'danger';
  const c = foundation?.colors,
    blocked = disabled || busy;
  const palette = c ?? colors;
  const foreground =
    blocked && c
      ? c.disabledInk
      : {
          primary: state === 'pressed' && c ? c.onPrimaryPressed : palette.accentInk,
          danger: palette.dangerInk,
          secondary: palette.accent,
          outlined: palette.ink,
          dangerOutline: blocked ? colors.ink : colors.danger,
          neutral: palette.ink,
        }[variant];
  const restingFill = {
    primary: palette.accent,
    danger: c?.dangerSurface ?? colors.danger,
    secondary: colors.surface,
    neutral: palette.track,
    outlined: 'transparent',
    dangerOutline: 'transparent',
  }[variant];
  const outline =
    variant === 'dangerOutline'
      ? foreground
      : variant === 'outlined'
        ? blocked
          ? (c?.disabledInk ?? colors.muted)
          : (c?.outline ?? colors.border)
        : c && variant === 'secondary'
          ? foreground
          : 'transparent';
  const button = (
    <Pressable
      ref={buttonRef}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: blocked || guarded, busy }}
      disabled={blocked || guarded}
      onPress={(event) => {
        rememberConfirmationFocus(event.currentTarget);
        onPress();
      }}
      onFocus={(event) => {
        rememberConfirmationFocus(event.currentTarget);
        setFocused(true);
      }}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => {
        const active = !blocked && (pressed || state === 'pressed');

        const highlight = !blocked && (focused || state === 'focused');
        // Reserve the stroke at rest so press and focus never move the label.
        const emphasized = highlight || active;
        const tint =
          !filled &&
          (active || (highlight && (variant === 'secondary' || variant === 'dangerOutline')));
        let backgroundColor = restingFill;
        if (c && blocked) backgroundColor = c.disabledSurface;
        else if (active && variant === 'danger') backgroundColor = colors.dangerPressed;
        else if (active && variant === 'primary') backgroundColor = colors.primaryPressed;
        else if (active && variant === 'neutral') backgroundColor = colors.trackPressed;
        else if (tint) backgroundColor = colors.tonalPressed;
        const borderColor = emphasized
          ? filled || variant === 'dangerOutline'
            ? foreground
            : (c?.focus ?? colors.accent)
          : outline;
        return [
          styles.button,
          {
            backgroundColor,
            borderColor,
            borderRadius: shape.roundAction,
            borderWidth: 2,
            flexGrow: stretch ? 1 : undefined,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.sm,
          },
        ];
      }}
    >
      {(icon || busy) && (
        <View style={{ width: actionIconSize, height: actionIconSize, flexShrink: 0 }}>
          {busy ? (
            <ActivityIndicator color={foreground} size={actionIconSize} />
          ) : (
            icon && <Icon name={icon} color={foreground} size={actionIconSize} />
          )}
        </View>
      )}
      <Text
        style={{
          color: foreground,
          minWidth: 0,
          flexShrink: 1,
          textAlign: 'center',
          ...containedTextStyle('action', scale, currentLanguage() === 'zh-Hans'),
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
  return button;
}
export function TimingCard({ children }: PropsWithChildren) {
  const colors = useTheme();
  return (
    <View
      style={{
        backgroundColor: colors.surface,
        marginHorizontal: -space.gutter,
        marginTop: -space.gutter,
        paddingHorizontal: space.gutter,
        paddingVertical: space.md,
        gap: space.sm,
      }}
    >
      {children}
    </View>
  );
}
export function Card({ children }: PropsWithChildren) {
  'use no memo';
  useLocale();
  return <View style={[styles.card, { backgroundColor: useTheme().surface }]}>{children}</View>;
}
export function Field({
  label,
  error,
  inputRef,
  compactMultiline = false,
  required = false,
  composer = false,
  ...props
}: TextInputProps & {
  label: string;
  error?: string | LocalizedMessage;
  inputRef?: Ref<TextInput>;
  compactMultiline?: boolean;
  required?: boolean;
  composer?: boolean;
}) {
  'use no memo';
  const t = useTranslation();
  const colors = useTheme(),
    scale = useFontScaleOverride();
  const { fontScale } = useWindowDimensions();
  const foundation = useFoundationStyle(),
    [focused, setFocused] = useState(false);
  const [contentHeight, setContentHeight] = useState(0);
  const wrapper = useRef<View>(null),
    reveal = useRevealInput();
  const show = useCallback(
    (entire = false) =>
      wrapper.current?.measureInWindow((_x, top, _width, height) =>
        reveal(top, entire ? top + height : top + Math.min(height, 96)),
      ),
    [reveal],
  );
  useEffect(() => {
    if (error) {
      const frame = requestAnimationFrame(() => show(true));
      return () => cancelAnimationFrame(frame);
    }
  }, [error, show]);
  const onContentSizeChange = props.onContentSizeChange;
  const resize = useCallback<NonNullable<TextInputProps['onContentSizeChange']>>(
    (event) => {
      setContentHeight(Math.ceil(event.nativeEvent.contentSize.height) + 2);
      onContentSizeChange?.(event);
    },
    [onContentSizeChange],
  );
  const titleStyle = composer
    ? containedTextStyle('detail', scale, currentLanguage() === 'zh-Hans')
    : undefined;
  const lineHeight = titleStyle?.lineHeight ?? lineHeightFor(typography.body, 1.4) * scale;
  // Scrollable text paints through a textarea's vertical padding. Once the
  // field fills, keep the viewport on line boundaries and move that space
  // outside it. Leave room for the actual underline or the two field edges.
  const line = lineHeight * fontScale;
  const stroke = composer && !(focused || error) ? 1 : 2;
  const capped = compactMultiline && contentHeight > Math.ceil(3 * line) + 22;
  const titleHeight = capped
    ? Math.ceil(3 * line) + stroke
    : Math.max(48, Math.ceil(line) + 22, contentHeight);
  return (
    <View
      ref={wrapper}
      style={[
        { gap: space.xs },
        composer && {
          backgroundColor: colors.surface,
          marginHorizontal: -space.gutter,
          marginTop: -space.md,
          paddingHorizontal: space.gutter,
          paddingVertical: space.md,
        },
      ]}
    >
      {!composer && (
        <Copy muted size={typography.supporting}>
          {required ? t('field_required_label', { label }) : label}
        </Copy>
      )}
      <SheetTextInput
        ref={inputRef}
        accessibilityLabel={required ? t('field_required_label', { label }) : label}
        placeholderTextColor={colors.muted}
        selectionColor={colors.accent}
        cursorColor={colors.accent}
        {...props}
        placeholder={composer && Math.max(scale, fontScale) >= 1.6 ? label : props.placeholder}
        onContentSizeChange={
          props.multiline && (foundation || compactMultiline) ? resize : props.onContentSizeChange
        }
        onFocus={(event) => {
          rememberConfirmationFocus(event.currentTarget);
          setFocused(true);
          requestAnimationFrame(() => show());
          props.onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          props.onBlur?.(event);
        }}
        style={[
          styles.input,
          {
            color: colors.ink,
            borderRadius: foundation?.tokens.shape.field ?? shape.field,
            backgroundColor: colors.surface,
            borderColor: error
              ? colors.danger
              : focused && foundation
                ? foundation.colors.focus
                : (foundation?.colors.outline ?? colors.muted),
            minHeight: compactMultiline
              ? 48
              : props.multiline
                ? Math.max(80, foundation ? contentHeight : 80)
                : 48,
            ...(compactMultiline ? { height: titleHeight, lineHeight } : {}),
            ...(capped ? { paddingVertical: 0, marginVertical: 10 } : {}),
            fontSize: typography.body * scale,
            ...textMetrics(typography.body, scale),
          },
          composer && {
            paddingHorizontal: 0,
            backgroundColor: 'transparent',
            borderWidth: 0,
            borderBottomWidth: focused || error ? 2 : 1,
            borderRadius: 0,
            ...titleStyle,
          },
          props.style,
        ]}
      />
      {!!error && (
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
          <Icon name="error" color={colors.danger} size={20} />
          <Text
            accessibilityRole="alert"
            style={{
              flex: 1,
              color: colors.danger,
              ...containedTextStyle('value', scale, currentLanguage() === 'zh-Hans'),
            }}
          >
            {ownedMessage(error)}
          </Text>
        </View>
      )}
    </View>
  );
}
/** Paired numeric inputs and picker values use identical single-line field metrics. */
export const singleLineFieldMetrics = (scale: number) => ({
  minHeight: 56,
  lineHeight: lineHeightFor(typography.body) * scale,
  textAlignVertical: 'center' as const,
});
export function PickerField({
  label,
  value,
  accessibilityLabel,
  accessibilityHint,
  onPress,
  disabled = false,
  buttonRef,
  tonal = false,
}: {
  label: string;
  value: string;
  accessibilityLabel: string;
  accessibilityHint?: string;
  onPress: () => void;
  disabled?: boolean;
  buttonRef?: Ref<View>;
  tonal?: boolean;
}) {
  'use no memo';
  const t = useTranslation();
  const colors = useTheme(),
    foundation = useFoundationStyle(),
    scale = useFontScaleOverride(),
    [focused, setFocused] = useState(false);
  const ink = disabled ? (foundation?.colors.disabledInk ?? colors.muted) : colors.ink;
  return (
    <View style={{ gap: space.xs }}>
      <View aria-hidden importantForAccessibility="no-hide-descendants">
        <Copy muted size={typography.supporting}>
          {label}
        </Copy>
      </View>
      <Pressable
        ref={buttonRef}
        accessibilityRole="button"
        accessibilityLabel={t('picker_field_value', { label: accessibilityLabel, value })}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={(event) => {
          rememberConfirmationFocus(event.currentTarget);
          onPress();
        }}
        onFocus={(event) => {
          rememberConfirmationFocus(event.currentTarget);
          setFocused(true);
        }}
        onBlur={() => setFocused(false)}
        style={({ pressed }) => [
          styles.input,
          singleLineFieldMetrics(scale),
          {
            borderRadius: foundation?.tokens.shape.field ?? shape.field,
            backgroundColor: pressed && !disabled ? colors.tonalPressed : colors.surface,
            borderColor: focused
              ? (foundation?.colors.focus ?? colors.accent)
              : tonal
                ? 'transparent'
                : (foundation?.colors.outline ?? colors.muted),
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.sm,
          },
        ]}
      >
        <Text
          style={{
            flex: 1,
            minWidth: 0,
            color: ink,
            fontSize: typography.body * scale,
            lineHeight: lineHeightFor(typography.body) * scale,
            ...textMetrics(typography.body, scale),
          }}
        >
          {value}
        </Text>
        <Icon name="chevron_right" size={20} color={disabled ? ink : colors.muted} />
      </Pressable>
    </View>
  );
}
type SettingRowContent = PropsWithChildren<{
  label: string;
  value?: string;
  icon?: IconName;
  description?: string;
  supporting?: ReactNode;
  minHeight?: number;
  disabled?: boolean;
  destructive?: boolean;
  statusLabel?: string;
  compact?: boolean;
  prominent?: boolean;
  accessibilityLabel?: string;
  buttonRef?: Ref<View>;
}>;

export function SettingRow({
  label,
  value,
  icon,
  onPress,
  intent,
  destructive = false,
  children,
  description,
  supporting,
  minHeight = 56,
  disabled = false,
  statusLabel,
  compact = false,
  prominent = false,
  accessibilityLabel,
  buttonRef,
}: SettingRowContent &
  (
    | { onPress: () => void; intent: 'navigation' | 'action' | 'picker' }
    | { onPress?: undefined; intent?: 'navigation' | 'action' | 'picker' }
  )) {
  'use no memo';
  useLocale();
  const colors = useTheme(),
    scale = useFontScaleOverride();
  const foundation = useFoundationStyle();
  const corners = useContext(ConnectedRowContext),
    [focused, setFocused] = useState(false);
  const surface = useContext(ControlSurface);
  const sheetRow = surface === 'commands' || (!!corners && isSheet(surface));
  const mutedCommand = foundation?.colors.disabledInk ?? colors.muted;
  const { width, fontScale } = useWindowDimensions();
  const narrow = !!surface && width < 400 && Math.max(scale, fontScale) >= 1.6;
  const row = contained.row;
  const stackedStatus = Math.max(scale, fontScale) >= 1.6;
  const body = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: compact || narrow ? row.compactGap : row.gap,
        minHeight: sheetRow
          ? Math.max(row.commandHeight, minHeight)
          : onPress
            ? Math.max(48, minHeight)
            : minHeight,
        paddingVertical: sheetRow ? row.commandPadding : compact ? space.sm : space.md,
        paddingHorizontal: sheetRow ? row.sheetInset : compact ? space.md : space.gutter,
      }}
    >
      {icon && (
        <RowIcon
          icon={icon}
          compact={compact}
          command={sheetRow}
          disabledInk={disabled ? mutedCommand : undefined}
          narrow={narrow}
          destructive={destructive}
        />
      )}
      <View style={{ flex: 1, minWidth: 0, gap: space.xs }}>
        <RowLabel
          label={label}
          prominent={prominent}
          color={disabled ? mutedCommand : undefined}
          destructive={destructive}
        />
        {!!value &&
          (disabled ? (
            <ContainedText role="value" style={{ color: mutedCommand }}>
              {value}
            </ContainedText>
          ) : (
            <Copy muted size={typography.supporting}>
              {value}
            </Copy>
          ))}
        {!!description && (
          <Copy muted size={typography.supporting}>
            {description}
          </Copy>
        )}
        {supporting}
        {stackedStatus && children}
      </View>
      {!stackedStatus && children}
      {onPress && intent !== 'action' && (
        <Icon name="chevron_right" color={disabled ? mutedCommand : undefined} size={row.endCue} />
      )}
    </View>
  );
  return onPress ? (
    <RowPressable
      ref={buttonRef}
      accessibilityRole="button"
      disabled={disabled}
      accessibilityState={{ disabled }}
      accessibilityLabel={
        accessibilityLabel ?? [label, value, statusLabel, description].filter(Boolean).join(', ')
      }
      onPress={(event) => {
        rememberConfirmationFocus(event.currentTarget);
        onPress();
      }}
      onFocus={(event) => {
        rememberConfirmationFocus(event.currentTarget);
        setFocused(true);
      }}
      onBlur={() => setFocused(false)}
      style={{
        ...corners,
        backgroundColor:
          !sheetRow && foundation && disabled ? foundation.colors.disabledSurface : 'transparent',
      }}
    >
      {body}
      {(corners || sheetRow) && focused && <RowFocus corners={corners ?? {}} />}
    </RowPressable>
  ) : (
    body
  );
}
export function SplitDestinationRow({
  overflowLabel,
  onOverflowPress,
  overflowButtonRef,
  ...row
}: SettingRowContent & {
  onPress: () => void;
  overflowLabel: string;
  onOverflowPress: () => void;
  overflowButtonRef?: Ref<View>;
}) {
  const colors = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const largeText = Math.max(fontScale, useFontScaleOverride()) >= 1.6;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <SettingRow
          {...row}
          intent="navigation"
          icon={largeText && width < 400 ? undefined : row.icon}
        />
      </View>
      <View
        aria-hidden
        pointerEvents="none"
        style={{ width: StyleSheet.hairlineWidth, height: 24, backgroundColor: colors.border }}
      />
      <View>
        <IconButton
          icon="more_vert"
          label={overflowLabel}
          onPress={onOverflowPress}
          buttonRef={overflowButtonRef}
          disabled={row.disabled}
        />
      </View>
    </View>
  );
}

export function SectionStack({ children }: PropsWithChildren) {
  return <View style={{ gap: space.lg }}>{children}</View>;
}

export function ReadOnlyRow({
  label,
  value,
  compact = false,
}: {
  label: string;
  value: ReactNode;
  compact?: boolean;
}) {
  const surface = useContext(ControlSurface);
  const colors = useTheme();
  const { fontScale } = useWindowDimensions();
  const stacked = Math.max(fontScale, useFontScaleOverride()) >= 1.6;
  return (
    <View
      style={{
        flexDirection: stacked ? 'column' : 'row',
        alignItems: stacked ? 'flex-start' : 'center',
        gap: stacked ? space.xs : space.md,
        minHeight: 48,
        paddingHorizontal: compact ? space.xs : space.gutter,
        paddingVertical: space.sm,
      }}
    >
      <View style={stacked ? undefined : { flex: 1, minWidth: 0 }}>
        <RowLabel label={label} />
      </View>
      <View style={{ flexShrink: 1, maxWidth: stacked ? '100%' : '60%' }}>
        {typeof value === 'string' || typeof value === 'number' ? (
          surface ? (
            <ContainedText role="value" style={{ color: colors.muted }}>
              {value}
            </ContainedText>
          ) : (
            <Copy>{value}</Copy>
          )
        ) : (
          value
        )}
      </View>
    </View>
  );
}

/** Pair primary and secondary actions without squeezing long localized labels. */
export function ActionPair({
  children,
  primaryLast = false,
}: PropsWithChildren<{ primaryLast?: boolean }>) {
  const { width, fontScale } = useWindowDimensions();
  const scale = Math.max(fontScale, useFontScaleOverride());
  const [measuredWidth, setWidth] = useState<number>();
  const items = Children.toArray(children);
  const language = useLocale();
  // Check the widest English word at the actual scale. A pair can meet the
  // minimum width and still split a word such as "permanently" at 150%.
  const buttons = items.flatMap((item) =>
    isValidElement<ComponentProps<typeof Button>>(item) && item.type === Button ? [item.props] : [],
  );
  const words =
    language === 'en' && scale < 1.6 && buttons.length > 1
      ? buttons.flatMap(({ label }) => label.split(/\s+/)).join('\n')
      : '';
  const [wordWidth, setWordWidth] = useState(0);
  const available = measuredWidth ?? width - 2 * space.gutter;
  const iconWidth = buttons.some(({ icon, busy }) => icon || busy) ? actionIconSize + space.sm : 0;
  const minimum = wordWidth + iconWidth + 2 * (space.gutter + 2);
  const stacked =
    scale >= 1.6 ||
    available < 152 * items.length ||
    (!!words && minimum * items.length + space.sm * (items.length - 1) > available);
  return (
    <StretchActionContext.Provider value={!stacked && items.length > 1}>
      <View
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={{
          width: '100%',
          flexDirection: stacked ? 'column' : 'row',
          alignItems: 'stretch',
          gap: space.sm,
        }}
      >
        {!!words && (
          <View
            pointerEvents="none"
            aria-hidden
            style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}
          >
            <TextWidthProbe
              samples={[{ role: 'action', text: words }]}
              onMeasure={(_, size) => setWordWidth(size)}
            />
          </View>
        )}
        {(stacked && primaryLast ? items.reverse() : items).map((item, index) => (
          <View
            key={isValidElement(item) ? item.key : index}
            style={stacked ? undefined : { flex: 1 }}
          >
            {item}
          </View>
        ))}
      </View>
    </StretchActionContext.Provider>
  );
}
export function Group({ title, children }: PropsWithChildren<{ title?: string }>) {
  'use no memo';
  useLocale();
  const colors = useTheme();
  return (
    <View style={{ gap: space.sm }}>
      {title && <Heading>{title}</Heading>}
      <View
        style={{ backgroundColor: colors.surface, borderRadius: shape.group, overflow: 'hidden' }}
      >
        {children}
      </View>
    </View>
  );
}

export function InformationRow({
  label,
  value,
  supporting,
  icon,
  onPress,
  intent,
  prominent = false,
}: {
  label: string;
  value: string;
  supporting?: string;
  icon: IconName;
  intent: 'navigation' | 'action' | 'picker';
  onPress?: () => void;
  prominent?: boolean;
}) {
  'use no memo';
  useLocale();
  const corners = useContext(ConnectedRowContext),
    [focused, setFocused] = useState(false);
  const body = (
    <View
      style={{
        padding: 16,
        minHeight: 64,
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 12,
      }}
    >
      <View style={{ width: 24, paddingTop: 2 }}>
        <Icon name={icon} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <Copy muted size={14}>
          {label}
        </Copy>
        <Copy size={prominent ? typography.title : typography.body}>{value}</Copy>
        {supporting && (
          <Copy muted size={14}>
            {supporting}
          </Copy>
        )}
      </View>
      {onPress && intent !== 'action' && <Icon name="chevron_right" size={20} />}
    </View>
  );
  return onPress ? (
    <RowPressable
      accessibilityRole="button"
      accessibilityLabel={[label, value, supporting].filter(Boolean).join(', ')}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{ ...corners }}
    >
      {body}
      {corners && focused && <RowFocus corners={corners} />}
    </RowPressable>
  ) : (
    body
  );
}

/** Direct, stable-keyed children are units; fragments remain one composite unit. */
export function ConnectedGroup({
  title,
  children,
  footer,
  radioGroup = false,
  accessibilityLabel,
}: PropsWithChildren<{
  title?: string;
  footer?: ReactNode;
  radioGroup?: boolean;
  accessibilityLabel?: string;
}>) {
  'use no memo';
  useLocale();
  const colors = useTheme();
  const items = Children.toArray(children);
  const surface = useContext(ControlSurface);
  const sheet = isSheet(surface);
  const backgroundColor = sheet ? colors.sheetRow : colors.surface;
  return (
    <View style={{ gap: space.sm }}>
      {title && <Heading>{title}</Heading>}
      <View
        accessibilityRole={radioGroup ? 'radiogroup' : undefined}
        accessibilityLabel={accessibilityLabel}
        style={{ gap: sheet ? contained.row.commandGap : space.connected }}
      >
        {items.map((item, index) => {
          const corners: ConnectedCorners = {
            borderTopLeftRadius: index === 0 ? shape.group : shape.connectedInner,
            borderTopRightRadius: index === 0 ? shape.group : shape.connectedInner,
            borderBottomLeftRadius: index === items.length - 1 ? shape.group : shape.connectedInner,
            borderBottomRightRadius:
              index === items.length - 1 ? shape.group : shape.connectedInner,
          };
          return (
            <ConnectedRowContext.Provider
              key={isValidElement(item) ? item.key : index}
              value={corners}
            >
              <View style={{ ...corners, backgroundColor, overflow: 'hidden' }}>{item}</View>
            </ConnectedRowContext.Provider>
          );
        })}
      </View>
      {footer && <View style={{ paddingHorizontal: space.gutter, gap: space.sm }}>{footer}</View>}
    </View>
  );
}

/** Supporting content inside a unit keeps the same inset as ordinary rows. */
export function RowSupport({ children }: PropsWithChildren) {
  'use no memo';
  useLocale();
  return (
    <View style={{ paddingHorizontal: space.gutter, paddingBottom: space.md, gap: space.sm }}>
      {children}
    </View>
  );
}
export function SectionHeader({
  title,
  count,
  expanded,
  onPress,
  overdue = false,
}: {
  title: string;
  count: number;
  expanded: boolean;
  onPress: () => void;
  overdue?: boolean;
}) {
  'use no memo';
  useLocale();
  const colors = useTheme(),
    scale = useFontScaleOverride();
  return (
    <RowPressable
      accessibilityRole="button"
      accessibilityLabel={title + ', ' + count}
      accessibilityState={{ expanded }}
      onPress={onPress}
      style={{
        paddingHorizontal: 16,
        minHeight: 48,
        paddingVertical: 8,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: colors.background,
      }}
    >
      <Text
        accessibilityRole="header"
        style={{
          color: overdue ? colors.warning : colors.ink,
          fontSize: typography.heading * scale,
          flex: 1,
          ...textMetrics(typography.heading, scale, '600'),
        }}
      >
        {title}
      </Text>
      <Text
        style={{
          color: colors.muted,
          fontSize: typography.supporting * scale,
          ...textMetrics(typography.supporting, scale),
        }}
      >
        {count}
      </Text>
      <Icon name={expanded ? 'expand_less' : 'expand_more'} size={18} />
    </RowPressable>
  );
}
export function Toggle({
  label,
  value,
  onChange,
  icon,
  disabled = false,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
  icon?: IconName;
  disabled?: boolean;
}) {
  'use no memo';
  useLocale();
  const colors = useTheme();
  const foundation = useFoundationStyle(),
    [focused, setFocused] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const scale = Math.max(fontScale, useFontScaleOverride());
  const stack = width < 245 * scale;
  const surface = useContext(ControlSurface);
  const narrow = !!surface && width < 400 && scale >= 1.6;
  const corners = useContext(ConnectedRowContext);
  const sheetRow = !!corners && isSheet(surface);
  const disabledInk = foundation?.colors.disabledInk ?? colors.muted;
  return (
    <RowPressable
      disabled={disabled}
      accessibilityRole="switch"
      aria-checked={value}
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={() => onChange(!value)}
      style={{
        minHeight: sheetRow ? contained.row.commandHeight : 56,
        paddingVertical: sheetRow ? contained.row.commandPadding : space.md,
        paddingHorizontal: sheetRow ? contained.row.sheetInset : space.gutter,
        flexDirection: stack ? 'column' : 'row',
        alignItems: stack ? 'stretch' : 'center',
        gap: space.md,
        ...(corners ?? { borderRadius: shape.field }),
        borderWidth: corners ? 0 : 2,
        borderColor: focused ? colors.accent : 'transparent',
        backgroundColor:
          corners && foundation && disabled
            ? foundation.colors.disabledSurface
            : corners
              ? 'transparent'
              : colors.surface,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: surface && !narrow ? contained.row.gap : space.sm,
          flex: stack ? undefined : 1,
        }}
      >
        {icon && <RowIcon icon={icon} narrow={narrow} command={sheetRow} />}
        <View style={{ flex: 1 }}>
          <RowLabel label={label} />
        </View>
      </View>
      <View
        pointerEvents="none"
        aria-hidden
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{
          width: 52,
          height: 32,
          borderRadius: 16,
          paddingHorizontal: 4,
          alignItems: 'center',
          justifyContent: value ? 'flex-end' : 'flex-start',
          flexDirection: 'row',
          backgroundColor: disabled
            ? (foundation?.colors.disabledSurface ?? colors.track)
            : value
              ? colors.accent
              : sheetRow
                ? colors.surface
                : colors.track,
          borderWidth: value ? 0 : 2,
          borderColor: disabled ? disabledInk : colors.border,
        }}
      >
        <View
          style={{
            width: value ? 24 : 20,
            height: value ? 24 : 20,
            borderRadius: 12,
            backgroundColor: disabled ? disabledInk : value ? colors.accentInk : colors.muted,
          }}
        />
      </View>
      {corners && focused && <RowFocus corners={corners} />}
    </RowPressable>
  );
}
export function DateField({
  label,
  value,
  onChange,
  timeOnly = false,
  offerDateChange = false,
  includeYear = false,
  emptyLabel,
  dateOnly = false,
  zoneId = deviceZone(),
  onError,
  disabled = false,
  compact = false,
  accessibilityLabel,
  composer = false,
  onResolvingChange,
  onAdjustment,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void | Promise<void>;
  timeOnly?: boolean;
  offerDateChange?: boolean;
  includeYear?: boolean;
  emptyLabel?: string;
  dateOnly?: boolean;
  zoneId?: string;
  onError?: (message: string) => void;
  disabled?: boolean;
  compact?: boolean;
  accessibilityLabel?: string;
  composer?: boolean;
  onResolvingChange?: (resolving: boolean) => void;
  onAdjustment?: (adjustment: TimeConversion['adjustment']) => void;
}) {
  'use no memo';
  const t = useTranslation();
  const { shortTime, shortDateTime, formatDate, formatTime } = useTimeFormatting();
  const timeDisplay = useTimeDisplay();
  const connected = useContext(ConnectedRowContext) !== null;
  const [message, setMessage] = useLocalizedState('');
  const [picking, setPicking] = useState(false);
  const trigger = useRef<View>(null);
  const { isFocused } = useRouteFocus();
  useAppearanceHold(picking);
  const live = useRef(true),
    ticket = useRef(0);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const pick = () => {
    if (!nativeAvailable || !DateTimePickerAndroid?.open || disabled || picking) return;
    const current = ++ticket.current;
    setPicking(true);
    setMessage('');
    const fail = () => {
      if (live.current && current === ticket.current) {
        setPicking(false);
        onResolvingChange?.(false);
        const text = t('m_67a437769493');
        setMessage(text);
        onError?.(text);
      }
    };
    const restorePickerFocus = () => {
      if (!composer) return;
      setTimeout(() => {
        const target = trigger.current;
        if (live.current && current === ticket.current && isFocused() && target) {
          restoreControlFocus(target);
        }
      }, contained.motion.focusReturnMs);
    };
    const open = (mode: 'date' | 'time', instant: number, local: string, canChangeDate = false) => {
      DateTimePickerAndroid.open({
        value: new Date(instant),
        timeZoneName: zoneId,
        mode,
        // Only the initial clock offers Change date. The calendar and final
        // clock commit a single edit once both values are confirmed.
        ...(canChangeDate && {
          neutralButton: { label: t('editor_change_alert_date') },
          onNeutralButtonPress: () => {
            if (!live.current || current !== ticket.current) return;
            if (!isFocused()) {
              setPicking(false);
              return;
            }
            open('date', instant, local);
          },
        }),
        ...(timeDisplay.uses24HourClock == null ? {} : { is24Hour: timeDisplay.uses24HourClock }),
        onError: fail,
        onDismiss: () => {
          if (live.current && current === ticket.current) {
            setPicking(false);
            onResolvingChange?.(false);
            restorePickerFocus();
          }
        },
        onValueChange: (event) => {
          onResolvingChange?.(true);
          void (async () => {
            const selected = pickerCivil(event.nativeEvent.timestamp, event.nativeEvent.utcOffset);
            const resolved = await engine().convertTime({
              zoneId,
              local: mergeCivil(local, selected, mode),
            });
            if (!live.current || current !== ticket.current) return;
            if (mode === 'date' && !dateOnly) open('time', resolved.instantMs, resolved.local);
            else {
              setPicking(false);
              onResolvingChange?.(false);
              await onChange(resolved.instantMs);
              if (!live.current || current !== ticket.current) return;
              restorePickerFocus();
              if (onAdjustment) onAdjustment(resolved.adjustment);
              else if (resolved.adjustment !== 'none')
                setMessage(
                  resolved.adjustment === 'gapForward' ? t('m_d242331f3d81') : t('m_9365adde07dc'),
                );
            }
          })().catch(fail);
        },
      });
    };
    try {
      open(timeOnly ? 'time' : 'date', value, civilAt(value, zoneId), timeOnly && offerDateChange);
    } catch {
      fail();
    }
  };
  const formatted =
    emptyLabel ??
    (timeOnly
      ? shortTime(value, zoneId)
      : dateOnly
        ? includeYear
          ? formatDate(value, zoneId)
          : shortDate(value, zoneId)
        : keepClockTogether(
            includeYear ? formatTime(value, zoneId) : shortDateTime(value, zoneId),
          ));
  return (
    <>
      {composer ? (
        <PickerField
          label={label}
          value={formatted}
          accessibilityLabel={accessibilityLabel ?? label}
          accessibilityHint={offerDateChange ? t('editor_alert_time_hint') : undefined}
          disabled={disabled}
          buttonRef={trigger}
          onPress={pick}
        />
      ) : (
        <SettingRow
          intent="picker"
          icon={timeOnly ? 'schedule' : 'event'}
          label={label}
          disabled={disabled}
          compact={compact}
          value={formatted}
          accessibilityLabel={
            emptyLabel
              ? accessibilityLabel
              : accessibilityLabel
                ? accessibilityLabel + ', ' + formatted
                : undefined
          }
          onPress={pick}
        />
      )}
      {!!message &&
        (connected ? (
          <RowSupport>
            <ActionFeedback message={message} tone="muted" />
          </RowSupport>
        ) : (
          <ActionFeedback message={message} tone="muted" />
        ))}
    </>
  );
}
export function AppBar({
  title,
  back = true,
  onBack,
  actions,
  leading,
  scenic = false,
  home = false,
}: {
  title: string;
  back?: boolean;
  onBack?: () => void;
  actions?: ReactNode;
  leading?: ReactNode;
  scenic?: boolean;
  home?: boolean;
}) {
  'use no memo';
  const t = useTranslation();
  const colors = useTheme(),
    scale = useFontScaleOverride();
  const { fontScale } = useWindowDimensions();
  const large = Math.max(scale, fontScale) >= 1.6;
  const separateActions = !!actions && large;
  return (
    <View
      style={{
        paddingHorizontal: back ? 4 : 16,
        backgroundColor: scenic ? 'transparent' : colors.surface,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: 56,
          flexWrap: back && large ? 'wrap' : 'nowrap',
        }}
      >
        <View>
          {leading ??
            (back && (
              <IconButton
                icon="arrow_back"
                label={t('m_76900f1bfd16')}
                onPress={
                  onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))
                }
              />
            ))}
        </View>
        <View
          style={
            back && large
              ? { flexGrow: 1, maxWidth: '100%', paddingHorizontal: 4 }
              : { flex: 1, minWidth: 0 }
          }
        >
          <Text
            accessibilityRole="header"
            style={{
              color: colors.ink,
              ...containedTextStyle(
                home ? 'display' : 'sheet',
                scale,
                currentLanguage() === 'zh-Hans',
              ),
            }}
          >
            {title}
          </Text>
        </View>
        {!separateActions && <View style={{ flexDirection: 'row' }}>{actions}</View>}
      </View>
      {separateActions && (
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', minHeight: 48 }}>
          {actions}
        </View>
      )}
    </View>
  );
}
const scenes = {
  'sunrise-light': require('../../assets/atmospheres/sunrise-light-v1.webp'),
  'sunrise-dark': require('../../assets/atmospheres/sunrise-dark-v1.webp'),
  'sky-light': require('../../assets/atmospheres/sky-light-v1.webp'),
  'sky-dark': require('../../assets/atmospheres/sky-dark-v1.webp'),
  'evening-light': require('../../assets/atmospheres/evening-light-v1.webp'),
  'evening-dark': require('../../assets/atmospheres/evening-dark-v1.webp'),
  'night-light': require('../../assets/atmospheres/night-light-v2.webp'),
  'night-dark': require('../../assets/atmospheres/night-dark-v2.webp'),
};
export function SceneArt({ home = false }: { home?: boolean }) {
  'use no memo';
  useLocale();
  const { scene, brightness } = useAtmosphere();
  const [bounds, setBounds] = useState({ width: 0, height: 0 }),
    [failed, setFailed] = useState<string>();
  if (scene === 'plain') return null;
  const key = `${scene}-${brightness}` as const;
  const focal = home ? presentation.pairs[key].heroFocal : presentation.pairs[key].compactFocal;
  const ratio = Math.max(bounds.width / 1440, bounds.height / 810),
    width = 1440 * ratio,
    height = 810 * ratio;
  const left = -Math.max(0, Math.min(width - bounds.width, width * focal[0] - bounds.width / 2));
  const top = -Math.max(0, Math.min(height - bounds.height, height * focal[1] - bounds.height / 2));
  return (
    <View
      pointerEvents="none"
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
      onLayout={(event) => setBounds(event.nativeEvent.layout)}
    >
      {!!bounds.width && failed !== key && (
        <Image
          accessible={false}
          source={scenes[key]}
          onError={() => setFailed(key)}
          style={{ position: 'absolute', width, height, left, top }}
        />
      )}
    </View>
  );
}
export function AtmosphericHeader({
  title,
  home = false,
  subtitle,
  actions,
  leading,
  back = true,
  onBack,
}: {
  title: string;
  home?: boolean;
  subtitle?: string;
  actions?: ReactNode;
  leading?: ReactNode;
  back?: boolean;
  onBack?: () => void;
}) {
  'use no memo';
  useLocale();
  const colors = useTheme(),
    { height, width, fontScale } = useWindowDimensions(),
    reviewScale = useFontScaleOverride(),
    [localToolbar, setToolbar] = useState<number>(presentation.geometry.toolbar);
  const [subtitleBounds, setSubtitleBounds] = useState<{
    label: string;
    scale: number;
    fontScale: number;
    width: number;
    height: number;
  }>();
  const { scene } = useAtmosphere();
  const chromeState = useScrollChrome(),
    toolbar = chromeState?.toolbar ?? localToolbar;
  const opening =
    chromeState?.opening ??
    (scene === 'plain' || height < 480 || Math.max(fontScale, reviewScale) >= 1.6
      ? toolbar
      : Math.max(presentation.geometry.home, toolbar));
  const decoration = opening - toolbar,
    decorative = decoration > 0;
  const subtitleHeight = !subtitle
    ? 0
    : subtitleBounds?.label === subtitle &&
        subtitleBounds.scale === reviewScale &&
        subtitleBounds.fontScale === fontScale &&
        subtitleBounds.width === width
      ? subtitleBounds.height
      : null;
  const scrim = headerScrimGeometry(opening, toolbar, subtitleHeight);
  const opacity = chromeState?.surfaceOpacity ?? (decorative ? headerTransition.minimumOpacity : 1);
  const chrome = (
    <ScenicChrome.Provider value={decorative}>
      <View
        onLayout={(event) => {
          const h = event.nativeEvent.layout.height;
          if (chromeState) chromeState.measureToolbar(h);
          else setToolbar(h);
        }}
        style={{ minHeight: 56, backgroundColor: decorative ? 'transparent' : colors.surface }}
      >
        <AppBar
          scenic={decorative}
          home={home}
          title={title}
          back={back}
          actions={actions}
          leading={leading}
          onBack={onBack}
        />
      </View>
    </ScenicChrome.Provider>
  );
  return (
    <View pointerEvents="box-none" style={{ height: opening, overflow: 'hidden' }}>
      {decorative && (
        <View
          pointerEvents="none"
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ position: 'absolute', top: 0, left: 0, right: 0, height: opening }}
        >
          <SceneArt home />
        </View>
      )}
      {decorative && (
        <Animated.View
          pointerEvents="none"
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ position: 'absolute', top: 0, left: 0, right: 0, height: scrim.height, opacity }}
        >
          <LinearGradient
            colors={[colors.background, colors.background, colors.background + '00']}
            locations={[0, scrim.plateauEnd, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      )}
      {chrome}
      {subtitle && decorative && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: toolbar,
            left: 0,
            right: 0,
            height: decoration,
            overflow: 'hidden',
          }}
        >
          <View
            style={{ marginHorizontal: 16, paddingBottom: 8 }}
            onLayout={(event) => {
              const measured = event.nativeEvent.layout.height;
              setSubtitleBounds((previous) =>
                previous?.label === subtitle &&
                previous.scale === reviewScale &&
                previous.fontScale === fontScale &&
                previous.width === width &&
                Math.abs(previous.height - measured) < 0.5
                  ? previous
                  : { label: subtitle, scale: reviewScale, fontScale, width, height: measured },
              );
            }}
          >
            <Copy>{subtitle}</Copy>
          </View>
        </View>
      )}
    </View>
  );
}
export function Page<Item>({
  title,
  subtitle,
  children,
  back = true,
  actions,
  onBack,
  footer,
  leading,
  scrollKey,
  scrollReady = true,
  scrollResetToken,
  header,
  compact = false,
  contained: containedPage = false,
  containedControls = false,
  sectionSpacing = false,
  virtualList,
  docked,
  viewportTestID,
}: PropsWithChildren<{
  title: string;
  subtitle?: string;
  back?: boolean;
  actions?: ReactNode;
  onBack?: () => void;
  footer?: ReactNode;
  leading?: ReactNode;
  scrollKey?: string;
  scrollReady?: boolean;
  scrollResetToken?: number;
  header?: ReactNode;
  compact?: boolean;
  contained?: boolean;
  containedControls?: boolean;
  sectionSpacing?: boolean;
  virtualList?: ViewportListProps<Item>;
  docked?: boolean;
  viewportTestID?: string;
}>) {
  'use no memo';
  useLocale();
  const colors = useTheme(),
    containedColors = useContainedColors(),
    chrome = usePageChrome(scrollKey, compact || containedPage);
  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={{
        flex: 1,
        backgroundColor: containedPage ? containedColors.background : colors.background,
      }}
    >
      <ControlSurface.Provider value={containedControls ? 'page' : null}>
        <ScrollChromeProvider value={chrome}>
          <View style={{ flex: 1 }}>
            <View
              pointerEvents="box-none"
              style={{ position: 'absolute', top: 0, left: 0, right: 0, height: chrome.opening }}
            >
              {header ?? (
                <AtmosphericHeader
                  title={title}
                  back={back}
                  actions={actions}
                  onBack={onBack}
                  leading={leading}
                />
              )}
            </View>
            <View pointerEvents="box-none" style={{ flex: 1, paddingTop: chrome.toolbar }}>
              <FormViewport
                footer={footer}
                scrollKey={scrollKey}
                scrollReady={scrollReady}
                scrollResetToken={scrollResetToken}
                contentStyle={sectionSpacing ? [styles.page, { gap: space.lg }] : styles.page}
                virtualList={virtualList}
                docked={docked}
                viewportTestID={viewportTestID}
                canvasColor={containedPage ? containedColors.background : undefined}
              >
                {subtitle && (
                  <Copy muted size={14}>
                    {subtitle}
                  </Copy>
                )}
                {!virtualList && children}
              </FormViewport>
            </View>
            {virtualList && children}
          </View>
        </ScrollChromeProvider>
      </ControlSurface.Provider>
    </SafeAreaView>
  );
}
/** Measure the localized title independently of the reserved control strip.
 * Extra-long headings share the body's scroll region, leaving Close fixed. */
export function useSheetHeader(
  title: string,
  controls: ReactNode,
  ink: string,
  heading?: Ref<Text>,
  canScroll = true,
  leading?: ReactNode,
) {
  const { width, height, fontScale } = useWindowDimensions();
  const scale = Math.max(fontScale, useFontScaleOverride());
  const [available, setAvailable] = useState<number>();
  const [strip, setStrip] = useState<number>();
  const [intrinsic, setIntrinsic] = useState(0);
  const inner =
    (available ?? width) - space.gutter - space.sm - (leading ? contained.layout.control : 0);
  const stacked = intrinsic + (strip ?? contained.layout.control) + space.sm > inner;
  const [tall, setTall] = useState<string>();
  const key = JSON.stringify([title, inner, scale, height]);
  const scroll =
    canScroll && (tall === key || intrinsic > 2 * (inner - space.sm) || title.includes('\n'));
  const label = (
    <ContainedText
      ref={heading}
      role="sheet"
      accessible
      accessibilityRole="header"
      onLayout={({ nativeEvent }) => {
        if (canScroll && !scroll && nativeEvent.layout.height > height * 0.26) setTall(key);
      }}
      style={{
        minWidth: 0,
        flexShrink: 1,
        color: ink,
        ...(Platform.OS === 'web' ? { overflowWrap: 'anywhere' as const } : {}),
      }}
    >
      {title}
    </ContainedText>
  );
  return {
    header: (
      <View
        onLayout={({ nativeEvent }) => setAvailable(nativeEvent.layout.width)}
        style={{
          paddingLeft: leading ? space.xs : space.gutter,
          paddingRight: space.sm,
          paddingVertical: space.xs,
          overflow: 'hidden',
        }}
      >
        <TextWidthProbe
          samples={[{ role: 'sheet', text: title }]}
          onMeasure={(_, value) => setIntrinsic(value)}
        />
        <View
          style={{
            flexDirection: stacked && !leading ? 'column-reverse' : 'row',
            alignItems: stacked && !leading ? 'stretch' : 'center',
          }}
        >
          {leading}
          {!scroll && (
            <View
              style={{
                flex: stacked && !leading ? undefined : 1,
                minWidth: 0,
                paddingRight: space.sm,
              }}
            >
              {label}
            </View>
          )}
          <View
            onLayout={({ nativeEvent }) => setStrip(nativeEvent.layout.width)}
            style={{
              marginLeft: 'auto',
              maxWidth: '100%',
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: space.xs,
            }}
          >
            {controls}
          </View>
        </View>
      </View>
    ),
    scrollingTitle: scroll ? label : null,
  };
}

type SheetProps<Item> = PropsWithChildren<{
  title: string;
  visible: boolean;
  onClose: () => void;
  onBack?: () => void;
  childPage?: boolean;
  footer?: ReactNode;
  returnFocusRef?: RefObject<View | null>;
  returnFocusWhen?: () => boolean;
  fullHeight?: boolean;
  actions?: ReactNode;
  scrollResetToken?: number;
  purpose: SheetPurpose;
  virtualList?: ViewportListProps<Item>;
}>;

export function Sheet<Item>(props: SheetProps<Item>) {
  const { focused } = useRouteFocus();
  const reduced = useReducedMotion();
  const { visible } = useModalReturnFocus(
    props.visible,
    props.returnFocusRef,
    props.returnFocusWhen,
    reduced,
  );
  // A modal cannot outlive its route or cover the next screen.
  if (!focused) return null;
  return <SheetPresence>{visible && <SheetWindow {...props} reduced={reduced} />}</SheetPresence>;
}

function SheetWindow<Item>({
  title,
  onClose,
  onBack,
  childPage = false,
  children,
  footer,
  fullHeight = false,
  actions,
  purpose,
  scrollResetToken,
  virtualList,
  reduced,
}: SheetProps<Item> & { reduced: boolean }) {
  'use no memo';
  const t = useTranslation();
  const foundation = useFoundationStyle(),
    scale = useFontScaleOverride();
  // Modals retain React context, including scenic header foreground overrides.
  const colors = useContainedColors(foundation?.colors);
  const heading = useRef<Text>(null);
  // An in-place child can share its parent’s window and dismissal gesture.
  const nested = !!useContext(SheetBodyContext) || childPage;
  const { isFocused } = useRouteFocus();
  const onExited = useContext(SheetExit);
  useLayoutEffect(() => launcherDraft.holdSheet(), []);
  useAppearanceHold(true);
  const { height, fontScale } = useWindowDimensions();
  const expanded = !fullHeight && (height < 580 || Math.max(fontScale, scale) >= 1.6);
  const { header, scrollingTitle } = useSheetHeader(
    title,
    <>
      {actions}
      {!nested && (
        <ContainedButton accessibilityLabel={t('close_named_sheet', { title })} onPress={onClose}>
          <ContainedIcon name="close" size={contained.icon.header} color={colors.ink} />
        </ContainedButton>
      )}
    </>,
    colors.ink,
    heading,
    !virtualList,
    nested ? (
      <IconButton icon="arrow_back" label={t('m_76900f1bfd16')} onPress={onBack ?? onClose} />
    ) : undefined,
  );
  const fixedHeader = fullHeight ? (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: 18,
        paddingRight: 4,
      }}
    >
      <IconButton icon="arrow_back" label={t('m_76900f1bfd16')} onPress={onBack ?? onClose} />
      <ContainedText
        ref={heading}
        role="sheet"
        accessible
        accessibilityRole="header"
        style={{ flex: 1, color: colors.ink }}
      >
        {title}
      </ContainedText>
      {actions}
    </View>
  ) : (
    header
  );
  // A confirmation takes input and focus while the draft settles behind it.
  const covered =
    useSyncExternalStore(
      confirmations.subscribe,
      confirmations.getSnapshot,
      confirmations.getSnapshot,
    ) !== null;
  return (
    <PresentationProvider colors={colors}>
      <ControlSurface.Provider value={purpose}>
        <ScenicChrome.Provider value={false}>
          <ConnectedRowContext.Provider value={null}>
            <ScrollChromeProvider value={null}>
              <Modal
                visible
                transparent
                animationType="none"
                onRequestClose={() => {
                  if (!onExited && isFocused() && !confirmations.getSnapshot())
                    (onBack ?? onClose)();
                }}
                onShow={() => {
                  if (Platform.OS === 'android' && heading.current && isFocused())
                    AccessibilityInfo.sendAccessibilityEvent(heading.current, 'focus');
                }}
              >
                <GestureHandlerRootView>
                  <SafeAreaView
                    edges={expanded ? ['top'] : []}
                    accessibilityElementsHidden={covered}
                    importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
                    pointerEvents={covered ? 'none' : 'auto'}
                    style={{ flex: 1, justifyContent: 'flex-end' }}
                  >
                    <SheetSurface
                      header={fixedHeader}
                      gripColor={fullHeight ? undefined : colors.dot}
                      backdropLabel={t('m_48845bff334a')}
                      onClose={onClose}
                      onExited={onExited}
                      covered={covered}
                      reduced={reduced}
                      edges={fullHeight ? ['top', 'left', 'right'] : ['left', 'right']}
                      style={{
                        maxHeight: fullHeight || expanded ? '100%' : '88%',
                        flex: fullHeight ? 1 : undefined,
                        flexShrink: 1,
                        backgroundColor: colors.surface,
                      }}
                    >
                      <FormViewport
                        fill={fullHeight}
                        footer={footer}
                        scrollResetToken={scrollResetToken}
                        contentStyle={
                          !fullHeight && purpose !== 'form'
                            ? {
                                backgroundColor: colors.background,
                                paddingHorizontal: space.gutter,
                                paddingTop: space.gutter,
                                paddingBottom: space.md,
                                gap: space.sm,
                              }
                            : { padding: 16, gap: 12, backgroundColor: colors.background }
                        }
                        virtualList={virtualList}
                      >
                        {!fullHeight && scrollingTitle}
                        {children}
                      </FormViewport>
                    </SheetSurface>
                  </SafeAreaView>
                </GestureHandlerRootView>
              </Modal>
            </ScrollChromeProvider>
          </ConnectedRowContext.Provider>
        </ScenicChrome.Provider>
      </ControlSurface.Provider>
    </PresentationProvider>
  );
}

type SelectionRowProps = {
  label: string;
  description?: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  icon?: IconName;
  thumbnail?: ReactNode;
  accessibilityLabel?: string;
  trailingAction?: ReactNode;
};

export function Choice(props: SelectionRowProps) {
  return <SelectionRow {...props} role="radio" />;
}

export function CheckRow(props: SelectionRowProps) {
  return <SelectionRow {...props} role="checkbox" />;
}

function OptionLabel({
  label,
  emphasized,
  sheet,
  disabledInk,
}: {
  label: string;
  emphasized: boolean;
  sheet: boolean;
  disabledInk?: string;
}) {
  const colors = useRowInk();
  return (
    <ContainedText
      role={sheet ? 'action' : 'label'}
      style={{ color: disabledInk ?? (emphasized ? colors.accent : colors.ink) }}
    >
      {label}
    </ContainedText>
  );
}

function SelectionRow({
  role,
  label,
  description,
  selected,
  onPress,
  disabled = false,
  icon,
  thumbnail,
  accessibilityLabel,
  trailingAction,
}: SelectionRowProps & { role: 'radio' | 'checkbox' }) {
  'use no memo';
  useLocale();
  const colors = useTheme();
  const foundation = useFoundationStyle();
  const surface = useContext(ControlSurface);
  const corners = useConnectedRowCorners();
  const sheet = surface === 'picker' || surface === 'form';
  const [focused, setFocused] = useState(false);
  const checkbox = role === 'checkbox';
  const muted = disabled ? (foundation?.colors.disabledInk ?? colors.muted) : colors.muted;
  const indicator = selected && !disabled ? colors.accent : muted;
  const backgroundColor = selected ? colors.selectedSurface : colors.surface;
  const leadingCheck = !!trailingAction;
  const endCheck = !!icon && !checkbox && !trailingAction;
  const row = contained.row;
  return (
    <View
      style={{
        ...corners,
        overflow: 'hidden',
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor,
      }}
    >
      <RowPressable
        tonal={isSheet(surface) || selected}
        disabled={disabled}
        accessibilityRole={role}
        accessibilityLabel={accessibilityLabel ?? [label, description].filter(Boolean).join(', ')}
        aria-checked={selected}
        accessibilityState={{ checked: selected, disabled }}
        onPress={onPress}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{
          flex: 1,
          minHeight: row.commandHeight,
          flexDirection: 'row',
          alignItems: 'center',
          gap: row.gap,
          paddingHorizontal: row.sheetInset,
          paddingVertical: row.commandPadding,
          backgroundColor,
        }}
      >
        {leadingCheck ? (
          <View aria-hidden style={{ width: 24, alignItems: 'center' }}>
            {selected && <Icon name="check" color={indicator} size={22} />}
          </View>
        ) : (
          !endCheck && (
            <View
              style={{
                width: 24,
                height: 24,
                borderRadius: checkbox ? 5 : 12,
                borderWidth: 2,
                borderColor: indicator,
                backgroundColor: checkbox && selected ? indicator : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              aria-hidden
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              {selected &&
                (checkbox ? (
                  <Icon
                    name="check"
                    size={18}
                    color={disabled ? colors.surface : colors.accentInk}
                  />
                ) : (
                  <View
                    style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: indicator }}
                  />
                ))}
            </View>
          )
        )}
        {icon && <Icon name={icon} color={indicator} />}
        {thumbnail}
        <View style={{ flex: 1, minWidth: 0, gap: space.xs }}>
          <OptionLabel
            label={label}
            emphasized={selected && (leadingCheck || endCheck) && !disabled}
            sheet={sheet}
            disabledInk={disabled ? muted : undefined}
          />
          {!!description && (
            <Copy muted size={typography.supporting}>
              {description}
            </Copy>
          )}
        </View>
        {endCheck && (
          <View aria-hidden style={{ width: 24 }}>
            {selected && <Icon name="check" color={indicator} size={22} />}
          </View>
        )}
      </RowPressable>
      {trailingAction && (
        <>
          <View
            aria-hidden
            pointerEvents="none"
            style={{ width: StyleSheet.hairlineWidth, height: 24, backgroundColor: colors.border }}
          />
          <View style={{ paddingHorizontal: space.xs }}>{trailingAction}</View>
        </>
      )}
      {focused && <RowFocus corners={corners ?? {}} />}
    </View>
  );
}
export function SelectRow<T extends string | number>({
  label,
  value,
  choices,
  onChange,
}: {
  label: string;
  value: T;
  choices: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  'use no memo';
  useLocale();
  const [open, setOpen] = useState(false);
  const trigger = useRef<View>(null);
  return (
    <>
      <PickerField
        buttonRef={trigger}
        label={label}
        accessibilityLabel={label}
        value={choices.find((choice) => choice.value === value)?.label ?? String(value)}
        onPress={() => setOpen(true)}
      />
      <Sheet
        purpose="picker"
        title={label}
        visible={open}
        returnFocusRef={trigger}
        onClose={() => setOpen(false)}
      >
        <ConnectedGroup radioGroup>
          {choices.map((choice) => (
            <Choice
              key={choice.value}
              label={choice.label}
              selected={choice.value === value}
              onPress={() => {
                onChange(choice.value);
                setOpen(false);
              }}
            />
          ))}
        </ConnectedGroup>
      </Sheet>
    </>
  );
}
export function Disclosure({
  title,
  status,
  summary,
  value,
  children,
  initial = false,
  forceOpen = false,
  autoOpen = false,
  inset = false,
  prominent = false,
  expanded,
  onExpandedChange,
  icon,
}: PropsWithChildren<{
  title: string;
  status?: ReactNode;
  summary?: string;
  value?: string;
  initial?: boolean;
  forceOpen?: boolean;
  autoOpen?: boolean;
  inset?: boolean;
  prominent?: boolean;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  icon?: IconName;
}>) {
  'use no memo';
  useLocale();
  const colors = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const scale = Math.max(fontScale, useFontScaleOverride());
  const surface = useContext(ControlSurface);
  const narrow = !!surface && width < 400 && scale >= 1.6;
  const stackStatus = width < 375 * scale;
  const connected = useContext(ConnectedRowContext);
  const corners = inset ? null : connected;
  const formSection = surface === 'form' && !corners && !inset;
  const [visibility, setVisibility] = useState({ autoOpen, open: initial || autoOpen });
  const nextVisibility = disclosureAutoOpen(visibility, autoOpen);
  if (nextVisibility !== visibility) setVisibility(nextVisibility);
  const [focused, setFocused] = useState(false);
  const open = (expanded ?? nextVisibility.open) || forceOpen;
  const headerCorners = formSection
    ? { borderRadius: shape.group }
    : corners && {
        ...corners,
        ...(open
          ? {
              borderBottomLeftRadius: shape.connectedInner,
              borderBottomRightRadius: shape.connectedInner,
            }
          : {}),
      };
  const headerStyle: ViewStyle = {
    ...headerCorners,
    minHeight: formSection ? contained.row.commandHeight : corners ? 56 : 48,
    flexDirection: 'row',
    paddingHorizontal: formSection ? contained.row.sheetInset : corners ? space.gutter : space.xs,
    paddingVertical: corners ? space.md : formSection ? space.sm : 0,
    alignItems: 'center',
    gap: (corners || formSection) && !narrow ? space.md : space.sm,
  };
  const header = (
    <>
      {icon && (corners ? <RowIcon icon={icon} narrow={narrow} /> : <Icon name={icon} />)}
      <View
        style={{
          flex: 1,
          minWidth: 0,
          paddingVertical: !corners && !formSection && summary ? space.sm : 0,
          gap: space.xs,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            columnGap: space.md,
            rowGap: space.xs,
          }}
        >
          {surface ? (
            <ContainedText
              role={inset || prominent || forceOpen ? 'action' : 'label'}
              style={{ color: colors.ink, flexShrink: 1 }}
            >
              {title}
            </ContainedText>
          ) : (
            <Copy heading={inset || prominent || forceOpen}>{title}</Copy>
          )}
          {!!value &&
            (surface ? (
              <Copy muted size={typography.supporting}>
                {value}
              </Copy>
            ) : (
              <Copy>{value}</Copy>
            ))}
        </View>
        {stackStatus && status}
        {!!summary && (corners || !open) && (
          <Copy muted size={typography.supporting}>
            {summary}
          </Copy>
        )}
      </View>
      {!stackStatus && status}
    </>
  );
  return (
    <View
      style={
        !corners &&
        !formSection && {
          borderTopWidth: inset ? StyleSheet.hairlineWidth : undefined,
          borderBottomWidth: inset ? undefined : StyleSheet.hairlineWidth,
          borderColor: colors.border,
        }
      }
    >
      {forceOpen ? (
        <View style={headerStyle}>{header}</View>
      ) : (
        <RowPressable
          tonal={formSection || undefined}
          accessibilityRole="button"
          aria-expanded={open}
          accessibilityState={{ expanded: open }}
          onPress={() => {
            if (expanded === undefined) setVisibility({ autoOpen, open: !open });
            onExpandedChange?.(!open);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={{
            ...headerStyle,
            backgroundColor: formSection ? colors.sheetRow : 'transparent',
          }}
        >
          {header}
          <Icon name={open ? 'expand_less' : 'expand_more'} size={corners ? 20 : 24} />
          {focused && <RowFocus corners={headerCorners ?? {}} />}
        </RowPressable>
      )}
      {open && (
        <View
          style={{
            paddingHorizontal: corners ? space.gutter : inset || formSection ? 0 : space.xs,
            paddingBottom: formSection ? 0 : space.md,
            paddingTop: formSection ? space.xs : 0,
            gap: space.sm,
          }}
        >
          {children}
        </View>
      )}
    </View>
  );
}
export function Status({
  label,
  tone = 'muted',
  icon,
  firstLine = false,
}: {
  label: string;
  tone?: Tone;
  icon?: IconName;
  firstLine?: boolean;
}) {
  'use no memo';
  useLocale();
  const colors = useTheme(),
    scale = useFontScaleOverride();
  const ink = useRowInk();
  const { fontScale } = useWindowDimensions();
  const surface = useContext(ControlSurface);
  const value = containedTextStyle('value', scale, currentLanguage() === 'zh-Hans');
  const line = surface ? value.lineHeight! / scale : lineHeightFor(typography.supporting, 1.4);
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: firstLine ? 'flex-start' : 'center',
        gap: 5,
        flexShrink: 1,
      }}
    >
      <View
        style={
          firstLine
            ? { height: line * Math.max(scale, fontScale), justifyContent: 'center' }
            : undefined
        }
      >
        <Icon
          name={
            icon ??
            (tone === 'success'
              ? 'check_circle'
              : tone === 'danger'
                ? 'error'
                : tone === 'warning'
                  ? 'warning'
                  : 'info')
          }
          color={colors[tone]}
          size={16}
        />
      </View>
      <Text
        style={{
          color: ink[tone],
          fontSize: typography.supporting * scale,
          lineHeight: line * scale,
          flexShrink: 1,
          ...(surface ? value : textMetrics(typography.supporting, scale)),
        }}
      >
        {label}
      </Text>
    </View>
  );
}
function CompletionMark({ color, reducedMotion }: { color: string; reducedMotion: boolean }) {
  const [progress] = useState(() => new Animated.Value(reducedMotion ? 1 : 0));
  useEffect(() => {
    if (reducedMotion) {
      progress.setValue(1);
      return;
    }
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: contained.motion.completionMs,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [progress, reducedMotion]);
  return (
    <Animated.View
      aria-hidden
      style={{
        opacity: progress,
        transform: [
          {
            scale: progress.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.55, 1.12, 1] }),
          },
        ],
      }}
    >
      <ContainedIcon name="check_circle" color={color} size={contained.icon.completion} />
    </Animated.View>
  );
}
export function Snackbar({
  message,
  completion,
  action,
  onAction,
  onClose,
  persistent = false,
  actionDisabled = false,
}: {
  message: string | LocalizedMessage;
  completion?: { title: string; reducedMotion: boolean };
  action?: string;
  onAction?: () => void;
  onClose: () => void;
  persistent?: boolean;
  actionDisabled?: boolean;
}) {
  'use no memo';
  const t = useTranslation();
  const colors = useTheme(),
    scale = useFontScaleOverride();
  const c = useFoundationStyle()?.colors;
  const { width, fontScale } = useWindowDimensions();
  const stacked = !!completion && width < 360 * Math.max(scale, fontScale);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  const [interacting, setInteracting] = useState(false);
  useEffect(() => {
    if (persistent || interacting) return;
    return scheduleSnackbarDismiss(
      () => close.current(),
      {
        isScreenReaderEnabled: () => AccessibilityInfo.isScreenReaderEnabled(),
        ...(Platform.OS === 'android'
          ? {
              getRecommendedTimeoutMillis: (duration: number) =>
                AccessibilityInfo.getRecommendedTimeoutMillis(duration),
            }
          : {}),
      },
      action ? 10_000 : 5_000,
    );
  }, [message, action, persistent, interacting]);
  return (
    <View
      accessibilityLiveRegion="polite"
      onTouchStart={() => setInteracting(true)}
      onTouchEnd={() => setInteracting(false)}
      onTouchCancel={() => setInteracting(false)}
      style={{
        margin: 12,
        paddingLeft: 14,
        borderRadius: 12,
        backgroundColor: c?.inverseSurface ?? colors.ink,
        flexDirection: 'row',
        flexWrap: stacked ? 'wrap' : 'nowrap',
        alignItems: 'center',
        columnGap: 8,
      }}
    >
      <View
        style={{
          ...(stacked ? { width: '100%', paddingRight: space.md } : { flex: 1 }),
          flexDirection: 'row',
          gap: space.sm,
          alignItems: 'center',
          paddingTop: space.md,
          paddingBottom: stacked ? 0 : space.md,
        }}
      >
        {completion && (
          <CompletionMark
            color={c?.inverseAction ?? colors.surface}
            reducedMotion={completion.reducedMotion}
          />
        )}
        <View style={{ flex: 1 }}>
          <Text
            style={{
              color: c?.inverseInk ?? colors.surface,
              fontSize: typography.supporting * scale,
              ...textMetrics(typography.supporting, scale, completion ? '600' : '400'),
            }}
          >
            {ownedMessage(message)}
          </Text>
          {!!completion?.title && (
            <Text
              numberOfLines={1}
              style={{
                color: c?.inverseInk ?? colors.surface,
                fontSize: typography.supporting * scale,
                ...textMetrics(typography.supporting, scale),
              }}
            >
              {completion.title}
            </Text>
          )}
        </View>
      </View>
      {stacked && <View style={{ flex: 1 }} />}
      {action && (
        <Pressable
          accessibilityRole="button"
          disabled={actionDisabled}
          accessibilityState={{ disabled: actionDisabled }}
          onPress={onAction}
          style={{
            minHeight: 48,
            paddingHorizontal: 12,
            justifyContent: 'center',
          }}
        >
          <Text
            style={{
              color: actionDisabled
                ? (c?.inverseInk ?? colors.surface)
                : (c?.inverseAction ?? colors.surface),
              fontSize: typography.supporting * scale,
              ...textMetrics(typography.supporting, scale, '700'),
            }}
          >
            {action}
          </Text>
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('m_e8722f00fcd5')}
        onPress={onClose}
        style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
      >
        <Icon name="close" color={c?.inverseInk ?? colors.surface} size={20} />
      </Pressable>
    </View>
  );
}
/** Mount only during the operation so a fast acknowledgement never flashes progress. */
export function DelayedProgress({ children }: PropsWithChildren) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 500);
    return () => clearTimeout(timer);
  }, []);
  return visible ? children : null;
}

export function ActionFeedback({
  message,
  tone = 'muted',
  loading = false,
}: {
  message?: string | LocalizedMessage;
  tone?: Tone;
  loading?: boolean;
}) {
  'use no memo';
  useLocale();
  const colors = useTheme();
  if (!message && !loading) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        paddingHorizontal: 14,
        paddingVertical: 8,
        gap: 8,
        flexDirection: 'row',
        alignItems: 'center',
      }}
    >
      {loading && <ActivityIndicator color={colors.accent} />}
      {message && (
        <View style={{ flex: 1 }}>
          <Status firstLine label={ownedMessage(message)} tone={tone} />
        </View>
      )}
    </View>
  );
}
export function QueryState({
  loading,
  error,
  empty = false,
  emptyMessage = t('m_2de5247a982a'),
  onRetry,
}: {
  loading: boolean;
  error?: unknown;
  empty?: boolean;
  emptyMessage?: string;
  onRetry?: () => void;
}) {
  'use no memo';
  const t = useTranslation();
  if (loading) return <ActionFeedback loading message={t('m_ba3bbbe10d8b')} />;
  if (error)
    return (
      <View style={{ gap: 8 }}>
        <ActionFeedback tone="danger" message={t('m_45e0434567cb')} />
        {onRetry && <Button label={t('m_942087cc2d41')} variant="secondary" onPress={onRetry} />}
      </View>
    );
  return empty ? (
    <View style={{ padding: 16 }}>
      <Copy muted>{emptyMessage}</Copy>
    </View>
  ) : null;
}
export function BottomActionBar({
  children,
  integrated = false,
}: PropsWithChildren<{ integrated?: boolean }>) {
  'use no memo';
  useLocale();
  const colors = useTheme();
  return (
    <View
      style={{
        paddingHorizontal: space.gutter,
        paddingVertical: space.sm,
        gap: space.sm,
        flexDirection: 'row',
        flexWrap: 'wrap',
        borderTopWidth: integrated ? 0 : StyleSheet.hairlineWidth,
        borderColor: colors.background,
        backgroundColor: integrated ? colors.surface : colors.background,
      }}
    >
      {children}
    </View>
  );
}
export function shortTime(value: number, zoneId?: string) {
  return new Date(value).toLocaleTimeString(currentLanguage(), {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: zoneId,
  });
}
export function shortDate(value: number, zoneId?: string) {
  return new Date(value).toLocaleDateString(currentLanguage(), {
    month: 'short',
    day: 'numeric',
    timeZone: zoneId,
  });
}
export function shortDateTime(value: number, zoneId?: string) {
  return new Date(value).toLocaleString(currentLanguage(), {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: zoneId,
  });
}
export function formatTime(value: number | null | undefined, zoneId?: string) {
  return value == null
    ? t('m_29605b40c59d')
    : new Date(value).toLocaleString(currentLanguage(), {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZone: zoneId,
      });
}
export const styles = StyleSheet.create({
  page: {
    padding: space.gutter,
    gap: space.gutter,
    maxWidth: 720,
    width: '100%',
    alignSelf: 'center',
    paddingBottom: space.xl,
  },
  card: { padding: space.gutter, borderRadius: shape.group, gap: space.sm },
  button: {
    paddingHorizontal: space.gutter,
    paddingVertical: space.md,
    minHeight: 56,
    minWidth: 0,
    maxWidth: '100%',
    flexShrink: 1,
    justifyContent: 'center',
  },
  input: {
    borderWidth: 1,
    borderRadius: shape.field,
    paddingHorizontal: space.md,
    paddingVertical: 10,
    fontSize: typography.body,
    textAlignVertical: 'top',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
