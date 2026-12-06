/**
 * `yantra doctor` — diagnoses the user's environment.
 *
 * v1 layers a few new check IDs on top of FEAT-003's v0 probe:
 *
 *   - `keychain.accessible` — round-trip the OS keychain with a probe key.
 *   - `providers.anthropic.api-key` — present in env or keychain.
 *   - `providers.ollama.reachable` — localhost-only HEAD probe with 1s timeout.
 *   - `search.tavily.api-key` / `search.brave.api-key` — keychain presence (warn-only).
 *   - `search.provider` — the provider a run would actually use (FEAT-050):
 *     ok for a keyed API provider, warn for a scraped one, error when the
 *     configured selection cannot resolve. Planned, never built: no browser.
 *   - `filesystem.disk-space` — warn under 500 MB free in the data dir.
 *
 * The probe is non-destructive; `--fix` is intentionally not implemented in
 * MVP to keep the doctor command boring and safe (memory.md §General).
 *
 * Doctor reports the health of *stored* state. Its option surface is therefore
 * narrow on purpose: the model-selection flags (`--provider`, `--model`,
 * `--thinking`, `--auth-secret`) because they choose what the credential check
 * probes and what `--agent-smoke` targets, plus `--no-llm`. Per-run budget
 * flags and `--no-screenshots` are not registered — doctor spends no budget
 * and captures no pixels, and a flag a command cannot honor is a dead control,
 * not shared vocabulary. Budgets stored in the environment or `profile.yaml`
 * are still validated by the `agent.budgets` check.
 *
 * `--agent-smoke` (FEAT-022) runs a LIVE agent provider
 * smoke instead of the offline checks: it opens a real Pi session against
 * the pinned Yantra environment, invokes the registered `status` tool once,
 * streams the normalized events, persists the session under
 * `runs/<run-id>/agent/`, and closes cleanly. Missing credentials exit with
 * the typed `AGENT_AUTH_UNAVAILABLE` error (exit 3) — never a null client.
 * Both modes honor `--json`.
 */

import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import {
  AgentAuthUnavailableError,
  AgentStartupError,
  runAgentDiagnostics,
  runAgentSmoke,
  type AgentEvent,
} from '@yantra/agent';
import {
  writeExecutionReceipt,
  cacheDir,
  createKeychainProvider,
  dataDir,
  doctor as runCoreDoctor,
  loadConfig,
  loadSearchConfig,
  planSearchProvider,
  resolveSearchCredential,
  searchKeyProbe,
  type KeychainProvider,
  runsRoot,
  storageDirSources,
  writeFileAtomic,
} from '@yantra/core';
import { formatRunId } from '@yantra/core/workflow/replay';
import {
  COMMAND_REGISTRY,
  PROTOCOL_VERSION,
  honorsAbort as abortHonored,
  type DoctorCheckId,
} from '@yantra/protocol';
import { type Command, CommanderError } from 'commander';

import {
  createTerminalContext,
  type TerminalOptions,
} from '../adapters/terminal/terminal-adapter.js';
import {
  resolveAgentInvocation,
  type AgentInvocation,
  type AgentModelOptions,
  type NoLlmOption,
} from '../agent-options.js';
import { buildRenderOpts } from '../connector-io.js';
import type { ConnectorIO } from '../connector-io.js';
import type { CommandContext } from '../context/command-context.js';
import { commandFlags } from '../context/flags.js';
import { draftRunReceipt } from '../context/run-receipt.js';
import { noLlmReason } from '../global-flags.js';
import { loadEffectivePreferences } from '../preferences.js';
import { createRegisteredCommand } from '../registry/build-command-tree.js';
import { handler, type Handler, type HandlerArgs } from '../registry/handler.js';
import { JSONRenderer } from '../render/json.js';
import { TerminalRenderer } from '../render/terminal.js';
import type {
  ConnectorRenderOpts,
  DoctorRenderResult,
  DoctorSmokeRenderResult,
} from '../render/types.js';

