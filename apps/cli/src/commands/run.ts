import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
/**
 * `yantra run <workflow-name>` — executes a saved workflow.
 *
 * Wires the inline executor through the {@link RunOrchestrator} from
 * `@yantra/core/workflow/replay`. The orchestrator handles param resolution,
 * preflight, browser launch, plan execution, output evaluation, synthesis, and
 * report writing; this command is the CLI shell on top of it.
 *
 * A workflow declaring a `synthesis:` block ends in a Brief. **The workflow, not
 * the command line, decides how that Brief is written**: `synthesis.use_llm`
 * (set when the workflow was promoted from a model-authored run) selects the LLM
 * synthesizer; anything else composes the document deterministically, opening no
 * provider session. So `yantra run <name>` reproduces what the workflow was
 * saved as, the way `ask` and `do` need no mode flag to do what they do.
 *
 * `--no-llm` is the escape hatch — it forces the deterministic path even for a
 * workflow that asked for a model — and mirrors the same flag on `ask` and
 * `research`. The shared `--provider` / `--model` / `--thinking` /
 * `--auth-secret` surface picks *which* model, exactly as on the agentic
 * commands.
 *
 * @example
 *   yantra run bank-statement --params month=2026-04
 *   yantra run bank-statement --params-file ./params.yaml
 *   yantra run bank-statement --json
 *   yantra run quarterly-report --model claude-sonnet-5
 *   yantra run quarterly-report --no-llm
 */

import { PiAgentProvider } from '@yantra/agent';
import {
  ResourceBusyError,
  RunEventLogError,
  BrowserInstallOfferDeclinedError,
  BrowserManagedInstallError,
  type EffectivePreferences,
} from '@yantra/core';
import type { BriefRunArtifacts, RunRequest } from '@yantra/core/workflow/replay';
import { exitCodeFor, taskOutcomeForReplay } from '@yantra/core/workflow/replay';
import type { Brief } from '@yantra/protocol';
import { COMMAND_REGISTRY, OUTCOME_LABELS, validateBrief } from '@yantra/protocol';
import { type Command } from 'commander';

import { createTerminalContext } from '../adapters/terminal/terminal-adapter.js';
import {
  resolveAgentInvocation,
  type AgentInvocationDependencies,
  type AgentInvocation,
  type AgentOptions,
} from '../agent-options.js';
import {
  resolveBrowserSelectionOverride,
  type BrowserSelectionOptions,
} from '../browser-options.js';
import type { CommandContext, CommandResult, ExitCode } from '../context/command-context.js';
import { replayContent } from '../context/replay-content.js';
import type { ReplayRuntimeDependencies } from '../context/replay-runtime.js';
import { resourceOptions } from '../context/resource-options.js';
import { draftRunReceipt } from '../context/run-receipt.js';
import { recordTaskHistory } from '../history.js';
import { createRegisteredCommand } from '../registry/build-command-tree.js';
import { handler, type Handler, type HandlerArgs } from '../registry/handler.js';
import { TerminalRenderer } from '../render/terminal.js';
import type { ConnectorRenderOpts } from '../render/types.js';
import {
  createLiveRunEvents,
  finishRunEvents,
  liveRenderOpts,
  warningEvent,
} from '../run-event-output.js';
import { buildOrchestratorRuntime, makeStderrLogger } from '../runtime.js';
import { createSynthesisLlm } from '../synthesis-llm.js';

interface RunOptions extends AgentOptions, BrowserSelectionOptions {
  readonly params?: string[];
  readonly paramsFile?: string;
  readonly json?: boolean;
  readonly debug?: boolean;
  /**
   * `--no-llm`; commander stores it as `llm: false`. Undefined (the default)
   * leaves the decision to the workflow's `synthesis.use_llm`.
   */
  readonly llm?: boolean;
  /** Registered only to provide a pointed unsupported-surface error. */
  readonly template?: string;
  readonly open?: boolean;
}

function parseParams(raw: readonly string[] | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of raw ?? []) {
    const eqIdx = entry.indexOf('=');
    if (eqIdx === -1) {
      throw new Error(`Invalid --params "${entry}": expected key=value`);
    }
    out[entry.slice(0, eqIdx)] = entry.slice(eqIdx + 1);
  }
  return out;
}

export function makeRunCommand(): Command {
  return createRegisteredCommand('run', { run: handler(runHandler) });
}

