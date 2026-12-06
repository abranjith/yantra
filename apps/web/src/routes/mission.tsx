/**
 * Mission (`/mission`, FEAT-067): the app's start page and the one place to
 * start work. Its ready state follows Interface Study 02 `Main` (FEAT-073):
 * the question heading, the goal bar, then "Pick up where you left off". The composer submits once (TASK-011) and lands in the cockpit:
 * `/mission/invocations/<id>` follows the invocation until its run exists.
 */

import { useQuery } from '@tanstack/react-query';
import { createRoute, redirect, useNavigate } from '@tanstack/react-router';
import type { OnboardingStatus } from '@yantra/protocol';
import { useEffect, useState, type ReactNode } from 'react';

import { rootRoute } from '../app/root-route.js';
import {
  valuesFromArgv,
  type ComposerPath,
  type ComposerValues,
} from '../features/composer/composer-model.js';
import {
  Composer,
  useMissionContext,
  type ComposerSubmission,
} from '../features/composer/Composer.js';
import { SubmitRefusedError, submitInvocation } from '../features/composer/submit.js';
import { RecentRuns } from '../features/mission/RecentRuns.js';
import { useRunRecovery } from '../features/recovery/RecoveryActions.js';
import { useRpc } from '../host/app-rpc.js';
import { isOnboardingDismissed } from '../surfaces/onboarding/session-dismissal.js';
import { SetupBanner } from '../surfaces/onboarding/setup-banner.js';

/**
 * `?from=<run-id>&settings=current|prior`: prefill from a finished run (Run
 * again → Edit). `?mode=ask|research|do|run&goal=<text>`: open in that mode
 * with the goal filled in (the command palette's "Ask “…”").
 * `?template=<name>`: open with that report template set in the Options
 * drawer (Library › Templates "Use in a run"); Ask unless `mode` says
 * Research or Do.
 */
export interface MissionSearch {
  readonly from?: string;
  readonly settings?: 'current' | 'prior';
  readonly mode?: StartMode;
  readonly goal?: string;
  readonly template?: string;
}

/** A saved template name a link may carry. */
const TEMPLATE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u;

/** The modes a link can open the composer in. */
export type StartMode = 'ask' | 'research' | 'do' | 'run';

const START_MODES: ReadonlySet<string> = new Set(['ask', 'research', 'do', 'run']);

/** The longest goal a link may carry. */
const MAX_GOAL = 2_000;

const PATHS: ReadonlySet<string> = new Set(['ask', 'research', 'do', 'run', 'resume']);

/** The composer's starting mode and values for `?mode=&goal=`. */
function startPrefill(search: MissionSearch, home: string | undefined) {
  // Checked here too: the router keeps search keys a parent route passes through.
  const template =
    search.mode === 'run' || search.template === undefined || !TEMPLATE_NAME.test(search.template)
      ? undefined
      : search.template;
  const mode = search.mode ?? (template === undefined ? undefined : 'ask');
  if (mode === undefined) return { ready: true, path: undefined, values: undefined } as const;
  const withTemplate = (values: ComposerValues): ComposerValues =>
    template === undefined ? values : { ...values, options: { ...values.options, template } };
  if (search.goal === undefined) {
    return template === undefined
      ? ({ ready: true, path: mode, values: undefined } as const)
      : ({
          ready: true,
          path: mode,
          values: withTemplate({ positional: '', options: {} }),
        } as const);
  }
  if (home === undefined) return { ready: false } as const;
  const values = valuesFromArgv(mode, [search.goal], home);
  return values === null
    ? ({ ready: true, path: mode, values: undefined } as const)
    : ({ ready: true, path: mode, values: withTemplate(values) } as const);
}

/** The composer's starting mode and values for `?from=`, once the run's recovery is read. */
function usePrefill(search: MissionSearch) {
  const recovery = useRunRecovery(search.from ?? '', search.from !== undefined);
  const context = useMissionContext();
  if (search.from === undefined) return startPrefill(search, context.data?.home);
  const again = recovery.data?.run_again;
  if (recovery.isError) return { ready: true, path: undefined, values: undefined } as const;
  if (again === undefined || context.data === undefined) return { ready: false } as const;
  const path = again.path?.[0];
  const argv = search.settings === 'prior' ? again.pinned_argv : again.argv;
  if (path === undefined || !PATHS.has(path) || argv === null) {
    return { ready: true, path: undefined, values: undefined } as const;
  }
  const values = valuesFromArgv(path as ComposerPath, argv, context.data.home);
  return values === null
    ? ({ ready: true, path: undefined, values: undefined } as const)
    : ({ ready: true, path: path as ComposerPath, values } as const);
}

