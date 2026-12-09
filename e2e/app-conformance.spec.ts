/// <reference lib="dom" />
/**
 * @no-llm Study 02 design conformance (FEAT-073 TASK-001).
 *
 * Renders every screen drawn in Interface Study 02 from the real app over
 * real-shaped data, in both themes, so each FEAT-073 UI task can be compared
 * against its artboard (`app-conformance/routes.ts` names them):
 *
 * 1. seeds a sandboxed `YANTRA_HOME` with the Study 02 example data
 *    (`app-conformance/seed.ts`, validated against the protocol schemas);
 * 2. starts the host the way `ui-host` does, with an in-memory keychain that
 *    holds names only (the OS keychain is per user, not per home);
 * 3. for each theme, set with `yantra prefs set ui.theme`, and each route:
 *    opens it at 1440×900, DPR 1; waits for its ready selector; runs axe;
 *    writes `app-conformance/.out/<route>--<theme>.png`; and on Linux compares
 *    it with `app-conformance/baselines/linux/` (`UPDATE_APP_BASELINES=1`
 *    writes them). A missing baseline fails on Linux and is skipped elsewhere,
 *    as in the Drshya gallery suite.
 *
 * Elapsed and relative times are marked `data-volatile` in the app and blanked
 * here with an injected style; no clock is overridden. Text that still varies
 * between runs (dated run IDs, timestamps, the sandbox path, the host PID, the
 * browser version) is painted transparent by `maskVolatileText`.
 */

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Browser, Page } from 'puppeteer-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { conformanceRoutes } from './app-conformance/routes.js';
import {
  MODEL_KEY_ENV,
  seedConformance,
  SAVED_CREDENTIALS,
  type ConformanceSeed,
} from './app-conformance/seed.js';
import { volatilePatterns } from './app-conformance/volatile.js';
import { launchGalleryBrowser } from './drshya/browser.js';
import { compareToBaseline, defaultVisualOptions, hasBaseline } from './drshya/visual.js';
import {
  appAt,
  axeReport,
  createSandboxHome,
  namesOnlyKeychain,
  runCli,
  startInProcessHost,
  type AppHostHandle,
  type SandboxHome,
} from './fixtures/app-home.js';

/** The artboards' frame width and the first screenful. */
export const CONFORMANCE_VIEWPORT = { width: 1440, height: 900, deviceScaleFactor: 1 } as const;
export const CONFORMANCE_OUT = join(import.meta.dirname, 'app-conformance', '.out');
const BASELINES = {
  root: join(import.meta.dirname, 'app-conformance', 'baselines'),
  outDir: CONFORMANCE_OUT,
  updateEnv: 'UPDATE_APP_BASELINES',
} as const;

const THEMES = ['dark', 'light'] as const;
const ROUTE_TIMEOUT = 90_000;

/** The highlight that {@link maskVolatileText} paints transparent. */
const VOLATILE_HIGHLIGHT = 'yantra-volatile';

/** Blanks time-dependent text without moving anything. */
const VOLATILE_STYLE =
  '[data-volatile]{color:transparent!important;text-shadow:none!important;' +
  'caret-color:transparent!important}[data-volatile] *{color:transparent!important}' +
  `::highlight(${VOLATILE_HIGHLIGHT}){color:transparent;text-shadow:none}` +
  '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}';

/** Hides a route's calendar-bound parts (`ConformanceRoute.hidden`) without moving anything. */
async function hideCalendarBound(page: Page, selectors: readonly string[]): Promise<void> {
  if (selectors.length === 0) return;
  await page.evaluate(
    (css) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    },
    `${selectors.join(',')}{visibility:hidden!important}`,
  );
}

/**
 * Paints the run's volatile text (`app-conformance/volatile.ts`, plus each of
 * `literals`: the sandbox home, the host PID) transparent with the CSS Custom
 * Highlight API: ranges only, so React's DOM is untouched and nothing moves.
 */
async function maskVolatileText(page: Page, literals: readonly string[]): Promise<void> {
  await page.evaluate(
    (name, sources) => {
      const patterns = sources.map((source) => new RegExp(source, 'gu'));
      const ranges: Range[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const text = node.textContent ?? '';
        for (const pattern of patterns) {
          for (const match of text.matchAll(pattern)) {
            const range = new Range();
            range.setStart(node, match.index);
            range.setEnd(node, match.index + match[0].length);
            ranges.push(range);
          }
        }
      }
      CSS.highlights.set(name, new Highlight(...ranges));
    },
    VOLATILE_HIGHLIGHT,
    volatilePatterns(literals).map((pattern) => pattern.source),
  );
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
}

const visualOptions = defaultVisualOptions(process.platform, BASELINES);
const pixelsRequired = process.platform === 'linux';

let sandbox: SandboxHome;
let seed: ConformanceSeed;
let host: AppHostHandle;
let browser: Browser;

