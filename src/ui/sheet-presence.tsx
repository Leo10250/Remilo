import { createContext, useContext, useState, type ReactElement } from 'react';
import { useRouteFocus } from './route-focus';

export const SheetExit = createContext<(() => void) | undefined>(undefined);

/** Keep the last populated view until its surface clears the screen. Some
 * pickers unmount their entire owner (including its draft) when dismissed. */
export function SheetPresence({ children }: { children: ReactElement | false | null }) {
  const outerExit = useContext(SheetExit);
  const { focused } = useRouteFocus();
  const [last, setLast] = useState(children || null);
  if (!focused && !children && last) {
    setLast(null);
    return null;
  }
  if (children && children !== last) setLast(children);
  if (!children && !last) return null;
  return (
    <SheetExit.Provider value={outerExit ?? (children ? undefined : () => setLast(null))}>
      {children || last}
    </SheetExit.Provider>
  );
}
