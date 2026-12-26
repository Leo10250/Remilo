import type { Ref } from 'react';
import type { View } from 'react-native';
import { useLocale } from '../localization/react';
import { rememberConfirmationFocus } from './confirmation-state';
import { contained, ContainedButton, ContainedIcon, type IconName } from './contained-style';
import { useTheme } from './theme';

export type { IconName };

export function Icon({
  name,
  color,
  size = 24,
}: {
  name: IconName;
  color?: string;
  size?: number;
}) {
  const colors = useTheme();
  return <ContainedIcon name={name} size={size} color={color ?? colors.muted} />;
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
  return (
    <ContainedButton
      ref={buttonRef}
      accessibilityLabel={label}
      aria-expanded={expanded}
      disabled={disabled}
      accessibilityState={{ disabled, ...(expanded !== undefined ? { expanded } : {}) }}
      onFocus={(event) => rememberConfirmationFocus(event.currentTarget)}
      onPress={(event) => {
        rememberConfirmationFocus(event.currentTarget);
        onPress();
      }}
      tonal
    >
      <Icon
        name={icon}
        size={contained.icon.header}
        color={
          disabled
            ? colors.disabledInk
            : destructive
              ? colors.danger
              : emphasized
                ? colors.accent
                : colors.ink
        }
      />
    </ContainedButton>
  );
}
