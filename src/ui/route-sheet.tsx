import type { PropsWithChildren, ReactNode } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from '../localization/react';
import { Icon } from './components';
import { FormViewport } from './form-viewport';
import { contained, ContainedButton, ContainedText, useContainedColors } from './contained-style';
import { FoundationStyleProvider, useFontScaleOverride, useFoundationStyle } from './theme';
import { space } from './tokens';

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
  const inherited = useFoundationStyle();
  const { height, width, fontScale } = useWindowDimensions();
  const scale = Math.max(fontScale, useFontScaleOverride());
  const stacked = !!actions && width < 224 + 140 * scale;
  const close = (
    <ContainedButton
      accessibilityLabel={t('p7_close_sheet')}
      onPress={onClose}
      style={{ backgroundColor: colors.soft }}
    >
      <Icon name="close" color={colors.ink} />
    </ContainedButton>
  );
  const sheet = (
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
        <View
          style={{
            flexDirection: stacked ? 'column' : 'row',
            alignItems: stacked ? 'stretch' : 'center',
            gap: space.sm,
            paddingHorizontal: space.gutter,
            paddingVertical: space.xs,
          }}
        >
          <View
            style={{ flexDirection: 'row', alignItems: 'center', flex: stacked ? undefined : 1 }}
          >
            <ContainedText
              role="sheet"
              accessibilityRole="header"
              style={{ flex: 1, color: colors.ink }}
            >
              {title}
            </ContainedText>
            {stacked && close}
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: space.xs,
            }}
          >
            {actions}
            {!stacked && close}
          </View>
        </View>
        <FormViewport
          footer={footer}
          scrollKey={scrollKey}
          contentStyle={{ padding: space.gutter, gap: space.md }}
        >
          {children}
        </FormViewport>
      </View>
    </SafeAreaView>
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
