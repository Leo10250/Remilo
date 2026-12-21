import type { PropsWithChildren, ReactNode } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from '../localization/react';
import { Icon, ControlSurface, useSheetHeader } from './components';
import { FormViewport } from './form-viewport';
import { contained, ContainedButton, useContainedColors } from './contained-style';
import { FoundationStyleProvider, useFontScaleOverride, useFoundationStyle } from './theme';
import { space } from './tokens';

/** An addressable Stack screen whose existing navigation guard owns every exit. */
export function RouteSheet({
  title,
  onClose,
  footer,
  actions,
  inset = 20,
  containedControls = false,
  scrollKey,
  children,
}: PropsWithChildren<{
  title: string;
  onClose: () => void;
  footer?: ReactNode;
  actions?: ReactNode;
  inset?: number;
  containedControls?: boolean;
  scrollKey?: string;
}>) {
  const t = useTranslation();
  const colors = useContainedColors();
  const inherited = useFoundationStyle();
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
    <ControlSurface.Provider value={containedControls ? 'page' : null}>
      <SafeAreaView
        edges={['top', 'left', 'right']}
        style={{ flex: 1, backgroundColor: contained.scrim }}
      >
        <View
          accessibilityViewIsModal
          style={{
            marginTop: height < 580 || scale >= 1.6 ? space.xs : inset,
            flex: 1,
            borderTopLeftRadius: contained.layout.sheetRadius,
            borderTopRightRadius: contained.layout.sheetRadius,
            overflow: 'hidden',
            backgroundColor: colors.surface,
          }}
        >
          <View
            aria-hidden
            style={{
              alignSelf: 'center',
              marginTop: space.sm,
              width: contained.layout.sheetGripWidth,
              height: contained.layout.sheetGripHeight,
              borderRadius: 2,
              backgroundColor: colors.dot,
            }}
          />
          {header}
          <FormViewport
            footer={footer}
            scrollKey={scrollKey}
            contentStyle={{ padding: space.gutter, gap: space.md }}
          >
            {scrollingTitle}
            {children}
          </FormViewport>
        </View>
      </SafeAreaView>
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
