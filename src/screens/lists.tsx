import {
  BrowseActions,
  BrowseSearchBar,
  SearchSummary,
  useBrowseSearch,
} from '../ui/browse-search';
import { useLocale, useTranslation } from '../localization/react';

import { useQuery } from '@tanstack/react-query';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import type { ListRecord } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import {
  creationOrigin,
  dockViewportId,
  originParams,
  type OriginParams,
} from '../domain/navigation';
import {
  ActionFeedback,
  Button,
  ConnectedGroup,
  Copy,
  Page,
  QueryState,
  SectionStack,
  SettingRow,
  Icon,
  Sheet,
  SplitDestinationRow,
  Status,
} from '../ui/components';
import {
  CommandRecovery,
  ListNameSheet,
  RootNotice,
  useCapturedCommand,
  useDestinationNavigation,
} from '../ui/navigation';
import { rememberConfirmationFocus } from '../ui/confirmation-state';
import { useReducedMotion } from '../ui/motion';
import { SheetPresence } from '../ui/sheet-presence';
import {
  restoreControlFocus,
  useChildRouteReturnFocus,
  useModalReturnFocus,
} from '../ui/route-focus';
import { engine, nativeAvailable } from '../ui/native';
import { useAppearanceConfirmation } from '../ui/confirmation';
import { RowFocus } from '../ui/row-focus';
import { useTabControls } from '../ui/tab-chrome';
import { space, typography } from '../ui/tokens';

