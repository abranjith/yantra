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
  /**
   * Selectors hidden in the capture (`visibility: hidden`, so nothing moves)
   * because where they land follows the calendar, not the UI (FEAT-073 review
   * REV-002). Their content is covered by the app's own tests.
   */
  readonly hidden?: readonly string[];
}

/** A generated table that has drawn at least one data row (virtualized rows are not siblings). */
const TABLE_ROWS = '[role="grid"] [role="gridcell"], [role="grid"] [role="rowheader"]';

/** The research goal Study 02 draws in the composing state. */
export const COMPOSING_GOAL =
  'Compare commuter e-bikes under $2,500 with hydraulic brakes and a removable battery. Five models, with range and weight.';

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

/** The goal bar's model choice trigger (FEAT-074). */
const MODEL_CHOICE = '[data-part="model-choice"]';

/** Waits until the model choice names the seeded default model. */
async function waitForModelChoice(page: Page): Promise<void> {
  await page.waitForFunction(
    (selector) =>
      (document.querySelector(selector)?.getAttribute('aria-label') ?? '').includes(
        'claude-haiku-4-5',
      ),
    { timeout: 10_000 },
    MODEL_CHOICE,
  );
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
      setup: waitForModelChoice,
    },
    {
      id: 'mission-model-open',
      path: '/mission',
      pattern: '/mission',
      artboard: 'Main',
      ready: '[aria-labelledby="recent-runs"] article',
      // The goal bar's model choice open, listing both seeded models (FEAT-074).
      setup: async (page) => {
        await waitForModelChoice(page);
        await page.click(MODEL_CHOICE);
        await page.waitForFunction(
          () =>
            [...document.querySelectorAll('[role="menu"] [role^="menuitem"]')].some((item) =>
              (item.textContent ?? '').includes('llama3.1:8b'),
            ),
          { timeout: 10_000 },
        );
      },
    },
    {
      id: 'mission-composing',
      path: `/mission?mode=research&goal=${encodeURIComponent(COMPOSING_GOAL)}`,
      pattern: '/mission',
      artboard: 'Mission-composing',
      ready: '[aria-labelledby="recent-runs"] article',
      setup: async (page) => {
        // The drawer open with one option set here (`--depth 3`), as drawn.
        await clickButtonStartingWith(page, 'Options');
        await page.waitForSelector('[data-part="options-drawer"] [data-field="--depth"]');
        await page.evaluate(() => {
          const three = [
            ...document.querySelectorAll<HTMLLabelElement>(
              '[data-part="options-drawer"] [data-field="--depth"] label',
            ),
          ].find((label) => label.textContent?.trim() === '3');
          three?.click();
        });
        await page.waitForSelector('[data-part="changed-flag"]');
        // Folded groups draw their one-line summary once the drawer has settled.
        await page.waitForSelector('[data-part="group-summary"][data-group="sources"]');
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
      // The selected History row, then its loaded preview, as drawn.
      ready: '[role="grid"] [aria-selected="true"] [data-part="goal"]',
      setup: async (page) => {
        await page.waitForSelector('[data-part="ledger-preview"] h2', { timeout: 10_000 });
      },
    },
    {
      id: 'library-workflows',
      path: '/workflows',
      pattern: '/workflows',
      artboard: 'Library',
      ready: `${TABLE_ROWS}, [data-part="workflow-cards"] article`,
      // Every card's params, last run and schedule, read (FEAT-073 TASK-009).
      setup: async (page) => {
        await page.waitForFunction(
          () =>
            document.querySelector('[data-part="workflow-cards"] article') !== null &&
            document.querySelector('[data-part="workflow-cards"] article[aria-busy="true"]') ===
              null,
          undefined,
          { timeout: 10_000 },
        );
      },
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
      // The scheduler's state and every row's last run, read (FEAT-073 TASK-011).
      setup: async (page) => {
        await page.waitForFunction(
          () =>
            document.querySelector('[data-part="scheduler"]') !== null &&
            [
              ...document.querySelectorAll('[data-part="schedule-list"] [data-part="last"] dd'),
            ].every((cell) => cell.textContent !== '…'),
          undefined,
          { timeout: 10_000 },
        );
      },
      // A weekly or monthly fire moves to another column every day, and
      // today's daily fire depends on the hour (week-strip.spec.ts and
      // schedules-view.spec.tsx cover the entries).
      hidden: ['[data-part="week-strip"] ul'],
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
      ready: '[data-part="preferences"] [data-preference]',
    },
    {
      id: 'settings-health',
      path: '/health',
      pattern: '/health',
      artboard: 'Settings-health',
      ready: '[data-testid="health-summary"]',
    },
    {
      id: 'settings-credentials',
      // The artboard draws the side panel open on a key Health recommends.
      path: '/settings/credentials?add=tavily.api_key',
      pattern: '/settings/credentials',
      artboard: 'Settings-credentials',
      ready: '[data-credential], [data-part="credential-panel"]',
    },
  ];
}

/** Ids safe as a file-name stem on every platform. */
export const ROUTE_ID_PATTERN = /^[a-z][a-z0-9-]{0,47}$/u;