/**
 * Doctor registers the model-selection vocabulary and the deterministic
 * negation, and deliberately not the per-run budget flags or
 * `--no-screenshots`: it never spends a budget and never captures a pixel, so
 * offering to set either would be a control with nothing behind it. Stored
 * budget settings are still *checked* — see `agent.budgets`.
 */

interface DoctorOptions extends AgentModelOptions, NoLlmOption {
  readonly json?: boolean;
  readonly refresh?: boolean;
  readonly agentSmoke?: boolean;
}

type LlmAgentInvocation = Extract<AgentInvocation, { readonly mode: 'llm' }>;

/** Injectable boundaries used by the command regression tests. */
export interface DoctorRuntime {
  readonly env: NodeJS.ProcessEnv;
  readonly stdout: NodeJS.WritableStream;
  readonly stderr: NodeJS.WritableStream;
  readonly isTty: boolean;
  readonly coreDoctor: typeof runCoreDoctor;
  readonly agentDiagnostics: typeof runAgentDiagnostics;
  readonly loadPreferences: typeof loadEffectivePreferences;
  readonly smoke: typeof runAgentSmoke;
  readonly runsRoot: typeof runsRoot;
  /** The OS keychain the credential and search-provider checks read. */
  readonly keychain: () => Promise<KeychainProvider>;
  /** The loaded `search:` configuration the provider check plans from. */
  readonly searchConfig: typeof loadSearchConfig;
}

export const CHECK_TITLES = {
  'browser.selection': 'Effective browser selection',
  'browser.compatibility': 'Browser passes required capabilities',
  'browser.managed': 'Yantra-managed browser storage',
  'datadir.writable': 'Yantra data directory writable',
  'datadir.permissions': 'Yantra data directory permissions safe',
  'cachedir.writable': 'Cache directory writable',
  'keychain.reachable': 'OS keychain reachable',
  'indexdb.writable': 'Local SQLite index writable',
  'agent.model': 'Agent model selection',
  'agent.credentials': 'Agent credential availability',
  'agent.budgets': 'Agent runtime budgets',
  'config.valid': 'Configuration schema valid',
  'paths.resolved': 'Storage paths resolved',
  'ethics.robots': 'Robots policy',
  'search.tavily.api-key': 'Tavily API key',
  'search.brave.api-key': 'Brave API key',
  'search.provider': 'Search provider',
} as const satisfies Record<DoctorCheckId, string>;

export interface DoctorCollectOptions extends AgentModelOptions, NoLlmOption {
  readonly refresh?: boolean;
  readonly preferences?: Awaited<ReturnType<typeof loadEffectivePreferences>>;
}

/**
 * Collects all offline doctor checks (core, agent diagnostics, configuration)
 * and projects them into the structured {@link DoctorRenderResult} shape.
 */
export async function collectDoctorResult(
  runtime: DoctorRuntime,
  options: DoctorCollectOptions = {},
): Promise<DoctorRenderResult> {
  const preferences = options.preferences ?? (await runtime.loadPreferences());
  // `--no-llm` (or `LLM_PROVIDER=none`) selects the deterministic path, so
  // the agent checks report that selection rather than silently probing
  // for a model and credential that this invocation would never use.
  const deterministic = noLlmReason(options, runtime.env);
  const [report, agentChecks, configChecks] = await Promise.all([
    runtime.coreDoctor({ refresh: options.refresh === true }),
    runtime.agentDiagnostics(runtime.env, preferences, {
      ...options,
      ...(deterministic === null ? {} : { noLlm: deterministic }),
    }),
    runConfigurationChecks(runtime),
  ]);
  const checks = [...report.checks, ...agentChecks, ...configChecks];
  const titles: Readonly<Record<string, string>> = CHECK_TITLES;

  return {
    checks: checks.map((check) => ({
      id: check.id,
      title: titles[check.id] ?? check.id,
      status: check.status === 'error' ? 'fail' : check.status,
      summary: check.message,
      ...(check.fixHint !== null ? { remediation: check.fixHint } : {}),
      // The app's engineered fixes match on these (FEAT-073 TASK-013).
      ...(check.details !== undefined && Object.keys(check.details).length > 0
        ? { details: { ...check.details } }
        : {}),
    })),
    overall: checks.some((check) => check.status === 'error')
      ? 'fail'
      : checks.some((check) => check.status === 'warn')
        ? 'warn'
        : 'ok',
    version: PROTOCOL_VERSION,
    platform: process.platform,
    nodeVersion: process.versions.node,
    ...browserProvenance(report.checks),
    ...searchProvenance(configChecks),
  };
}

