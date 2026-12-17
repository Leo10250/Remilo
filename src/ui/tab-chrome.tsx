import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type PropsWithChildren,
  type SetStateAction,
} from 'react';
import type { RootDestination } from '../domain/navigation';

type Kind = RootDestination['kind'];
type Chrome = {
  hidden: boolean;
  disabled: boolean;
  isGuarded: () => boolean;
};
type DestinationChrome = Partial<Record<Kind, Chrome>>;

const ChromeState = createContext<DestinationChrome>({});
const SetChrome = createContext<Dispatch<SetStateAction<DestinationChrome>> | null>(null);

export function TabChromeProvider({ children }: PropsWithChildren) {
  const [chrome, setChrome] = useState<DestinationChrome>({});
  return (
    <SetChrome.Provider value={setChrome}>
      <ChromeState.Provider value={chrome}>{children}</ChromeState.Provider>
    </SetChrome.Provider>
  );
}

export function useTabChrome(kind: Kind) {
  return useContext(ChromeState)[kind];
}

/** The dock only reads controls registered by its selected destination. */
export function useTabControls(
  kind: Kind | undefined,
  disabled: boolean,
  isGuarded: () => boolean,
  hidden = false,
) {
  const setChrome = useContext(SetChrome);
  const guard = useRef(isGuarded);
  useLayoutEffect(() => {
    guard.current = isGuarded;
  });
  useLayoutEffect(() => {
    if (!setChrome || !kind) return;
    const controls = { hidden, disabled, isGuarded: () => guard.current() };
    setChrome((current) => ({ ...current, [kind]: controls }));
    return () =>
      setChrome((current) =>
        current[kind] === controls ? { ...current, [kind]: undefined } : current,
      );
  }, [setChrome, kind, hidden, disabled]);
}