export function makeRunHandler(
  dependencies?: ReplayRuntimeDependencies,
  context?: CommandContext,
): Handler {
  return handler((args: HandlerArgs, options: RunOptions, command: Command) =>
    runHandler(args, options, command, context, dependencies),
  );
}

/** `yantra run <workflow-name>`: bound to the `run` registry entry. */
export async function runHandler(
  args: HandlerArgs,
  options: RunOptions,
  command?: Command,
  context: CommandContext = createTerminalContext(),
  dependencies: ReplayRuntimeDependencies = {},
): Promise<CommandResult> {
  const [workflowName] = args as readonly [string];
  const entry = COMMAND_REGISTRY.commands.find((e) => e.id === 'run');
  if (entry?.kind === 'leaf' && command) context.settings.bind(entry, command);

  if (options.template !== undefined) {
    context.output.stderr.write(
      'templates are not yet supported on run; see docs/features/report-templates.md\n',
    );
    return { exitCode: 1 as ExitCode };
  }
  const logger = makeStderrLogger(options.debug === true, context.output.stderr);
  logger.info({ workflowName }, 'yantra run: starting');
  let closeRuntime = (): void => undefined;

  let params: Record<string, string>;
  try {
    params = parseParams(options.params);
  } catch (err) {
    context.output.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    return {
      exitCode: (err instanceof BrowserInstallOfferDeclinedError
        ? 4
        : err instanceof BrowserManagedInstallError
          ? 3
          : 1) as ExitCode,
    };
  }

  // Resolved BEFORE the try block for the same reason as the model wiring
  // below: a conflicting `--browser` pair is a validation failure, not an
  // execution error reported after a run directory already exists.
  let browserSelection;
  try {
    browserSelection = resolveBrowserSelectionOverride(options);
  } catch (err) {
    context.output.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    return { exitCode: 1 as ExitCode };
  }

  // Resolved BEFORE the try block so a bad `--provider`/`--model` stays a
  // validation failure (exit 1) rather than being reported as an execution
  // error after a run directory already exists — the `ask` precedent.
  let wiring: RunSynthesisWiring;
  try {
    wiring = await resolveRunSynthesis(
      options,
      context.settings.env(),
      await context.settings.preferences(),
    );
  } catch (err) {
    context.output.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    return { exitCode: 1 as ExitCode };
  }
  const { selection } = wiring;
  // FEAT-063: the run's event stream, created before the run exists so its
  // advisories print first; the orchestrator opens it with the run directory.
  const runEvents = createLiveRunEvents(liveRenderOpts(context, options.json === true));
  if (wiring.reason === 'unavailable' && wiring.unavailableModel !== undefined) {
    runEvents.emit(
      warningEvent(
        'command',
        `model ${wiring.unavailableModel.provider}/${wiring.unavailableModel.id} is unavailable because no credential resolved; ` +
          'configure provider auth or pass --auth-secret <ref>; using deterministic replay synthesis',
      ),
    );
  }

  try {
    // Interactive TTY runs can prompt for consent in-process; `--json` and
    // non-TTY surfaces stay fail-closed (no gateway) so they never
    // self-authorize a confirmable step (plan §6).
    const interactive = context.isInteractive({ json: options.json === true });
    const runtime = await (dependencies.build ?? buildOrchestratorRuntime)({
      logger,
      ...(context.liveView === undefined ? {} : { liveView: context.liveView }),
      confirmationGateway: context.gateways.confirmation(interactive),
      browser: {
        resourceLockOptions: resourceOptions(context, 'run'),
        installOfferGateway: context.gateways.installOffer(interactive),
        ...(browserSelection === undefined ? {} : { selection: browserSelection }),
      },
      // The stage is always wired for `run`, so a workflow declaring
      // `synthesis:` always gets a Brief. The *strategy* is the workflow's
      // call: the port below is only ever built for a workflow whose
      // `synthesis.use_llm` is set, so an ordinary replay opens no session.
      synthesis: {
        noLlm: wiring.noLlm,
        llm:
          selection === null
            ? null
            : ({ runId, runDir }) =>
                createSynthesisLlm({
                  // Zero tools: the session is a pure completion endpoint.
                  provider: new PiAgentProvider(),
                  model: selection.model,
                  auth: selection.auth,
                  runId,
                  runDir,
                  cwd: context.cwd,
                  logger,
                }),
      },
    });
    const { orchestrator } = runtime;
    closeRuntime = runtime.close;

    const request: RunRequest =
      options.paramsFile === undefined
        ? {
            workflowName,
            params,
            budgets: {},
            json: options.json === true,
            debug: options.debug === true,
          }
        : {
            workflowName,
            params,
            paramsFile: resolve(context.cwd, options.paramsFile),
            budgets: {},
            json: options.json === true,
            debug: options.debug === true,
          };

    const receipt = await draftRunReceipt(context, ['run'], {
      ...(selection === null ? {} : { agent: selection }),
      ...(browserSelection === undefined ? {} : { browser: browserSelection }),
      content: await replayContent(
        workflowName,
        options.paramsFile === undefined ? undefined : resolve(context.cwd, options.paramsFile),
      ),
    });
    const outcome = await orchestrator.run({ ...request, receipt, runEvents });

    // Record the completed run into the history index (best-effort — the
    // index is an optional cache and must never fail a run).
    if (typeof outcome.runId === 'string' && outcome.runId.length > 0) {
      await (dependencies.recordHistory ?? recordTaskHistory)(outcome.runId);
    }

    // A run that synthesized a Brief has a real document to show; reading it
    // back from the artifact the stage just wrote keeps the outcome type
    // serializable for `--json`.
    const briefArtifacts = outcome.kind === 'success' ? outcome.brief : undefined;
    const brief = briefArtifacts === undefined ? null : await readBrief(briefArtifacts);

    // FEAT-054: the same outcome words as the agentic commands; exit codes
    // and behavior are unchanged.
    const taskOutcome = taskOutcomeForReplay(outcome);
    if (options.json === true) {
      const record = { ...outcome, task_outcome: taskOutcome };
      context.output.json(brief === null ? record : { ...record, briefDocument: brief }, {
        indent: 2,
      });
    } else {
      const icon = outcome.kind === 'success' ? '✓' : outcome.kind === 'aborted' ? '⤺' : '✗';
      context.output.stdout.write(`${icon} Run ${outcome.runId}: ${OUTCOME_LABELS[taskOutcome]}\n`);
      if (outcome.kind === 'success') {
        if (brief === null) {
          context.output.stdout.write(renderOutputs(outcome.outputs));
        } else {
          // The Brief *is* the run's answer — render it the way `ask` does
          // rather than dumping the raw captures it was synthesized from.
          renderBrief(context, brief, briefArtifacts ?? null, options.open === true);
        }
      }
    }

    if (options.open === true && briefArtifacts !== undefined)
      context.openExternal(briefArtifacts.htmlPath);

    closeRuntime();
    const exitCode = exitCodeFor(outcome) as ExitCode;
    finishRunEvents(runEvents, exitCode);
    return { exitCode };
  } catch (err) {
    closeRuntime();
    if (err instanceof ResourceBusyError) {
      finishRunEvents(runEvents, 3);
      throw err;
    }
    const message = err instanceof Error ? err.message : String(err);
    context.output.stderr.write(`Error: ${message}\n`);
    if (options.debug === true && err instanceof Error && err.stack !== undefined) {
      context.output.stderr.write(`${err.stack}\n`);
    }
    // An unopenable run-event log is an environment failure (exit 3).
    const exitCode = (err instanceof RunEventLogError ? 3 : 1) as ExitCode;
    finishRunEvents(runEvents, exitCode);
    return { exitCode };
  }
}