export function makeDoctorCommand(runtime?: Partial<DoctorRuntime> & TerminalOptions): Command {
  return createRegisteredCommand('doctor', { doctor: makeDoctorHandler(runtime) });
}

/** The `doctor` handler over an injectable runtime, bound to the `doctor` registry entry. */
export function makeDoctorHandler(
  runtime?: Partial<DoctorRuntime> & TerminalOptions,
  context: CommandContext = createTerminalContext(runtime),
): Handler {
  const resolved = doctorRuntime(context, runtime);
  let honorsAbort = false;
  const bound = handler(
    async (_args: HandlerArgs, options: DoctorOptions, command: Command): Promise<void> => {
      // One rule with the app's Stop wording (protocol ABORT_RULES).
      honorsAbort = abortHonored('doctor', {
        options: { agentSmoke: options.agentSmoke === true },
        arguments: {},
      });
      const entry = COMMAND_REGISTRY.commands.find((e) => e.id === 'doctor');
      if (entry?.kind === 'leaf') context.settings.bind(entry, command);
      const preferences = await resolved.loadPreferences();
      context.settings.usePreferences(preferences);
      const flags = commandFlags(context, options);
      // A worker must deliver the smoke envelope even when invoked from the app without --json.
      const isJson =
        options.json === true ||
        flags.json ||
        (context.surface === 'worker' && options.agentSmoke === true);
      const renderer = isJson ? new JSONRenderer() : new TerminalRenderer();
      const connector = context.connector(renderer);
      const renderOpts = buildRenderOpts(
        { ...flags, json: isJson },
        { stdout: resolved.stdout, stderr: resolved.stderr },
      );

      if (options.agentSmoke === true) {
        const agent = await resolveAgentInvocation('doctor', options, resolved.env, preferences);
        if (agent.mode === 'no-llm') {
          if (agent.reason === 'unavailable') {
            const error = new AgentAuthUnavailableError(
              agent.model.provider,
              'managed store, provider environment, runtime-key reference',
              'Set the provider API key, seed managed auth, or pass --auth-secret <ref>.',
            );
            resolved.stderr.write(`${error.code}: ${error.message}\n`);
            throw new CommanderError(3, error.code, error.message);
          }
          // Name the layer that actually selected the deterministic path;
          // telling someone to remove a flag they never typed sends them
          // looking for the wrong thing.
          const message =
            agent.reason === 'flag'
              ? '`doctor --agent-smoke` requires an LLM; remove --no-llm.'
              : '`doctor --agent-smoke` requires an LLM; unset LLM_PROVIDER=none.';
          resolved.stderr.write(`${message}\n`);
          throw new CommanderError(1, 'yantra.doctor.llm-required', message);
        }
        await runAgentSmokeCommand(agent, resolved, connector, renderOpts, context);
        return;
      }

      try {
        const result = await collectDoctorResult(resolved, {
          ...options,
          preferences,
        });

        connector.renderResult({ kind: 'doctor', result }, renderOpts);
        if (result.overall === 'fail') {
          throw new CommanderError(3, 'yantra.doctor.failed', 'Environment checks failed.');
        }
      } catch (err) {
        if (err instanceof CommanderError) throw err;
        const message = err instanceof Error ? err.message : String(err);
        resolved.stderr.write(`Error: ${message}\n`);
        throw new CommanderError(3, 'yantra.doctor.failed', message);
      }
    },
  );
  return Object.defineProperty(bound, 'honorsAbort', { get: () => honorsAbort });
}

