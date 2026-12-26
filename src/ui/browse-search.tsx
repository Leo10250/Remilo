import { router } from 'expo-router';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import { Keyboard, TextInput, View, useWindowDimensions } from 'react-native';
import { originParams, writeRootSnapshot, type DestinationOrigin } from '../domain/navigation';
import { useTranslation } from '../localization/react';
import { useRootState } from './root-state';
import { useChildRouteReturnFocus, restoreControlFocus, useRouteFocus } from './route-focus';
import { AppBar } from './app-bar';
import { IconButton } from './icons';
import { FloatingSurface } from './floating-surface';
import {
  containedLayout as layout,
  ContainedText,
  onVisibleWidth,
  useContainedColors,
} from './contained-style';
import { useAppearanceHold, useFontScaleOverride } from './theme';
import { textMetrics, shape, space, typography } from './tokens';

/** Only an explicit open requests the IME. Returning to a retained search preserves the query. */
export function useBrowseSearch(key: string, browseKey = key) {
  const [searching, setSearching] = useRootState(key + ':searching', false);
  const [search, setSearch] = useRootState(key + ':search', '');
  const { focused, isFocused } = useRouteFocus();
  const resultScope = searching || !!search.trim();
  const resultsKey = browseKey + ':results';
  useAppearanceHold(focused && searching);
  const [imeVisible, setImeVisible] = useState(false);
  const searchInput = useRef<TextInput>(null);
  const searchTrigger = useRef<View>(null);
  const request = useRef<'input' | 'trigger' | null>(null);
  const releaseInput = useCallback(() => {
    request.current = null;
    searchInput.current?.blur();
  }, []);
  const blurSearch = useCallback(() => {
    releaseInput();
    Keyboard.dismiss();
  }, [releaseInput]);
  useEffect(() => {
    if (!focused) return;
    const shown = Keyboard.addListener('keyboardDidShow', () => setImeVisible(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setImeVisible(false));
    return () => {
      shown.remove();
      hidden.remove();
      releaseInput();
      setImeVisible(false);
    };
  }, [focused, releaseInput]);
  useEffect(() => {
    if (!focused || !request.current) return;
    const frame = requestAnimationFrame(() => {
      if (!isFocused()) return;
      if (request.current === 'input' && searching) searchInput.current?.focus();
      if (request.current === 'trigger' && !searching && searchTrigger.current)
        restoreControlFocus(searchTrigger.current);
      request.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [searching, focused, isFocused]);
  const showSearch = useCallback(() => {
    // Visiting a child or peer keeps the active search. Only a fresh entry starts at the top.
    if (!resultScope) {
      writeRootSnapshot(resultsKey + ':scroll', 0);
      writeRootSnapshot(resultsKey + ':anchor', null);
    }
    request.current = 'input';
    setSearching(true);
  }, [resultScope, resultsKey, setSearching]);
  const closeSearch = useCallback(() => {
    blurSearch();
    setSearch('');
    request.current = 'trigger';
    setSearching(false);
  }, [blurSearch, setSearch, setSearching]);
  return {
    searching,
    resultScope,
    scrollKey: resultScope ? resultsKey : browseKey,
    search,
    setSearch,
    showSearch,
    closeSearch,
    blurSearch,
    searchTrigger,
    searchInput,
    setImeVisible,
    searchKeyboard: searching && imeVisible,
  };
}

type SettingsProps = {
  origin: DestinationOrigin;
  disabled?: boolean;
  isGuarded?: () => boolean;
  collection?: 'completed' | 'deleted';
};

export function SettingsButton({ origin, disabled, isGuarded, collection }: SettingsProps) {
  const t = useTranslation();
  const { isFocused } = useRouteFocus();
  const trigger = useRef<View>(null);
  const restore = useChildRouteReturnFocus(trigger);
  return (
    <IconButton
      icon="settings"
      label={t('m_74a883a037bc')}
      disabled={disabled}
      buttonRef={trigger}
      onPress={() => {
        if (!isFocused() || isGuarded?.()) return;
        Keyboard.dismiss();
        restore();
        router.push({
          pathname: '/settings',
          params: { ...originParams(origin), ...(collection && { originCollection: collection }) },
        });
      }}
    />
  );
}

/** The screen owns its menu so a responsive toolbar can move the trigger
 * without dismissing a sheet or losing the return-focus reference. */
export type CollectionMenu = {
  name: string;
  trigger: RefObject<View | null>;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
};

type BrowseToolsProps = SettingsProps & { menu?: CollectionMenu };

/** Both toolbars put optional collection actions at the trailing edge. */
function BrowseTools({ menu, ...settings }: BrowseToolsProps) {
  const t = useTranslation();
  return (
    <>
      <SettingsButton {...settings} />
      {menu && (
        <IconButton
          icon="more_vert"
          label={t('ui_more_actions', { name: menu.name })}
          buttonRef={menu.trigger}
          disabled={settings.disabled}
          expanded={menu.open}
          onPress={menu.onOpen}
        />
      )}
    </>
  );
}

export function BrowseActions({
  onSearch,
  searchTrigger,
  ...settings
}: BrowseToolsProps & {
  onSearch: () => void;
  searchTrigger: Ref<View>;
}) {
  const t = useTranslation();
  const { isFocused } = useRouteFocus();
  return (
    <>
      <IconButton
        icon="search"
        label={t(settings.origin.kind === 'lists' ? 'lists_search' : 'm_be16218d3058')}
        buttonRef={searchTrigger}
        disabled={settings.disabled}
        onPress={() => {
          if (isFocused() && !settings.isGuarded?.()) onSearch();
        }}
      />
      <BrowseTools {...settings} />
    </>
  );
}

export function BrowseSearchBar({
  query,
  inputRef,
  onChangeQuery,
  onExitSearch,
  filter,
  exitRef,
  ...settings
}: BrowseToolsProps & {
  query: string;
  inputRef: RefObject<TextInput | null>;
  onChangeQuery: (query: string) => void;
  onExitSearch: () => void;
  filter?: ReactNode;
  exitRef?: Ref<View>;
}) {
  const { origin, disabled, isGuarded } = settings;
  const { isFocused } = useRouteFocus();
  const enabled = () => !disabled && isFocused() && !isGuarded?.();
  const lists = origin.kind === 'lists';
  const t = useTranslation();
  const colors = useContainedColors();
  const scale = useFontScaleOverride();
  const { width, fontScale } = useWindowDimensions();
  const [focused, setFocused] = useState(false);
  const [available, setAvailable] = useState<number>();
  const inset = space.md + space.xs;
  const inlineWidth =
    (available ?? Math.min(width, layout.contentWidth)) -
    2 * inset -
    space.xs -
    (2 + Number(!!filter) + Number(!!settings.menu)) * layout.control;
  // Leave room for the query and Clear from the outset. Typing the first
  // character should never move the field or its neighboring commands.
  const textScale = Math.max(fontScale, scale);
  const stacked = inlineWidth < layout.control + layout.queryMinWidth * textScale;
  const compact = !stacked && inlineWidth < textScale * layout.queryHintWidth;
  const exitLabel = t('m_1655ed829a84');
  const exit = () => {
    if (enabled()) onExitSearch();
  };
  const actions = (
    <>
      {filter}
      <BrowseTools {...settings} />
    </>
  );
  return (
    <View
      onLayout={onVisibleWidth(setAvailable)}
      style={{ paddingTop: stacked ? 0 : space.md, paddingBottom: space.md }}
    >
      {stacked && (
        <AppBar
          title={t('browse_search_compact')}
          onBack={exit}
          backLabel={exitLabel}
          backButtonRef={exitRef}
          disabled={disabled}
          actions={actions}
        />
      )}
      <FloatingSurface
        overContent
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          marginHorizontal: space.md,
          padding: space.xs,
        }}
      >
        {!stacked && (
          <IconButton
            icon="arrow_back"
            buttonRef={exitRef}
            label={exitLabel}
            disabled={disabled}
            onPress={exit}
          />
        )}
        <View
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            borderRadius: shape.roundAction,
            borderWidth: 2,
            borderColor: focused ? colors.focus : 'transparent',
            backgroundColor: focused ? colors.background : 'transparent',
            marginRight: stacked ? 0 : space.xs,
          }}
        >
          <TextInput
            ref={inputRef}
            accessibilityLabel={t(lists ? 'lists_search' : 'm_608e5f5e0f40')}
            value={query}
            onChangeText={(next) => {
              if (enabled()) onChangeQuery(next);
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            underlineColorAndroid="transparent"
            placeholder={t(
              compact ? 'browse_search_compact' : lists ? 'lists_search' : 'm_2796b78f7c5e',
            )}
            placeholderTextColor={colors.muted}
            selectionColor={colors.accent}
            cursorColor={colors.accent}
            editable={!disabled}
            returnKeyType="search"
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: layout.control,
              outlineStyle: 'solid',
              outlineWidth: 0,
              paddingLeft: space.sm,
              paddingRight: space.xs,
              backgroundColor: 'transparent',
              color: colors.ink,
              fontSize: typography.body * scale,
              ...textMetrics(typography.body, scale),
            }}
          />
          {!!query && (
            <IconButton
              icon="close"
              label={t('m_48a1982ccf79')}
              disabled={disabled}
              onPress={() => {
                if (!enabled()) return;
                onChangeQuery('');
                inputRef.current?.focus();
              }}
            />
          )}
        </View>
        {!stacked && actions}
      </FloatingSurface>
    </View>
  );
}

/** The scope stays readable while a refresh can temporarily withhold the count. */
export function SearchSummary({ scope, count }: { scope: string; count?: number }) {
  const t = useTranslation();
  const colors = useContainedColors();
  return (
    <View
      style={{
        paddingVertical: space.xs,
        columnGap: space.md,
        rowGap: 2,
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'baseline',
        justifyContent: 'space-between',
      }}
    >
      <ContainedText role="support" style={{ color: colors.muted, maxWidth: '100%' }}>
        {scope}
      </ContainedText>
      {count !== undefined && (
        <ContainedText
          accessibilityLiveRegion="polite"
          role="support"
          style={{ color: colors.muted }}
        >
          {t('ui_search_count', { count })}
        </ContainedText>
      )}
    </View>
  );
}
