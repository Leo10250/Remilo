import { useState, type PropsWithChildren, type ReactNode, type Ref } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { Platform, StyleSheet, View, useWindowDimensions, type Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from '../localization/react';
import {
  contained,
  containedLayout as layout,
  ContainedIcon,
  ContainedText,
  onVisibleWidth,
  TextWidthProbe,
  useTextWidths,
  useContainedColors,
} from './contained-style';
import { IconButton } from './icons';
import { FloatingSurface } from './floating-surface';
import { SegmentPicker, type SegmentChoices } from './segment-picker';
import { ScrollContinuation } from './scroll-continuation';
import { useAtmosphere, useFontScaleOverride } from './theme';
import { space } from './tokens';
import { useTimeDisplay } from './time-display';
import { floatingColors } from './colors';

export const readingColumn = {
  width: '100%',
  maxWidth: layout.contentWidth,
  alignSelf: 'center',
} as const;

/** Keep both bars in layout, outside the scroll responder and accessibility viewport. */
export function PageFrame({
  header,
  tabs,
  continuationId,
  children,
  onWidth,
}: PropsWithChildren<{
  header: ReactNode;
  tabs?: ReactNode;
  continuationId?: string;
  onWidth?: (width: number) => void;
}>) {
  const colors = useContainedColors();
  // Use the root's measured insets on the first frame of each lazy screen.
  // A fresh native SafeAreaView applies the status bar offset after mounting.
  const insets = useSafeAreaInsets();
  const top = useAtmosphere().scene === 'plain' ? colors.background : floatingColors(colors).top;
  const edgeHeight = layout.control + space.md;
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: top,
        paddingTop: insets.top,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
    >
      <View style={{ zIndex: 1, backgroundColor: colors.background }}>
        <LinearGradient
          pointerEvents="none"
          colors={[top, colors.background]}
          style={[StyleSheet.absoluteFill, { bottom: continuationId ? edgeHeight : 0 }]}
        />
        <View style={readingColumn}>
          {continuationId && (
            <ScrollContinuation
              above
              viewportId={continuationId}
              inset={space.md}
              canvasColor={colors.background}
              style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: edgeHeight }}
            />
          )}
          {header}
          {tabs}
        </View>
      </View>
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <View
          style={[readingColumn, { flex: 1 }]}
          onLayout={onWidth && onVisibleWidth((width) => onWidth(Math.floor(width)))}
        >
          {children}
        </View>
      </View>
    </View>
  );
}

export const floatingFooterInsets = { paddingTop: 4, paddingBottom: 8 };

/** Mirror only the inner edge. The real list ends before the controls. */
export function BottomContinuation({ viewportId }: { viewportId: string }) {
  const colors = useContainedColors();
  return (
    <ScrollContinuation
      above={false}
      canvasColor={colors.background}
      inset={floatingFooterInsets.paddingTop}
      viewportId={viewportId}
      style={{
        position: 'absolute',
        top: 0,
        bottom: floatingFooterInsets.paddingBottom,
        left: 0,
        right: 0,
      }}
    />
  );
}

export function useCompactBar() {
  const { height, fontScale } = useWindowDimensions();
  const scale = Math.max(fontScale, useFontScaleOverride());
  return height < 480 || scale >= 1.4;
}

