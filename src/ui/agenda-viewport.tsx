import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type PropsWithChildren,
} from 'react';
import {
  SectionList,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type LayoutChangeEvent,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import type { Occurrence } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { readRootSnapshot, writeRootSnapshot } from '../domain/navigation';
import {
  agendaAnchor,
  agendaPosition,
  type AgendaAnchor,
  type AgendaFrame,
} from './agenda-position';

export type AgendaSection = { key: string; count: number; expanded: boolean };
type AgendaCellProps = ComponentProps<
  NonNullable<ComponentProps<typeof SectionList<Occurrence>>['CellRendererComponent']>
>;

type RecordFrame = (id: string, frame: AgendaFrame | null) => void;
const AgendaCellLayout = createContext<RecordFrame>(() => {});

export function AgendaViewport({ record, children }: PropsWithChildren<{ record: RecordFrame }>) {
  return (
    <View style={{ flex: 1, overflow: 'hidden' }}>
      <AgendaCellLayout.Provider value={record}>{children}</AgendaCellLayout.Provider>
    </View>
  );
}

export function AgendaCell({ item, children, onLayout, onFocusCapture, style }: AgendaCellProps) {
  const record = useContext(AgendaCellLayout);
  // SectionList uses cells for both occurrence rows and synthetic section boundaries.
  const id = item?.id;
  useLayoutEffect(
    () => () => {
      if (id) record(id, null);
    },
    [id, record],
  );
  return (
    <View
      // Keep the whole occurrence as the native focus-reveal boundary.
      collapsable={!id}
      style={style}
      {...{ onFocusCapture }}
      onLayout={(event) => {
        onLayout?.(event);
        if (id) {
          const { y, height } = event.nativeEvent.layout;
          record(id, { y, height });
        }
      }}
    >
      {children}
    </View>
  );
}

type AgendaGroup = AgendaSection & { data: readonly Occurrence[] };

/** Restore only in the active scope. A short first batch and a hidden page are transient. */
export function useAgendaViewport(
  key: string,
  sections: readonly AgendaGroup[],
  ready: boolean,
  focused: boolean,
) {
  const list = useRef<SectionList<Occurrence, AgendaSection>>(null);
  const frames = useRef(new Map<string, AgendaFrame>());
  const [viewport, setViewport] = useState<{ key: string; height: number }>();
  const content = useRef({ key: '', height: 0 });
  const pending = useRef<{
    offset: number;
    anchor: AgendaAnchor | null;
    locating?: boolean;
  } | null>(null);
  const resume = useRef<(() => void) | null>(null);
  const contentOffset = useMemo(() => ({ x: 0, y: readRootSnapshot(key + ':scroll', 0) }), [key]);
  const scroll = useCallback((y: number) => {
    list.current?.getScrollResponder()?.scrollTo({ y, animated: false });
  }, []);

  useFocusEffect(
    useCallback(() => {
      pending.current = {
        offset: readRootSnapshot(key + ':scroll', 0),
        anchor: readRootSnapshot<AgendaAnchor | null>(key + ':anchor', null),
      };
      return () => {
        pending.current = null;
      };
    }, [key]),
  );

  useEffect(() => {
    if (!focused || !ready || !pending.current || viewport?.key !== key || !viewport.height) return;
    const { anchor } = pending.current;
    const section = anchor
      ? sections.findIndex((group) => group.data.some((item) => item.id === anchor.id))
      : -1;
    const lastRow = sections.findLast((group) => group.data.length)?.data.at(-1)?.id;
    let frame: number | undefined;
    const restore = () => {
      frame = undefined;
      const saved = pending.current;
      if (!saved || content.current.key !== key || !content.current.height) return;
      const target = agendaPosition(
        saved.offset,
        section < 0 ? null : anchor,
        frames.current,
        lastRow,
        viewport.height,
        content.current.height,
      );
      if (target.settled) pending.current = null;
      if (section >= 0 && anchor && !frames.current.has(anchor.id) && !saved.locating) {
        saved.locating = true;
        const index = sections[section].data.findIndex((item) => item.id === anchor.id);
        // SectionList counts the section header as the first item.
        list.current?.scrollToLocation({
          sectionIndex: section,
          itemIndex: index + 1,
          animated: false,
        });
      } else scroll(target.y);
    };
    const schedule = () => {
      if (frame === undefined && pending.current) frame = requestAnimationFrame(restore);
    };
    resume.current = schedule;
    schedule();
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      resume.current = null;
    };
  }, [focused, key, ready, sections, scroll, viewport]);

  const record = useCallback((id: string, frame: AgendaFrame | null) => {
    if (!frame || frame.height <= 0) frames.current.delete(id);
    else {
      frames.current.set(id, frame);
      if (pending.current?.anchor?.id === id) resume.current?.();
    }
  }, []);
  const resetSearch = () => {
    pending.current = null;
    writeRootSnapshot(key + ':scroll', 0);
    writeRootSnapshot(key + ':anchor', null);
    scroll(0);
  };
  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!focused || pending.current || !event.nativeEvent.layoutMeasurement.height) return;
      const y = event.nativeEvent.contentOffset.y;
      writeRootSnapshot(key + ':scroll', y);
      writeRootSnapshot(key + ':anchor', y > 0 ? agendaAnchor(y, frames.current) : null);
    },
    [focused, key],
  );

  return {
    record,
    resetSearch,
    height: viewport?.height ?? 0,
    listProps: {
      ref: list,
      contentOffset,
      onScroll,
      scrollEventThrottle: 16,
      onScrollBeginDrag: () => {
        pending.current = null;
      },
      onScrollToIndexFailed: ({
        averageItemLength,
        index,
      }: {
        averageItemLength: number;
        index: number;
      }) => {
        if (pending.current) scroll(Math.max(pending.current.offset, averageItemLength * index));
      },
      onLayout: (event: LayoutChangeEvent) => {
        setViewport({ key, height: event.nativeEvent.layout.height });
      },
      onContentSizeChange: (_: number, height: number) => {
        content.current = { key, height };
        resume.current?.();
      },
    },
  };
}
