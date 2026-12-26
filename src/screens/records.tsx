import { useTranslation } from '../localization/react';

import { useTimeFormatting } from '../ui/time-display';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, View, type TextInput } from 'react-native';
import { canBulkAct, sameBulkTarget, type BulkKind } from '../domain/bulk-actions';
import {
  spokenReminderTitle,
  duplicateTitlePositions,
  loadedRecords,
} from '../domain/browse-projection';
import { TrashConfirmation, trashCommand } from '../ui/trash-confirmation';
import type { HistoryTarget, Occurrence } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import {
  collectionKey,
  dockViewportId,
  originParams,
  readRootSnapshot,
  writeRootSnapshot,
  rootRoute,
  type DestinationOrigin,
} from '../domain/navigation';
import { ContainedBrowseHeader, ContainedSegments } from '../ui/contained-agenda';
import { contained } from '../ui/contained-style';
import { BulkRecovery, useBulkActions } from '../ui/bulk-actions';
import {
  ActionFeedback,
  BottomActionBar,
  ActionPair,
  Button,
  ConnectedGroup,
  Copy,
  IconButton,
  Page,
  QueryState,
  SettingRow,
  Sheet,
} from '../ui/components';
import {
  browseFilterChips,
  browseReminderFilter,
  browseScrollKey,
  commitBrowseFilters,
  removeBrowseFilter,
  resetBrowseFilters,
  type BrowseFilterField,
  type BrowseFilters,
} from '../domain/browse-filters';
import {
  BrowseSearchBar,
  BrowseFilterButton,
  BrowseControls,
  BrowseFilterChips,
  BrowseFilterSheet,
} from '../ui/browse-filters';
import {
  CommandRecovery,
  RootNotice,
  useCapturedCommand,
  useDestinationNavigation,
  useOwnedTrashNotice,
} from '../ui/navigation';
import { engine, nativeAvailable } from '../ui/native';
import { HistoryRecord } from '../ui/history-record';
import { seriesTrashScope } from '../domain/presentation';
import { useReducedMotion } from '../ui/motion';
import {
  restoreControlFocus,
  useChildRouteReturnFocus,
  useModalReturnFocus,
} from '../ui/route-focus';
import { RowFocus } from '../ui/row-focus';
import { PurgeConfirmation } from '../ui/purge-confirmation';
import { useRootState } from '../ui/root-state';
import { useAppearanceHold } from '../ui/theme';
import { useTabControls } from '../ui/tab-chrome';
import { routineDayKeys } from '../ui/routine-editor';
import { space, typography } from '../ui/tokens';

function RecordSeparator() {
  return <View style={{ height: space.md }} />;
}

type RecordActions = {
  open: (item: Occurrence) => void;
  more: (item: Occurrence) => void;
  select: (item: Occurrence) => void;
  toggle: (item: Occurrence) => void;
  remember: (id: string, entry: 'body' | 'more', node: View | null) => void;
};

const RecordRow = memo(function RecordRow({
  spokenTitle,
  item,
  busy,
  selecting,
  selected,
  actions,
}: {
  spokenTitle: string;
  item: Occurrence;
  busy: boolean;
  selecting: boolean;
  selected: boolean;
  actions: { readonly current: RecordActions };
}) {
  return (
    <HistoryRecord
      spokenTitle={spokenTitle}
      item={item}
      bodyRef={(node) => actions.current.remember(item.id, 'body', node)}
      moreButtonRef={(node) => actions.current.remember(item.id, 'more', node)}
      checked={selecting ? selected : undefined}
      disabled={busy}
      onPress={() => (selecting ? actions.current.toggle(item) : actions.current.open(item))}
      onSelect={() => actions.current.select(item)}
      onMore={() => actions.current.more(item)}
    />
  );
});

