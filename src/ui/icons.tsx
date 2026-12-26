import { useEffect, useState, type Ref } from 'react';
import { Image, Platform, View, type ImageSourcePropType } from 'react-native';
import { SymbolView, unstable_getMaterialSymbolSourceAsync } from 'expo-symbols';
import { useLocale } from '../localization/react';
import { rememberConfirmationFocus } from './confirmation-state';
import { contained, ContainedButton, ContainedIcon, isContainedIcon } from './contained-style';
import { useTheme } from './theme';

export type IconName =
  | 'arrow_back'
  | 'settings'
  | 'search'
  | 'tune'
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
  if (Platform.OS === 'android' && isContainedIcon(name))
    return <ContainedIcon name={name} size={size} color={color ?? colors.muted} />;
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
