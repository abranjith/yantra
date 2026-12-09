/**
 * Back, Forward and Reload at the start of the top bar (FEAT-074, Interface
 * Study 02, every artboard).
 *
 * The `yantra ui` window is a Chrome/Edge `--app` window with no browser
 * chrome (plan D10), so the app draws its own history controls.
 *
 * - Back follows the router's history and is off at the first entry.
 * - Forward is off when the Navigation API (Chrome, Edge) says there is
 *   nothing ahead; where that API is absent it stays on, since nothing can
 *   say otherwise.
 * - Reload reloads the window; the session resumes through its short-lived
 *   resume code (FEAT-065), or lands on Session ended once that has expired.
 * - Both states are read again after every resolved navigation and every
 *   history entry change.
 * - No key handlers: Alt+←, Alt+→ and F5 already work in the window, and a
 *   second handler would navigate twice. The tooltips only name the keys.
 */

import { useRouter, type RouterHistory } from '@tanstack/react-router';
import { Button, Tooltip, TooltipTrigger } from '@yantra/ui';
import { useEffect, useState, type ReactNode } from 'react';

import { browserNav } from '../../host/browser-nav.js';

/** The slice of the Navigation API the controls read. */
interface NavigationLike {
  readonly canGoForward?: boolean;
  addEventListener?: (type: 'currententrychange', listener: () => void) => void;
  removeEventListener?: (type: 'currententrychange', listener: () => void) => void;
}

/** The window's Navigation API, where the browser has one. */
export function currentNavigation(): NavigationLike | undefined {
  return (globalThis as { readonly navigation?: NavigationLike }).navigation;
}

/** Whether Forward can go anywhere: false only when the Navigation API says so. */
export function canGoForward(
  navigation: NavigationLike | undefined = currentNavigation(),
): boolean {
  return navigation?.canGoForward !== false;
}

/** The tooltip words of each control. */
export const HISTORY_TOOLTIPS = {
  back: 'Back (Alt+←)',
  forward: 'Forward (Alt+→)',
  reload: 'Reload (F5)',
} as const;

function Control({
  label,
  tooltip,
  icon,
  isDisabled = false,
  onPress,
}: {
  readonly label: string;
  readonly tooltip: string;
  readonly icon: 'nav.back' | 'nav.forward' | 'action.reload';
  readonly isDisabled?: boolean;
  readonly onPress: () => void;
}): ReactNode {
  return (
    <TooltipTrigger>
      <Button
        variant="quiet"
        size="sm"
        icon={icon}
        aria-label={label}
        isDisabled={isDisabled}
        onPress={onPress}
        className={UNAVAILABLE_CLASSES}
      />
      <Tooltip>{tooltip}</Tooltip>
    </TooltipTrigger>
  );
}

/**
 * Study 02 draws a direction with nowhere to go as a faded bare glyph, not the
 * sunken box a disabled form button gets. Important, because the primitive's
 * own disabled classes are not merged away.
 */
export const UNAVAILABLE_CLASSES =
  'disabled:border-transparent! disabled:bg-transparent! disabled:opacity-45';

/** Whether Back and Forward can go anywhere now. */
function historyState(history: RouterHistory): {
  readonly back: boolean;
  readonly forward: boolean;
} {
  return { back: history.canGoBack(), forward: canGoForward() };
}

/** See the module comment. */
export function HistoryControls(): ReactNode {
  const router = useRouter();
  const [state, setState] = useState(() => historyState(router.history));

  useEffect(() => {
    const update = (): void => {
      setState(historyState(router.history));
    };
    update();
    const unsubscribe = router.subscribe('onResolved', update);
    const navigation = currentNavigation();
    navigation?.addEventListener?.('currententrychange', update);
    return () => {
      unsubscribe();
      navigation?.removeEventListener?.('currententrychange', update);
    };
  }, [router]);

  return (
    <div role="group" aria-label="History" className="-me-3.5 flex items-center gap-0.5">
      <Control
        label="Back"
        tooltip={HISTORY_TOOLTIPS.back}
        icon="nav.back"
        isDisabled={!state.back}
        onPress={() => {
          router.history.back();
        }}
      />
      <Control
        label="Forward"
        tooltip={HISTORY_TOOLTIPS.forward}
        icon="nav.forward"
        isDisabled={!state.forward}
        onPress={() => {
          router.history.forward();
        }}
      />
      <Control
        label="Reload"
        tooltip={HISTORY_TOOLTIPS.reload}
        icon="action.reload"
        onPress={() => {
          browserNav.reload();
        }}
      />
    </div>
  );
}
