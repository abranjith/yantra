/**
 * The app host process's composition root (FEAT-065 TASK-005).
 *
 * Start order, each step undone if a later one fails:
 *
 * 1. acquire `host.lock` (`starting`), recording when the environment the
 *    host hands its workers was captured (D13);
 * 2. bind HTTP on 127.0.0.1 (static assets, `POST /session`, `/rpc`);
 * 3. bind the token-authenticated control socket;
 * 4. `markReady`.
 *
 * Stop closes listeners and sockets and releases the lock. Workers are never
 * signalled (D6). Dependencies are explicit so tests run a whole host
 * in-process.
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  FileHostLock,
  HostLockHeldError,
  FileInvocationStore,
  NodeProcessLivenessProbe,
  dataDir,
  profilePath,
  runsRoot,
  workerLaunchRoot,
  hostStartFailurePath,
  writeFileAtomic,
  type KeychainProvider,
  type ProcessIdentity,
  type ProcessLivenessProbe,
} from '@yantra/core';
import { APP_CHANNEL_VERSION, type HostLockRecord } from '@yantra/protocol';

import { spawnDetachedWorker } from '../../worker/spawn.js';

import { ArtifactUrls, registerArtifactUrls } from './artifact-urls.js';
import { Attendance } from './attendance.js';
import { ChangeFeed, openDefaultSources, registerChangeFeed } from './change-feed.js';
import { ControlSocketServer } from './control-socket.js';
import { registerCredentials } from './credentials.js';
import {
  driftReview,
  registerDriftReview,
  effectiveSettingsResolver,
  settingsResolver,
  type InvocationSettingsResolver,
  type EffectiveResolver,
} from './drift-review.js';
import { HostStartError } from './errors.js';
import { registerHealth } from './health.js';
import { AppHost, SILENT_HOST_LOGGER, type HostLogger, type HostRoute } from './host.js';
import { IdleExit } from './idle-exit.js';
import { registerInbox } from './inbox-rpc.js';
import { hostActiveRuns } from './ledger-reads.js';
import { LiveViewRelay } from './live-view-relay.js';
import { registerMissionReads } from './mission-reads.js';
import { registerOnboarding } from './onboarding.js';
import { registerReads } from './reads.js';
import { recoverHost } from './recovery.js';
import { RpcMethodRegistry, RpcServer } from './rpc-server.js';
import { registerRunReads } from './run-reads.js';
import { RunRelay } from './run-relay.js';
import { SessionStore, sessionRoute } from './sessions.js';
import { Supervisor, type SupervisorDeps } from './supervisor.js';

export interface HostRuntimeDeps {
  /** The embedded web build (`dist/web`). */
  readonly assetsRoot: string;
  readonly identity: ProcessIdentity;
  readonly yantraVersion: string;
  /** The environment workers and reads inherit (D13); defaults to empty. */
  readonly env?: Readonly<NodeJS.ProcessEnv>;
  /** Working directory of in-process reads; defaults to the data directory. */
  readonly cwd?: string;
  readonly lock?: FileHostLock;
  readonly logger?: HostLogger;
  readonly now?: () => Date;
  /** Extra HTTP routes (artifact URLs, TASK-010). */
  readonly routes?: readonly HostRoute[];
  /** Resolves one invocation's effective settings for the composer (tests). */
  readonly resolveSettings?: InvocationSettingsResolver;
  /** Re-resolves effective settings for drift review (tests). */
  readonly resolveEffective?: EffectiveResolver;
  /** Called when the host has been idle for 10 minutes; the entry shuts down. */
  readonly onIdle?: () => void;
  /** Overrides the idle period (tests). */
  readonly idleMs?: number;
  /** Liveness probe for recovery (tests). */
  readonly probe?: ProcessLivenessProbe;
  /** Overrides for the supervisor (tests: a fake spawner, a stepped clock). */
  readonly supervisor?: Partial<SupervisorDeps>;
  /** Keychain provider override (tests: an in-memory fake keychain). */
  readonly keychain?: KeychainProvider;
  /** Registers feature RPC methods (reads, supervisor, …) before the server starts. */
  readonly registerMethods?: (methods: RpcMethodRegistry, host: RunningHostCore) => void;
}

/** The parts of a running host other modules attach to. */
export interface RunningHostCore {
  readonly sessions: SessionStore;
  readonly buildId: string;
  readonly logger: HostLogger;
}

/** A started host. */
export interface RunningHost extends RunningHostCore {
  readonly port: number;
  readonly record: HostLockRecord;
  readonly rpc: RpcServer;
  readonly http: AppHost;
  readonly control: ControlSocketServer;
  /** Stops listening, closes every socket and releases the lock. Idempotent. */
  stop(): Promise<void>;
}

