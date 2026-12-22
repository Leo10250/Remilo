import {
  canUseContainedRow,
  ContainedHeader,
  ContainedBrowseHeader,
  ContainedHeading,
  ContainedRegion,
  ContainedReminder,
  ContainedSegments,
  ScheduleProbe,
  useContainedSchedule,
  type ContainedScheduleFit,
} from '../ui/contained-agenda';
import { containedLayout, useContainedColors } from '../ui/contained-style';
import { space } from '../ui/tokens';
import { errorText } from '../localization';
import { useLocalizedState, useLocale, useTranslation } from '../localization/react';

import { canCreateFromEmptyAgenda } from '../domain/empty-agenda';
import { hashKey, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useIsFocused, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Keyboard,
  LayoutAnimation,
  Pressable,
  SectionList,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type {
  Capabilities,
  ListRecord,
  Occurrence,
} from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { commandFeedback, editDestination, reopenCompleted } from '../domain/actions';
import { useTimeDisplay } from '../ui/time-display';
import { completionHint, groupTitle, reminderBrowsingPresentation } from '../domain/presentation';
import {
  spokenReminderTitle,
  duplicateTitlePositions,
  agendaNextProjection,
  completionSuperseded,
  agendaSections,
  groupAgendaPages,
} from '../domain/browse-projection';
import { queryRefresh } from '../domain/query-refresh';
import { canPostponeReminder } from '../domain/postpone';
import { parsePostponeRequest, type PostponeRequest } from '../domain/postpone-request';
import { PostponeHost, usePostponeController } from '../ui/postpone-host';
import {
  ActionFeedback,
  ActionPair,
  Button,
  ConnectedGroup,
  Copy,
  IconButton,
  QueryState,
  SectionHeader,
  SettingRow,
  Sheet,
  Snackbar,
  Status,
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
  BrowseControls,
  BrowseFilterButton,
  BrowseFilterChips,
  BrowseFilterSheet,
} from '../ui/browse-filters';
import { resolveRingingMembers, sameRingingScope } from '../domain/ringing-session';
import { dismissNotice, useNotice } from '../ui/feedback';
import { useReducedMotion } from '../ui/motion';
import { engine, nativeAvailable, useCapabilities } from '../ui/native';
import { ReminderRow } from '../ui/reminder-row';
import { useAppearanceHold } from '../ui/theme';
import {
  creationOrigin,
  dockViewportId,
  originParams,
  readRootSnapshot,
  retainedOriginParams,
  rootKey,
  secondaryOriginRoute,
  writeRootSnapshot,
  type DestinationOrigin,
  type OriginParams,
} from '../domain/navigation';
import {
  activateNotice,
  CommandRecovery,
  ListNameSheet,
  RootMore,
  useCapturedCommand,
  useDestinationNavigation,
  useOwnedTrashNotice,
} from '../ui/navigation';
import { useTabControls } from '../ui/tab-chrome';
import { RowFocus, type RowEntry } from '../ui/row-focus';
import { useChildRouteReturnFocus, useModalReturnFocus } from '../ui/route-focus';
import { useRootState } from '../ui/root-state';
import { useAppearanceConfirmation } from '../ui/confirmation';
import { RoutineActions, type RoutineActionTarget } from '../ui/routine-actions';
import { TrashConfirmation, trashCommand, type TrashScope } from '../ui/trash-confirmation';
import { WindowGeometryRegion } from '../ui/form-viewport';
import {
  AgendaCell,
  AgendaViewport,
  agendaAnchor,
  type AgendaAnchor,
  type AgendaFrame,
} from '../ui/agenda-viewport';
import { ScrollChromeProvider, useChromeScroll, usePageChrome } from '../ui/scroll-chrome';

type Toast = {
  message: string;
  completedTitle?: string;
  persistent?: boolean;
  undo?: { id: string; revision: number; operationId: string };
};
type AgendaSection = { key: string; count: number; expanded: boolean };
type AgendaRowActions = {
  open: (item: Occurrence, trigger: View | null) => void;
  reviewCompletion: (item: Occurrence) => void;
  more: (item: Occurrence, overflow?: boolean) => void;
  remember: (id: string, entry: RowEntry, node: View | null) => void;
};

function ContainedSeparator() {
  return <View style={{ height: containedLayout.cardGap }} />;
}

const AgendaRow = memo(function AgendaRow({
  spokenTitle,
  item,
  groupKey,
  nowMs,
  next,
  busy,
  actions,
  fit,
}: {
  item: Occurrence;
  spokenTitle: string;
  groupKey: string;
  nowMs: number;
  next: boolean;
  busy: boolean;
  actions: { readonly current: AgendaRowActions };
  fit?: ContainedScheduleFit;
}) {
  const body = useRef<View>(null);
  const triggers = {
    bodyRef: (node: View | null) => {
      body.current = node;
      actions.current.remember(item.id, 'body', node);
    },
    moreButtonRef: (node: View | null) => actions.current.remember(item.id, 'more', node),
    doneButtonRef: (node: View | null) => actions.current.remember(item.id, 'done', node),
    onDone:
      item.routine || item.routineFamily ? undefined : () => actions.current.reviewCompletion(item),
    onMore: (overflow?: boolean) => actions.current.more(item, overflow),
  };
  if (fit && canUseContainedRow(item)) {
    return (
      <ContainedReminder
        spokenTitle={spokenTitle}
        item={item}
        group={groupKey}
        now={nowMs}
        fit={fit}
        next={next}
        disabled={busy}
        {...triggers}
        onOpen={() => actions.current.open(item, body.current)}
      />
    );
  }
  return (
    <ReminderRow
      spokenTitle={spokenTitle}
      item={item}
      context={{ groupKey }}
      nowMs={nowMs}
      next={next}
      {...triggers}
      onOpen={() => actions.current.open(item, body.current)}
      busy={busy}
    />
  );
});

const AgendaHeading = memo(function AgendaHeading({
  section,
  nowMs,
  onToggle,
  contained,
  forcedOpen,
}: {
  section: AgendaSection;
  nowMs: number;
  onToggle: (group: string) => void;
  contained: boolean;
  forcedOpen: boolean;
}) {
  useLocale();
  const title = groupTitle(section.key, new Date(nowMs), useTimeDisplay().deviceZoneId);
  if (contained || forcedOpen)
    return (
      <ContainedHeading
        title={title}
        count={section.count}
        expanded={section.expanded}
        overdue={section.key === 'overdue'}
        onPress={forcedOpen ? undefined : () => onToggle(section.key)}
      />
    );
  return (
    <SectionHeader
      title={title}
      count={section.count}
      expanded={section.expanded}
      overdue={section.key === 'overdue'}
      onPress={() => onToggle(section.key)}
    />
  );
});

const agendaItemKey = (item: Occurrence) => item.id;
export default function HomeScreen() {
  'use no memo';
  useLocale();
  return <AgendaScreen destination={{ kind: 'agenda' }} />;
}
export function AgendaScreen({ destination }: { destination: DestinationOrigin }) {
  'use no memo';
  const t = useTranslation();
  const params = useLocalSearchParams<
      OriginParams & { postponeRequest?: string | string[]; postponeRequestKey?: string | string[] }
    >(),
    origin =
      destination.kind === 'list' &&
      !params.originRoot &&
      !params.originListId &&
      !params.originNoList
        ? { kind: 'lists' as const }
        : creationOrigin(params);
  const key = rootKey(destination),
    scoped = destination.kind === 'list';
  const focused = useIsFocused();
  const client = useQueryClient(),
    capabilities = useCapabilities(focused);
  const confirm = useAppearanceConfirmation();
  const notice = useNotice(focused),
    reducedMotion = useReducedMotion();
  const [searching, setSearching] = useRootState(key + ':searching', false),
    [search, setSearch] = useRootState(key + ':search', '');
  const [imeVisible, setImeVisible] = useState(false);
  const searchKeyboard = searching && imeVisible;
  const [view, setView] = useRootState<'agenda' | 'today' | 'upcoming'>(key + ':view', 'agenda');
  const fixedListId = destination.kind === 'list' ? destination.listId : undefined;
  const [appliedFilters, setAppliedFilters] = useRootState(
    key + ':filters',
    resetBrowseFilters('agenda', fixedListId),
  );
  const resultScope = searching || !!search.trim();
  const scrollKey = useMemo(
    () => browseScrollKey(key, view, appliedFilters) + (resultScope ? ':results' : ''),
    [key, view, appliedFilters, resultScope],
  );
  const containedColors = useContainedColors();
  const [regionWidth, setRegionWidth] = useState(0);
  const chrome = usePageChrome(scrollKey, true);
  const restoreChrome = chrome.restoreOffset;
  const [listHeight, setListHeight] = useState(0);
  const listId = scoped ? fixedListId : appliedFilters.listId;
  const [filterDraft, setFilterDraft] = useState<BrowseFilters | null>(null),
    [collapsed, setCollapsed] = useRootState<string[]>(key + ':collapsed', []);
  const [rangeDraft, setRangeDraft] = useState(view);
  const filterOpen = filterDraft !== null;
  const searchInput = useRef<TextInput>(null),
    filterTrigger = useRef<View>(null),
    searchFocusRequested = useRef(false);
  const [selected, setSelected] = useState<Occurrence | null>(null),
    [localToast, setToast] = useLocalizedState<Toast | null>(null);
  const [routineMenu, setRoutineMenu] = useState<RoutineActionTarget | null>(null);
  const [refreshing, setRefreshing] = useState(false),
    refreshRunning = useRef(false);
  const [trashItem, setTrashItem] = useState<Occurrence | null>(null);
  const [completionItem, setCompletionItem] = useState<Occurrence | null>(null);
  const timeDisplay = useTimeDisplay();
  const [editingList, setEditingList] = useState<ListRecord | null>(null),
    [listGuarded, setListGuarded] = useState(false),
    [initialNow] = useState(Date.now);
  const [savedScroll] = useState(() => readRootSnapshot(scrollKey + ':scroll', 0));
  const [contentOffset] = useState(() => ({ x: 0, y: savedScroll }));
  const active = useRef(false);
  const list = useRef<SectionList<Occurrence, AgendaSection>>(null),
    scrollY = useRef(savedScroll),
    priorScroll = useRef(savedScroll),
    restoreScroll = useRef(true),
    pendingAnchor = useRef<AgendaAnchor | null>(null),
    cellFrames = useRef(new Map<string, AgendaFrame>());
  const scrollToOffset = useCallback(
    (y: number) => {
      restoreChrome(y);
      list.current?.getScrollResponder()?.scrollTo({ y, animated: false });
    },
    [restoreChrome],
  );
  const recordCell = useCallback(
    (id: string, frame: AgendaFrame | null) => {
      if (!frame) {
        cellFrames.current.delete(id);
        return;
      }
      cellFrames.current.set(id, frame);
      const target = pendingAnchor.current;
      if (target?.id === id && active.current) {
        pendingAnchor.current = null;
        scrollToOffset(frame.y + Math.min(target.within, Math.max(0, frame.height - 1)));
      }
    },
    [scrollToOffset],
  );
  useFocusEffect(
    useCallback(() => {
      active.current = true;
      const shown = Keyboard.addListener('keyboardDidShow', () => setImeVisible(true));
      const hidden = Keyboard.addListener('keyboardDidHide', () => setImeVisible(false));
      return () => {
        shown.remove();
        hidden.remove();
        setImeVisible(false);
        active.current = false;
        pendingAnchor.current = null;
        searchFocusRequested.current = false;
        searchInput.current?.blur();
      };
    }, [setImeVisible]),
  );
  useFocusEffect(
    useCallback(() => {
      priorScroll.current = readRootSnapshot(scrollKey + ':scroll', 0);
      restoreScroll.current = true;
      restoreChrome(priorScroll.current);
    }, [scrollKey, restoreChrome]),
  );
  const animate = useCallback(() => {
    if (!reducedMotion) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
  }, [reducedMotion]);
  const [rowFocus] = useState(() => new RowFocus(filterTrigger));
  const offerTrashUndo = useOwnedTrashNotice();
  const action = useCapturedCommand((job, result) => {
    if (
      job.item &&
      (job.command.kind === 'Delete' || job.command.kind === 'Done') &&
      result.status === 'Applied'
    )
      rowFocus.removed(job.item.id);
    if (job.command.kind === 'Delete' && job.item) {
      offerTrashUndo(job.item, result);
      return false;
    } else if (job.command.kind === 'Done') {
      const done = result.occurrence,
        feedback = commandFeedback(result, job.success);
      setToast({
        message: feedback.message,
        completedTitle: result.status === 'Applied' ? job.item?.title : undefined,
        persistent: feedback.tone !== 'success',
        ...(result.status === 'Applied' && done?.completed
          ? {
              undo: {
                id: done.id,
                revision: done.revision,
                operationId: engine().createOperationId(),
              },
            }
          : {}),
      });
    } else {
      const feedback = commandFeedback(result, job.success);
      setToast({ message: feedback.message, persistent: feedback.tone !== 'success' });
    }
  });
  const postpone = usePostponeController(),
    ringingPostpone = useRef<View>(null);
  const handledPostponeLink = useRef<string | null>(null);
  const guarded = action.guarded || listGuarded || postpone.guarded;
  const isGuarded = () => action.isGuarded() || listGuarded || postpone.controller.isGuarded();
  useModalReturnFocus(
    !!selected || !!trashItem || !!completionItem,
    rowFocus,
    () => active.current && !isGuarded() && !postpone.controller.snapshot().request,
    reducedMotion,
    action.guarded,
  );
  const refreshAgenda = async () => {
    if (refreshRunning.current || isGuarded() || !nativeAvailable) return;
    refreshRunning.current = true;
    setRefreshing(true);
    try {
      await engine().reconcile();
      const refresh = queryRefresh(client);
      refresh.request();
      await refresh.flush();
    } catch (error) {
      setToast({ message: errorText(error, t('m_1573dcd227e5')), persistent: true });
    } finally {
      refreshRunning.current = false;
      setRefreshing(false);
    }
  };
  useAppearanceHold(focused && (searching || guarded));
  useEffect(() => {
    if (!searching || !searchFocusRequested.current || guarded) return;
    const frame = requestAnimationFrame(() => {
      if (active.current) searchInput.current?.focus();
      searchFocusRequested.current = false;
    });
    return () => cancelAnimationFrame(frame);
  }, [searching, guarded]);
  const closeSearch = useCallback(() => {
    setSearch('');
    animate();
    searchFocusRequested.current = false;
    searchInput.current?.blur();
    Keyboard.dismiss();
    setSearching(false);
  }, [animate, setSearching, setSearch]);
  const beforeBack = useCallback(() => {
    if (completionItem) {
      setCompletionItem(null);
      return true;
    }
    if (trashItem) {
      setTrashItem(null);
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
    if (editingList) {
      setEditingList(null);
      return true;
    }
    if (searching) {
      closeSearch();
      return true;
    }
    return false;
  }, [
    completionItem,
    trashItem,
    filterOpen,
    selected,
    editingList,
    searching,
    closeSearch,
    setCompletionItem,
    setTrashItem,
    setFilterDraft,
    setSelected,
    setEditingList,
  ]);
  const back = useDestinationNavigation(
    destination,
    beforeBack,
    guarded,
    scoped ? origin : undefined,
    scoped
      ? secondaryOriginRoute({ ...originParams(origin), ...retainedOriginParams(params) })
      : undefined,
  );
  const lists = useQuery({
    queryKey: ['lists'],
    queryFn: () => engine().queryLists(),
    enabled: nativeAvailable && focused,
  });
  const currentList = lists.data?.find((item) => item.id === listId);
  const listName = listId === null ? t('m_eacd31d849f9') : (currentList?.name ?? '');
  const missingList = scoped && listId !== null && !!lists.data && !currentList;
  const title = scoped
    ? listId === null
      ? t('m_eacd31d849f9')
      : listName || (missingList ? t('m_99d8ddda9f1d') : t('m_6f202f54a7b2'))
    : 'Remilo';
  const chips = browseFilterChips('agenda', appliedFilters, lists.data, fixedListId);
  const filter = browseReminderFilter('agenda', appliedFilters, { view, search, fixedListId });
  const browseKey = ['reminders', filter] as const;
  const browseQueryHash = hashKey(browseKey);
  const reminders = useInfiniteQuery({
    queryKey: browseKey,
    enabled: nativeAvailable && focused,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => engine().queryReminders(filter, pageParam),
    getNextPageParam: (page) => page.nextCursor,
  });
  const pages = reminders.data?.pages;
  const { target: nextTarget, consistent: nextConsistent } = agendaNextProjection(pages);
  const observedAt = pages?.[0]?.observedAtMs;
  const [expiredNext, setExpiredNext] = useState<{ target: number; observedAt: number }>();
  const activeNext =
    (nextTarget !== expiredNext?.target || observedAt !== expiredNext?.observedAt) &&
    !reminders.isRefetchError
      ? nextTarget
      : null;
  useEffect(() => {
    if (!focused || !pages || nextConsistent) return;
    queryRefresh(client).request(({ queryHash }) => queryHash === browseQueryHash);
  }, [browseQueryHash, client, focused, nextConsistent, pages]);
  useEffect(() => {
    if (nextTarget == null || observedAt == null) return;
    const expire = () => {
      setExpiredNext({ target: nextTarget, observedAt });
      queryRefresh(client).request(({ queryHash }) => queryHash === browseQueryHash);
    };
    const delay = nextTarget - Date.now();
    if (delay > 2_147_483_647) return; // Minute refresh still covers distant dates.
    const timer = setTimeout(expire, Math.max(0, delay));
    return () => clearTimeout(timer);
  }, [browseQueryHash, client, nextTarget, observedAt]);
  const { loaded, groups } = useMemo(
    () => groupAgendaPages(missingList ? undefined : pages),
    [missingList, pages],
  );
  const totals = pages?.[0];
  const emptyCreate = canCreateFromEmptyAgenda({
    native: nativeAvailable,
    scoped,
    view,
    searching: searching || !!search,
    optionalFilters: chips.length,
    items: loaded,
    total: totals?.total,
    success: reminders.isSuccess,
    fetching: reminders.isFetching,
    error: !!reminders.error,
    placeholder: reminders.isPlaceholderData,
  });
  const creationTrigger = useRef<View>(null);
  const restoreCreateTrigger = useChildRouteReturnFocus(creationTrigger);
  const detailsTrigger = useRef<View>(null);
  const restoreDetailsTrigger = useChildRouteReturnFocus(detailsTrigger);
  const bindCreate = useCallback((node: View | null) => {
    creationTrigger.current = node;
  }, []);
  const create = () => {
    if (!isGuarded() && nativeAvailable && (!scoped || listId === null || !!currentList)) {
      Keyboard.dismiss();
      restoreCreateTrigger();
      router.push({ pathname: '/edit', params: originParams(destination) });
    }
  };
  useTabControls(
    scoped ? undefined : 'agenda',
    guarded,
    isGuarded,
    searchKeyboard,
    !scoped && !searchKeyboard && !emptyCreate && nativeAvailable
      ? { onPress: create, bindTrigger: bindCreate }
      : undefined,
  );
  const sections = useMemo(
    () => agendaSections(groups, totals?.groups, resultScope ? [] : collapsed),
    [groups, totals?.groups, collapsed, resultScope],
  );
  const titlePositions = useMemo(
    () => duplicateTitlePositions(sections.flatMap((section) => section.data)),
    [sections],
  );
  const schedule = useContainedSchedule(
    sections,
    observedAt ?? initialNow,
    regionWidth - containedLayout.gutter * 2,
  );
  const dateSegments = [
    { value: 'agenda', label: t('m_a52ace420f21') },
    { value: 'today', label: t('m_2b065c7c9ce4') },
    { value: 'upcoming', label: t('m_5f1a2542e4e4') },
  ] as const;
  const changeView = (tab: (typeof dateSegments)[number]['value']) => {
    if (tab === view || isGuarded()) return;
    prepareBrowseScope(tab, appliedFilters);
    setView(tab);
  };
  const openSearch = () => {
    if (isGuarded()) return;
    pendingAnchor.current = null;
    priorScroll.current = scrollY.current;
    searchFocusRequested.current = true;
    animate();
    restoreScroll.current = true;
    setSearching(true);
    if (!resultScope) scrollToOffset(0);
  };
  const changeSearch = (value: string) => {
    if (isGuarded()) return;
    if (value !== search) {
      pendingAnchor.current = null;
      const resultKey = browseScrollKey(key, view, appliedFilters) + ':results';
      writeRootSnapshot(resultKey + ':scroll', 0);
      writeRootSnapshot(resultKey + ':anchor', null);
      setSearch(value);
      if (searching || value.trim()) scrollToOffset(0);
    }
  };
  useEffect(() => {
    if (!focused || !restoreScroll.current || !pages) return;
    const frame = requestAnimationFrame(() => {
      restoreScroll.current = false;
      const anchor = readRootSnapshot<AgendaAnchor | null>(scrollKey + ':anchor', null);
      const sectionIndex = anchor
        ? sections.findIndex((section) => section.data.some((item) => item.id === anchor.id))
        : -1;
      if (!anchor || sectionIndex < 0) {
        scrollToOffset(priorScroll.current);
        return;
      }
      const measured = cellFrames.current.get(anchor.id);
      if (measured) {
        scrollToOffset(measured.y + Math.min(anchor.within, Math.max(0, measured.height - 1)));
      } else {
        pendingAnchor.current = anchor;
        const index = sections[sectionIndex].data.findIndex((item) => item.id === anchor.id);
        // SectionList's flattened index includes the section header at itemIndex 0.
        list.current?.scrollToLocation({ sectionIndex, itemIndex: index + 1, animated: false });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [focused, scrollKey, pages, scrollToOffset, searching, sections]);
  const toggleGroup = useCallback(
    (group: string) => {
      animate();
      setCollapsed((current) =>
        current.includes(group) ? current.filter((key) => key !== group) : [...current, group],
      );
    },
    [animate, setCollapsed],
  );
  const open = (item: Occurrence) => {
    Keyboard.dismiss();
    if (item.routine)
      router.push({
        pathname: '/routine-session',
        params: { id: item.routine.routineId, date: item.routine.date },
      });
    else
      router.push({
        pathname: '/reminder/[id]',
        params: { id: item.id, ...originParams(destination) },
      });
  };
  const complete = (item: Occurrence) => {
    if (isGuarded()) return;
    if (notice) dismissNotice(notice.id);
    setToast(null);
    animate();
    void action.execute({
      command: {
        kind: 'Done',
        occurrenceId: item.id,
        expectedRevision: item.revision,
        operationId: engine().createOperationId(),
      },
      item,
      success: t('m_1ecfa283c074'),
    });
  };
  const rowActions: AgendaRowActions = {
    open: (item, trigger) => {
      if (isGuarded()) return;
      detailsTrigger.current = trigger;
      restoreDetailsTrigger();
      open(item);
    },
    reviewCompletion: (item) => {
      if (isGuarded()) return;
      Keyboard.dismiss();
      rowFocus.capture(
        item.id,
        'done',
        sections.flatMap((section) => section.data),
      );
      setCompletionItem({ ...item });
    },
    more: (item, overflow) => {
      if (isGuarded()) return;
      rowFocus.capture(
        item.id,
        overflow ? 'more' : 'body',
        sections.flatMap((section) => section.data),
      );
      if (item.routine) setRoutineMenu({ id: item.routine.routineId, date: item.routine.date });
      else setSelected(item);
    },
    remember: (id, entry, node) => rowFocus.remember(id, entry, node),
  };
  // Additional renders of the screen shouldn't recreate a visible card's gesture or controls.
  const currentRowActions = useRef(rowActions);
  useLayoutEffect(() => {
    currentRowActions.current = rowActions;
  });
  const undo = async (captured: NonNullable<Toast['undo']>) => {
    if (isGuarded()) return;
    try {
      const item = await engine().getOccurrence(captured.id),
        reversal = reopenCompleted(item, captured.revision, captured.operationId);
      if (!reversal) {
        setToast({
          message: item && !item.completed ? t('m_d0a143683c18') : t('m_6d3dc336368d'),
          persistent: !!item?.completed,
        });
        return;
      }
      setToast(null);
      animate();
      await action.execute({ command: reversal, success: t('m_3202cb804f79') });
    } catch (error) {
      setToast({
        message: errorText(error, t('m_1573dcd227e5')),
        undo: captured,
        persistent: true,
      });
    }
  };
  const deleteItem = (item: Occurrence, scope: TrashScope = 'Delete') => {
    if (isGuarded()) return;
    if (notice) dismissNotice(notice.id);
    setToast(null);
    void action.execute({
      command: trashCommand(item, scope, engine().createOperationId()),
      item,
      success: t('m_2d65f262cc64'),
    });
  };
  const trash = (item: Occurrence) => {
    if (isGuarded()) return;
    if ((item.completed || item.skipped) && (!item.segmentId || item.routine)) {
      deleteItem(item);
      return;
    }
    setTrashItem({ ...item });
  };
  const removeList = () => {
    if (!currentList || isGuarded()) return;
    confirm(t('m_0c08198f562b'), t('remove_list_confirmation', { name: currentList.name }), [
      { text: t('m_19766ed6ccb2'), style: 'cancel' },
      {
        text: t('m_669f24b0f91d'),
        style: 'destructive',
        onPress: () =>
          void action.execute({
            command: {
              kind: 'RemoveList',
              listId: currentList.id,
              expectedRevision: currentList.revision,
              operationId: engine().createOperationId(),
            },
            success: t('m_3e8157774f26'),
          }),
      },
    ]);
  };
  const prepareBrowseScope = (nextView: typeof view, next: BrowseFilters) => {
    const nextKey = browseScrollKey(key, nextView, next) + (resultScope ? ':results' : '');
    const fallback = Math.min(
      Math.max(0, searching ? priorScroll.current : scrollY.current),
      chrome.decoration,
    );
    const offset = readRootSnapshot(nextKey + ':scroll', fallback);
    priorScroll.current = offset;
    restoreScroll.current = true;
    pendingAnchor.current = null;
    writeRootSnapshot(nextKey + ':scroll', offset);
    scrollToOffset(offset);
  };
  const commitFilters = (draft: BrowseFilters, nextView = view) => {
    const next = commitBrowseFilters('agenda', appliedFilters, draft, {
      fixedListId,
      guarded: isGuarded(),
    });
    if (!next) return false;
    if (next !== appliedFilters || nextView !== view) {
      prepareBrowseScope(nextView, next);
      setAppliedFilters(next);
      setView(nextView);
    }
    return true;
  };
  const removeFilter = (field: BrowseFilterField) =>
    commitFilters(removeBrowseFilter(appliedFilters, field));
  const resetFilters = () => commitFilters(resetBrowseFilters('agenda', fixedListId));
  const openFilters = () => {
    if (isGuarded()) return;
    searchFocusRequested.current = false;
    searchInput.current?.blur();
    Keyboard.dismiss();
    setRangeDraft(view);
    setFilterDraft({ ...appliedFilters });
  };
  const caps = capabilities.data,
    warning = caps
      ? !caps.exactAlarms
        ? t('m_7289470d5860')
        : !caps.notifications
          ? t('m_8276fc8f3d9a')
          : !caps.channelEnabled
            ? t('m_35a1741a1501')
            : !caps.fullScreen
              ? t('m_aaeb8e7dbd8f')
              : ''
      : '';
  useEffect(() => {
    if (scoped || !focused || params.postponeRequest === undefined) return;
    const token = JSON.stringify([params.postponeRequestKey, params.postponeRequest]);
    if (handledPostponeLink.current === token) return;
    let active = true;
    queueMicrotask(() => {
      if (!active || handledPostponeLink.current === token) return;
      handledPostponeLink.current = token;
      const parsed = parsePostponeRequest(params.postponeRequest);
      if (parsed.kind === 'valid') {
        Keyboard.dismiss();
        setSelected(null);
        setFilterDraft(null);
        setToast(null);
        postpone.controller.open(parsed.request);
      } else if (parsed.kind === 'invalid')
        setToast({ message: t('postpone_invalid_request'), persistent: true });
      // Consuming the presentation params prevents a render/focus refresh from reopening a closed draft.
      router.setParams({ postponeRequest: undefined, postponeRequestKey: undefined });
    });
    return () => {
      active = false;
    };
  }, [
    scoped,
    focused,
    params.postponeRequest,
    params.postponeRequestKey,
    postpone.controller,
    setToast,
    t,
  ]);
  const openPostpone = (request: PostponeRequest) => {
    if (isGuarded()) return;
    Keyboard.dismiss();
    setSelected(null);
    setToast(null);
    postpone.open(request, scoped ? 'details' : 'home');
  };
  // A retained Agenda can outlive a later Reopen in History. Keep the exact
  // Undo while refresh is pending, and retire it once that reversal is visible.
  const obsoleteOperation =
    localToast?.undo && !localToast.persistent && completionSuperseded(localToast.undo, pages)
      ? localToast.undo.operationId
      : undefined;
  const toast = obsoleteOperation ? null : localToast;
  useLayoutEffect(() => {
    if (obsoleteOperation)
      setToast((current) => (current?.undo?.operationId === obsoleteOperation ? null : current));
  }, [obsoleteOperation, setToast]);
  const activeToast = !focused
    ? null
    : (toast ?? (notice ? { message: notice.message, persistent: notice.persistent } : null));
  const rememberScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollY.current = event.nativeEvent.contentOffset.y;
      if (active.current && !restoreScroll.current && !pendingAnchor.current) {
        writeRootSnapshot(scrollKey + ':scroll', scrollY.current);
        writeRootSnapshot(
          scrollKey + ':anchor',
          scrollY.current > chrome.decoration
            ? agendaAnchor(scrollY.current, cellFrames.current)
            : null,
        );
      }
    },
    [chrome.decoration, scrollKey],
  );
  const onScroll = useChromeScroll(chrome, rememberScroll);
  const ringingScope = scoped ? null : caps?.activeSessionActions;
  const ringing = useQuery({
    queryKey: ['agenda-ringing-members', ringingScope?.sessionId, ringingScope?.members],
    enabled: nativeAvailable && focused && !!caps?.unlocked && !!ringingScope?.members.length,
    queryFn: async () => {
      const scope = ringingScope!;
      const rows = await Promise.all(
        scope.members.map((member) => engine().getOccurrence(member.occurrenceId)),
      );
      return resolveRingingMembers(scope, rows);
    },
  });
  const ringingItems = caps?.unlocked ? ringing.data : null;
  const ringingUnavailable =
    !caps?.unlocked ||
    capabilities.isError ||
    ringing.isError ||
    (!ringing.isFetching && !ringingItems);
  const ringingDisabled = guarded || ringingUnavailable || ringing.isFetching || !ringingItems;
  const captureRinging = () => {
    const current = client.getQueryData<Capabilities>(['capabilities']);
    if (
      isGuarded() ||
      ringingDisabled ||
      !ringingScope ||
      !current?.unlocked ||
      !sameRingingScope(ringingScope, current.activeSessionActions)
    )
      return null;
    return {
      expectedSessionId: ringingScope.sessionId,
      members: ringingScope.members.map((member) => ({ ...member })),
    };
  };
  const confirmedTotal =
    reminders.isSuccess && !reminders.isFetching && !reminders.error && !reminders.isPlaceholderData
      ? totals?.total
      : undefined;

  const filterButton = (
    <BrowseFilterButton
      buttonRef={filterTrigger}
      contained
      count={chips.length + (searching && view !== 'agenda' ? 1 : 0)}
      disabled={guarded}
      expanded={filterOpen}
      onPress={openFilters}
    />
  );
  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={{ flex: 1, backgroundColor: containedColors.background }}
    >
      <ScrollChromeProvider value={chrome}>
        <ContainedRegion onWidth={setRegionWidth}>
          {searching && (
            <BrowseSearchBar
              trailingAction={
                <IconButton
                  icon="settings"
                  label={t('m_74a883a037bc')}
                  disabled={guarded}
                  onPress={() => {
                    if (!isGuarded()) {
                      Keyboard.dismiss();
                      router.push({ pathname: '/settings', params: originParams(destination) });
                    }
                  }}
                />
              }
              query={search}
              inputRef={searchInput}
              onChangeQuery={changeSearch}
              onExitSearch={() => {
                if (!isGuarded()) closeSearch();
              }}
              disabled={guarded}
              filter={filterButton}
            />
          )}
          {!scoped && !searching && (
            <ContainedHeader
              title={t('m_0fdf485f5bfd')}
              date={new Date(caps?.observedAtMs ?? initialNow)}
              searching={searching}
              searchLabel={t('m_be16218d3058')}
              settingsLabel={t('m_74a883a037bc')}
              disabled={guarded}
              onSearch={openSearch}
              onSettings={() => {
                if (!isGuarded())
                  router.push({ pathname: '/settings', params: originParams(destination) });
              }}
            />
          )}
          {scoped && !searching && (
            <View
              pointerEvents="box-none"
              style={{ position: 'absolute', top: 0, left: 0, right: 0, height: chrome.opening }}
            >
              <ContainedBrowseHeader
                title={title}
                back={scoped}
                onBack={back}
                actions={
                  <>
                    {!searching && (
                      <IconButton
                        icon="search"
                        label={t('m_be16218d3058')}
                        disabled={guarded}
                        onPress={openSearch}
                      />
                    )}
                    <RootMore
                      origin={destination}
                      disabled={guarded}
                      listActions={
                        scoped && currentList
                          ? {
                              renaming: !!editingList,
                              rename: () => setEditingList(currentList),
                              remove: removeList,
                            }
                          : undefined
                      }
                    />
                  </>
                }
              />
            </View>
          )}
          <View
            pointerEvents="box-none"
            style={{ flex: 1, paddingTop: scoped && !searching ? chrome.toolbar : 0 }}
          >
            <WindowGeometryRegion
              docked={!scoped && !searchKeyboard}
              onGeometry={({ imeVisible: visible }) => {
                if (active.current) setImeVisible(visible);
              }}
            >
              <AgendaViewport record={recordCell}>
                <ScheduleProbe environment={schedule} />
                <Animated.SectionList<Occurrence, AgendaSection>
                  ref={list}
                  testID={scoped ? undefined : dockViewportId('agenda')}
                  removeClippedSubviews={scoped ? undefined : false}
                  sections={sections}
                  keyExtractor={agendaItemKey}
                  ItemSeparatorComponent={ContainedSeparator}
                  CellRendererComponent={AgendaCell}
                  initialNumToRender={8}
                  maxToRenderPerBatch={8}
                  windowSize={5}
                  stickySectionHeadersEnabled={false}
                  contentContainerStyle={{
                    paddingHorizontal: containedLayout.gutter,
                    paddingBottom: containedLayout.cardGap,
                    minHeight: listHeight + chrome.decoration,
                  }}
                  keyboardShouldPersistTaps="handled"
                  contentOffset={contentOffset}
                  onScroll={onScroll}
                  onScrollBeginDrag={() => {
                    pendingAnchor.current = null;
                  }}
                  onScrollToIndexFailed={({ averageItemLength, index }) => {
                    if (pendingAnchor.current)
                      scrollToOffset(Math.max(priorScroll.current, averageItemLength * index));
                  }}
                  scrollEventThrottle={16}
                  onLayout={(event) => setListHeight(event.nativeEvent.layout.height)}
                  ListHeaderComponent={
                    <>
                      <View style={{ height: chrome.decoration }} />
                      {searching ? (
                        <View
                          style={{
                            paddingVertical: 4,
                            columnGap: 12,
                            rowGap: 2,
                            flexDirection: 'row',
                            flexWrap: 'wrap',
                            alignItems: 'baseline',
                            justifyContent: 'space-between',
                          }}
                        >
                          <Copy muted size={14}>
                            {t('ui_search_scope', {
                              scope:
                                listId === undefined
                                  ? t('m_53eb3f7aeec6')
                                  : listName ||
                                    t(lists.isSuccess ? 'm_e7f6d340d947' : 'm_6f202f54a7b2'),
                              range: dateSegments.find((entry) => entry.value === view)!.label,
                            })}
                          </Copy>
                          {confirmedTotal !== undefined && (
                            <View accessibilityLiveRegion="polite">
                              <Copy muted size={14}>
                                {t('ui_search_count', { count: confirmedTotal })}
                              </Copy>
                            </View>
                          )}
                        </View>
                      ) : (
                        <View style={{ paddingVertical: space.sm }}>
                          <BrowseControls
                            searching={false}
                            query={search}
                            inputRef={searchInput}
                            disabled={guarded}
                            onChangeQuery={changeSearch}
                            onExitSearch={() => {
                              if (!isGuarded()) closeSearch();
                            }}
                            filter={filterButton}
                          >
                            <ContainedSegments
                              inline
                              entries={dateSegments}
                              value={view}
                              disabled={guarded}
                              onChange={changeView}
                            />
                          </BrowseControls>
                        </View>
                      )}
                      {!!chips.length && (
                        <View style={{ paddingBottom: space.sm }}>
                          <BrowseFilterChips
                            chips={chips}
                            disabled={guarded}
                            onRemove={removeFilter}
                            onReset={resetFilters}
                          />
                        </View>
                      )}
                      {missingList && (
                        <View style={{ padding: 16, gap: 8 }}>
                          <Copy>{t('m_1e930ff715ad')}</Copy>
                          <Button
                            label={t('m_8055353d4b41')}
                            disabled={guarded}
                            onPress={() =>
                              router.replace({
                                pathname: '/lists/[id]',
                                params: {
                                  id: 'none',
                                  noList: 'true',
                                  ...originParams(origin),
                                  ...retainedOriginParams(params),
                                },
                              })
                            }
                          />
                        </View>
                      )}
                      {!!warning && (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={warning + t('m_cd7dac8a7f6b')}
                          disabled={guarded}
                          onPress={() =>
                            router.push({
                              pathname: '/settings',
                              params: originParams(destination),
                            })
                          }
                          style={{ paddingHorizontal: 16, paddingVertical: 8, minHeight: 48 }}
                        >
                          <Status
                            label={warning}
                            tone={
                              !caps?.exactAlarms || !caps?.notifications || !caps?.channelEnabled
                                ? 'danger'
                                : 'warning'
                            }
                          />
                        </Pressable>
                      )}
                      {!!ringingScope?.members.length && (
                        <View style={{ marginTop: space.md, marginBottom: space.lg }}>
                          <ConnectedGroup title={t('ui_ringing_now')}>
                            {ringingItems?.map((item) => (
                              <SettingRow
                                key={item.id}
                                intent="navigation"
                                label={item.title}
                                description={item.listName || undefined}
                                icon="alarm"
                                disabled={guarded}
                                onPress={() => {
                                  if (!isGuarded()) open(item);
                                }}
                              />
                            ))}
                            {(ringingUnavailable || !ringingItems) && (
                              <View
                                key="ringing-feedback"
                                style={{ padding: space.gutter, gap: space.sm }}
                              >
                                <ActionFeedback
                                  message={t(
                                    ringingUnavailable
                                      ? 'ui_ringing_unavailable'
                                      : 'ui_ringing_loading',
                                  )}
                                  loading={!ringingUnavailable}
                                  tone={ringingUnavailable ? 'warning' : 'muted'}
                                />
                                {ringingUnavailable && (
                                  <Button
                                    label={t('m_942087cc2d41')}
                                    disabled={guarded || refreshing}
                                    variant="secondary"
                                    onPress={() => void refreshAgenda()}
                                  />
                                )}
                              </View>
                            )}
                            {!!ringingItems?.length && (
                              <View key="ringing-actions" style={{ padding: space.gutter }}>
                                <ActionPair>
                                  <Button
                                    pill
                                    icon="check"
                                    label={t('mark_all_done_count', {
                                      count: ringingItems.length,
                                    })}
                                    disabled={ringingDisabled}
                                    onPress={() => {
                                      const captured = captureRinging();
                                      if (!captured) return;
                                      void action.execute({
                                        command: {
                                          kind: 'DoneAll',
                                          ...captured,
                                          operationId: engine().createOperationId(),
                                        },
                                        success: t('ui_ringing_completed_count', {
                                          count: captured.members.length,
                                        }),
                                      });
                                    }}
                                  />
                                  <Button
                                    pill
                                    icon="schedule"
                                    label={t('postpone_all_action', {
                                      count: ringingItems.length,
                                    })}
                                    variant="secondary"
                                    disabled={ringingDisabled}
                                    buttonRef={ringingPostpone}
                                    onPress={() => {
                                      const captured = captureRinging();
                                      if (!captured) return;
                                      rowFocus.captureControl(ringingPostpone);
                                      openPostpone({
                                        kind: 'Group',
                                        ...captured,
                                      });
                                    }}
                                  />
                                </ActionPair>
                              </View>
                            )}
                          </ConnectedGroup>
                        </View>
                      )}
                      {!!reminders.error && !!loaded && (
                        <View>
                          <ActionFeedback message={t('m_3d982a3fc277')} tone="danger" />
                          <Button
                            label={t('m_942087cc2d41')}
                            variant="secondary"
                            onPress={() => void reminders.refetch()}
                          />
                        </View>
                      )}
                    </>
                  }
                  refreshing={refreshing}
                  onRefresh={() => void refreshAgenda()}
                  onEndReached={() => {
                    if (
                      active.current &&
                      reminders.hasNextPage &&
                      !reminders.isFetching &&
                      !reminders.isFetchNextPageError
                    )
                      void reminders.fetchNextPage({ cancelRefetch: false });
                  }}
                  renderSectionHeader={({ section }) => (
                    <AgendaHeading
                      section={section}
                      nowMs={observedAt ?? initialNow}
                      onToggle={toggleGroup}
                      contained
                      forcedOpen={resultScope}
                    />
                  )}
                  renderItem={({ item, section }) => (
                    <AgendaRow
                      spokenTitle={spokenReminderTitle(item, titlePositions, t)}
                      item={item}
                      groupKey={section.key}
                      nowMs={(item.overdue ? caps?.observedAtMs : observedAt) ?? initialNow}
                      next={!!item.isNext && activeNext != null && item.nextAlertMs === activeNext}
                      actions={currentRowActions}
                      busy={guarded}
                      fit={schedule.fit}
                    />
                  )}
                  ListEmptyComponent={
                    !missingList ? (
                      <View style={{ padding: 16, gap: 8 }}>
                        <QueryState
                          loading={reminders.isLoading && nativeAvailable}
                          error={reminders.error}
                          empty
                          emptyMessage={
                            !nativeAvailable
                              ? t('m_2ff2d9a672c5')
                              : search.trim()
                                ? t('ui_search_empty')
                                : chips.length
                                  ? t('m_75bf15d2c28d')
                                  : view === 'today'
                                    ? t('m_fc926e22caaa')
                                    : view === 'upcoming'
                                      ? t('m_e22b01420e5f')
                                      : scoped
                                        ? t('m_284f8a392982')
                                        : t('m_057d33f49512')
                          }
                          onRetry={() => void reminders.refetch()}
                        />
                        {emptyCreate && (
                          <Button
                            label={t('m_cd566803bf39')}
                            buttonRef={creationTrigger}
                            disabled={guarded}
                            onPress={create}
                          />
                        )}
                      </View>
                    ) : null
                  }
                  ListFooterComponent={
                    reminders.isFetchingNextPage ? (
                      <ActionFeedback loading message={t('m_964e5f88d036')} />
                    ) : reminders.isFetchNextPageError ? (
                      <Button
                        label={t('m_6c13d1198cd5')}
                        variant="secondary"
                        onPress={() => void reminders.fetchNextPage({ cancelRefetch: false })}
                      />
                    ) : null
                  }
                />
              </AgendaViewport>
              {scoped && !searchKeyboard && (listId === null || !!currentList) && !emptyCreate && (
                <View
                  style={{
                    paddingHorizontal: containedLayout.gutter,
                    paddingBottom: 8,
                    alignItems: 'flex-end',
                  }}
                >
                  <Button
                    label={t('m_cd566803bf39')}
                    icon="add"
                    buttonRef={creationTrigger}
                    disabled={!nativeAvailable || (listId !== null && !currentList) || guarded}
                    onPress={create}
                  />
                </View>
              )}
              {(action.guarded || action.feedback?.tone === 'danger') && (
                <CommandRecovery action={action} />
              )}
              {activeToast && !action.guarded && (
                <Snackbar
                  key={toast ? (toast.undo?.operationId ?? 'local') : notice?.id}
                  message={activeToast.message}
                  completion={
                    toast?.completedTitle != null
                      ? { title: toast.completedTitle, reducedMotion }
                      : undefined
                  }
                  persistent={activeToast.persistent}
                  action={
                    toast?.undo ? t('m_a8283ade3185') : !toast ? notice?.action?.label : undefined
                  }
                  onAction={() => {
                    if (toast?.undo) void undo(toast.undo);
                    else if (notice?.action)
                      void activateNotice(notice).finally(() => {
                        queryRefresh(client).request();
                      });
                  }}
                  onClose={() => {
                    if (toast) setToast(null);
                    else if (notice) dismissNotice(notice.id);
                  }}
                />
              )}
              <BrowseFilterSheet
                contained
                returnFocusRef={filterTrigger}
                title={t('m_76d11d556a30')}
                kind="agenda"
                draft={filterDraft}
                dateRange={
                  searching
                    ? {
                        entries: dateSegments,
                        value: rangeDraft,
                        onChange: (next) => {
                          if (!isGuarded()) setRangeDraft(next);
                        },
                      }
                    : undefined
                }
                disabled={guarded}
                lists={lists.data ?? []}
                listsLoading={lists.isLoading && nativeAvailable}
                listsError={lists.error}
                onRetryLists={() => void lists.refetch()}
                fixedListId={fixedListId}
                fixedListName={listName}
                onDraftChange={(next) => {
                  if (!isGuarded()) setFilterDraft(next);
                }}
                onCancel={() => setFilterDraft(null)}
                onApply={() => {
                  if (filterDraft && commitFilters(filterDraft, searching ? rangeDraft : view))
                    setFilterDraft(null);
                }}
              />
              <Sheet
                contained
                purpose="commands"
                title={selected?.title ?? t('m_3ddd2c824c07')}
                visible={!!selected}
                onClose={() => setSelected(null)}
              >
                <SettingRow
                  intent="action"
                  label={t('m_1f1353b055df')}
                  icon="edit"
                  onPress={() => {
                    if (isGuarded()) return;
                    if (selected)
                      router.push({
                        ...editDestination(selected),
                        params: {
                          ...editDestination(selected).params,
                          ...originParams(destination),
                        },
                      });
                    setSelected(null);
                  }}
                  disabled={guarded}
                />
                {!!selected && canPostponeReminder(selected) && (
                  <SettingRow
                    intent="action"
                    label={t('postpone_action')}
                    icon="schedule"
                    onPress={() => {
                      if (selected)
                        openPostpone({
                          kind: 'Single',
                          occurrenceId: selected.id,
                          expectedGeneration: selected.generation,
                        });
                    }}
                    disabled={guarded}
                  />
                )}
                <SettingRow
                  intent="action"
                  label={t('m_62aa4b87cc52')}
                  icon="check"
                  onPress={() => {
                    if (selected) complete(selected);
                    setSelected(null);
                  }}
                  disabled={guarded}
                />
                <SettingRow
                  intent="action"
                  label={t('m_9adcdf33dce1')}
                  icon="delete"
                  onPress={() => {
                    if (selected) trash(selected);
                    setSelected(null);
                  }}
                  disabled={guarded}
                />
              </Sheet>
              <PostponeHost
                action={postpone}
                destination={scoped ? 'details' : 'home'}
                returnFocusRef={rowFocus}
              />
              <RoutineActions
                returnFocusRef={rowFocus}
                target={routineMenu}
                onClose={() => setRoutineMenu(null)}
              />
              <TrashConfirmation
                item={trashItem}
                onCancel={() => setTrashItem(null)}
                onConfirm={(scope) => {
                  if (!trashItem || guarded) return;
                  const captured = trashItem;
                  setTrashItem(null);
                  deleteItem(captured, scope);
                }}
              />
              <Sheet
                purpose="form"
                contained
                title={t('agenda_confirm_done')}
                visible={!!completionItem}
                onClose={() => setCompletionItem(null)}
              >
                {completionItem && (
                  <>
                    <View style={{ gap: space.xs }}>
                      <Copy heading>{completionItem.title}</Copy>
                      <Copy muted>
                        {
                          reminderBrowsingPresentation(
                            completionItem,
                            observedAt ?? initialNow,
                            undefined,
                            timeDisplay,
                          ).timing
                        }
                      </Copy>
                      {!!completionItem.listName && <Copy muted>{completionItem.listName}</Copy>}
                    </View>
                    <Copy>{completionHint(completionItem)}</Copy>
                    <ActionPair primaryLast>
                      <Button
                        label={t('m_19766ed6ccb2')}
                        variant="outlined"
                        onPress={() => setCompletionItem(null)}
                      />
                      <Button
                        label={t('m_62aa4b87cc52')}
                        icon="check"
                        disabled={guarded}
                        onPress={() => {
                          if (isGuarded()) return;
                          setCompletionItem(null);
                          complete(completionItem);
                        }}
                      />
                    </ActionPair>
                  </>
                )}
              </Sheet>
              {editingList && (
                <ListNameSheet
                  key={editingList.id}
                  visible
                  list={editingList}
                  onGuardChange={setListGuarded}
                  onClose={() => setEditingList(null)}
                  onSaved={() => {
                    setEditingList(null);
                    setToast({ message: t('m_94586ca1f8c1') });
                  }}
                />
              )}
            </WindowGeometryRegion>
          </View>
        </ContainedRegion>
      </ScrollChromeProvider>
    </SafeAreaView>
  );
}