beforeAll(async () => {
  sandbox = createSandboxHome('yantra-e2e-conformance-');
  seed = await seedConformance(sandbox.home);
  // The seeded default model's key, read by name only (never shown).
  process.env[MODEL_KEY_ENV] = 'conformance-placeholder';
  host = await startInProcessHost(sandbox, namesOnlyKeychain(SAVED_CREDENTIALS));
  browser = await launchGalleryBrowser();
  await mkdir(CONFORMANCE_OUT, { recursive: true });
}, 120_000);

/** Resolves when `work` settles or after `ms`, whichever is first. */
function bounded(work: Promise<unknown> | undefined, ms: number): Promise<unknown> {
  return Promise.race([
    (work ?? Promise.resolve()).catch(() => undefined),
    new Promise((done) => setTimeout(done, ms)),
  ]);
}

afterAll(async () => {
  await bounded(browser?.close(), 15_000);
  // The seeded live run names this process as its owner, so the host may wait
  // on it; the sandbox is disposable either way.
  await bounded(host?.stop(), 20_000);
  sandbox?.dispose();
  delete process.env[MODEL_KEY_ENV];
}, 60_000);

/**
 * Blanks volatile text with a constructable stylesheet: the app's CSP refuses
 * an injected <style> element, and the harness must not loosen the CSP it
 * renders under.
 */
async function blankVolatile(page: Page): Promise<void> {
  await page.evaluate((css) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }, VOLATILE_STYLE);
}

/** Waits for fonts and two frames, then a short beat for late reads to land. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  await new Promise((done) => setTimeout(done, 400));
}

describe('@no-llm Study 02 conformance captures', () => {
  // The table needs the seeded ids; build it lazily inside each test.
  const ids = conformanceRoutes({
    researchRunId: 'r',
    parkedReversibleConsentRunId: 'p',
    liveIrreversibleConsentRunId: 'l',
  }).map((route) => route.id);

  for (const theme of THEMES) {
    describe(`${theme} theme`, () => {
      beforeAll(async () => {
        await runCli(sandbox.home, ['prefs', 'set', 'ui.theme', theme]);
      }, 60_000);

      for (const id of ids) {
        const name = `${id}--${theme}`;
        const comparePixels =
          pixelsRequired || visualOptions.update || hasBaseline(name, visualOptions);

        it(
          `${id}: renders, passes axe and ${comparePixels ? 'matches its baseline' : `is captured (baseline skipped: no ${process.platform} baseline; Linux CI is the pixel gate)`}`,
          async () => {
            // This route's files from an earlier run must never pass for this one.
            for (const suffix of ['.png', '.failed.png', '.actual.png', '.diff.png']) {
              await rm(join(CONFORMANCE_OUT, `${name}${suffix}`), { force: true });
            }
            const route = conformanceRoutes(seed).find((candidate) => candidate.id === id)!;
            const { page, pageErrors } = await appAt(browser, host, route.path);
            try {
              await page.setViewport(CONFORMANCE_VIEWPORT);
              await page.emulateMediaFeatures([
                { name: 'prefers-reduced-motion', value: 'reduce' },
              ]);
              try {
                await page.waitForSelector(route.ready, { timeout: 30_000 });
                await route.setup?.(page);
              } catch (error) {
                // Keep what the page showed instead, so a failure can be looked at.
                await writeFile(
                  join(CONFORMANCE_OUT, `${name}.failed.png`),
                  await page.screenshot({ type: 'png', fullPage: true }),
                );
                throw error;
              }
              await blankVolatile(page);
              await settle(page);
              await hideCalendarBound(page, route.hidden ?? []);
              await maskVolatileText(page, [sandbox.home, String(process.pid)]);

              expect(
                await page.evaluate(() => document.documentElement.getAttribute('data-theme')),
              ).toBe(theme);

              const png = await page.screenshot({ type: 'png', fullPage: true });
              await writeFile(join(CONFORMANCE_OUT, `${name}.png`), png);

              const axe = await axeReport(page);
              expect({ route: name, ...axe }).toEqual({ route: name, violations: [], nodes: [] });
              expect({ route: name, pageErrors }).toEqual({ route: name, pageErrors: [] });

              if (!comparePixels) return;
              const result = await compareToBaseline(name, png, visualOptions);
              if (result.status === 'missing') {
                throw new Error(
                  `No baseline at ${result.baselinePath}. The actual image is at ${result.actualPath}; ` +
                    'review it against Study 02 and commit it as the baseline (UPDATE_APP_BASELINES=1 writes baselines).',
                );
              }
              if (result.status === 'mismatch') {
                throw new Error(
                  `${name}: ${result.reason}. Actual: ${result.actualPath}` +
                    (result.diffPath === null ? '' : `, diff: ${result.diffPath}`),
                );
              }
              expect(['match', 'written']).toContain(result.status);
            } finally {
              await page.close();
            }
          },
          ROUTE_TIMEOUT,
        );
      }
    });
  }
});