export default function Lists() {
  'use no memo';
  useLocale();
  return <ListLibrary />;
}
export function ManageLists() {
  'use no memo';
  useLocale();
  return <ListLibrary management />;
}
function ListLibrary({ management = false }: { management?: boolean }) {
  'use no memo';
  const focused = useIsFocused();
  const key = management ? 'manage-lists' : 'lists';
  const {
    search,
    searching,
    showSearch,
    closeSearch,
    blurSearch,
    scrollKey,
    searchKeyboard,
    searchInput,
    searchTrigger,
    setSearch,
  } = useBrowseSearch(key);
  const [scrollResetToken, setScrollResetToken] = useState(0);
  const t = useTranslation();
  const confirm = useAppearanceConfirmation();
  const params = useLocalSearchParams<OriginParams>(),
    origin = creationOrigin(params);
  const query = useQuery({
    queryKey: ['lists'],
    queryFn: () => engine().queryLists(),
    enabled: nativeAvailable && focused,
  });
  const noList = useQuery({
    queryKey: ['no-list-overdue'],
    queryFn: () => engine().queryReminders({ view: 'overdue', listId: null }, null),
    enabled: nativeAvailable && focused && !management,
  });
  const [editing, setEditing] = useState<ListRecord | 'create' | null>(null),
    [selected, setSelected] = useState<ListRecord | null>(null),
    [formGuarded, setFormGuarded] = useState(false);
  const filter = search.trim().toLowerCase();
  const matches = (name: string) => name.toLowerCase().includes(filter);
  const visibleLists = query.data?.filter((list) => matches(list.name)) ?? [];
  const noListName = t('m_eacd31d849f9');
  const showNoList = !management && matches(noListName);
  const emptySearch = searching && !visibleLists.length && !showNoList && query.isSuccess;
  // Create and Exit search are mutually exclusive and stay mounted even with zero results.
  const fallback = useRef<View>(null);
  const [rowFocus] = useState(() => new RowFocus(fallback));
  const manageTrigger = useRef<View>(null);
  const restoreManage = useChildRouteReturnFocus(manageTrigger);
  const newRoutineTrigger = useRef<View>(null);
  const listTrigger = useRef<View>(null);
  const listButtons = useRef(new Map<string | null, View>());
  const restoreNewRoutine = useChildRouteReturnFocus(newRoutineTrigger);
  const restoreList = useChildRouteReturnFocus(listTrigger);
  const action = useCapturedCommand((job) => {
    if (job.command.kind !== 'RemoveList') return;
    const removedId = job.command.listId;
    rowFocus.removed(removedId);
    requestAnimationFrame(() => {
      const target = rowFocus.current;
      if (target) restoreControlFocus(target);
    });
  });
  const guarded = action.guarded || formGuarded;
  const isGuarded = () => action.isGuarded() || formGuarded;
  const reduced = useReducedMotion();
  // The keyed editor unmounts on dismissal. Keep the return target with
  // the library across More → Rename, including cancellation via Back.
  useModalReturnFocus(
    !!selected || (!!editing && editing !== 'create'),
    rowFocus,
    () => !action.isGuarded(),
    reduced,
  );
  useModalReturnFocus(editing === 'create', fallback, () => !action.isGuarded(), reduced);
  useTabControls(management ? undefined : 'lists', guarded, isGuarded, searchKeyboard);
  const groupFeedback =
    (!!query.error && !!query.data) || (!management && !!noList.error) ? (
      <>
        {!!query.error && !!query.data && <Copy muted>{t('m_681249f877d8')}</Copy>}
        {!management && !!noList.error && (
          <>
            <ActionFeedback
              message={noList.data ? t('m_fbdcfe720b26') : t('m_958b2d3a27c2')}
              tone="danger"
            />
            <Button
              label={t('m_95f979075b92')}
              variant="secondary"
              onPress={() => void noList.refetch()}
            />
          </>
        )}
      </>
    ) : undefined;
  const back = useDestinationNavigation(
    { kind: 'lists' },
    () => {
      if (selected) {
        setSelected(null);
        return true;
      }
      if (editing) {
        setEditing(null);
        return true;
      }
      if (searching) {
        closeSearch();
        return true;
      }
      return false;
    },
    guarded,
    management ? origin : undefined,
  );
  const open = (id: string | null) =>
    router.push({
      pathname: '/lists/[id]',
      params: {
        id: id ?? 'none',
        ...(id === null ? { noList: 'true' } : {}),
        ...originParams({ kind: 'lists' }),
      },
    });
  const remove = (list: ListRecord) => {
    setSelected(null);
    rememberConfirmationFocus(rowFocus.current);
    confirm(t('m_0c08198f562b'), t('remove_list_confirmation', { name: list.name }), [
      { text: t('m_19766ed6ccb2'), style: 'cancel' },
      {
        text: t('m_669f24b0f91d'),
        style: 'destructive',
        onPress: () =>
          void action.execute({
            command: {
              kind: 'RemoveList',
              listId: list.id,
              expectedRevision: list.revision,
              operationId: engine().createOperationId(),
            },
            success: t('m_3e8157774f26'),
          }),
      },
    ]);
  };
  const rememberMenuButton = (id: string, node: View | null) => {
    rowFocus.remember(id, 'body', node);
  };
  const showMenu = (record: ListRecord) => {
    if (isGuarded()) return;
    if (searching) blurSearch();
    rowFocus.capture(record.id, 'body', visibleLists);
    setSelected(record);
  };
  const row = (name: string, id: string | null, count: number | undefined, record?: ListRecord) => {
    const props = {
      label: name,
      icon: 'checklist' as const,
      hideIconWhenNarrow: true,
      disabled: guarded || !nativeAvailable,
      buttonRef: (node: View | null) => {
        if (node) listButtons.current.set(id, node);
        else listButtons.current.delete(id);
      },
      statusLabel: count === undefined ? undefined : t('ui_list_overdue_spoken_count', { count }),
      // Reserve the actual text line while the separate No list count resolves.
      supporting:
        count === 0 || (id === null && noList.isLoading) ? (
          <Copy muted size={typography.supporting}>
            {count === undefined ? '\u00a0' : t('ui_list_overdue_count', { count })}
          </Copy>
        ) : count ? (
          <Status label={t('ui_list_overdue_count', { count })} tone="warning" />
        ) : undefined,
      onPress: () => {
        if (action.isGuarded() || formGuarded) return;
        listTrigger.current = listButtons.current.get(id) ?? null;
        restoreList();
        open(id);
      },
    };
    return record ? (
      <SplitDestinationRow
        key={record.id}
        {...props}
        overflowLabel={t('ui_more_actions', { name })}
        overflowButtonRef={(node) => rememberMenuButton(record.id, node)}
        onOverflowPress={() => showMenu(record)}
      />
    ) : (
      <SettingRow key="no-list" intent="navigation" {...props} />
    );
  };
  const createButton = (
    <Button
      label={t('m_3fb9aa9bdbb5')}
      icon="add"
      variant={management ? 'primary' : 'inline'}
      buttonRef={fallback}
      disabled={!nativeAvailable || guarded}
      onPress={() => {
        if (!action.isGuarded()) setEditing('create');
      }}
    />
  );
  const originLists = { kind: 'lists' } as const;
  const browseTools = { origin: originLists, disabled: guarded, isGuarded };
  return (
    <View style={{ flex: 1 }}>
      <Page
        title={management ? t('m_ab81e9366bfe') : t('m_308d5a0903f2')}
        onBack={management ? back : undefined}
        scrollKey={scrollKey}
        scrollResetToken={scrollResetToken}
        scrollReady={!query.isLoading}
        docked={!management && !searchKeyboard}
        viewportTestID={management ? undefined : dockViewportId('lists')}
        actions={
          !management && (
            <BrowseActions {...browseTools} searchTrigger={searchTrigger} onSearch={showSearch} />
          )
        }
        searchBar={
          searching ? (
            <BrowseSearchBar
              {...browseTools}
              exitRef={fallback}
              inputRef={searchInput}
              query={search}
              onChangeQuery={(next) => {
                setSearch(next);
                setScrollResetToken((current) => current + 1);
              }}
              onExitSearch={closeSearch}
            />
          ) : undefined
        }
        footer={
          <View>
            <CommandRecovery action={action} />
            <RootNotice />
          </View>
        }
      >
        <SectionStack>
          {management && (
            <View style={{ gap: space.sm }}>
              <Copy muted>{t('m_6395ef0c2432')}</Copy>
              {createButton}
            </View>
          )}
          {searching && (
            <SearchSummary
              scope={t('ui_search_results')}
              count={
                query.isSuccess && !query.isFetching
                  ? visibleLists.length + Number(showNoList)
                  : undefined
              }
            />
          )}
          <QueryState
            emptyIcon={searching ? 'search' : 'folder'}
            loading={query.isLoading && nativeAvailable}
            error={query.data ? undefined : query.error}
            empty={!nativeAvailable || emptySearch || (management && !query.data?.length)}
            emptyMessage={
              !nativeAvailable
                ? t('m_76edd8d2cf44')
                : emptySearch
                  ? t('lists_search_empty')
                  : t('m_230fe389ffc2')
            }
            onRetry={() => void query.refetch()}
          />
          {management ? (
            <ConnectedGroup footer={groupFeedback}>
              {query.data?.map((list) => (
                <SettingRow
                  intent="action"
                  key={list.id}
                  label={list.name}
                  icon="checklist"
                  disabled={guarded}
                  buttonRef={(node) => rememberMenuButton(list.id, node)}
                  onPress={() => showMenu(list)}
                >
                  <Icon name="more_vert" />
                </SettingRow>
              ))}
            </ConnectedGroup>
          ) : emptySearch ? (
            groupFeedback
          ) : (
            <ConnectedGroup
              title={searching ? undefined : t('p8_my_lists')}
              headingAction={!searching && createButton}
              footer={groupFeedback}
            >
              {visibleLists.map((list) => row(list.name, list.id, list.overdueCount, list))}
              {showNoList && row(noListName, null, noList.data?.total)}
            </ConnectedGroup>
          )}
          {!management && !searching && (
            <ConnectedGroup title={t('p8_manage')}>
              <SettingRow
                intent="navigation"
                label={t('m_ab81e9366bfe')}
                icon="edit"
                disabled={guarded || !nativeAvailable}
                buttonRef={manageTrigger}
                onPress={() => {
                  if (isGuarded()) return;
                  restoreManage();
                  router.push({ pathname: '/lists/manage', params: originParams(originLists) });
                }}
              />
              <SettingRow
                intent="navigation"
                key="repeats"
                label={t('m_92ee0233f013')}
                icon="repeat"
                disabled={guarded || !nativeAvailable}
                onPress={() =>
                  router.push({ pathname: '/series', params: originParams({ kind: 'repeats' }) })
                }
              />
              <SettingRow
                intent="navigation"
                key="routines"
                label={t('routine_library')}
                icon="format_list_numbered"
                disabled={guarded || !nativeAvailable}
                onPress={() => router.push('/routines')}
              />
              <SettingRow
                intent="navigation"
                key="new-routine"
                label={t('routine_new')}
                icon="add"
                buttonRef={newRoutineTrigger}
                disabled={guarded || !nativeAvailable}
                onPress={() => {
                  if (action.isGuarded() || formGuarded) return;
                  restoreNewRoutine();
                  router.push({
                    pathname: '/routine-edit',
                    params: originParams({ kind: 'lists' }),
                  });
                }}
              />
            </ConnectedGroup>
          )}
        </SectionStack>
      </Page>
      <Sheet
        purpose="commands"
        title={selected?.name ?? t('m_abc46aaef9ad')}
        visible={!!selected}
        onClose={() => setSelected(null)}
      >
        <ConnectedGroup>
          <SettingRow
            intent="navigation"
            label={t('m_e01205cfdbd9')}
            icon="edit"
            disabled={guarded}
            onPress={() => {
              setEditing(selected);
              setSelected(null);
            }}
          />
          <SettingRow
            intent="action"
            label={t('m_669f24b0f91d')}
            icon="delete"
            disabled={guarded}
            onPress={() => {
              if (selected) remove(selected);
            }}
          />
        </ConnectedGroup>
      </Sheet>
      <SheetPresence>
        {!!editing && (
          <ListNameSheet
            key={editing === 'create' ? 'create' : editing.id}
            visible
            list={editing === 'create' ? undefined : editing}
            onGuardChange={setFormGuarded}
            onClose={() => setEditing(null)}
            onSaved={(id, name) => {
              if (!matches(name)) rowFocus.removed(id);
              const created = editing === 'create';
              setEditing(null);
              if (created && !management) {
                listTrigger.current = fallback.current;
                restoreList();
                open(id);
              }
            }}
          />
        )}
      </SheetPresence>
    </View>
  );
}