/**
 * The Synthesize-stage wiring implied by the run's flags.
 *
 * Extracted as a pure function because it encodes the command's central
 * property — **the workflow decides, the flag can only veto** — and that
 * deserves direct test coverage rather than being buried in the command action.
 */
export interface RunSynthesisWiring {
  /**
   * True when the user vetoed the model (`--no-llm` / `LLM_PROVIDER=none`).
   * A veto only: `false` does not mean a model *will* be used, it means the
   * workflow's `synthesis.use_llm` is allowed to decide.
   */
  readonly noLlm: boolean;
  /**
   * The resolved provider session coordinates, or null when the user vetoed the
   * model. These are *coordinates only* — the adapter is constructed lazily, and
   * only for a workflow that declared `synthesis.use_llm`.
   */
  readonly selection: Extract<AgentInvocation, { readonly mode: 'llm' }> | null;
  /** Why deterministic synthesis was selected, when applicable. */
  readonly reason?: Extract<AgentInvocation, { readonly mode: 'no-llm' }>['reason'];
  readonly unavailableModel?: Extract<AgentInvocation, { readonly reason: 'unavailable' }>['model'];
}

/**
 * Resolves whether this run may use a model, and with what coordinates.
 *
 * Resolution happens before execution starts so an invalid `--provider` or
 * `--model` is a *validation* failure (exit 1), matching `ask` — which resolves
 * the same surface up front for the same reason. Resolving is pure: it reads
 * flags and environment, contacts nothing, and opens no session.
 *
 * @param options - The parsed `run` flags.
 * @param env - Process environment, consulted for `YANTRA_AGENT_*` defaults and
 *   the `LLM_PROVIDER=none` opt-out that `ask` and `research` already honor.
 * @returns The wiring; `selection` is null exactly when the model was vetoed.
 * @throws CommanderError (exit code 1) on an invalid provider/model/auth
 *   reference, unless the model was vetoed (nothing to validate then).
 */