/** Reads `build_id` from the embedded build's `build-id.json`. */
export async function readBuildId(assetsRoot: string): Promise<string> {
  try {
    const parsed = JSON.parse(await readFile(join(assetsRoot, 'build-id.json'), 'utf8')) as {
      build_id?: unknown;
    };
    if (typeof parsed.build_id === 'string' && parsed.build_id.length > 0) return parsed.build_id;
  } catch {
    // Falls through to the error below.
  }
  throw new HostStartError(
    'assets_missing',
    `The Yantra app build ID is missing from ${assetsRoot}.`,
    'Rebuild Yantra (pnpm build).',
  );
}

/** Starts the host; see the module comment. */
export async function startHostRuntime(deps: HostRuntimeDeps): Promise<RunningHost> {
  const logger = deps.logger ?? SILENT_HOST_LOGGER;
  const now = deps.now ?? (() => new Date());
  const lock = deps.lock ?? new FileHostLock();
  const buildId = await readBuildId(deps.assetsRoot);
  const envCapturedAt = now().toISOString();

  let acquired: HostLockRecord;
  try {
    acquired = await lock.acquire(deps.identity, {
      build_id: buildId,
      yantra_version: deps.yantraVersion,
      channel_version: APP_CHANNEL_VERSION,
      env_captured_at: envCapturedAt,
    });
  } catch (error) {
    if (error instanceof HostLockHeldError) {
      throw new HostStartError('lock_held', error.message, error.remediation);
    }
    throw error;
  }

  const cleanups: (() => Promise<void> | void)[] = [
    async () => {
      await lock.release();
    },
  ];
  const undo = async (): Promise<void> => {
    for (const cleanup of cleanups.splice(0).reverse()) {
      await Promise.resolve(cleanup()).catch(() => undefined);
    }
  };

  try {
    const sessions = new SessionStore({ now: () => now().getTime() });
    const methods = new RpcMethodRegistry();
    const core: RunningHostCore = { sessions, buildId, logger };
    const rpc = new RpcServer({
      sessions,
      methods,
      buildId: () => buildId,
      yantraVersion: deps.yantraVersion,
      logger,
      now,
    });
    cleanups.push(() => {
      rpc.close();
    });
    const store = new FileInvocationStore();
    registerReads(methods, {
      env: deps.env ?? {},
      cwd: deps.cwd ?? dataDir(),
      // The Ledger's active region: this host's invocations, then leased runs.
      activeRuns: hostActiveRuns({
        invocations: () => store.list(),
        leasedRunIds: () => feed.liveRunIds(),
      }),
    });
    registerRunReads(methods, { logger });
    const feed = new ChangeFeed({
      openSources: () => openDefaultSources({ runsRoot: runsRoot(), profilePath: profilePath() }),
      runsRoot: runsRoot(),
      profilePath: profilePath(),
      logger,
    });
    cleanups.push(() => {
      feed.close();
    });
    registerChangeFeed(methods, feed);
    const artifacts = new ArtifactUrls({ sessions, runsRoot: runsRoot(), logger });
    registerArtifactUrls(methods, artifacts);
    const resolveEffective = deps.resolveEffective ?? settingsResolver(deps.env ?? {});
    registerMissionReads(methods, {
      resolve: deps.resolveSettings ?? effectiveSettingsResolver(deps.env ?? {}),
      env: { ...(deps.env ?? {}) },
      logger,
    });
    let attendance: Attendance | null = null;
    let liveView: LiveViewRelay | null = null;
    const relay = new RunRelay({
      runsRoot: runsRoot(),
      logger,
      onAttach: (runId) => {
        attendance?.attached(runId);
        liveView?.runAttached(runId);
      },
      onLiveEvent: (runId, seq, event) => attendance?.forward(runId, seq, event),
      onDetach: (runId) => liveView?.runDetached(runId),
    });
    relay.register(methods);
    liveView = new LiveViewRelay({ runs: relay, logger });
    liveView.register(methods);
    attendance = new Attendance({
      broadcast: (count) => relay.sendToWorkers({ type: 'attendance', count }),
      sendTo: (runId, count) => {
        relay.sendToWorker(runId, { type: 'attendance', count });
      },
      answerLive: (runId, interventionId, decision) =>
        relay.answerIntervention(runId, interventionId, decision),
      now: () => now().getTime(),
      logger,
    });
    attendance.register(methods);
    // FEAT-073: queued items needing review or a duplicate-risk start wait in the Inbox too.
    registerInbox(methods, { invocations: () => store.list() });
    const keychainArg = deps.keychain;
    registerCredentials(methods, {
      env: { ...(deps.env ?? {}) },
      logger,
      ...(keychainArg === undefined ? {} : { keychain: keychainArg }),
    });
    registerOnboarding(methods, {
      logger,
      ...(keychainArg === undefined ? {} : { keychain: () => Promise.resolve(keychainArg) }),
    });
    registerHealth(methods, {
      env: { ...(deps.env ?? {}) },
      logger,
      hostStatus: {
        host_started_at: acquired.started_at,
        env_captured_at: envCapturedAt,
        yantra_version: deps.yantraVersion,
        host_pid: deps.identity.pid,
      },
      ...(deps.probe === undefined ? {} : { probe: deps.probe }),
      ...(keychainArg === undefined ? {} : { keychain: () => Promise.resolve(keychainArg) }),
    });
    attendance.start();
    const attendanceRef = attendance;
    cleanups.push(() => {
      attendanceRef.stop();
    });
    cleanups.push(() => {
      liveView.close();
      relay.close();
    });
    const supervisor = new Supervisor({
      store,
      launchDir: workerLaunchRoot(),
      spawn: (launch) =>
        spawnDetachedWorker({
          launch,
          launchDir: workerLaunchRoot(),
          env: { ...(deps.env ?? {}) },
        }),
      notify: (method, params) => {
        rpc.notify(method, params);
        // Forced-stop reconciliation writes after the worker socket disappears.
        // A state transition is a hint to replay its committed tail as well.
        if (method === 'invocation.changed' && typeof params.run_id === 'string') {
          relay.refresh(params.run_id);
        }
      },
      logger,
      now,
      drift: driftReview(resolveEffective),
      ...(deps.supervisor ?? {}),
    });
    supervisor.register(methods);
    registerDriftReview(methods, {
      store,
      resolve: resolveEffective,
      after: async (record) => await supervisor.reviewed(record),
    });
    cleanups.push(() => {
      supervisor.stopLoop();
    });
    deps.registerMethods?.(methods, core);
    const http = new AppHost({
      assetsRoot: deps.assetsRoot,
      logger,
      routes: [sessionRoute(sessions, () => buildId), artifacts.route, ...(deps.routes ?? [])],
      upgrade: rpc.handleUpgrade,
    });
    const { port } = await http.start();
    cleanups.push(() => http.stop());

    const startedAt = now().toISOString();
    const control = await ControlSocketServer.listen({
      token: acquired.control_token,
      logger,
      issueLaunchCode: () => sessions.issueLaunchCode(),
      status: () => ({
        pid: deps.identity.pid,
        port,
        build_id: buildId,
        yantra_version: deps.yantraVersion,
        started_at: startedAt,
      }),
    });
    cleanups.push(() => control.close());

    const record = await lock.markReady({ port, control_socket: control.address });
    // A failed recovery (a busy slot lock, a damaged record) must not keep the
    // host from serving: it is logged, and the next start or cancel retries it.
    await recoverHost({
      store,
      probe: deps.probe ?? new NodeProcessLivenessProbe(),
      runsRoot: runsRoot(),
      logger,
    }).catch((error: unknown) => {
      logger.warn(
        { reason: error instanceof Error ? error.name : 'unknown' },
        'host recovery failed',
      );
    });
    supervisor.start();
    void supervisor.dequeue();
    const idle = new IdleExit({
      signals: {
        connectedWindows: () => sessions.connectedWindows().length,
        pendingStarts: async () =>
          (await store.list()).some((item) =>
            ['queued', 'reserved', 'spawning'].includes(item.state),
          ),
      },
      onIdle: () => {
        logger.info({}, 'idle exit');
        deps.onIdle?.();
      },
      ...(deps.idleMs === undefined ? {} : { idleMs: deps.idleMs }),
    });
    const idleCheck = setInterval(() => {
      void idle.check();
    }, 5_000);
    idleCheck.unref();
    cleanups.push(() => {
      clearInterval(idleCheck);
      idle.cancel();
    });
    void idle.check();
    logger.info(
      {
        port,
        build_id: buildId,
        yantra_version: deps.yantraVersion,
        env_captured_at: envCapturedAt,
      },
      'host started',
    );
    let stopped = false;
    return {
      ...core,
      port,
      record,
      rpc,
      http,
      control,
      stop: async () => {
        if (stopped) return;
        stopped = true;
        await undo();
        logger.info({}, 'host stopped');
      },
    };
  } catch (error) {
    await undo();
    throw error;
  }
}

/** What a failed host start records for `yantra ui`. */
export interface HostStartFailure {
  readonly pid: number;
  readonly code: string;
  readonly message: string;
  readonly remediation: string;
  readonly at: string;
}

/** Records why this host could not start (owner-only, atomic). */
export async function recordStartFailure(failure: HostStartFailure): Promise<void> {
  await writeFileAtomic(hostStartFailurePath(), `${JSON.stringify(failure)}\n`, { mode: 0o600 });
}

/** Reads the last recorded start failure, if it is `pid`'s. */
export async function readStartFailure(pid: number): Promise<HostStartFailure | null> {
  try {
    const parsed = JSON.parse(await readFile(hostStartFailurePath(), 'utf8')) as HostStartFailure;
    return parsed.pid === pid ? parsed : null;
  } catch {
    return null;
  }
}
