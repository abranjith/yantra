/**
 * The conformance route table (FEAT-073 TASK-001): every Study 02 artboard,
 * the app route that implements it, and how to know the page is ready.
 *
 * Artboard ids are the `.dc.html` file names (without the extension) of the
 * approved design canvas "Yantra Interface Study 02"
 * (https://claude.ai/artifact/4LuoXkJk2B1oWLdMMqftJm). Every UI task of
 * FEAT-073 compares its routes' screenshots against the artboard named here.
 */

import type { Page } from 'puppeteer-core';

import type { ConformanceSeed } from './seed.js';

/** The twelve artboards of Interface Study 02, in canvas order. */
export const STUDY02_ARTBOARDS = [
  'Main',
  'Mission-composing',
  'Mission-running',
  'Ledger',
  'Library',
  'Library-templates',
  'Library-schedules',
  'Run-result',
  'Inbox',
  'Settings-preferences',
  'Settings-health',
  'Settings-credentials',
] as const;

export type Study02Artboard = (typeof STUDY02_ARTBOARDS)[number];

/** One captured route. */
export interface ConformanceRoute {
  /** Filesystem-safe id; the screenshot is `<id>--<theme>.png`. */
  readonly id: string;
  /** The app path, with the seeded ids filled in. */
  readonly path: string;
  /** The route pattern in `apps/web/src/app/navigation.ts` (or `UNLISTED_PATHS`). */
  readonly pattern: string;
  readonly artboard: Study02Artboard;
  /** A selector present once the page shows its data. */
  readonly ready: string;
  /** Brings the page into the artboard's state after `ready`. */
  readonly setup?: (page: Page) => Promise<void>;
}

/** A generated table that has drawn at least one data row (virtualized rows are not siblings). */
const TABLE_ROWS = '[role="grid"] [role="gridcell"], [role="grid"] [role="rowheader"]';

/** Clicks the first button whose visible text starts with `prefix`. */
async function clickButtonStartingWith(page: Page, prefix: string): Promise<void> {
  await page.waitForFunction(
    (text) =>
      [...document.querySelectorAll('button')].some((button) =>
        (button.textContent ?? '').trim().startsWith(text),
      ),
    { timeout: 10_000 },
    prefix,
  );
  await page.evaluate((text) => {
    const button = [...document.querySelectorAll('button')].find((candidate) =>
      (candidate.textContent ?? '').trim().startsWith(text),
    );
    button?.click();
  }, prefix);
}

/** The route table for a seeded home. */
export function conformanceRoutes(seed: ConformanceSeed): readonly ConformanceRoute[] {
  return [
    {
      id: 'mission',
      path: '/mission',
      pattern: '/mission',
      artboard: 'Main',
      // The recent-run cards load from their own read, after the composer.
      ready: '[aria-labelledby="recent-runs"] article',
    },
    {
      id: 'mission-composing',
      path: '/mission?mode=research',
      pattern: '/mission',
      artboard: 'Mission-composing',
      ready: '[aria-labelledby="recent-runs"] article',
      setup: async (page) => {
        await clickButtonStartingWith(page, 'Options');
      },
    },
    {
      id: 'mission-run',
      path: `/mission/runs/${seed.researchRunId}`,
      pattern: '/mission/runs/$runId',
      artboard: 'Mission-running',
      ready: '[data-part="cockpit"]',
    },
    {
      id: 'ledger',
      // The preview pane restores its selection from `?selected=` (TASK-006).
      path: `/runs?selected=${seed.researchRunId}`,
      pattern: '/runs',
      artboard: 'Ledger',
      // A loaded History row, not the "Loading runs…" placeholder.
      ready: '[role="grid"] [data-part="goal"]',
    },
    {
      id: 'library-workflows',
      path: '/workflows',
      pattern: '/workflows',
      artboard: 'Library',
      ready: `${TABLE_ROWS}, [data-part="workflow-cards"] article`,
    },
    {
      id: 'library-templates',
      path: '/templates',
      pattern: '/templates',
      artboard: 'Library-templates',
      ready: `${TABLE_ROWS}, [data-part="template-preview"]`,
    },
    {
      id: 'library-schedules',
      path: '/schedules',
      pattern: '/schedules',
      artboard: 'Library-schedules',
      ready: `${TABLE_ROWS}, [data-part="schedule-list"] li`,
    },
    {
      id: 'run-result',
      path: `/runs/${seed.researchRunId}`,
      pattern: '/runs/$runId',
      artboard: 'Run-result',
      ready: '[data-document="brief"]',
    },
    {
      id: 'inbox',
      path: '/inbox',
      pattern: '/inbox',
      artboard: 'Inbox',
      ready: 'main article',
    },
    {
      id: 'settings-preferences',
      path: '/settings/preferences',
      pattern: '/settings/preferences',
      artboard: 'Settings-preferences',
      ready: 'main [role="grid"], main form, [data-part="preferences"]',
    },
    {
      id: 'settings-health',
      path: '/health',
      pattern: '/health',
      artboard: 'Settings-health',
      ready: 'main section h2',
    },
    {
      id: 'settings-credentials',
      path: '/settings/credentials',
      pattern: '/settings/credentials',
      artboard: 'Settings-credentials',
      ready: 'main h1',
    },
  ];
}

/** Ids safe as a file-name stem on every platform. */
export const ROUTE_ID_PATTERN = /^[a-z][a-z0-9-]{0,47}$/u;
