// The rail of areas and the side panel can be put away together, to give the work the whole
// window (MVP 5). The choice is kept on this computer, with the page: it is about this screen,
// not study data, so it does not sync.
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';

const STORAGE_KEY = 'jade:side-bars-hidden';

/** The shortcut as this system writes it. */
export const SIDE_BARS_SHORTCUT = /mac/i.test(navigator.userAgent) ? '⌘B' : 'Ctrl+B';

function readHidden(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Whether the side bars are put away, and the switch. `enabled` false (an exam in progress,
 * which has no side bars at all) turns the shortcut off.
 */
export function useSideBars(enabled: boolean): { hidden: boolean; toggle: () => void } {
  const [hidden, setHidden] = useState(readHidden);

  const toggle = useCallback(() => {
    setHidden((was) => {
      const next = !was;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Not kept for the next run; the bars still switch now.
      }
      return next;
    });
  }, []);

  // Ctrl+B, or ⌘B on a Mac. Keys typed inside a web pane never get here: that page keeps its
  // own shortcuts, and the handle on the edge of the window is the way back from there.
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== 'b' || event.repeat) return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [enabled, toggle]);

  // The web panes are drawn by the main process over rectangles of this page: they are told
  // to measure again, also when a rectangle only moved.
  useLayoutEffect(() => {
    window.dispatchEvent(new Event('resize'));
  }, [hidden]);

  return { hidden, toggle };
}