export async function resolveRunSynthesis(
  options: RunOptions,
  env: NodeJS.ProcessEnv,
  prefs: EffectivePreferences = new Map(),
  dependencies: AgentInvocationDependencies = {},
): Promise<RunSynthesisWiring> {
  const invocation = await resolveAgentInvocation('run', options, env, prefs, dependencies);
  if (invocation.mode === 'llm') return { noLlm: false, selection: invocation };
  return invocation.reason === 'unavailable'
    ? {
        noLlm: true,
        selection: null,
        reason: invocation.reason,
        unavailableModel: invocation.model,
      }
    : { noLlm: true, selection: null, reason: invocation.reason };
}

/**
 * Reads back the Brief the Synthesize stage just wrote.
 *
 * Best-effort and validated: a missing or malformed `brief.json` falls back to
 * the ordinary outputs rendering rather than failing a run that already
 * succeeded.
 */
async function readBrief(artifacts: BriefRunArtifacts): Promise<Brief | null> {
  try {
    const parsed = validateBrief(JSON.parse(await readFile(artifacts.jsonPath, 'utf8')));
    return parsed.isOk ? parsed.value : null;
  } catch {
    return null;
  }
}

/** Renders a Brief through the same connector dispatch `ask` uses. */
function renderBrief(
  context: CommandContext,
  brief: Brief,
  artifacts: BriefRunArtifacts | null,
  opened = false,
): void {
  const io = context.connector(new TerminalRenderer());
  const opts: ConnectorRenderOpts = {
    json: false,
    debug: false,
    noColor: context.settings.env().NO_COLOR !== undefined,
    stream: context.output.stdout,
    errStream: context.output.stderr,
    briefDetail: 'standard',
    briefFormat: 'terminal',
    suppressOpenHint: opened,
    ...(context.output.columns === null ? {} : { width: context.output.columns }),
  };

  io.renderResult({ kind: 'brief', brief, artifacts }, opts);
}

/** Longest output body shown inline; the rest is in the run's `outputs.json`. */
const MAX_OUTPUT_CHARS = 4_000;

/**
 * Renders a successful run's outputs beneath the status line.
 *
 * A run that completes and prints only `✓ Run <id>: fulfilled` is
 * indistinguishable from one that did nothing — the whole point of replaying a
 * workflow is the data it collects, and until now that data was reachable only
 * by opening `outputs.json` or re-running with `--json`.
 *
 * Long values are truncated with a pointer to the full artifact rather than
 * flooding the terminal; `--json` remains the lossless surface for scripting.
 */
export function renderOutputs(outputs: Readonly<Record<string, unknown>>): string {
  const entries = Object.entries(outputs);
  if (entries.length === 0) {
    return (
      '\nThis workflow declares no outputs, so the run captured nothing to show.\n' +
      'Add an `extract` step (or re-save the workflow with `yantra do --save-as`) to collect data.\n' +
      'To end the run with a synthesized Brief instead, add a `synthesis:` block naming the\n' +
      'question it should answer.\n'
    );
  }
  const lines: string[] = [''];
  for (const [name, value] of entries) {
    const rendered = renderOutputValue(value);
    const truncated =
      rendered.length > MAX_OUTPUT_CHARS
        ? `${rendered.slice(0, MAX_OUTPUT_CHARS)}\n… truncated — see outputs.json for the full value`
        : rendered;
    lines.push(`${name}:`);
    for (const line of truncated.split('\n')) lines.push(`  ${line}`);
    lines.push('');
  }
  return lines.join('\n');
}

function renderOutputValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return value.toString();
  }
  // Objects, arrays, and anything else an extraction can produce. `JSON.stringify`
  // rather than `String(value)`, which renders every object as `[object Object]`.
  return JSON.stringify(value, null, 2) ?? String(typeof value);
}
