import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';

type TabChromeContextValue = {
  registerGuard: (id: string, check: () => boolean) => () => void;
  setHidden: (id: string, hidden: boolean) => void;
  isAnyGuarded: () => boolean;
  hidden: boolean;
};

const TabChromeContext = createContext<TabChromeContextValue | null>(null);

export function TabChromeProvider({ children }: PropsWithChildren) {
  const guards = useRef(new Map<string, () => boolean>());
  const [hiddenOwners, setHiddenOwners] = useState<Record<string, true>>({});
  const registerGuard = useCallback((id: string, check: () => boolean) => {
    guards.current.set(id, check);
    return () => {
      guards.current.delete(id);
    };
  }, []);
  const setHidden = useCallback((id: string, hidden: boolean) => {
    setHiddenOwners((previous) => {
      if (hidden && previous[id]) return previous;
      if (!hidden && !previous[id]) return previous;
      const next = { ...previous };
      if (hidden) next[id] = true;
      else delete next[id];
      return next;
    });
  }, []);
  const isAnyGuarded = useCallback(() => {
    for (const check of guards.current.values()) {
      if (check()) return true;
    }
    return false;
  }, []);
  const hidden = Object.keys(hiddenOwners).length > 0;
  const value = useMemo<TabChromeContextValue>(
    () => ({ registerGuard, setHidden, isAnyGuarded, hidden }),
    [registerGuard, setHidden, isAnyGuarded, hidden],
  );
  return <TabChromeContext.Provider value={value}>{children}</TabChromeContext.Provider>;
}

export function useTabChrome() {
  return useContext(TabChromeContext);
}

export function useTabGuard(id: string, active: boolean, check: () => boolean) {
  const chrome = useContext(TabChromeContext);
  const checkRef = useRef(check);
  useEffect(() => {
    checkRef.current = check;
  });
  useEffect(() => {
    if (!chrome || !active) return;
    return chrome.registerGuard(id, () => checkRef.current());
  }, [chrome, id, active]);
}

export function useTabBarHidden(id: string, hidden: boolean) {
  const chrome = useContext(TabChromeContext);
  useEffect(() => {
    if (!chrome) return;
    chrome.setHidden(id, hidden);
    return () => chrome.setHidden(id, false);
  }, [chrome, id, hidden]);
}