/** The Mission page. */
export function MissionPage({ search = {} }: { readonly search?: MissionSearch }): ReactNode {
  const rpc = useRpc();
  const prefill = usePrefill(search);
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [drawerSlot, setDrawerSlot] = useState<HTMLDivElement | null>(null);

  const onboardingStatus = useQuery({
    queryKey: ['onboarding', 'status'],
    queryFn: () => rpc.request<OnboardingStatus>('read.onboarding_status', {}),
  });

  useEffect(() => {
    if (onboardingStatus.data?.config_exists === false && !isOnboardingDismissed()) {
      void navigate({ to: '/onboarding', replace: true });
    }
  }, [onboardingStatus.data?.config_exists, navigate]);

  const onSubmit = async (submission: ComposerSubmission): Promise<void> => {
    setError(null);
    try {
      const { summary } = await submitInvocation(rpc, submission);
      await navigate({
        to: '/mission/invocations/$invocationId',
        params: { invocationId: summary.invocation_id },
      });
    } catch (caught) {
      if (caught instanceof SubmitRefusedError) {
        setError(
          [caught.message, caught.remediation].filter((part) => part !== undefined).join(' '),
        );
      } else {
        setError(caught instanceof Error ? caught.message : 'Yantra could not start this.');
      }
    }
  };

  if (!prefill.ready) {
    return (
      <p role="status" className="text-ink-2">
        Loading the earlier run…
      </p>
    );
  }
  return (
    // The Options drawer docks beside the page (Study 02 `Mission-composing`)
    // and wraps under it on a narrow window; the slot is empty, and takes no
    // space, while it is closed.
    <div className="flex flex-wrap items-stretch">
      <div className="flex min-w-0 flex-[999_1_35rem] flex-col items-center gap-22 px-2 pt-18 pb-16">
        <div className="flex w-full max-w-190 flex-col gap-3.5">
          {onboardingStatus.data?.config_exists === false ? <SetupBanner /> : null}
          <h1 id="mission-question" className="mb-1.5 type-headline text-ink">
            What should Yantra find or do?
          </h1>
          <Composer
            key={
              search.from ?? `${search.mode ?? 'new'}:${search.goal ?? ''}:${search.template ?? ''}`
            }
            labelledBy="mission-question"
            drawerSlot={drawerSlot}
            onSubmit={onSubmit}
            submitError={error}
            {...(prefill.path === undefined
              ? {}
              : prefill.values === undefined
                ? { initialPath: prefill.path }
                : { initialPath: prefill.path, initialValues: { [prefill.path]: prefill.values } })}
          />
        </div>
        <div className="w-full max-w-270">
          <RecentRuns />
        </div>
      </div>
      <div
        ref={setDrawerSlot}
        className="flex min-w-0 flex-[1_1_25rem] flex-col empty:hidden lg:max-w-110"
      />
    </div>
  );
}

function MissionRoute(): ReactNode {
  return <MissionPage search={missionRoute.useSearch()} />;
}

/** `/mission`. */
export const missionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/mission',
  validateSearch: (search: Record<string, unknown>): MissionSearch => ({
    ...(typeof search.from === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u.test(search.from)
      ? { from: search.from }
      : {}),
    ...(search.settings === 'prior' || search.settings === 'current'
      ? { settings: search.settings }
      : {}),
    ...(typeof search.mode === 'string' && START_MODES.has(search.mode)
      ? { mode: search.mode as StartMode }
      : {}),
    ...(typeof search.goal === 'string' && search.goal.trim().length > 0
      ? { goal: search.goal.slice(0, MAX_GOAL) }
      : {}),
    ...(typeof search.template === 'string' && TEMPLATE_NAME.test(search.template)
      ? { template: search.template }
      : {}),
  }),
  component: MissionRoute,
});

/** `/`: Mission is the start page. */
export const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- the router's redirect contract.
    throw redirect({ to: '/mission', replace: true });
  },
});