type CompatibilityLabel = NonNullable<DoctorRenderResult['browser']>['compatibility'];

/** Maps the core check's state plus pairing onto the one label the CLI renders. */
function compatibilityLabel(
  state: string | undefined,
  pairing: string | undefined,
): CompatibilityLabel {
  if (state === 'passed') {
    return pairing === 'tested' ? 'tested' : 'capability-checked';
  }
  if (state === 'stale' || state === 'failed') return state;
  return 'unverified';
}

/**
 * Projects the three browser checks into one provenance block.
 *
 * Reads the structured `details` the core checks already carry rather than
 * re-deriving anything, so the terminal, `--json`, and `yantra browser list` all
 * describe the same effective browser.
 */
function browserProvenance(
  checks: readonly {
    readonly id: string;
    readonly details: Readonly<Record<string, unknown>>;
    readonly fixHint: string | null;
  }[],
): Pick<DoctorRenderResult, 'browser'> {
  const selection = checks.find((check) => check.id === 'browser.selection');
  const compatibility = checks.find((check) => check.id === 'browser.compatibility');
  const managed = checks.find((check) => check.id === 'browser.managed');
  if (selection === undefined || managed === undefined) return {};

  const text = (value: unknown): string | undefined =>
    typeof value === 'string' && value.length > 0 ? value : undefined;
  const count = (value: unknown): number => (typeof value === 'number' ? value : 0);

  const ownership = text(selection.details.ownership);
  const remediation = selection.fixHint ?? compatibility?.fixHint ?? managed.fixHint;

  return {
    browser: {
      source: text(selection.details.source) ?? text(selection.details.selection) ?? 'auto',
      origin:
        (text(selection.details.selectionOrigin) as
          'invocation' | 'config' | 'default' | undefined) ?? 'default',
      ...(ownership === 'managed' || ownership === 'external' ? { ownership } : {}),
      ...(text(selection.details.path) === undefined
        ? {}
        : { executablePath: text(selection.details.path)! }),
      ...(text(selection.details.version) === undefined
        ? {}
        : { browserVersion: text(selection.details.version)! }),
      // `passed` carries the pairing, which is what the user reads; every other
      // state is reported as itself so `unverified` and `stale` stay honest.
      compatibility: compatibilityLabel(
        text(compatibility?.details.compatibility),
        text(compatibility?.details.pairing),
      ),
      managedRoot: text(managed.details.managedRoot) ?? '',
      managedBuild: text(managed.details.buildId) ?? null,
      orphanCount: count(managed.details.orphanCount),
      reclaimableBytes: count(managed.details.reclaimableBytes),
      alternatives: Array.isArray(selection.details.alternatives)
        ? (selection.details.alternatives as readonly string[])
        : [],
      ...(remediation === null || remediation === undefined ? {} : { remediation }),
    },
  };
}

/**
 * Promotes the search-provider selection out of its check, as the browser
 * block is, so `--json` consumers read `{ provider, kind, via }` directly.
 * Absent when the selection could not be planned.
 */
function searchProvenance(
  checks: readonly ConfigurationDoctorCheck[],
): Pick<DoctorRenderResult, 'search'> {
  const check = checks.find((entry) => entry.id === 'search.provider');
  const { provider, kind, via } = check?.details ?? {};
  if (
    typeof provider !== 'string' ||
    (kind !== 'api' && kind !== 'scrape') ||
    (via !== 'flag' && via !== 'env' && via !== 'config' && via !== 'auto')
  ) {
    return {};
  }
  return { search: { provider, kind, via } };
}

/** The fix hint for a run that will search through a scraped provider. */
export const SCRAPED_SEARCH_FIX_HINT =
  'Run `yantra secret set tavily.api_key` or `yantra secret set brave.api_key` to use a keyed provider.';

