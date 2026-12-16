/**
 * `yantra list [workflows|runs]` — enumerates saved workflows or recent runs.
 *
 * Default target is `runs` (matches the `git log` mental model — most users
 * want to see their recent activity first).
 *
 * @example
 *   yantra list
 *   yantra list workflows
 *   yantra list runs --limit 5
 *   yantra list runs --workflow bank-statement --status failed
 */

import {
  FileWorkflowStore,
  LedgerUnavailableError,
  leasedRunIds,
  queryRunLedger,
  reconcileAll,
  runsRoot,
  workflowsRoot,
  type LedgerKey,
  type Logger,
} from '@yantra/core';
import {
  COMMAND_REGISTRY,
  OUTCOME_ORDER,
  outcomeFlagWord,
  outcomeFromWord,
} from '@yantra/protocol';
import type { Command } from 'commander';

import { createTerminalContext } from '../adapters/terminal/terminal-adapter.js';
import { buildRenderOpts } from '../connector-io.js';
import { CommandFailure, type CommandContext } from '../context/command-context.js';
import { commandFlags } from '../context/flags.js';
import { openHistory } from '../history.js';
import { createRegisteredCommand } from '../registry/build-command-tree.js';
import { handler, type HandlerArgs } from '../registry/handler.js';
import { JSONRenderer } from '../render/json.js';
import { TerminalRenderer } from '../render/terminal.js';
import type { ListItem } from '../render/types.js';
import { makeStderrLogger } from '../runtime.js';

interface ListOptions {
  readonly limit?: string;
  readonly workflow?: string;
  readonly status?: string;
  readonly json?: boolean;
  readonly debug?: boolean;
}

/** The `list` command generated from its registry entry, for direct composition. */
export function makeListCommand(): Command {
  return createRegisteredCommand('list', { list: handler(listHandler) }, COMMAND_REGISTRY);
}

/** `yantra list [target]`: bound to the `list` registry entry. */
export async function listHandler(
  args: HandlerArgs,
  options: ListOptions,
  _command?: Command,
  context: CommandContext = createTerminalContext(),
): Promise<void> {
  const [target] = args as readonly [string];
  const flags = commandFlags(context, options);
  const renderer =
    options.json === true || flags.json ? new JSONRenderer() : new TerminalRenderer();
  const connector = context.connector(renderer);
  const logger: Logger = makeStderrLogger(options.debug === true, context.output.stderr);
  const renderOpts = buildRenderOpts(
    {
      ...flags,
      json: options.json === true || flags.json,
    },
    context.output,
  );

  try {
    if (target !== 'workflows' && target !== 'runs') {
      context.output.stderr.write(`Unknown target "${target}" (expected: workflows | runs)\n`);
      throw new CommandFailure(1, 'yantra.list.failed', '', null, true);
    }

    const { items } = await buildListJson(
      {
        target,
        limit: parseLimit(options.limit),
        ...(options.workflow === undefined ? {} : { workflow: options.workflow }),
        ...(options.status === undefined ? {} : { status: options.status }),
      },
      { logger },
    );
    connector.renderResult({ kind: 'list', items }, renderOpts);
    return;
  } catch (err) {
    if (err instanceof CommandFailure) throw err;

    const message = err instanceof Error ? err.message : String(err);
    logger.error({ err: message }, 'list failed');
    context.output.stderr.write(`Error: ${message}\n`);
    throw new CommandFailure(1, 'yantra.list.failed', '', null, true);
  }
}

/** A position in `startedAt DESC, runId DESC` order; pages continue strictly after it. */
export type ListCursorKey = LedgerKey;

/** What to list. */
export interface ListQuery {
  readonly target: 'runs' | 'workflows';
  readonly limit: number;
  readonly workflow?: string;
  readonly status?: string;
  /** Keyset cursor (runs only). */
  readonly before?: ListCursorKey;
}

/** The items `list --json` renders, plus the key the next page starts after. */
export interface ListJson {
  readonly items: ListItem[];
  /** Null when this page is the last one. */
  readonly next: ListCursorKey | null;
}

/**
 * The one builder behind `yantra list --json`. Runs come from the shared
 * Ledger query (`queryRunLedger`, FEAT-066), the same function the app's
 * `read.list` pages with, so the two cannot drift.
 */
export async function buildListJson(
  query: ListQuery,
  deps: { readonly logger: Logger },
): Promise<ListJson> {
  if (query.target === 'workflows') {
    const store = new FileWorkflowStore(workflowsRoot());
    const workflows = await store.list();
    const items: ListItem[] = workflows.slice(0, query.limit).map((w) => ({
      kind: 'workflow',
      name: w.name,
      stepCount: w.step_count,
      securityClass: w.security_class,
      modifiedAt: w.last_modified.toISOString(),
      description: w.description,
    }));
    return { items, next: null };
  }
  return listRuns(query, deps.logger);
}

/**
 * Lists runs through the Ledger query: finished runs from the history index
 * only, and on the first page the runs still in progress (those holding a
 * live lease) above them. The index is the one source; when it cannot be
 * opened the command fails (exit 3) instead of reading run folders.
 */
async function listRuns(query: ListQuery, logger: Logger): Promise<ListJson> {
  const outcome = query.status === undefined ? undefined : outcomeFromWord(query.status);
  if (outcome === null) {
    throw new CommandFailure(
      1,
      'yantra.list.invalid-status',
      `Unknown status "${query.status ?? ''}" (expected: ${OUTCOME_ORDER.map(outcomeFlagWord).join(' | ')})`,
    );
  }
  const history = await openHistory(logger);
  try {
    const runsDir = runsRoot();
    const page = await queryRunLedger(
      {
        limit: query.limit,
        ...(query.before === undefined ? {} : { before: query.before }),
        ...(query.workflow === undefined ? {} : { workflow: query.workflow }),
        ...(outcome === undefined ? {} : { outcome: [outcome] }),
      },
      {
        historyStore: history?.store ?? null,
        runsDir,
        activeRuns: async () =>
          (await leasedRunIds(runsDir)).map((runId) => ({
            runId,
            displayedState: 'running' as const,
          })),
        // FEAT-064: end every run whose owner died before reading, so a killed
        // run is recorded as finished, never left running. Failures never fail list.
        reconcile: async () => {
          await reconcileAll({
            trigger: 'list',
            includeRunningManifests: true,
            history: history?.store ?? null,
            logger,
          });
        },
      },
    );
    // Runs in progress have no place in history yet: they head the first page.
    const active = page.active.map(({ displayedState: _state, ...item }) => item);
    return { items: [...active, ...page.items], next: page.next };
  } catch (error) {
    if (error instanceof LedgerUnavailableError) {
      throw new CommandFailure(
        3,
        'yantra.list.index-unavailable',
        'The run history index is unavailable. Run `yantra doctor` to check it.',
      );
    }
    throw error;
  } finally {
    history?.close();
  }
}

function parseLimit(raw: string | undefined): number {
  const parsed = Number.parseInt(raw ?? '20', 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return 20;
  return Math.min(parsed, 500);
}
