import {
  createContext,
  useContext,
  useLayoutEffect,
  type ComponentProps,
  type PropsWithChildren,
} from 'react';
import { SectionList, View } from 'react-native';
import type { Occurrence } from '../../modules/remilo-alarm/src/RemiloAlarm.types';

export type AgendaAnchor = { id: string; within: number };
export type AgendaFrame = { y: number; height: number };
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

export function agendaAnchor(offset: number, frames: ReadonlyMap<string, AgendaFrame>) {
  for (const [id, { y, height }] of frames) {
    if (y <= offset && offset < y + height) return { id, within: offset - y };
  }
  return null;
}