interface ConfigurationDoctorCheck {
  readonly id:
    | 'config.valid'
    | 'paths.resolved'
    | 'ethics.robots'
    | 'search.tavily.api-key'
    | 'search.brave.api-key'
    | 'search.provider';
  readonly status: 'ok' | 'warn' | 'error';
  readonly message: string;
  readonly details: Readonly<Record<string, unknown>>;
  readonly fixHint: string | null;
}

async function runConfigurationChecks(
  runtime: DoctorRuntime,
): Promise<readonly ConfigurationDoctorCheck[]> {
  const env = runtime.env;
  const loaded = await loadConfig();
  if (!loaded.isOk) {
    return [
      {
        id: 'config.valid',
        status: 'error',
        message: loaded.error.message,
        details: { issues: loaded.error.issues.map((issue) => issue.keyPath) },
        fixHint: 'Run `yantra config validate`, correct the named keys, and retry.',
      },
    ];
  }

  const sources = storageDirSources();
  const checks: ConfigurationDoctorCheck[] = [
    {
      id: 'config.valid',
      status: 'ok',
      message: 'Configuration is schema-valid.',
      details: {},
      fixHint: null,
    },
    {
      id: 'paths.resolved',
      status: 'ok',
      message: `Storage paths: data=${dataDir()} (${sources.dataSource}), cache=${cacheDir()} (${sources.cacheSource}).`,
      details: {
        dataDir: dataDir(),
        dataSource: sources.dataSource,
        cacheDir: cacheDir(),
        cacheSource: sources.cacheSource,
      },
      fixHint: null,
    },
    {
      id: 'ethics.robots',
      status: 'ok',
      message: `Robots policy is ${loaded.value.ethics.robots_enabled ? 'enabled' : 'disabled'}.`,
      details: { enabled: loaded.value.ethics.robots_enabled },
      fixHint: null,
    },
  ];

  let keychain: KeychainProvider | null;
  try {
    keychain = await runtime.keychain();
  } catch {
    // swallow-ok: an unreachable keychain reads as "no key"; keychain.reachable reports it.
    keychain = null;
  }
  for (const provider of ['tavily', 'brave'] as const) {
    let source: 'env' | 'keychain' | 'absent' = 'absent';
    if (keychain) {
      try {
        const credential = await resolveSearchCredential(provider, keychain, undefined, env);
        source = credential?.source ?? 'absent';
      } catch {
        source = 'absent';
      }
    }
    checks.push({
      id: `search.${provider}.api-key`,
      status: source === 'absent' ? 'warn' : 'ok',
      message:
        source === 'absent'
          ? `No ${provider} API key is available.`
          : `${provider} API key is present (source: ${source}).`,
      details: { source },
      fixHint:
        source === 'absent'
          ? `Run \`yantra secret set ${provider}.api_key\` or configure an \${env:NAME} reference.`
          : null,
    });
  }
  checks.push(await searchProviderCheck(runtime, keychain));
  return checks;
}

/**
 * Which search provider a run would use, planned by the same grammar runs use
 * and never built, so no browser starts (FEAT-050, subsumes TODO line 121).
 */
async function searchProviderCheck(
  runtime: DoctorRuntime,
  keychain: KeychainProvider | null,
): Promise<ConfigurationDoctorCheck> {
  const plan = await planSearchProvider({
    env: runtime.env,
    config: await runtime.searchConfig(),
    hasKey:
      keychain === null
        ? () => Promise.resolve(false)
        : searchKeyProbe(keychain, { env: runtime.env }),
  });
  if (plan instanceof Error) {
    return {
      id: 'search.provider',
      status: 'error',
      message: plan.message,
      details: { code: plan.context.code ?? 'unknown' },
      fixHint: null,
    };
  }
  const details = { provider: plan.name, kind: plan.kind, via: plan.via };
  if (plan.kind === 'api') {
    return {
      id: 'search.provider',
      status: 'ok',
      message: `Searches will use ${plan.name}, a keyed API provider (selected via ${plan.via}).`,
      details,
      fixHint: null,
    };
  }
  return {
    id: 'search.provider',
    status: 'warn',
    message:
      `Searches will use ${plan.name}, a scraped provider, which Yantra serializes and stops at ` +
      'the first challenge, so results may be limited.',
    details,
    fixHint: SCRAPED_SEARCH_FIX_HINT,
  };
}

