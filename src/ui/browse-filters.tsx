import { useLocale, useTranslation } from '../localization/react';

import { useState, type RefObject } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import type { ListRecord } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import {
  resetBrowseDraft,
  type BrowseFilterChip,
  type BrowseFilterField,
  type BrowseFilters,
  type BrowseKind,
} from '../domain/browse-filters';
import {
  ActionPair,
  Button,
  CheckRow,
  Choice,
  ConnectedGroup,
  Copy,
  Heading,
  Icon,
  IconButton,
  QueryState,
  Sheet,
} from './components';
import { useFontScaleOverride, useTheme } from './theme';
import { textMetrics, shape, space } from './tokens';
import { SegmentPicker } from './segment-picker';

export function BrowseFilterButton({
  count,
  onPress,
  disabled = false,
  expanded = false,
  buttonRef,
}: {
  count: number;
  onPress: () => void;
  disabled?: boolean;
  expanded?: boolean;
  buttonRef?: RefObject<View | null>;
}) {
  const t = useTranslation();
  const colors = useTheme();
  const { fontScale } = useWindowDimensions();
  const scale = useFontScaleOverride();
  const compact = Math.max(fontScale, scale) >= 1.4;
  const label = count ? t('browse_filter_count', { count }) : t('m_546ebb8eb993');
  return (
    <View>
      <IconButton
        icon="tune"
        label={label}
        emphasized={count > 0}
        expanded={expanded}
        buttonRef={buttonRef}
        disabled={disabled}
        onPress={onPress}
      />
      {count > 0 && (
        <View
          pointerEvents="none"
          aria-hidden
          style={{
            position: 'absolute',
            top: compact ? space.xs : 0,
            right: compact ? space.xs : 0,
            minWidth: compact ? 9 : 18,
            minHeight: compact ? 9 : 18,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: shape.roundAction,
            backgroundColor: disabled ? colors.disabledSurface : colors.accent,
          }}
        >
          {!compact && (
            <Text
              style={{
                fontSize: 12 * scale,
                ...textMetrics(12, scale, '600'),
                color: disabled ? colors.disabledInk : colors.accentInk,
              }}
            >
              {count}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}
function RemovableChip({
  label,
  accessibilityLabel,
  onRemove,
  disabled,
}: {
  label: string;
  accessibilityLabel: string;
  onRemove: () => void;
  disabled: boolean;
}) {
  'use no memo';
  useLocale();
  const colors = useTheme(),
    scale = useFontScaleOverride(),
    [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onRemove}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => ({
        maxWidth: '100%',
        minHeight: 48,
        paddingHorizontal: 12,
        paddingVertical: 8,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        borderRadius: 24,
        borderWidth: 2,
        borderColor: focused ? colors.accent : 'transparent',
        backgroundColor: disabled
          ? colors.disabledSurface
          : pressed
            ? colors.trackPressed
            : colors.track,
      })}
    >
      <Text
        style={{
          flexShrink: 1,
          color: disabled ? colors.disabledInk : colors.ink,
          fontSize: 14 * scale,
          lineHeight: 14 * scale * 1.4,
          ...textMetrics(14, scale),
        }}
      >
        {label}
      </Text>
      <Icon name="close" size={18} color={disabled ? colors.disabledInk : colors.ink} />
    </Pressable>
  );
}
export function BrowseFilterChips({
  chips,
  onRemove,
  onReset,
  disabled = false,
}: {
  chips: readonly BrowseFilterChip[];
  onRemove: (field: BrowseFilterField) => void;
  onReset: () => void;
  disabled?: boolean;
}) {
  'use no memo';
  const t = useTranslation();
  if (!chips.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
      {chips.map((chip) => (
        <RemovableChip
          key={chip.field}
          label={chip.label}
          accessibilityLabel={t('m_e8fe96a2bdd3') + chip.label}
          onRemove={() => onRemove(chip.field)}
          disabled={disabled}
        />
      ))}
      <ResetFiltersAction
        accessibilityLabel={t('m_58cefb489b1a')}
        disabled={disabled}
        onPress={onReset}
      />
    </View>
  );
}
function ResetFiltersAction({
  accessibilityLabel,
  disabled,
  onPress,
}: {
  accessibilityLabel?: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTranslation();
  const label = t('m_10afa98480f2');
  return (
    <Button
      label={label}
      accessibilityLabel={accessibilityLabel ?? label}
      icon="restart_alt"
      variant="neutral"
      disabled={disabled}
      onPress={onPress}
    />
  );
}
export function BrowseFilterSheet({
  title,
  kind,
  draft,
  onDraftChange,
  onApply,
  onCancel,
  disabled = false,
  lists,
  listsLoading,
  listsError,
  onRetryLists,
  fixedListId,
  fixedListName,
  returnFocusRef,
  dateRange,
}: {
  title: string;
  kind: BrowseKind;
  draft: BrowseFilters | null;
  onDraftChange: (next: BrowseFilters) => void;
  onApply: () => void;
  onCancel: () => void;
  disabled?: boolean;
  lists: readonly ListRecord[];
  listsLoading: boolean;
  listsError: unknown;
  onRetryLists: () => void;
  fixedListId?: string | null;
  fixedListName?: string;
  returnFocusRef?: RefObject<View | null>;
  dateRange?: {
    entries: readonly { value: 'agenda' | 'today' | 'upcoming'; label: string }[];
    value: 'agenda' | 'today' | 'upcoming';
    onChange: (value: 'agenda' | 'today' | 'upcoming') => void;
  };
}) {
  'use no memo';
  const t = useTranslation();
  const change = (next: BrowseFilters) => {
    if (!disabled) onDraftChange(next);
  };
  return (
    <Sheet
      purpose="form"
      title={title}
      visible={draft !== null}
      onClose={onCancel}
      returnFocusRef={returnFocusRef}
      footer={
        <View style={{ padding: space.gutter }}>
          <ActionPair primaryLast>
            <Button label={t('m_19766ed6ccb2')} variant="outlined" onPress={onCancel} />
            <Button label={t('m_d80ab19b7edb')} disabled={disabled} onPress={onApply} />
          </ActionPair>
        </View>
      }
    >
      {draft && (
        <>
          {dateRange && (
            <View style={{ gap: space.sm }}>
              <Heading>{t('ui_search_date_range')}</Heading>
              <SegmentPicker {...dateRange} label={t('ui_search_date_range')} disabled={disabled} />
            </View>
          )}
          {kind === 'agenda' && (
            <ConnectedGroup title={t('m_920e413c7d41')}>
              <CheckRow
                label={t('m_d660945bc299')}
                selected={draft.overdueOnly}
                disabled={disabled}
                onPress={() => change({ ...draft, overdueOnly: !draft.overdueOnly })}
              />
              <CheckRow
                label={t('m_e4a303aaa9c2')}
                description={t('m_c64ccd9027a7')}
                selected={draft.deliveryIssuesOnly}
                disabled={disabled}
                onPress={() => change({ ...draft, deliveryIssuesOnly: !draft.deliveryIssuesOnly })}
              />
            </ConnectedGroup>
          )}
          {kind === 'completed' && (
            <ConnectedGroup title={t('m_0df6f1cad36c')}>
              <CheckRow
                label={t('m_614f35ad96d0')}
                selected={draft.includeSkipped}
                disabled={disabled}
                onPress={() => change({ ...draft, includeSkipped: !draft.includeSkipped })}
              />
            </ConnectedGroup>
          )}
          {fixedListId !== undefined ? (
            <Copy muted size={14}>
              {t('m_8e644ee1deea') +
                (fixedListName ??
                  (fixedListId === null ? t('m_eacd31d849f9') : t('m_e7f6d340d947')))}
            </Copy>
          ) : (
            <ConnectedGroup radioGroup title={t('m_6f202f54a7b2')}>
              <Choice
                label={t('m_53eb3f7aeec6')}
                selected={draft.listId === undefined}
                disabled={disabled}
                onPress={() => change({ ...draft, listId: undefined })}
              />
              <Choice
                label={t('m_eacd31d849f9')}
                selected={draft.listId === null}
                disabled={disabled}
                onPress={() => change({ ...draft, listId: null })}
              />
              {lists.map((list) => (
                <Choice
                  key={list.id}
                  label={list.name}
                  selected={draft.listId === list.id}
                  disabled={disabled}
                  onPress={() => change({ ...draft, listId: list.id })}
                />
              ))}
            </ConnectedGroup>
          )}
          {fixedListId === undefined && (
            <QueryState loading={listsLoading} error={listsError} onRetry={onRetryLists} />
          )}
          {kind !== 'agenda' && (
            <Copy muted size={14}>
              {t('m_ffb6f5764bdd')}
            </Copy>
          )}
          <ResetFiltersAction
            disabled={disabled}
            onPress={() =>
              resetBrowseDraft(kind, fixedListId, !!disabled, onDraftChange, dateRange?.onChange)
            }
          />
        </>
      )}
    </Sheet>
  );
}
