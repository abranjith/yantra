/// <reference lib="dom" />
/**
 * A sandboxed Yantra home for the app end-to-end suites (FEAT-073 TASK-001).
 *
 * Extracted from `app-run-results.spec.ts`, so the run-results suite and the
 * Study 02 conformance harness seed real-shaped data the same way:
 *
 * - {@link createSandboxHome} points `YANTRA_HOME` at a fresh temp directory;
 * - {@link seedRun} writes a run directory (manifest, `run-events.jsonl`, the
 *   Brief or document, the report, interventions), validating every document
 *   against its protocol schema first, so a seed can never drift from what a
 *   real run writes;
 * - {@link seedWorkflow} and {@link seedTemplate} go through the core stores;
 * - {@link seedSchedule}, {@link seedProfile} and {@link seedCredentialRef}
 *   go through the real CLI with `YANTRA_HOME` set. A credential reference is
 *   configuration only: nothing here ever touches an OS keychain.
 *
 * It also holds the app-window helpers the suites share: a host started by
 * `yantra ui --print --json` or in-process, a page connected to it, a Node
 * RPC client, and axe in both themes.
 */

import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { openHostLog, spawnDetachedWorker, startHostRuntime, type RunningHost } from '@yantra/cli';
import {
  FileTemplateStore,
  FileWorkflowStore,
  SqliteHistoryStore,
  SqliteScheduleStore,
  currentProcessIdentity,
  dataDir,
  hostLogPath,
  openIndexDb,
  resetPathCache,
  workerLaunchRoot,
  yantraVersion,
  type KeychainProvider,
} from '@yantra/core';
import {
  Brief,
  Intervention,
  RunEventRecord,
  UiOpenResult,
  WorkflowFile,
  type RunEvent,
} from '@yantra/protocol';
import { buildRunDir, jsonl, type RunDirSpec } from '@yantra/test-helpers/run-dirs';
import type { Browser, Page } from 'puppeteer-core';
import { WebSocket } from 'ws';

import { runAxe } from '../drshya/capture.js';

/** The built CLI the app suites drive. */
export const CLI_BIN = resolve(import.meta.dirname, '..', '..', 'apps', 'cli', 'dist', 'bin.js');
/** The embedded web build the host serves. */
export const WEB_ASSETS = resolve(import.meta.dirname, '..', '..', 'apps', 'cli', 'dist', 'web');

// ---------------------------------------------------------------------------
// The sandbox
// ---------------------------------------------------------------------------

/** A temporary `YANTRA_HOME`, active for this process until disposed. */
export interface SandboxHome {
  readonly home: string;
  /** The environment a CLI child or the host runs with: this home, no model. */
  env(extra?: Readonly<NodeJS.ProcessEnv>): NodeJS.ProcessEnv;
  /** Restores the previous `YANTRA_HOME` and removes the directory (best effort). */
  dispose(): void;
}

/**
 * Creates an empty home and points this process at it (`YANTRA_HOME`, path
 * caches reset), so core stores used by the seeders write inside it.
 */
export function createSandboxHome(prefix = 'yantra-e2e-'): SandboxHome {
  if (!existsSync(CLI_BIN)) {
    throw new Error('Run `pnpm build` first: the app suites run the built CLI.');
  }
  const home = mkdtempSync(join(tmpdir(), prefix));
  const previous = process.env.YANTRA_HOME;
  process.env.YANTRA_HOME = home;
  resetPathCache();
  return {
    home,
    env: (extra = {}) => ({
      ...process.env,
      YANTRA_HOME: home,
      LLM_PROVIDER: 'none',
      YANTRA_UI_ASSETS_DIR: '',
      ...extra,
    }),
    dispose: () => {
      if (previous === undefined) delete process.env.YANTRA_HOME;
      else process.env.YANTRA_HOME = previous;
      resetPathCache();
      try {
        rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      } catch {
        // Windows can hold a file of a just-killed process a little longer; the
        // directory is a temp sandbox, so leaving it is harmless.
      }
    },
  };
}

