import { requireNativeView } from 'expo';
import type { PropsWithChildren, ReactNode } from 'react';
import { Platform, View, useWindowDimensions, type ViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from '../localization/react';
import { Icon, ControlSurface, useSheetHeader } from './components';
import { FormViewport } from './form-viewport';
import { contained, ContainedButton, useContainedColors } from './contained-style';
import { useReducedMotion } from './motion';
import { SheetSurface } from './sheet-surface';
import { FoundationStyleProvider, useFontScaleOverride, useFoundationStyle } from './theme';
import { space } from './tokens';

const SheetFooter =
  Platform.OS === 'android' ? requireNativeView<ViewProps>('RemiloFormGeometry', 'Footer') : View;

/** An addressable Stack screen whose existing navigation guard owns every exit. */
export function RouteSheet({
  title,
  onClose,
  footer,
  actions,
  inset = 20,
  scrollKey,
  children,
}: PropsWithChildren<{
  title: string;
  onClose: () => void;
  footer?: ReactNode;
  actions?: ReactNode;
  inset?: number;
  scrollKey?: string;
}>) {
  const t = useTranslation();
  const colors = useContainedColors();
  const reduced = useReducedMotion();
  const inherited = useFoundationStyle();
  // Use the already measured root insets on the first frame of this transparent route.
  const safeArea = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const scale = Math.max(fontScale, useFontScaleOverride());
  const close = (
    <ContainedButton
      accessibilityLabel={t('p7_close_sheet')}
      onPress={onClose}
      style={{ backgroundColor: colors.soft }}
    >
      <Icon name="close" size={contained.icon.header} color={colors.ink} />
    </ContainedButton>
  );
  const { header, scrollingTitle } = useSheetHeader(
    title,
    <>
      {actions}
      {close}
    </>,
    colors.ink,
  );
  const sheet = (
    <ControlSurface.Provider value="form">
      <View
        style={{
          flex: 1,
          paddingTop: safeArea.top,
          paddingLeft: safeArea.left,
          paddingRight: safeArea.right,
        }}
      >
        <SheetSurface
          header={header}
          gripColor={colors.dot}
          onClose={onClose}
          reduced={reduced}
          style={{
            marginTop: height < 580 || scale >= 1.6 ? space.xs : inset,
            flex: 1,
            overflow: 'hidden',
            backgroundColor: colors.surface,
          }}
        >
          <FormViewport
            footer={footer && <SheetFooter>{footer}</SheetFooter>}
            scrollKey={scrollKey}
            contentStyle={{ padding: space.gutter, gap: space.md }}
          >
            {scrollingTitle}
            {children}
          </FormViewport>
        </SheetSurface>
      </View>
    </ControlSurface.Provider>
  );
  if (!inherited) return sheet;
  return (
    <FoundationStyleProvider
      foundation={{
        ...inherited,
        colors: {
          ...inherited.colors,
          ...colors,
          border: colors.checkOutline,
          outline: colors.dot,
          primaryPressed: colors.selectedInk,
          onPrimaryPressed: colors.accentInk,
          secondaryPressed: colors.selectedSurface,
        },
      }}
    >
      {sheet}
    </FoundationStyleProvider>
  );
}