/**
 * Live agent provider smoke (FEAT-022). Exit codes: 0 = session opened,
 * `status` tool round-tripped, clean close; 3 = typed startup/environment
 * failure; 130 = aborted via Ctrl+C (clean teardown).
 *
 * Terminal mode streams normalized events as they arrive and then renders a
 * summary. `--json` suppresses the stream and the progress lines and emits one
 * `doctor_smoke` object, so the mode is machine-readable like every other
 * `--json` surface rather than silently falling back to prose.
 */
async function runAgentSmokeCommand(
  agent: LlmAgentInvocation,
  runtime: DoctorRuntime,
  connector: ConnectorIO,
  renderOpts: ConnectorRenderOpts,
  context: CommandContext,
): Promise<void> {
  const { provider, id: modelId } = agent.model;
  const streaming = !renderOpts.json;
  const started = new Date();
  const worker = context.surface === 'worker';
  const runId = worker
    ? formatRunId(started, 'doctor-smoke', randomUUID().slice(0, 8))
    : `agent-smoke-${started.toISOString().replace(/[:.]/g, '-')}`;
  const runDir = join(runtime.runsRoot(), runId);

  async function recordOutcome(outcome: DoctorSmokeRenderResult['outcome']): Promise<void> {
    if (!worker) return;
    const ended = new Date();
    await writeFileAtomic(
      join(runDir, 'manifest.json'),
      JSON.stringify({
        runId,
        workflowName: 'doctor-smoke',
        startedAt: started.toISOString(),
        endedAt: ended.toISOString(),
        durationMs: ended.getTime() - started.getTime(),
        status: outcome === 'passed' ? 'completed' : outcome,
      }),
    );
  }
  await mkdir(runDir, { recursive: true, mode: 0o700 });
  await writeExecutionReceipt(runDir, await draftRunReceipt(context, ['doctor'], { agent }));

  const piAuthPath = await readPiAuthPathOptIn();

  const onSigint = (): void => {
    if (streaming) runtime.stdout.write('\nAborting agent smoke (Ctrl+C)...\n');
  };
  context.signal.addEventListener('abort', onSigint, { once: true });

  if (streaming) {
    runtime.stdout.write(`Agent smoke: ${provider}/${modelId}\n`);
    runtime.stdout.write(`Run directory: ${runDir}\n\n`);
  }

  try {
    const keychain = agent.auth.mode === 'runtime-key' ? await createKeychainProvider() : null;
    const report = await runtime.smoke({
      model: agent.model,
      auth: agent.auth,
      runId,
      runDir,
      ...(piAuthPath !== undefined ? { personalPiAuthPath: piAuthPath } : {}),
      ...(keychain === null
        ? {}
        : {
            resolveSecret: async (secretRef: string) => {
              const value = await keychain.get('yantra', secretRef);
              if (value === null) throw new Error(`secret reference "${secretRef}" was not found`);
              return value;
            },
          }),
      signal: context.signal,
      ...(streaming
        ? { onEvent: (event: AgentEvent) => renderSmokeEvent(event, runtime.stdout) }
        : {}),
    });

    const passed = report.result.outcome === 'completed' && report.statusToolInvoked;
    const usage = report.result.usage;
    const result: DoctorSmokeRenderResult = {
      outcome: report.result.outcome === 'aborted' ? 'aborted' : passed ? 'passed' : 'failed',
      provider,
      model: modelId,
      runId,
      runDir,
      sessionId: report.sessionId,
      logPath: report.logPath,
      stopReason: report.result.stopReason,
      statusToolInvoked: report.statusToolInvoked,
      usage: {
        turns: usage.turns,
        ...(usage.inputTokens === undefined ? {} : { inputTokens: usage.inputTokens }),
        ...(usage.outputTokens === undefined ? {} : { outputTokens: usage.outputTokens }),
        ...(usage.costUsd === undefined ? {} : { costUsd: usage.costUsd }),
      },
      environment: {
        agentDir: report.enumeration.agentDir,
        authPath: report.enumeration.authPath,
        modelsPath: report.enumeration.modelsPath,
        settingsSource: report.enumeration.settingsSource,
        extensions: report.enumeration.extensions.length,
        skills: report.enumeration.skills.length,
        prompts: report.enumeration.prompts.length,
        themes: report.enumeration.themes.length,
        contextFiles: report.enumeration.contextFiles.length,
      },
    };
    await recordOutcome(result.outcome);
    connector.renderResult({ kind: 'doctor_smoke', result }, renderOpts);

    if (report.result.outcome === 'aborted') {
      throw new CommanderError(130, 'yantra.doctor.agent-smoke-aborted', 'Agent smoke aborted.');
    }
    if (!passed) {
      runtime.stderr.write(
        streaming
          ? '\nAgent smoke FAILED: see events above.\n'
          : '\nAgent smoke FAILED: see the emitted result.\n',
      );
      throw new CommanderError(3, 'yantra.doctor.agent-smoke-failed', 'Agent smoke failed.');
    }
  } catch (err) {
    if (err instanceof CommanderError) throw err;
    await recordOutcome(context.signal.aborted ? 'aborted' : 'failed');
    if (err instanceof AgentStartupError) {
      runtime.stderr.write(`\n${err.code}: ${err.message}\n`);
    } else {
      runtime.stderr.write(
        `\nAgent smoke error: ${err instanceof Error ? err.message : String(err)}\n`,
      );
    }
    throw new CommanderError(
      3,
      err instanceof AgentStartupError ? err.code : 'yantra.doctor.agent-smoke-failed',
      err instanceof Error ? err.message : String(err),
    );
  } finally {
    context.signal.removeEventListener('abort', onSigint);
  }
}