const execFileAsync = promisify(execFile);

/**
 * Runs the built CLI against `home` and returns its stdout; rejects on a
 * non-zero exit with the command's stderr. Asynchronous on purpose: an
 * in-process host shares this event loop, and a synchronous child that talks
 * to it would deadlock.
 */
export async function runCli(home: string, args: readonly string[]): Promise<string> {
  const pending = execFileAsync(process.execPath, [CLI_BIN, ...args], {
    env: { ...process.env, YANTRA_HOME: home, LLM_PROVIDER: 'none', NO_COLOR: '1' },
    encoding: 'utf8',
    // A stuck child fails the suite loudly instead of hanging it.
    timeout: 60_000,
  });
  // A command waits for its stdin to close before it exits; a user's terminal
  // never leaves it open with nothing to say, and neither does the suite.
  pending.child.stdin?.end();
  try {
    return (await pending).stdout;
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr ?? '';
    throw new Error(`yantra ${args.join(' ')} failed: ${stderr.trim()}`, { cause: error });
  }
}

function runsDir(home: string): string {
  return join(home, 'data', 'runs');
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

/** One run to seed. Every structured document is validated before it is written. */
export interface SeedRunSpec {
  readonly runId: string;
  /** As in {@link RunDirSpec}: an object is written as JSON; omitted writes a workflow manifest. */
  readonly manifest?: RunDirSpec['manifest'];
  /** Events in order; written as gap-free `run-events.jsonl` records. */
  readonly events?: readonly RunEvent[];
  /** A Brief, validated against the protocol `Brief` before it is written as `brief.json`. */
  readonly brief?: Readonly<Record<string, unknown>>;
  /** `report.md`. */
  readonly report?: string;
  /** Interventions, each written as a `raised` entry of `interventions.jsonl`. */
  readonly interventions?: readonly Readonly<Record<string, unknown>>[];
  /** Any other run-relative files, verbatim (as {@link RunDirSpec.files}). */
  readonly files?: RunDirSpec['files'];
  /**
   * Records the finished run in the history index, as a run does when it
   * ends (`recordFromRunDir`): the Ledger and `yantra list` then read its goal
   * and cost from there. A run that has not ended is never recorded.
   */
  readonly recordHistory?: boolean;
}

/** Writes one run directory under `home` and returns its path. */
export async function seedRun(home: string, spec: SeedRunSpec): Promise<string> {
  const files: Record<string, string | Buffer | Readonly<Record<string, unknown>>> = {
    ...spec.files,
  };
  if (spec.brief !== undefined) {
    files['brief.json'] = Brief.parse(spec.brief);
  }
  if (spec.report !== undefined) files['report.md'] = spec.report;
  if (spec.events !== undefined) {
    files['run-events.jsonl'] = jsonl(
      spec.events.map((event, index) =>
        RunEventRecord.parse({ schema_version: '1', seq: index + 1, run_id: spec.runId, event }),
      ),
    );
  }
  if (spec.interventions !== undefined) {
    files['interventions.jsonl'] = jsonl(
      spec.interventions.map((raw) => ({ entry: 'raised', intervention: Intervention.parse(raw) })),
    );
  }
  const dir = await buildRunDir(runsDir(home), {
    runId: spec.runId,
    ...(spec.manifest === undefined ? {} : { manifest: spec.manifest }),
    files,
  });
  if (spec.recordHistory === true) await recordRun(home, spec.runId);
  return dir;
}

/**
 * Records a seeded run in the history index, as a run does when it ends. The
 * Ledger and `yantra list` read finished runs from the index only.
 */
export async function recordRun(home: string, runId: string): Promise<void> {
  const { db } = await openIndexDb();
  try {
    const recorded = await new SqliteHistoryStore({
      db,
      runsDir: runsDir(home),
    }).recordFromRunDir(runId);
    if (!recorded.isOk) throw new Error(recorded.error.message);
  } finally {
    db.close();
  }
}

/** Appends raw lines to a seeded run's file (for example a `resolved` intervention entry). */
export async function appendRunLines(
  home: string,
  runId: string,
  path: string,
  records: readonly unknown[],
): Promise<void> {
  const target = join(runsDir(home), runId, ...path.split('/'));
  await mkdir(join(target, '..'), { recursive: true });
  await appendFile(target, jsonl(records));
}

// ---------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------

/** Saves a workflow through the core store (validated as a `WorkflowFile`). */
export async function seedWorkflow(
  home: string,
  workflow: Readonly<Record<string, unknown>>,
): Promise<void> {
  await new FileWorkflowStore(join(home, 'data', 'workflows')).save(WorkflowFile.parse(workflow));
}

/** Saves a Markdown report template through the core store. */
export async function seedTemplate(home: string, name: string, markdown: string): Promise<void> {
  await new FileTemplateStore(join(home, 'data', 'templates')).save(name, markdown);
}

/** One schedule, registered through `yantra schedule`. */
export interface SeedScheduleSpec {
  readonly workflow: string;
  readonly cron: string;
  readonly params?: Readonly<Record<string, string>>;
  readonly notify?: 'desktop' | 'file' | 'none';
  /** Marks today's fire as waiting for a confirmation (`pending-confirmation`). */
  readonly pendingConfirmation?: { readonly firedAt: string; readonly runId: string | null };
}

/** Registers a schedule with the real CLI and returns its id. */
export async function seedSchedule(home: string, spec: SeedScheduleSpec): Promise<string> {
  const args = ['schedule', spec.workflow, '--cron', spec.cron, '--json'];
  for (const [key, value] of Object.entries(spec.params ?? {})) args.push('-p', `${key}=${value}`);
  if (spec.notify !== undefined) args.push('--notify', spec.notify);
  const registered = JSON.parse(await runCli(home, args)) as {
    id: string;
    nextFireAt: string | null;
  };
  if (spec.pendingConfirmation !== undefined) {
    // The daemon is the only writer of fire results; this is the row it leaves
    // when a fire parks on a consent step.
    const { db } = await openIndexDb();
    try {
      const marked = await new SqliteScheduleStore({ db }).markFire(registered.id, {
        lastFireAt: spec.pendingConfirmation.firedAt,
        lastRunId: spec.pendingConfirmation.runId,
        lastStatus: 'pending-confirmation',
        nextFireAt: registered.nextFireAt,
      });
      if (!marked.isOk) throw new Error(marked.error.message);
    } finally {
      db.close();
    }
  }
  return registered.id;
}

// ---------------------------------------------------------------------------
// Preferences and installation
// ---------------------------------------------------------------------------

/** Sets one preference through `yantra prefs set`. */
export async function seedProfile(home: string, key: string, value: string): Promise<void> {
  await runCli(home, ['prefs', 'set', key, value]);
}

/** A credential reference in `config.yaml`. Configuration only: never a keychain value. */
export type CredentialRefSpec =
  | { readonly kind: 'search'; readonly provider: 'tavily' | 'brave' }
  | {
      readonly kind: 'model';
      readonly provider: string;
      readonly id: string;
      /** The keychain account the reference names, e.g. `model.api_key`. */
      readonly key: string;
    };

/** Writes a credential reference through `yantra config set` or `yantra model add`. */
export async function seedCredentialRef(
  home: string,
  spec: CredentialRefSpec,
  run: (home: string, args: readonly string[]) => Promise<string> = runCli,
): Promise<void> {
  if (spec.kind === 'search') {
    await run(home, [
      'config',
      'set',
      `search.${spec.provider}.api_key`,
      `\${secret:${spec.provider}.api_key}`,
    ]);
    return;
  }
  await run(home, [
    'model',
    'add',
    spec.id,
    '--provider',
    spec.provider,
    '--api-key-ref',
    `\${secret:${spec.key}}`,
  ]);
}

/**
 * An in-memory keychain holding account names only. The host lists names and
 * never reads a value back, so the stored value is a fixed placeholder.
 */
export function namesOnlyKeychain(accounts: readonly string[] = []): KeychainProvider & {
  readonly accounts: Set<string>;
} {
  const names = new Set(accounts);
  return {
    accounts: names,
    isAvailable: () => Promise.resolve(true),
    get: (_service, account) => Promise.resolve(names.has(account) ? 'placeholder' : null),
    set: (_service, account) => {
      names.add(account);
      return Promise.resolve();
    },
    delete: (_service, account) => Promise.resolve(names.delete(account)),
    list: () => Promise.resolve([...names].map((account) => ({ account }))),
  };
}

// ---------------------------------------------------------------------------
// Hosts
// ---------------------------------------------------------------------------

/** A running app host and how to open a window on it. */
export interface AppHostHandle {
  readonly origin: string;
  readonly port: number;
  /** A fresh launch URL (`/#code=…`): each one opens one window session. */
  launchUrl(): string;
  stop(): Promise<void>;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Starts (or reuses) the detached host with `yantra ui --print --json`, exactly as a user does. */
export function startPrintedHost(sandbox: SandboxHome): AppHostHandle {
  const print = (): UiOpenResult =>
    UiOpenResult.parse(
      JSON.parse(
        execFileSync(process.execPath, [CLI_BIN, 'ui', '--print', '--json'], {
          env: sandbox.env(),
          encoding: 'utf8',
        }),
      ),
    );
  const first = print();
  return {
    origin: `http://127.0.0.1:${String(first.port)}`,
    port: first.port,
    launchUrl: () => print().url,
    stop: async () => {
      try {
        process.kill(first.hostPid);
      } catch {
        // Already gone.
      }
      for (let i = 0; i < 50 && alive(first.hostPid); i++) {
        await new Promise((done) => setTimeout(done, 100));
      }
    },
  };
}

/**
 * Starts the host in this process, the same `startHostRuntime` call `ui-host`
 * makes, with an injected keychain: the OS keychain is per user, not per
 * `YANTRA_HOME`, so a suite that renders Credentials must not read it.
 */
export async function startInProcessHost(
  sandbox: SandboxHome,
  keychain: KeychainProvider,
): Promise<AppHostHandle> {
  const env = sandbox.env();
  const log = openHostLog(hostLogPath());
  const host: RunningHost = await startHostRuntime({
    assetsRoot: WEB_ASSETS,
    identity: await currentProcessIdentity(),
    yantraVersion: yantraVersion(),
    logger: log.logger,
    env,
    cwd: dataDir(),
    keychain,
    supervisor: {
      spawn: (launch) => spawnDetachedWorker({ launch, launchDir: workerLaunchRoot(), env }),
    },
  });
  const origin = `http://127.0.0.1:${String(host.port)}`;
  return {
    origin,
    port: host.port,
    launchUrl: () => `${origin}/#code=${encodeURIComponent(host.sessions.issueLaunchCode().code)}`,
    stop: async () => {
      await host.stop();
      log.flush();
    },
  };
}

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------

/** A page connected to the host, with what it requested and threw. */
export interface Watched {
  readonly page: Page;
  readonly requests: string[];
  readonly pageErrors: string[];
}

/** A connected app window, then navigated in-tab to `path` (a full page load). */
export async function appAt(browser: Browser, host: AppHostHandle, path: string): Promise<Watched> {
  const page = await browser.newPage();
  const requests: string[] = [];
  const pageErrors: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  page.on('pageerror', (error) =>
    pageErrors.push(error instanceof Error ? error.message : String(error)),
  );
  await page.goto(host.launchUrl(), { waitUntil: 'load' });
  await page.waitForSelector('[role="status"][data-status="connected"]', { timeout: 20_000 });
  await page.waitForFunction(() => sessionStorage.getItem('yantra.resume_code') !== null, {
    timeout: 10_000,
  });
  if (path !== '/') {
    await page.goto(`${host.origin}${path}`, { waitUntil: 'load' });
    await page.waitForSelector('[role="status"][data-status="connected"]', { timeout: 20_000 });
  }
  return { page, requests, pageErrors };
}

/** Axe violations with each failing node named, so a failure says where it is. */
export async function axeReport(page: Page): Promise<{ violations: unknown[]; nodes: string[] }> {
  const violations = await runAxe(page, 'body');
  const nodes = await page.evaluate(
    (targets) =>
      targets.map((target) => {
        const node = document.querySelector(target);
        if (node === null) return target;
        const style = getComputedStyle(node);
        return `${node.outerHTML.slice(0, 200)} color=${style.color} background=${style.backgroundColor}`;
      }),
    violations.flatMap((violation) => violation.targets),
  );
  return { violations, nodes };
}

/**
 * Sets the document theme with motion off, so axe never reads a color
 * mid-transition. The app applies its own theme preference too, so the theme
 * is set again until it holds for two frames running.
 */
export async function showTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  // The app applies the profile's appearance once `read.profile` answers
  // (`data-surfaces` is always set then); a theme set before that is undone
  // when the profile says `system`.
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-surfaces'), {
    timeout: 15_000,
  });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const held = await page.evaluate(async (value) => {
      document.documentElement.setAttribute('data-theme', value);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return document.documentElement.getAttribute('data-theme') === value;
    }, theme);
    if (held) return;
  }
  throw new Error(`The document did not keep data-theme="${theme}".`);
}

