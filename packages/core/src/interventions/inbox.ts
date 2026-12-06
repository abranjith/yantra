import { readFile, readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';

import {
  InboxDismissal,
  InboxItem,
  type InboxItem as InboxItemType,
  type Intervention,
  type InvocationRecord,
} from '@yantra/protocol';

import { dataDir } from '../browser/paths.js';
import { readLease } from '../run-ownership/lease-store.js';

import { InterventionLog } from './intervention-log.js';

export interface InboxOptions {
  readonly runsRoot?: string;
  readonly runDirs?: readonly string[];
  readonly limit?: number;
  readonly cursor?: string | null;
  readonly dismissals?: readonly string[];
  /**
   * The app host's invocation records (FEAT-073 TASK-008): queued items in
   * `needs_review` or `start_unknown` wait for the user too.
   */
  readonly invocations?: readonly InvocationRecord[];
}

export interface InboxPage {
  readonly items: readonly InboxItemType[];
  readonly nextCursor: string | null;
  /** Items that wait for an answer (Needs you now plus Waiting for you); Earlier is not counted. */
  readonly count: number;
}

/** Whether an item waits for the user: everything but a decided or expired consent. */
export function inboxItemWaits(item: InboxItemType): boolean {
  return item.kind !== 'expired';
}

/** Orders live consents, then parked ones, then the rest, newest first within each. */
function rank(item: InboxItemType): number {
  if (item.kind === 'consent_live') return 0;
  if (item.kind === 'consent_parked') return 1;
  return item.kind === 'expired' ? 3 : 2;
}

/**
 * Builds a bounded, fail-soft Inbox view from run intervention logs and the
 * app's invocation records.
 *
 * - A consent with a `resolved` entry is listed once, as decided (`expired`
 *   kind, with the decision as its state), never again as pending.
 * - Dismissals hide informational and decided items, never a pending consent.
 */
export async function buildInbox(options: InboxOptions = {}): Promise<InboxPage> {
  const root = options.runsRoot ?? join(dataDir(), 'runs');
  const runDirs = options.runDirs ?? (await discoverRunDirs(root));
  const dismissed = new Set(options.dismissals ?? (await readDismissals()));
  const all: InboxItemType[] = [];

  for (const runDir of runDirs.slice(0, 200)) {
    const runId = basename(runDir);
    const entries = await new InterventionLog(join(runDir, 'interventions.jsonl')).readAll();
    const lease = await readLease(runDir).catch(() => ({ kind: 'absent' as const }));
    const resolved = new Map<string, 'granted' | 'denied' | 'timed_out'>();
    for (const entry of entries) {
      if (entry.entry === 'resolved' && !resolved.has(entry.intervention_id))
        resolved.set(entry.intervention_id, entry.decision.decision);
    }
    for (const entry of entries) {
      if (entry.entry !== 'raised') continue;
      const intervention = entry.intervention;
      const id = `intervention:${intervention.intervention_id}`;
      if (intervention.kind === 'consent') {
        const decision = resolved.get(intervention.intervention_id);
        if (decision !== undefined) {
          if (!dismissed.has(id)) all.push(decidedItem({ ...intervention, state: decision }));
        } else if (intervention.state === 'pending') {
          all.push(consentItem(runId, intervention, lease.kind === 'lease'));
        }
      } else if (!dismissed.has(id)) {
        all.push(informationalItem(intervention));
      }
    }
  }

  for (const record of options.invocations ?? []) {
    if (record.state === 'needs_review' || record.state === 'start_unknown') {
      all.push(invocationItem(record));
    }
  }

  all.sort((left, right) => {
    const order = rank(left) - rank(right);
    if (order !== 0) return order;
    return Date.parse(right.raised_at) - Date.parse(left.raised_at);
  });

  const start =
    options.cursor === null || options.cursor === undefined ? 0 : Number(options.cursor);
  const limit = Math.max(1, Math.min(200, options.limit ?? 50));
  const items = all.slice(
    Number.isFinite(start) ? start : 0,
    (Number.isFinite(start) ? start : 0) + limit,
  );
  const next = (Number.isFinite(start) ? start : 0) + items.length;
  return {
    items,
    nextCursor: next < all.length ? String(next) : null,
    count: all.filter(inboxItemWaits).length,
  };
}

function consentItem(runId: string, intervention: Intervention, live: boolean): InboxItemType {
  const request = intervention.request;
  const unreadable = request === null;
  const title = unreadable
    ? 'Unreadable consent request'
    : `Confirm ${request?.action_kind ?? 'action'} on ${request?.host ?? 'unknown host'}`;
  return InboxItem.parse({
    item_id: `intervention:${intervention.intervention_id}`,
    kind: live ? 'consent_live' : 'consent_parked',
    run_id: runId,
    invocation_id: null,
    title,
    raised_at: intervention.raised_at,
    intervention,
    recovery: intervention.recovery === 'resume' ? 'resume' : 'none',
    dismissible: false,
  });
}

const DECIDED_TITLES: Readonly<Record<string, string>> = {
  granted: 'Confirmation approved',
  denied: 'Confirmation denied',
  timed_out: 'Confirmation expired',
};

function decidedItem(intervention: Intervention): InboxItemType {
  return InboxItem.parse({
    item_id: `intervention:${intervention.intervention_id}`,
    kind: 'expired',
    run_id: intervention.run_id,
    invocation_id: null,
    title: DECIDED_TITLES[intervention.state] ?? 'Confirmation expired',
    raised_at: intervention.raised_at,
    intervention,
    recovery: intervention.recovery === 'resume' ? 'resume' : 'run_again',
    dismissible: true,
  });
}

function informationalItem(intervention: Intervention): InboxItemType {
  const kind =
    intervention.kind === 'handoff'
      ? 'handoff'
      : intervention.kind === 'input'
        ? 'input'
        : 'expired';
  return InboxItem.parse({
    item_id: `intervention:${intervention.intervention_id}`,
    kind,
    run_id: intervention.run_id,
    invocation_id: null,
    title:
      kind === 'handoff'
        ? 'Run needs your attention'
        : kind === 'input'
          ? 'Run needs more input'
          : 'Confirmation expired',
    raised_at: intervention.raised_at,
    intervention,
    recovery:
      kind === 'input'
        ? 'run_again_with_input'
        : intervention.recovery === 'resume'
          ? 'resume'
          : 'run_again',
    dismissible: true,
  });
}

function invocationItem(record: InvocationRecord): InboxItemType {
  const command = record.invocation.path.join(' ');
  return InboxItem.parse({
    item_id: `invocation:${record.invocation_id}`,
    kind: record.state === 'needs_review' ? 'needs_review' : 'start_unknown',
    run_id: record.run_id,
    invocation_id: record.invocation_id,
    title:
      record.state === 'needs_review'
        ? `Settings changed before ${command} started`
        : `Unclear whether ${command} started`,
    raised_at: new Date(record.review?.detected_at ?? record.updated_at).toISOString(),
    intervention: null,
    recovery: 'none',
    dismissible: false,
  });
}

async function discoverRunDirs(root: string): Promise<string[]> {
  try {
    const names = await readdir(root);
    const dirs: { path: string; mtime: number }[] = [];
    for (const name of names) {
      const path = join(root, name);
      try {
        const info = await stat(path);
        if (info.isDirectory()) dirs.push({ path, mtime: info.mtimeMs });
      } catch {
        // One broken run directory must not break the page.
      }
    }
    return dirs.sort((a, b) => b.mtime - a.mtime).map((entry) => entry.path);
  } catch {
    return [];
  }
}

async function readDismissals(): Promise<string[]> {
  try {
    const raw = await readFile(join(dataDir(), 'ui', 'inbox-dismissed.jsonl'), 'utf8');
    return raw.split('\n').flatMap((line) => {
      const parsed = InboxDismissal.safeParse(JSON.parse(line));
      return parsed.success ? [parsed.data.item_id] : [];
    });
  } catch {
    return [];
  }
}