export function RecordsContent({
  view,
  origin,
  docked = false,
}: {
  view: 'deleted' | 'completed';
  origin: DestinationOrigin;
  docked?: boolean;
}) {
  'use no memo';
  const focused = useIsFocused();
  const t = useTranslation();
  const reduced = useReducedMotion();
  const { alertPresentation } = useTimeFormatting();
  const title = view === 'deleted' ? t('m_c560122ac470') : t('m_22a970d2e5b1'),
    scoped = origin.kind === 'list',
    fixedListId = scoped ? origin.listId : undefined;
  const destination: DestinationOrigin = scoped
    ? origin
    : { kind: view === 'deleted' ? 'trash' : 'completed' };
  useFocusEffect(
    useCallback(() => {
      if (docked)
        writeRootSnapshot('history:last-view', view === 'deleted' ? 'trash' : 'completed');
    }, [docked, view]),
  );
  const key = collectionKey(view, fixedListId);
  const [imeVisible, setImeVisible] = useState(false);
  useEffect(() => {
    if (!focused) return;
    const show = Keyboard.addListener('keyboardDidShow', () => setImeVisible(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setImeVisible(false));
    return () => {
      show.remove();
      hide.remove();
      setImeVisible(false);
    };
  }, [focused]);
  const [search, setSearch] = useRootState(key + ':search', ''),
    [searching, setSearching] = useRootState(key + ':searching', false);
  const [appliedFilters, setAppliedFilters] = useRootState(
    key + ':filters',
    resetBrowseFilters(view, fixedListId),
  );
  const browseKey = browseScrollKey(key, view, appliedFilters);
  const resultsKey = browseKey + ':results';
  const browsingScrollKey = searching || search.trim() ? resultsKey : browseKey;
  const [selecting, setSelecting] = useState(false),
    [selection, setSelection] = useState<ReadonlyMap<string, HistoryTarget>>(new Map());
  const selectionScrollKey = browsingScrollKey + ':selection';
  const selectingRef = useRef(selecting);
  const listId = scoped ? fixedListId : appliedFilters.listId;
  const [filterDraft, setFilterDraft] = useState<BrowseFilters | null>(null),
    [selected, setSelected] = useState<Occurrence | null>(null);
  const [scrollResetToken, setScrollResetToken] = useState(0),
    [trashHelpOpen, setTrashHelpOpen] = useState(false),
    [menuOpen, setMenuOpen] = useState(false);
  const filterOpen = filterDraft !== null,
    searchInput = useRef<TextInput>(null),
    filterTrigger = useRef<View>(null),
    searchTrigger = useRef<View>(null),
    menuTrigger = useRef<View>(null),
    selectionClose = useRef<View>(null),
    selectionOrigin = useRef<string | null>(null),
    itemTrigger = useRef<View>(null),
    purgeButton = useRef<View>(null),
    searchFocusRequested = useRef(false);
  const [rowFocus] = useState(() => new RowFocus(menuTrigger));
  const active = useRef(false);
  const detailsReturn = useChildRouteReturnFocus(itemTrigger);
  const settingsReturn = useChildRouteReturnFocus(menuTrigger);
  useFocusEffect(
    useCallback(() => {
      active.current = true;
      return () => {
        active.current = false;
        searchFocusRequested.current = false;
        searchInput.current?.blur();
      };
    }, []),
  );
  const [purgeItems, setPurgeItems] = useState<HistoryTarget[]>([]),
    [moveItems, setMoveItems] = useState<HistoryTarget[]>([]),
    [trashItem, setTrashItem] = useState<Occurrence | null>(null),
    [reading, setReading] = useState(false),
    [readError, setReadError] = useState<string>(),
    [unloaded, setUnloaded] = useState<ReadonlySet<string>>(new Set()),
    [purgeBulk, setPurgeBulk] = useState(false);
  const singleRunning = useRef(false),
    requestKey = useRef('');
  const offerTrashUndo = useOwnedTrashNotice();
  const action = useCapturedCommand((job, result) => {
    if (job.item && result.status === 'Applied') rowFocus.removed(job.item.id);
    if (job.command.kind === 'Delete' && job.item) {
      offerTrashUndo(job.item, result);
      return false;
    }
    const restored = result.occurrence;
    if (
      job.command.kind === 'UndoDelete' &&
      restored &&
      !restored.completed &&
      !restored.skipped &&
      restored.mode !== 'None' &&
      alertPresentation(restored).target === null &&
      restored.deliveryState !== 'Alerting'
    )
      return t('m_67e536f2210c');
  });
  const bulk = useBulkActions(),
    guarded = action.guarded;
  const isGuarded = () => singleRunning.current || action.isGuarded();
  const clearFeedback = action.clearFeedback;
  useEffect(() => {
    if (action.feedback?.tone !== 'success') return;
    const timer = setTimeout(clearFeedback, 4000);
    return () => clearTimeout(timer);
  }, [action.feedback?.tone, action.feedback?.message, clearFeedback]);
  useModalReturnFocus(
    !!selected || !!trashItem || (!purgeBulk && !!purgeItems.length),
    rowFocus,
    // Match the enabled state of the rendered controls. The outer promise's
    // singleRunning guard can survive the command result by one microtask.
    () => active.current && !guarded && !selectingRef.current,
    reduced,
    action.guarded,
  );
  useTabControls(
    docked ? (view === 'deleted' ? 'trash' : 'completed') : undefined,
    guarded,
    () => isGuarded() || selectingRef.current,
    selecting || (searching && imeVisible),
  );
  useAppearanceHold(focused && (searching || guarded));
  useEffect(() => {
    if (!searching || !searchFocusRequested.current || guarded || selecting) return;
    const frame = requestAnimationFrame(() => {
      if (active.current) searchInput.current?.focus();
      searchFocusRequested.current = false;
    });
    return () => cancelAnimationFrame(frame);
  }, [searching, guarded, selecting]);
  useEffect(() => {
    if (!selecting || selectionOrigin.current !== null) return;
    const timer = setTimeout(
      () => {
        if (active.current && selectionClose.current) restoreControlFocus(selectionClose.current);
      },
      reduced ? 0 : contained.motion.focusReturnMs,
    );
    return () => clearTimeout(timer);
  }, [reduced, selecting]);
  const exitSelection = () => {
    if (isGuarded()) return;
    const originId = selectionOrigin.current;
    selectingRef.current = false;
    setSelecting(false);
    setSelection(new Map());
    requestAnimationFrame(() => {
      if (!active.current) return;
      const target = (originId ? rowFocus.body.get(originId) : null) ?? menuTrigger.current;
      if (target) restoreControlFocus(target);
    });
  };
  const closeSearch = () => {
    searchFocusRequested.current = false;
    searchInput.current?.blur();
    Keyboard.dismiss();
    setSearch('');
    setSearching(false);
  };
  const back = useDestinationNavigation(
    destination,
    () => {
      if (isGuarded()) return true;
      if (purgeItems.length) {
        setPurgeItems([]);
        return true;
      }
      if (trashHelpOpen) {
        setTrashHelpOpen(false);
        return true;
      }
      if (menuOpen) {
        setMenuOpen(false);
        return true;
      }
      if (filterOpen) {
        setFilterDraft(null);
        return true;
      }
      if (selected) {
        setSelected(null);
        return true;
      }
      if (selecting) {
        exitSelection();
        return true;
      }
      if (searching) {
        closeSearch();
        return true;
      }
      return false;
    },
    guarded,
    scoped ? origin : undefined,
  );
  const guardedBack = () => isGuarded() || back();
  const changeSearch = (value: string) => {
    if (isGuarded() || selectingRef.current || !active.current || value === search) return;
    setSearch(value);
    setScrollResetToken((token) => token + 1);
  };
  const trashDays = useQuery({
    queryKey: ['settings'],
    queryFn: () => engine().getSettings(),
    enabled: view === 'deleted' && nativeAvailable && focused,
  }).data?.trashDays;
  const trashHint =
    trashDays === undefined
      ? t('cleanup_unknown')
      : trashDays === 0
        ? t('m_8d95dd748021')
        : t('cleanup_trash_hint', { count: trashDays });
  const lists = useQuery({
    queryKey: ['lists'],
    queryFn: () => engine().queryLists(),
    enabled: nativeAvailable && focused,
  });
  const scopeName =
    listId === null
      ? t('m_eacd31d849f9')
      : (lists.data?.find((list) => list.id === listId)?.name ?? t('m_e7f6d340d947'));
  const chips = browseFilterChips(view, appliedFilters, lists.data, fixedListId);
  const filter = browseReminderFilter(view, appliedFilters, { view, search, fixedListId });
  const query = useInfiniteQuery({
    queryKey: ['reminders', filter],
    enabled: nativeAvailable && focused,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => engine().queryReminders(filter, pageParam),
    getNextPageParam: (page) => page.nextCursor,
  });
  const items = useMemo(() => loadedRecords(query.data?.pages), [query.data?.pages]);
  const titlePositions = useMemo(() => duplicateTitlePositions(items), [items]);
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const selectedItems = [...selection.values()];
  const changedTarget = (item: HistoryTarget) =>
    byId.has(item.id) ? !sameBulkTarget(item, byId.get(item.id)) : !unloaded.has(item.id);
  const selectionChanged = selectedItems.some(changedTarget);
  const scopeKey = JSON.stringify([filter, selecting, focused]);
  useEffect(() => {
    requestKey.current = scopeKey;
  }, [scopeKey]);
  const missingList =
    scoped &&
    fixedListId !== null &&
    !!lists.data &&
    !lists.data.some((list) => list.id === fixedListId);
  const confirmedTotal =
    !query.isPlaceholderData && !missingList ? query.data?.pages[0]?.total : undefined;
  const eligible = (kind: BulkKind) =>
    !!selectedItems.length &&
    !selectionChanged &&
    !missingList &&
    !reading &&
    !bulk.guarded &&
    selectedItems.every((item) => canBulkAct(kind, item));
  const update = (item: Occurrence, kind: 'UndoDelete' | 'Reopen' | 'Delete' | 'Purge') => {
    if (isGuarded() || !canBulkAct(kind, item)) return;
    const operationId = engine().createOperationId();
    singleRunning.current = true;
    setSelected(null);
    void action
      .execute({
        command: item.seriesFamily
          ? {
              kind: 'RestoreSeries',
              segmentId: item.seriesFamily.segmentId,
              expectedRevision: item.revision,
              operationId,
            }
          : item.routineFamily && kind !== 'Reopen'
            ? {
                kind:
                  kind === 'UndoDelete'
                    ? 'RestoreRoutine'
                    : kind === 'Purge'
                      ? 'PurgeRoutine'
                      : 'TrashRoutine',
                routineId: item.routineFamily.id,
                expectedRevision: item.routineFamily.revision,
                operationId,
              }
            : { kind, occurrenceId: item.id, expectedRevision: item.revision, operationId },
        item,
        success:
          kind === 'UndoDelete'
            ? item.seriesFamily
              ? t('series_restored')
              : item.routineFamily
                ? t('routine_restored')
                : item.completed
                  ? t('m_a0cbb012eedf')
                  : item.skipped
                    ? t('m_4dc0768b0761')
                    : t('m_cb9c0f35189c')
            : kind === 'Purge'
              ? t('m_ddba37fd352b')
              : kind === 'Delete'
                ? t('m_2d65f262cc64')
                : t('m_8b94105daf2b'),
      })
      .finally(() => {
        singleRunning.current = false;
      });
  };
  const open = (item: Occurrence) => {
    if (!isGuarded() && !selectingRef.current && active.current) {
      Keyboard.dismiss();
      itemTrigger.current = rowFocus.body.get(item.id) ?? searchTrigger.current;
      if (!item.routineFamily && !item.seriesFamily) detailsReturn();
      if (item.routineFamily || item.seriesFamily) {
        rowFocus.capture(item.id, 'body', items);
        setSelected(item);
      } else if (item.routine && !item.deleted)
        router.push({
          pathname: '/routine-session',
          params: { id: item.routine.routineId, date: item.routine.date },
        });
      else
        router.push({
          pathname: '/reminder/[id]',
          params: { id: item.id, ...originParams(destination), originCollection: view },
        });
    }
  };
  const commitFilters = (draft: BrowseFilters) => {
    const next = commitBrowseFilters(view, appliedFilters, draft, {
      fixedListId,
      guarded: isGuarded(),
      selecting: selectingRef.current,
    });
    if (!next) return false;
    if (next !== appliedFilters) {
      setAppliedFilters(next);
      setScrollResetToken((token) => token + 1);
    }
    return true;
  };
  const removeFilter = (field: BrowseFilterField) =>
    commitFilters(removeBrowseFilter(appliedFilters, field));
  const resetFilters = () => commitFilters(resetBrowseFilters(view, fixedListId));
  const openFilters = () => {
    if (isGuarded() || selectingRef.current) return;
    searchFocusRequested.current = false;
    searchInput.current?.blur();
    Keyboard.dismiss();
    setFilterDraft({ ...appliedFilters });
  };
  const canStartSelection =
    !reading &&
    !bulk.guarded &&
    !missingList &&
    !query.isPlaceholderData &&
    (!searching || confirmedTotal !== undefined);
  const startSelection = (item?: Occurrence) => {
    if (
      !active.current ||
      isGuarded() ||
      selectingRef.current ||
      !canStartSelection ||
      (item &&
        (!sameBulkTarget(item, byId.get(item.id)) ||
          !canBulkAct(view === 'deleted' ? 'UndoDelete' : 'Delete', item)))
    )
      return;
    selectingRef.current = true;
    selectionOrigin.current = item?.id ?? null;
    writeRootSnapshot(
      selectionScrollKey + ':scroll',
      readRootSnapshot(browsingScrollKey + ':scroll', 0),
    );
    searchFocusRequested.current = false;
    searchInput.current?.blur();
    Keyboard.dismiss();
    setMenuOpen(false);
    setFilterDraft(null);
    setSelected(null);
    setSelection(item ? new Map([[item.id, item]]) : new Map());
    setSelecting(true);
    setUnloaded(new Set());
    bulk.clear();
  };
  const toggleSelection = (item: Occurrence) => {
    if (!active.current || isGuarded() || !selectingRef.current || reading || purgeItems.length)
      return;
    setSelection((current) => {
      const next = new Map(current);
      if (next.has(item.id)) next.delete(item.id);
      else next.set(item.id, item);
      return next;
    });
  };
  const runBulk = (kind: 'Reopen' | 'Delete' | 'UndoDelete') => {
    if (isGuarded() || !selectingRef.current || !eligible(kind)) return;
    Keyboard.dismiss();
    if (kind === 'Delete') {
      setMoveItems(selectedItems);
      return;
    }
    exitSelection();
    bulk.execute(kind, selectedItems);
  };
  const captureAll = async (direct: boolean) => {
    if (isGuarded() || bulk.guarded || reading || missingList) return;
    setMenuOpen(false);
    setReadError(undefined);
    setReading(true);
    try {
      const targets = await engine().historyTargets(filter);
      if (!active.current || requestKey.current !== scopeKey || isGuarded()) return;
      if (!targets.length) {
        void query.refetch();
        return;
      }
      setUnloaded(new Set(targets.filter((item) => !byId.has(item.id)).map((item) => item.id)));
      if (!direct) setSelection(new Map(targets.map((item) => [item.id, item])));
      else if (view === 'deleted') {
        setPurgeBulk(true);
        setPurgeItems(targets);
      } else setMoveItems(targets);
    } catch {
      if (requestKey.current === scopeKey) setReadError(scopeKey);
    } finally {
      setReading(false);
    }
  };
  const requestPurge = (captured: HistoryTarget[], multiple: boolean) => {
    if (
      isGuarded() ||
      view !== 'deleted' ||
      !captured.length ||
      captured.some((item) => !canBulkAct('Purge', item) || changedTarget(item))
    )
      return;
    Keyboard.dismiss();
    setSelected(null);
    setPurgeBulk(multiple);
    setPurgeItems(captured.map((item) => ({ ...item })));
  };
  const purgeChanged = missingList || purgeItems.some(changedTarget);
  const confirmPurge = () => {
    if (isGuarded() || !purgeItems.length || purgeChanged) return;
    const captured = purgeItems;
    setPurgeItems([]);
    if (selectingRef.current) exitSelection();
    bulk.execute('Purge', captured);
  };
  const rowActions: RecordActions = {
    open,
    select: startSelection,
    more: (item) => {
      if (isGuarded() || selectingRef.current || !active.current) return;
      rowFocus.capture(item.id, 'more', items);
      setSelected(item);
    },
    remember: (id, entry, node) => rowFocus.remember(id, entry, node),
    toggle: toggleSelection,
  };
  const currentRowActions = useRef(rowActions);
  useLayoutEffect(() => {
    currentRowActions.current = rowActions;
  });
  const emptyMessage = missingList
    ? t('p8_missing_list')
    : !nativeAvailable
      ? t('m_2ff2d9a672c5')
      : search.trim()
        ? t('ui_search_empty')
        : !scoped && listId !== undefined
          ? t('m_75bf15d2c28d')
          : view === 'deleted'
            ? t('m_4ff140671613')
            : appliedFilters.includeSkipped
              ? t('m_e6d3bf1ca046')
              : t('m_30a5147eb7de');
  const moreButton = (
    <IconButton
      icon="more_vert"
      buttonRef={menuTrigger}
      label={t('m_d47d7cb0e4f8')}
      disabled={guarded}
      expanded={menuOpen}
      onPress={() => {
        if (isGuarded() || selectingRef.current || !active.current) return;
        searchFocusRequested.current = false;
        searchInput.current?.blur();
        Keyboard.dismiss();
        setMenuOpen(true);
      }}
    />
  );
  return (
    <Page<Occurrence>
      containedControls
      title={docked ? t('ui_history') : title}
      contained
      back={scoped || selecting}
      onBack={guardedBack}
      scrollKey={selecting ? selectionScrollKey : browsingScrollKey}
      scrollReady={!query.isLoading}
      scrollResetToken={scrollResetToken}
      docked={docked && !selecting && !(searching && imeVisible)}
      viewportTestID={
        docked ? dockViewportId(view === 'deleted' ? 'trash' : 'completed') : undefined
      }
      header={
        searching && !selecting ? (
          <BrowseSearchBar
            trailingAction={moreButton}
            query={search}
            inputRef={searchInput}
            onChangeQuery={changeSearch}
            onExitSearch={() => {
              if (!isGuarded() && active.current) closeSearch();
            }}
            measureToolbar
            disabled={guarded}
            filter={
              <BrowseFilterButton
                contained
                buttonRef={filterTrigger}
                count={chips.length}
                disabled={guarded}
                expanded={filterOpen}
                onPress={openFilters}
              />
            }
          />
        ) : (
          <ContainedBrowseHeader
            childTitle={scoped}
            back={scoped && !selecting}
            title={selecting ? t('p8_selected', { count: selection.size }) : t('ui_history')}
            close={selecting}
            backButtonRef={selectionClose}
            compactIconActions
            disabled={guarded}
            onBack={selecting ? exitSelection : guardedBack}
            actions={
              !selecting ? (
                <>
                  <IconButton
                    icon="search"
                    buttonRef={searchTrigger}
                    label={t('m_be16218d3058')}
                    disabled={guarded}
                    onPress={() => {
                      if (isGuarded() || selectingRef.current || !active.current) return;
                      if (!search.trim()) writeRootSnapshot(resultsKey + ':scroll', 0);
                      searchFocusRequested.current = true;
                      setSearching(true);
                    }}
                  />
                  {moreButton}
                </>
              ) : undefined
            }
          />
        )
      }
      footer={
        <>
          <CommandRecovery action={action} />
          {readError === scopeKey && <ActionFeedback message={t('m_6be9e53a9315')} tone="danger" />}
          {!!(bulk.job || bulk.failed) && (
            <BottomActionBar>
              <View style={{ flex: 1, gap: space.sm }}>
                <BulkRecovery action={bulk} />
              </View>
            </BottomActionBar>
          )}
          {selecting && !bulk.guarded && (
            <BottomActionBar>
              <ActionPair>
                <Button
                  label={view === 'deleted' ? t('m_a76e13b98392') : t('m_a886d1dc4f12')}
                  disabled={guarded || !eligible(view === 'deleted' ? 'UndoDelete' : 'Reopen')}
                  onPress={() => runBulk(view === 'deleted' ? 'UndoDelete' : 'Reopen')}
                />

                <Button
                  buttonRef={purgeButton}
                  label={view === 'deleted' ? t('m_280b10c89cc4') : t('m_9adcdf33dce1')}
                  variant={view === 'deleted' ? 'dangerOutline' : 'outlined'}
                  disabled={guarded || !eligible(view === 'deleted' ? 'Purge' : 'Delete')}
                  onPress={() =>
                    view === 'deleted' ? requestPurge(selectedItems, true) : runBulk('Delete')
                  }
                />
              </ActionPair>
            </BottomActionBar>
          )}
          <RootNotice disabled={guarded || selecting} />
        </>
      }
      virtualList={{
        data: missingList ? [] : items,
        keyExtractor: (item) => item.id,
        ItemSeparatorComponent: RecordSeparator,
        initialNumToRender: 8,
        maxToRenderPerBatch: 8,
        windowSize: 5,
        removeClippedSubviews: false,
        ListHeaderComponent: (
          <View style={{ gap: space.gutter, paddingBottom: space.gutter }}>
            {!selecting && !searching && (
              <BrowseControls
                searching={false}
                query={search}
                inputRef={searchInput}
                disabled={guarded}
                onChangeQuery={changeSearch}
                onExitSearch={guardedBack}
                filter={
                  <BrowseFilterButton
                    contained
                    buttonRef={filterTrigger}
                    count={chips.length}
                    disabled={guarded}
                    expanded={filterOpen}
                    onPress={openFilters}
                  />
                }
              >
                <ContainedSegments
                  inline
                  entries={
                    [
                      { value: 'completed', label: t('m_22a970d2e5b1') },
                      { value: 'deleted', label: t('m_c560122ac470') },
                    ] as const
                  }
                  value={view}
                  disabled={guarded}
                  onChange={(next) => {
                    if (next === view || isGuarded() || selectingRef.current) return;
                    Keyboard.dismiss();
                    if (scoped)
                      router.replace({
                        pathname: '/records',
                        params: { ...originParams(origin), view: next },
                      });
                    else
                      router.navigate(
                        rootRoute({ kind: next === 'deleted' ? 'trash' : 'completed' }),
                      );
                  }}
                />
              </BrowseControls>
            )}
            {(selecting || listId !== undefined) && (
              <Copy muted>
                {[
                  selecting && title,
                  listId !== undefined && scopeName,
                  selecting && search.trim() && t('ui_search_chip', { query: search }),
                ]
                  .filter(Boolean)
                  .join(' ' + String.fromCharCode(183) + ' ')}
              </Copy>
            )}
            {!selecting && (
              <BrowseFilterChips
                chips={chips}
                disabled={guarded}
                onRemove={removeFilter}
                onReset={resetFilters}
              />
            )}
            {selecting ? (
              <>
                <View
                  style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}
                >
                  <Button
                    label={t('select_all_results')}
                    variant="secondary"
                    busy={reading}
                    disabled={
                      guarded || reading || !items.length || missingList || selectionChanged
                    }
                    onPress={() => void captureAll(false)}
                  />
                  {!!selection.size && (
                    <Button
                      label={t('m_cea4d2e010b8')}
                      variant="outlined"
                      disabled={guarded}
                      onPress={() => {
                        if (!isGuarded()) setSelection(new Map());
                      }}
                    />
                  )}
                </View>
                {confirmedTotal !== undefined && (
                  <Copy muted>
                    {t('p8_loaded', { loaded: items.length, total: confirmedTotal })}
                  </Copy>
                )}
                {selectionChanged && !bulk.guarded && (
                  <ActionFeedback message={t('p8_selection_changed')} tone="warning" />
                )}
                {view === 'completed' && selectedItems.some((item) => !!item.routine) && (
                  <Copy muted>{t('p8_routine_reopen_unavailable')}</Copy>
                )}
              </>
            ) : (
              <Copy muted>{view === 'deleted' ? trashHint : t('p8_reopen_hint')}</Copy>
            )}
            {!selecting && searching && (
              <Copy heading size={typography.heading}>
                {title} ·{' '}
                {confirmedTotal === undefined
                  ? t('ui_search_results')
                  : t('p8_matches', { count: confirmedTotal })}
              </Copy>
            )}
            {query.isRefetchError && !!items.length && !query.isFetchNextPageError ? (
              <View style={{ gap: 8 }}>
                <ActionFeedback message={t('m_3d982a3fc277')} tone="danger" />
                <Button
                  label={t('m_942087cc2d41')}
                  variant="secondary"
                  disabled={guarded}
                  onPress={() => {
                    if (!isGuarded()) void query.refetch();
                  }}
                />
              </View>
            ) : null}
          </View>
        ),
        ListEmptyComponent: (
          <QueryState
            loading={query.isLoading && nativeAvailable}
            error={query.error}
            empty={missingList || !items.length}
            emptyMessage={emptyMessage}
            onRetry={() => {
              if (!isGuarded()) void query.refetch();
            }}
          />
        ),
        renderItem: ({ item }) => (
          <RecordRow
            spokenTitle={spokenReminderTitle(item, titlePositions, t)}
            item={item}
            actions={currentRowActions}
            busy={
              guarded ||
              reading ||
              !!(bulk.busy && bulk.job?.entries.some((entry) => entry.id === item.id))
            }
            selecting={selecting}
            selected={selection.has(item.id)}
          />
        ),
        ListFooterComponentStyle: { paddingTop: query.hasNextPage ? space.gutter : 0 },
        ListFooterComponent:
          query.hasNextPage && !missingList ? (
            <Button
              label={
                query.isFetchingNextPage
                  ? t('m_964e5f88d036')
                  : query.isFetchNextPageError
                    ? t('m_6c13d1198cd5')
                    : t('m_ac8991ef0101')
              }
              disabled={guarded || query.isFetchingNextPage}
              variant="secondary"
              onPress={() => {
                if (!isGuarded()) void query.fetchNextPage({ cancelRefetch: false });
              }}
            />
          ) : null,
      }}
    >
      <Sheet
        purpose="commands"
        title={t('m_d47d7cb0e4f8')}
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        returnFocusRef={menuTrigger}
        returnFocusWhen={() => !selectingRef.current && !trashHelpOpen}
      >
        <ConnectedGroup>
          <SettingRow
            intent="action"
            label={t('ui_history_select')}
            icon="checklist"
            disabled={guarded || !canStartSelection}
            onPress={() => startSelection()}
          />
          <SettingRow
            intent="action"
            destructive={view === 'deleted'}
            icon={view === 'deleted' ? 'delete_forever' : 'delete'}
            label={
              view === 'deleted'
                ? t(
                    search.trim() || chips.length || scoped
                      ? 'history_purge_matches'
                      : 'history_empty',
                  )
                : t(
                    search.trim() || chips.length || scoped
                      ? 'history_move_matches'
                      : 'history_move_all',
                  )
            }
            disabled={guarded || !canStartSelection || !confirmedTotal}
            onPress={() => void captureAll(true)}
          />
          {view === 'deleted' && (
            <SettingRow
              intent="navigation"
              label={t('m_7739c768203f')}
              icon="info"
              onPress={() => {
                setMenuOpen(false);
                setTrashHelpOpen(true);
              }}
            />
          )}
          <SettingRow
            intent="navigation"
            label={t('m_74a883a037bc')}
            icon="settings"
            onPress={() => {
              if (isGuarded()) return;
              settingsReturn();
              setMenuOpen(false);
              router.push({
                pathname: '/settings',
                params: { ...originParams(destination), ...(scoped && { originCollection: view }) },
              });
            }}
          />
        </ConnectedGroup>
      </Sheet>
      <BrowseFilterSheet
        contained
        returnFocusRef={filterTrigger}
        title={t('m_167cef2f2f60') + title.toLowerCase()}
        kind={view}
        draft={filterDraft}
        disabled={guarded || selecting}
        lists={lists.data ?? []}
        listsLoading={lists.isLoading && nativeAvailable}
        listsError={lists.error}
        onRetryLists={() => void lists.refetch()}
        fixedListId={fixedListId}
        fixedListName={scopeName}
        onDraftChange={(next) => {
          if (!isGuarded() && !selectingRef.current) setFilterDraft(next);
        }}
        onCancel={() => setFilterDraft(null)}
        onApply={() => {
          if (filterDraft && commitFilters(filterDraft)) setFilterDraft(null);
        }}
      />
      <Sheet
        purpose="form"
        title={t('m_7739c768203f')}
        visible={trashHelpOpen}
        onClose={() => setTrashHelpOpen(false)}
        returnFocusRef={menuTrigger}
      >
        <Copy>{trashHint}</Copy>
        <Copy muted size={14}>
          {t('m_e68ea9b473e4')}
        </Copy>
        <Copy muted size={14}>
          {t('m_6b013f84e5e1')}
        </Copy>
        <Copy muted size={14}>
          {t('m_6a85a9b0418d')}
        </Copy>
      </Sheet>
      <Sheet
        purpose="commands"
        title={selected?.title ?? t('m_3ddd2c824c07')}
        visible={!!selected}
        onClose={() => {
          if (!isGuarded()) setSelected(null);
        }}
      >
        {selected?.seriesFamily && <Copy>{seriesTrashScope(selected.seriesFamily)}</Copy>}
        {selected?.routineFamily && (
          <>
            <Copy>{t('routine_in_trash')}</Copy>
            <Copy muted>
              {t('routine_trash_days', { count: selected.routineFamily.recordedDays })}
            </Copy>
          </>
        )}
        <ConnectedGroup>
          {view === 'completed' && (
            <SettingRow
              intent={selected?.routine ? 'navigation' : 'action'}
              label={selected?.routine ? t('routine_title') : t('m_a886d1dc4f12')}
              icon={selected?.routine ? 'checklist' : 'undo'}
              disabled={guarded}
              onPress={() => {
                if (selected?.routine) {
                  const item = selected;
                  setSelected(null);
                  open(item);
                } else if (selected) update(selected, 'Reopen');
              }}
            />
          )}
          <SettingRow
            intent="action"
            label={view === 'completed' ? t('m_9adcdf33dce1') : t('m_a76e13b98392')}
            icon={view === 'completed' ? 'delete' : 'restore'}
            description={selected?.routineFamily ? t('p8_restore_routine_hint') : undefined}
            disabled={guarded}
            onPress={() => {
              if (view === 'completed' && selected?.segmentId && !selected.routine) {
                setSelected(null);
                setTrashItem(selected);
              } else if (selected) update(selected, view === 'completed' ? 'Delete' : 'UndoDelete');
            }}
          />
          {view === 'deleted' && (
            <SettingRow
              intent="action"
              label={t('m_280b10c89cc4')}
              icon="delete_forever"
              destructive
              description={t('m_a3e8748f021d')}
              disabled={guarded || bulk.guarded}
              onPress={() => {
                if (selected) requestPurge([selected], false);
              }}
            />
          )}
        </ConnectedGroup>
        {selected?.routineFamily?.days.map((day, i) => (
          <View key={i}>
            <Copy>{t(routineDayKeys[i])}</Copy>
            <Copy muted size={14}>
              {day.type === 'Rest'
                ? t(
                    selected.routineFamily!.presentationPreset === 'General'
                      ? 'routine_not_scheduled'
                      : 'routine_rest',
                  )
                : day.exercises
                    .map((e) => [e.name, e.target].filter(Boolean).join(' · '))
                    .join('\n')}
            </Copy>
          </View>
        ))}
      </Sheet>
      <TrashConfirmation
        item={trashItem}
        onCancel={() => setTrashItem(null)}
        onConfirm={(scope) => {
          if (!trashItem || isGuarded()) return;
          setTrashItem(null);
          if (scope === 'Delete') update(trashItem, 'Delete');
          else
            void action.execute({
              command: trashCommand(trashItem, scope, engine().createOperationId()),
              item: trashItem,
              success: t('m_2d65f262cc64'),
            });
        }}
      />
      <Sheet
        purpose="form"
        visible={!!moveItems.length}
        title={t('history_move_count', { count: moveItems.length })}
        onClose={() => setMoveItems([])}
      >
        <Copy>{t('history_move_help')}</Copy>
        {moveItems.some(changedTarget) && (
          <ActionFeedback tone="warning" message={t('p8_selection_changed')} />
        )}
        <ActionPair primaryLast>
          <Button label={t('m_19766ed6ccb2')} variant="outlined" onPress={() => setMoveItems([])} />
          <Button
            label={t('m_9adcdf33dce1')}
            variant="neutral"
            disabled={guarded || bulk.guarded || missingList || moveItems.some(changedTarget)}
            onPress={() => {
              setMoveItems([]);
              if (selectingRef.current) exitSelection();
              bulk.execute('Delete', moveItems);
            }}
          />
        </ActionPair>
      </Sheet>
      <PurgeConfirmation
        items={purgeItems}
        changed={purgeChanged}
        returnFocusRef={purgeBulk ? purgeButton : undefined}
        returnFocusWhen={() => active.current && !isGuarded() && selectingRef.current}
        onCancel={() => setPurgeItems([])}
        onConfirm={confirmPurge}
      />
    </Page>
  );
}