// ---------------------------------------------------------------------------
// A Node RPC client with its own window session
// ---------------------------------------------------------------------------

export interface NodeRpc {
  call<T>(method: string, params?: Record<string, unknown>): Promise<T>;
  /** Raw responses, for canary scans. */
  readonly received: string[];
  readonly cookie: string;
  close(): void;
}

/** Opens an authenticated RPC connection the way a window does. */
export async function connectRpc(host: AppHostHandle): Promise<NodeRpc> {
  const code = new URL(host.launchUrl()).hash.slice('#code='.length);
  const response = await fetch(`${host.origin}/session`, {
    method: 'POST',
    headers: { origin: host.origin, 'content-type': 'application/json' },
    body: JSON.stringify({ code: decodeURIComponent(code) }),
  });
  const grant = (await response.json()) as { window_capability: string };
  const cookie = (response.headers.get('set-cookie') ?? '').split(';', 1)[0] ?? '';
  const socket = new WebSocket(`ws://127.0.0.1:${String(host.port)}/rpc`, {
    headers: { cookie, origin: host.origin },
  });
  await new Promise<void>((done, fail) => {
    socket.once('open', () => done());
    socket.once('error', fail);
  });
  const received: string[] = [];
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  socket.on('message', (data: Buffer) => {
    const text = data.toString('utf8');
    received.push(text);
    const message = JSON.parse(text) as {
      id?: number;
      result?: unknown;
      error?: { data?: { code?: string } };
    };
    if (typeof message.id !== 'number') return;
    const waiter = pending.get(message.id);
    pending.delete(message.id);
    if (message.error !== undefined)
      waiter?.reject(new Error(message.error.data?.code ?? 'rpc_error'));
    else waiter?.resolve(message.result);
  });
  socket.send(
    JSON.stringify({
      jsonrpc: '2.0',
      method: 'auth',
      params: { window_capability: grant.window_capability },
    }),
  );
  let next = 1;
  const client: NodeRpc = {
    received,
    cookie,
    call: <T>(method: string, params: Record<string, unknown> = {}) =>
      new Promise<T>((done, fail) => {
        const id = next++;
        pending.set(id, { resolve: (value) => done(value as T), reject: fail });
        socket.send(JSON.stringify({ jsonrpc: '2.0', method, params, id }));
      }),
    close: () => socket.close(),
  };
  await client.call('host.hello', { build_id: 'e2e', channel_version: 1 });
  return client;
}

/** Writes a file inside a seeded run (for fixtures the run-dir builder has no slot for). */
export async function writeRunFile(
  home: string,
  runId: string,
  path: string,
  content: string,
): Promise<void> {
  const target = join(runsDir(home), runId, ...path.split('/'));
  await mkdir(join(target, '..'), { recursive: true });
  await writeFile(target, content);
}