/** Compact one-line rendering of a normalized agent event. */
function renderSmokeEvent(event: AgentEvent, stream: NodeJS.WritableStream): void {
  switch (event.type) {
    case 'tool_started':
      stream.write(`[tool_started]  ${event.tool} (${event.callId})\n`);
      break;
    case 'tool_finished':
      stream.write(
        `[tool_finished] ${event.tool} (${event.callId}) error=${String(event.isError)}\n`,
      );
      break;
    case 'assistant_text':
      stream.write(event.text);
      break;
    case 'turn_finished':
      stream.write(`\n[turn_finished] turns=${event.usage.turns}\n`);
      break;
    case 'failed':
      stream.write(`[failed] ${event.error.code}: ${event.error.message}\n`);
      break;
  }
}

function doctorRuntime(context: CommandContext, runtime?: Partial<DoctorRuntime>): DoctorRuntime {
  return {
    env: context.settings.env(),
    stdout: context.output.stdout,
    stderr: context.output.stderr,
    isTty: context.isInteractive({}),
    coreDoctor: runtime?.coreDoctor ?? runCoreDoctor,
    agentDiagnostics: runtime?.agentDiagnostics ?? runAgentDiagnostics,
    loadPreferences: runtime?.loadPreferences ?? loadEffectivePreferences,
    smoke: runtime?.smoke ?? runAgentSmoke,
    runsRoot: runtime?.runsRoot ?? runsRoot,
    keychain: runtime?.keychain ?? createKeychainProvider,
    searchConfig: runtime?.searchConfig ?? loadSearchConfig,
  };
}

/**
 * Read the documented `agent.pi_auth_path` opt-in from config.yaml
 * (docs/usage.md). Missing/unreadable config yields undefined —
 * the pinned auth store stays the default.
 */
async function readPiAuthPathOptIn(): Promise<string | undefined> {
  const loaded = await loadConfig();
  return loaded.isOk ? (loaded.value.agent.pi_auth_path ?? undefined) : undefined;
}