export function AgendaDate({ date }: { date: Date }) {
  const { localeTag, deviceZoneId } = useTimeDisplay();
  const colors = useContainedColors();
  const dateParts = new Intl.DateTimeFormat(localeTag, {
    timeZone: deviceZoneId,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).formatToParts(date);
  // A month and day travel together, and the weekday may wrap at its separator.
  const weekdayIndex = dateParts.findIndex(({ type }) => type === 'weekday');
  const weekdayFirst = weekdayIndex === 0;
  const weekday = dateParts[weekdayIndex].value;
  const calendar = dateParts
    .slice(weekdayFirst ? 1 : 0, weekdayFirst ? undefined : weekdayIndex)
    .map(({ value }) => value)
    .join('')
    .replace(/^,\s*|,\s*$|^\s+|\s+$/g, '');
  const dateLabel = weekdayFirst
    ? weekday + ', ' + calendar.replaceAll(' ', '\u00a0')
    : calendar + '\u200b' + [...weekday].join('\u2060');
  return (
    <ContainedText role="date" style={{ color: colors.muted }}>
      {dateLabel}
    </ContainedText>
  );
}

/** Keep a long authored name readable in the list without displacing fixed actions. */
export function useListTitle(title: string, scoped: boolean, available: number) {
  const t = useTranslation();
  const colors = useContainedColors();
  const role = useCompactBar() ? 'title' : 'sheet';
  const { fontScale } = useWindowDimensions();
  const scale = useFontScaleOverride();
  const key = JSON.stringify([title, role, fontScale, scale]);
  const { widths, report } = useTextWidths(key, 1);
  // Back and the three trailing actions share the same 48 dp target.
  const room = available - 4 * layout.control - 2 * (layout.gutter + space.sm);
  // A provisional title in the scroll content would shift the first saved anchor.
  const measured = !scoped || !!widths;
  const overflow = scoped && !!widths && (widths[0] > room || title.includes('\n'));
  return {
    measured,
    barTitle: !measured || overflow ? t('m_6f202f54a7b2') : title,
    probe: scoped && (
      <TextWidthProbe key={key} samples={[{ role, text: title }]} onMeasure={report} />
    ),
    bodyTitle: overflow && (
      <ContainedText
        role="sheet"
        accessibilityRole="header"
        style={{ color: colors.ink, paddingTop: space.md }}
      >
        {title}
      </ContainedText>
    ),
  };
}

export function AppBar({
  title,
  root = false,
  onBack,
  close = false,
  backLabel,
  backButtonRef,
  disabled,
  actions,
  status,
  date,
  heading,
}: {
  title: string;
  root?: boolean;
  onBack?: () => void;
  close?: boolean;
  backLabel?: string;
  backButtonRef?: Ref<View>;
  disabled?: boolean;
  actions?: ReactNode;
  status?: ReactNode;
  date?: Date;
  heading?: Ref<Text>;
}) {
  const colors = useContainedColors();
  const t = useTranslation();
  const { scene } = useAtmosphere();
  const { fontScale } = useWindowDimensions();
  const override = useFontScaleOverride();
  const scale = Math.max(fontScale, override);
  const compact = useCompactBar();
  const height = compact
    ? layout.control + space.gutter
    : root
      ? Math.ceil(layout.rootBarHeight * Math.max(1, scale))
      : layout.secondaryBarHeight;
  // Measure the space between the actual controls. Moving the label must leave
  // that slot (and the focusable buttons on either side) in the same place.
  const canStack = !!onBack && !!(actions || status);
  const [room, setRoom] = useState<number>();
  const [intrinsic, setIntrinsic] = useState(0);
  const stacked = canStack && room !== undefined && intrinsic > room;
  const role = root && !compact ? 'display' : compact ? 'title' : 'sheet';
  const showMark = !!date && scene !== 'plain' && scale <= contained.agendaSymbolMaxScale;
  const titleRoom = (room ?? Infinity) - (showMark ? contained.icon.header + space.sm : 0);
  // A third action can leave the last letter of a display title on a new line.
  // Fit only that oversized style. The independent probe stays at full size.
  const fitDisplay = role === 'display' && intrinsic > titleRoom;
  const label = (
    <ContainedText
      ref={heading}
      role={role}
      accessibilityRole="header"
      accessible
      style={{
        color: colors.ink,
        flexShrink: 1,
        ...(fitDisplay && {
          fontSize: Math.max(
            contained.type.sheet.size * override,
            Math.floor(
              (contained.type.display.size * override * (titleRoom - space.xs)) / intrinsic,
            ),
          ),
        }),
        ...(Platform.OS === 'web' && { overflowWrap: 'anywhere' as const }),
      }}
    >
      {title}
    </ContainedText>
  );
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: canStack ? 'wrap' : 'nowrap',
        alignContent: 'center',
        rowGap: space.xs,
        alignItems: 'center',
        minHeight: height,
        paddingVertical: space.xs,
        paddingHorizontal: layout.gutter,
      }}
    >
      {onBack && (
        <FloatingSurface>
          <IconButton
            icon={close ? 'close' : 'arrow_back'}
            label={backLabel ?? t(close ? 'p7_close_sheet' : 'm_76900f1bfd16')}
            buttonRef={backButtonRef}
            onPress={onBack}
            disabled={disabled}
          />
        </FloatingSurface>
      )}
      <View
        onLayout={canStack || root ? onVisibleWidth(setRoom) : undefined}
        style={{
          flex: 1,
          minWidth: 0,
          marginLeft: onBack ? space.md : 0,
          marginRight: space.xs,
          rowGap: space.xs,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          {!stacked && label}
          {showMark && (
            <View
              aria-hidden
              pointerEvents="none"
              style={{ top: scene === 'sky' || scene === 'night' ? 1 : 0 }}
            >
              <ContainedIcon name={scene} size={contained.icon.header} color={colors.accent} />
            </View>
          )}
        </View>
        {date && !compact && <AgendaDate date={date} />}
        {(canStack || root) && (
          <TextWidthProbe
            samples={[{ role, text: title }]}
            onMeasure={(_, width) => setIntrinsic(width)}
          />
        )}
      </View>
      {status}
      {actions && (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            ...(root && {
              alignSelf: 'flex-start',
              paddingTop: (height - layout.control) / 2 - space.xs,
            }),
          }}
        >
          <FloatingSurface style={{ flexDirection: 'row', alignItems: 'center' }}>
            {actions}
          </FloatingSurface>
        </View>
      )}
      {stacked && <View style={{ width: '100%' }}>{label}</View>}
    </View>
  );
}

export function BrowseTabs<T extends string>({
  filter,
  ...choices
}: SegmentChoices<T> & { filter?: ReactNode }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: layout.gutter,
        paddingBottom: space.md,
        gap: layout.tabGap,
      }}
    >
      <SegmentPicker tabs {...choices} />
      {filter && <FloatingSurface overContent>{filter}</FloatingSurface>}
    </View>
  );
}
