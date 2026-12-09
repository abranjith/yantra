/**
 * The Study 02 conformance data set (FEAT-073 TASK-001).
 *
 * Mirrors the example data the approved Interface Study 02 artboards draw: the
 * e-bike research run and its Brief, the Ledger's runs, the Inbox's items, six
 * workflows, three templates, three schedules, two preferences and credential
 * references. Everything is written through {@link ../fixtures/app-home.ts}
 * seeders, which validate each document against its protocol schema, so the
 * app renders exactly what real runs and commands produce.
 *
 * Times are relative to the real clock (no clock override): the run started
 * "today" is today wherever the suite runs. Text that depends on it is marked
 * `data-volatile` in the app and blanked by the harness.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { currentProcessIdentity } from '@yantra/core';
import {
  InterventionLogEntry,
  InvocationRecord,
  generateUlid,
  type RunEvent,
} from '@yantra/protocol';
import { agenticManifest, workflowManifest } from '@yantra/test-helpers/run-dirs';

import {
  appendRunLines,
  runCli,
  seedCredentialRef,
  seedProfile,
  seedRun,
  seedSchedule,
  seedTemplate,
  seedWorkflow,
} from '../fixtures/app-home.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** A `formatRunId`-shaped id (`YYYYMMDDTHHMMSSZ-<name>-<8 hex>`) for a start time. */
export function runIdAt(start: Date, name: string, suffix: string): string {
  const compact = start
    .toISOString()
    .replace(/[-:]/gu, '')
    .replace(/\.\d{3}Z$/u, 'Z');
  return `${compact}-${name}-${suffix}`;
}

/** Local today at `hours:minutes`, moved back a day while that is still in the future. */
function todayAt(now: Date, hours: number, minutes: number): Date {
  const at = new Date(now);
  at.setHours(hours, minutes, 0, 0);
  if (at.getTime() > now.getTime() - MINUTE) at.setTime(now.getTime() - 20 * MINUTE);
  return at;
}

function daysBefore(now: Date, days: number, hours: number, minutes: number): Date {
  const at = new Date(now.getTime() - days * DAY);
  at.setHours(hours, minutes, 0, 0);
  return at;
}

function iso(at: Date, offsetMs = 0): string {
  return new Date(at.getTime() + offsetMs).toISOString();
}

// ---------------------------------------------------------------------------
// The e-bike research run (Run result, Ledger row 1, the running cockpit)
// ---------------------------------------------------------------------------

const GOAL =
  'Compare commuter e-bikes under $2,500 with hydraulic brakes and a removable battery. Five models, with range and weight.';

interface SourceSpec {
  readonly url: string;
  readonly title: string;
  readonly excerpt: string;
}

const SOURCES: readonly SourceSpec[] = [
  {
    url: 'https://reviews.example/best-commuter-ebikes-2026',
    title: 'The best commuter e-bikes of 2026',
    excerpt:
      'Our pick for most riders is the Vela Commute 2: light, quick to charge and under $2,400.',
  },
  {
    url: 'https://shop.example/commuter-ebikes',
    title: 'Commuter e-bikes · Shop.example',
    excerpt: 'Arden City+ · Hydraulic · 60 mi · $2,650. Mira Transit · Hydraulic · 50 mi · $2,449.',
  },
  {
    url: 'https://maker.example/orbit/urban-lt/specs',
    title: 'Orbit Urban LT specifications',
    excerpt:
      'Range: up to 52 miles (84 km) on one charge with the 625 Wh removable battery. Weight: 23.1 kg.',
  },
  {
    url: 'https://vela.example/commute-2',
    title: 'Vela Commute 2',
    excerpt: 'Commute 2 · $2,349 · Tektro hydraulic discs · 48 mi range · 21.8 kg.',
  },
  {
    url: 'https://northline.example/c7/battery',
    title: 'C7 battery: removing and charging',
    excerpt:
      'The C7 battery unlocks with the supplied key and slides out from the left side for indoor charging.',
  },
  {
    url: 'https://halden.example/loop',
    title: 'Halden Loop technical sheet',
    excerpt: 'Halden Loop: 44 mi range, removable 500 Wh pack, 24.4 kg.',
  },
];

function researchBrief(runId: string, start: Date): Record<string, unknown> {
  return {
    brief_id: '01JDG5W8Q4X3S2R1P0N9M8K7J6',
    task_id: '01JDG5W8Q4X3S2R1P0N9M8K7J5',
    schema_version: '0.2',
    title: GOAL,
    overview:
      'Five commuter e-bikes meet every condition. The Orbit Urban LT goes furthest on one charge, and the Vela Commute 2 is the lightest and a reviewer’s pick for most riders [1] [3].',
    constraints: [
      { name: 'Price', value: 'under $2,500', status: 'verified', citations: [2, 4] },
      { name: 'Brakes', value: 'hydraulic disc', status: 'verified', citations: [2] },
      { name: 'Battery', value: 'removable', status: 'verified', citations: [3, 5] },
      { name: 'Range', value: '40 mi or more', status: 'verified', citations: [3, 6] },
      { name: 'Weight', value: 'under 25 kg', status: 'verified', citations: [3, 6] },
      { name: 'Listings', value: 'five models', status: 'verified', citations: [2] },
    ],
    key_findings: [
      {
        text: 'The Orbit Urban LT has the longest range under budget: 52 mi on one charge.',
        citations: [3],
        actions: ['A7'],
        editorial: false,
        facet: null,
        children: [],
      },
      {
        text: 'The Vela Commute 2 is the lightest at 21.8 kg, and a reviewer’s pick for most riders.',
        citations: [1, 4],
        editorial: false,
        facet: null,
        children: [],
      },
      {
        text: 'Every battery locks with a key and slides out, so it can charge indoors.',
        citations: [3, 5],
        editorial: false,
        facet: null,
        children: [],
      },
    ],
    sections: [
      {
        kind: 'alternatives',
        heading: 'Close, but over budget',
        body_md:
          'The Arden City+ has the longest range of all (60 mi) but costs $2,650, above your limit [2].',
        citations: [2],
      },
    ],
    facets: {
      comparison: {
        columns: ['Model', 'Price', 'Brakes', 'Range', 'Weight'],
        rows: [
          ['Vela Commute 2', '$2,349', 'Tektro hydraulic', '48 mi', '21.8 kg'],
          ['Northline C7', '$2,199', 'Shimano hydraulic', '41 mi', '22.5 kg'],
          ['Orbit Urban LT', '$2,480', 'Shimano MT200', '52 mi', '23.1 kg'],
          ['Halden Loop', '$2,290', 'Tektro hydraulic', '44 mi', '24.4 kg'],
          ['Mira Transit', '$2,449', 'Shimano hydraulic', '50 mi', '24.0 kg'],
        ],
        row_citations: [[4], [2, 5], [3], [6], [2]],
        row_actions: [[], [], ['A7'], [], []],
      },
    },
    actions: [
      {
        id: 'A7',
        kind: 'click',
        label: 'Specifications',
        ref: 'e41',
        epoch: 2,
        call_id: 'call-7',
        host: 'shop.example',
      },
    ],
    sources: SOURCES.map((source, index) => ({
      n: index + 1,
      url: source.url,
      final_url: null,
      host: new URL(source.url).host,
      title: source.title,
      excerpt: source.excerpt,
      fetched_at: iso(start, (60 + index * 20) * 1000),
      published_at: null,
    })),
    metadata: {
      search_provider: 'tavily',
      synthesis: 'llm',
      deterministic_fallback_used: false,
      coverage: 1,
      freshness: null,
      citation_verdict: { claims_checked: 18, flagged: 0, stripped: 0 },
      usage: { input_tokens: 48_210, output_tokens: 3_120, cost_usd: 0.11 },
      evidence: null,
      run_id: runId,
    },
    notices: [],
  };
}

function requirement(
  id: string,
  label: string,
  state: 'pending' | 'advancing' | 'met',
): {
  id: string;
  kind: 'deliverable';
  label: string;
  state: typeof state;
  done: null;
  total: null;
} {
  return { id, kind: 'deliverable', label, state, done: null, total: null };
}

function researchEvents(start: Date): RunEvent[] {
  const at = (seconds: number) => iso(start, seconds * 1000);
  const budgets = (seconds: number, hops: number, sources: number, calls: number): RunEvent => ({
    kind: 'budget_snapshot',
    dimensions: [
      { name: 'hops', used: hops, limit: 3, unit: 'count' },
      { name: 'sources', used: sources, limit: 24, unit: 'count' },
      { name: 'model_calls', used: calls, limit: 12, unit: 'count' },
    ],
    at: at(seconds),
  });
  const tool = (
    seconds: number,
    name: string,
    input: string,
    result: string,
    ms: number,
  ): RunEvent[] => [
    { kind: 'tool_started', tool: name, summary: input, at: at(seconds) },
    {
      kind: 'tool_finished',
      tool: name,
      summary: result,
      status: 'ok',
      durationMs: ms,
      at: at(seconds + ms / 1000),
    },
  ];
  return [
    {
      kind: 'goal_echo',
      display: `goal: "${GOAL}"`,
      received_chars: GOAL.length,
      truncated: false,
      at: at(0),
    },
    budgets(0, 0, 0, 0),
    {
      kind: 'contract_declared',
      revision: 1,
      summary:
        'A table of five commuter e-bikes under $2,500, with brakes, battery, range and weight for each.',
      at: at(3),
    },
    ...tool(3, 'task_contract', 'declared rev 1', '6 requirements', 400),
    ...tool(
      7,
      'web_search',
      'commuter e-bike hydraulic brakes removable battery',
      '8 results',
      900,
    ),
    ...tool(12, 'web_fetch', 'reviews.example/best-commuter-ebikes', 'readable · 2.1k words', 1200),
    ...tool(21, 'browser_navigate', 'shop.example/commuter-ebikes', 'ready', 1800),
    ...tool(27, 'browser_extract', 'listing grid', '10 records · 3 match', 1500),
    budgets(30, 2, 11, 10),
    {
      kind: 'progress',
      items: [
        requirement('filter:price', 'Price under $2,500', 'met'),
        requirement('filter:brakes', 'Hydraulic disc brakes', 'met'),
        requirement('filter:range', 'Range 40 mi or more', 'met'),
        requirement('filter:weight', 'Weight under 25 kg', 'met'),
        requirement('filter:battery', 'Removable battery', 'advancing'),
        { ...requirement('deliverable', 'Five listings', 'advancing'), done: 3, total: 5 },
      ],
      summary: '4 of 6 met',
      at: at(31),
    },
    ...tool(34, 'browser_extract', 'shop.example/orbit-urban-lt', 'price, range, weight', 1100),
    { kind: 'synthesize_started', strategy: 'llm', sources_in: 6, at: at(240) },
    {
      kind: 'artifact_saved',
      path: 'brief.json',
      artifact_kind: 'brief',
      media_type: 'application/json',
      bytes: 9_800,
      at: at(250),
    },
    {
      kind: 'run_outcome',
      run_id: 'replaced',
      task_outcome: 'fulfilled',
      termination_reason: null,
      stop_detail: null,
      exit_code: 0,
      failure_class: null,
      at: at(252),
    },
  ] as RunEvent[];
}

// ---------------------------------------------------------------------------
// Other runs
// ---------------------------------------------------------------------------

function smallBrief(
  runId: string,
  title: string,
  overview: string,
  sources: number,
  costUsd: number | null,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    brief_id: '01JDG5W8Q4X3S2R1P0N9M8K7J4',
    task_id: '01JDG5W8Q4X3S2R1P0N9M8K7J3',
    schema_version: '0.2',
    title,
    overview,
    key_findings: [{ text: overview, citations: [1], editorial: false, facet: null, children: [] }],
    sections: [],
    facets: null,
    sources: Array.from({ length: sources }, (_, index) => ({
      n: index + 1,
      url: `https://source-${String(index + 1)}.example/page`,
      final_url: null,
      host: `source-${String(index + 1)}.example`,
      title: `Source ${String(index + 1)}`,
      excerpt: null,
      fetched_at: '2026-11-20T10:00:00.000Z',
      published_at: null,
    })),
    metadata: {
      search_provider: 'tavily',
      synthesis: costUsd === null ? 'deterministic' : 'llm',
      deterministic_fallback_used: false,
      coverage: null,
      freshness: null,
      citation_verdict: null,
      usage:
        costUsd === null ? null : { input_tokens: 9_000, output_tokens: 800, cost_usd: costUsd },
      evidence: null,
      run_id: runId,
    },
    notices: [],
    ...extra,
  };
}

function step(index: number, host: string): Record<string, unknown> {
  return {
    id: `s${String(index + 1)}`,
    verb: 'navigate',
    url: `https://${host}/step-${String(index + 1)}`,
    scope: null,
    requires_confirmation: false,
    confirmation_description: null,
    expected_cost: null,
    consequence: null,
  };
}

interface WorkflowSpec {
  readonly name: string;
  readonly description: string;
  readonly params: readonly string[];
  /** Params that may be left out (a schedule fills only the rest). */
  readonly optional?: readonly string[];
  readonly steps: number;
  readonly host: string;
}

/** The six Library workflows, as Study 02 draws them. */
export const WORKFLOWS: readonly WorkflowSpec[] = [
  {
    name: 'monthly-bills',
    description: 'Downloads this month’s statements from bank.example and power.example as PDFs.',
    params: ['month', 'account'],
    optional: ['month'],
    steps: 7,
    host: 'bank.example',
  },
  {
    name: 'price-watch-orbit',
    description: 'Checks the Orbit Urban LT price on shop.example and captures it.',
    params: [],
    steps: 5,
    host: 'shop.example',
  },
  {
    name: 'renew-library-books',
    description: 'Signs in to the library and renews every book due within the days you give.',
    params: ['days'],
    steps: 9,
    host: 'library.example',
  },
  {
    name: 'download-power-bill',
    description: 'Saves the latest electricity bill from power.example as a PDF.',
    params: ['month'],
    steps: 6,
    host: 'power.example',
  },
  {
    name: 'book-bike-service',
    description: 'Books a 30-minute service slot at Cycle Hub on the day and time you give.',
    params: ['day', 'time'],
    steps: 8,
    host: 'cyclehub.example',
  },
  {
    name: 'check-parcel-status',
    description: 'Looks up a parcel on carrier.example and captures its delivery status.',
    params: ['tracking_number'],
    steps: 4,
    host: 'carrier.example',
  },
];

const OPEN_BRACES = '{' + '{ ';
const CLOSE_BRACES = ' }' + '}';
const slot = (body: string): string => `${OPEN_BRACES}${body}${CLOSE_BRACES}`;

/** The three Library templates; `weekly-briefing` has an unbounded list slot. */
export const TEMPLATES: readonly { readonly name: string; readonly markdown: string }[] = [
  {
    name: 'comparison-table',
    markdown: [
      '---',
      'name: comparison-table',
      'description: One table comparing options on the columns you name, then a short verdict.',
      'tags: [shopping, compare]',
      'guidance: Compare like with like. Cite every price.',
      '---',
      `# ${slot('title | text')}`,
      '',
      '## Verdict',
      '<!-- guidance: Two sentences. Name the best pick and why. -->',
      slot('verdict | markdown, max_words=60'),
      '',
      '## Comparison',
      slot('options | table(Option, Price, Key spec, Catch), min=3, max=8'),
      '',
      '## Sources',
      slot('sources'),
      '',
    ].join('\n'),
  },
  {
    name: 'buyers-guide',
    markdown: [
      '---',
      'name: buyers-guide',
      'description: Who it suits, one pick at each of three budgets, and what to avoid.',
      'tags: [shopping]',
      '---',
      `# ${slot('title | text')}`,
      '',
      '## Who this is for',
      slot('audience | markdown, max_words=80'),
      '',
      '## Picks by budget',
      slot('picks | table(Budget, Pick, Why), min=3, max=3'),
      '',
      '## What to avoid',
      slot('avoid | list, min=2, max=5'),
      '',
      '## Sources',
      slot('sources'),
      '',
    ].join('\n'),
  },
  {
    name: 'weekly-briefing',
    markdown: [
      '---',
      'name: weekly-briefing',
      'description: What changed this week on a topic, with dates, and why it matters.',
      'tags: [news]',
      'guidance: Only include events from the last 7 days.',
      '---',
      `# ${slot('title | text')}`,
      '',
      '## What changed',
      '<!-- guidance: Start each item with its date. -->',
      slot('changes | list, min=1'),
      '',
      '## Why it matters',
      slot('impact | markdown, max_words=150'),
      '',
      '## Sources',
      slot('sources'),
      '',
    ].join('\n'),
  },
];

/**
 * The environment variable the seeded default model's key is read from. The
 * host's model list checks the environment (and the OS keychain, never the
 * harness's in-memory one), so the harness sets it for the host it starts.
 */
export const MODEL_KEY_ENV = 'YANTRA_CONFORMANCE_MODEL_KEY';

/** Keychain account names the conformance host's in-memory keychain holds. */
export const SAVED_CREDENTIALS = ['model.api_key', 'bank.password', 'cyclehub.password'] as const;

/** The ids the route table needs. */
export interface ConformanceSeed {
  readonly researchRunId: string;
  readonly parkedReversibleConsentRunId: string;
  readonly liveIrreversibleConsentRunId: string;
}

function consentRequest(
  runId: string,
  confirmationId: string,
  body: {
    readonly stepId: string;
    readonly actionKind: 'click' | 'navigate' | 'fill';
    readonly host: string;
    readonly description: string;
    readonly consequence: 'reversible' | 'irreversible' | 'hard_to_reverse' | 'unknown';
    readonly cost: { readonly amount: number; readonly currency: string } | null;
    readonly requestedAt: string;
    readonly timeoutMs: number | null;
  },
): Record<string, unknown> {
  return {
    confirmation_id: confirmationId,
    run_id: runId,
    step_id: body.stepId,
    action_kind: body.actionKind,
    host: body.host,
    description: body.description,
    expected_cost: body.cost,
    consequence: body.consequence,
    requested_at: body.requestedAt,
    timeout_ms: body.timeoutMs,
    target_host: body.host,
  };
}

/** A lease naming this process as the owner, so the host reports the consent as live. */
async function liveLease(runId: string, claimedAt: string): Promise<string> {
  const owner = await currentProcessIdentity();
  return JSON.stringify({
    schema_version: 1,
    run_id: runId,
    owner: { pid: owner.pid, start_token: owner.startToken },
    origin: 'worker',
    execution_class: 'run',
    command: ['do'],
    socket:
      process.platform === 'win32'
        ? { kind: 'pipe', address: `\\\\.\\pipe\\yantra-${'0'.repeat(32)}` }
        : { kind: 'unix', address: `/tmp/yantra-conformance/${'0'.repeat(24)}.sock` },
    run_token: 'A'.repeat(43),
    channel_version: 1,
    yantra_version: '0.0.0',
    log_seq_at_claim: 0,
    claimed_at: claimedAt,
  });
}

/** Seeds the whole data set into `home` (the active sandbox). */
export async function seedConformance(home: string, now = new Date()): Promise<ConformanceSeed> {
  // --- Installation and preferences (config first: Mission opens onboarding without it).
  // Two registered models feed the goal bar's model choice: the selected
  // default, its key from the environment, and a local one with no key.
  await runCli(home, [
    'model',
    'add',
    'claude-haiku-4-5',
    '--provider',
    'anthropic',
    '--api-key-ref',
    `\${env:${MODEL_KEY_ENV}}`,
  ]);
  await runCli(home, [
    'model',
    'add',
    'llama3.1:8b',
    '--provider',
    'ollama',
    '--base-url',
    'http://127.0.0.1:11434',
  ]);
  await runCli(home, ['model', 'default', 'claude-haiku-4-5']);
  await seedCredentialRef(home, { kind: 'search', provider: 'tavily' });
  await seedCredentialRef(home, { kind: 'search', provider: 'brave' });
  await seedProfile(home, 'defaults.length', 'medium');
  await seedProfile(home, 'agent.tool_timeout', '3m');

  // --- Library.
  for (const workflow of WORKFLOWS) {
    await seedWorkflow(home, {
      version: 1,
      name: workflow.name,
      description: workflow.description,
      security_class: 'public',
      params: Object.fromEntries(
        workflow.params.map((name) => [
          name,
          { type: 'string', example: null, required: !(workflow.optional ?? []).includes(name) },
        ]),
      ),
      secrets: [],
      cookies: 'none',
      steps: Array.from({ length: workflow.steps }, (_, index) => step(index, workflow.host)),
      outputs: [],
    });
  }
  for (const template of TEMPLATES) await seedTemplate(home, template.name, template.markdown);

  // --- Runs (newest first, as the Ledger draws them).
  const researchStart = todayAt(now, 14, 2);
  const researchRunId = runIdAt(researchStart, 'research', '3f9a1c07');
  await seedRun(home, {
    recordHistory: true,
    runId: researchRunId,
    manifest: agenticManifest(researchRunId, 'research', {
      startedAt: iso(researchStart),
      endedAt: iso(researchStart, 252_000),
      durationMs: 252_000,
      taskOutcome: 'fulfilled',
      terminationReason: 'model_finished',
    }),
    brief: researchBrief(researchRunId, researchStart),
    events: researchEvents(researchStart).map((event) =>
      event.kind === 'run_outcome' ? { ...event, run_id: researchRunId } : event,
    ),
    report: '# Report\n\nFive models compared.\n',
  });

  const askStart = todayAt(now, 11, 40);
  const askRunId = runIdAt(askStart, 'ask', 'b2d40e19');
  await seedRun(home, {
    recordHistory: true,
    runId: askRunId,
    manifest: agenticManifest(askRunId, 'ask', {
      startedAt: iso(askStart),
      endedAt: iso(askStart, 38_000),
      durationMs: 38_000,
      taskOutcome: 'fulfilled',
    }),
    brief: smallBrief(
      askRunId,
      'How long is the warranty on the Orbit Urban LT battery?',
      'The maker covers the battery for two years or 500 full charges, whichever comes first.',
      3,
      0.01,
    ),
  });

  const doStart = todayAt(now, 9, 15);
  const doRunId = runIdAt(doStart, 'do', '7c11aa02');
  await seedRun(home, {
    recordHistory: true,
    runId: doRunId,
    manifest: agenticManifest(doRunId, 'do', {
      startedAt: iso(doStart),
      endedAt: iso(doStart, 118_000),
      durationMs: 118_000,
      taskOutcome: 'partial',
    }),
    brief: smallBrief(
      doRunId,
      'Renew every library book that is due this week',
      'Two of three books were renewed to 13 December; Night Watch has a hold.',
      1,
      0.04,
      {
        requirements: [
          {
            id: 'deliverable',
            label: 'The Overstory renewed',
            status: 'met',
            reason: null,
            declared_in: 1,
          },
          {
            id: 'filter:hold',
            label: 'Night Watch renewed',
            status: 'unmet',
            reason: 'It has a hold and cannot be renewed.',
            declared_in: 1,
          },
        ],
      },
    ),
  });

  const workflowStart = daysBefore(now, 1, 18, 22);
  await seedRun(home, {
    recordHistory: true,
    runId: runIdAt(workflowStart, 'price-watch-orbit', '0e5b7d31'),
    manifest: workflowManifest(runIdAt(workflowStart, 'price-watch-orbit', '0e5b7d31'), {
      workflowName: 'price-watch-orbit',
      startedAt: iso(workflowStart),
      endedAt: iso(workflowStart, 21_000),
      durationMs: 21_000,
      taskOutcome: 'fulfilled',
    }),
    files: { 'outputs.json': { price: '$2,480' } },
    report: '# Report\n\nPrice captured.\n',
  });

  const handoffStart = daysBefore(now, 1, 16, 3);
  const handoffRunId = runIdAt(handoffStart, 'do', '91f0c2e8');
  await seedRun(home, {
    recordHistory: true,
    runId: handoffRunId,
    manifest: agenticManifest(handoffRunId, 'do', {
      startedAt: iso(handoffStart),
      endedAt: iso(handoffStart, 151_000),
      durationMs: 151_000,
      status: 'paused',
      taskOutcome: 'handoff',
    }),
    brief: smallBrief(
      handoffRunId,
      'Book a 30-minute bike service slot at Cycle Hub this Saturday',
      'Saturday slots were found; the booking page asks you to sign in.',
      1,
      0.06,
    ),
    interventions: [
      {
        intervention_id: generateUlid(),
        run_id: handoffRunId,
        kind: 'handoff',
        state: 'recorded',
        raised_at: iso(handoffStart, 150_000),
        handoff: {
          blocker: 'The booking page asks you to sign in.',
          safest_next_action:
            'Sign in to cyclehub.example in Yantra’s browser, then resume. Yantra never signs in or solves a check for you.',
        },
        recovery: 'resume',
      },
    ],
  });

  const failedStart = daysBefore(now, 1, 10, 47);
  const failedRunId = runIdAt(failedStart, 'research', '5a2e6f90');
  await seedRun(home, {
    recordHistory: true,
    runId: failedRunId,
    manifest: agenticManifest(failedRunId, 'research', {
      startedAt: iso(failedStart),
      endedAt: iso(failedStart, 185_000),
      durationMs: 185_000,
      status: 'failed',
      taskOutcome: 'failed',
      agentError: {
        code: 'SEARCH_UNAVAILABLE',
        message: 'Every search provider refused or ran out of quota.',
        at: iso(failedStart, 185_000),
      },
    }),
    report: '# Report\n\nEvery search provider refused or ran out of quota.\n',
  });

  const inputStart = daysBefore(now, 1, 19, 40);
  const inputRunId = runIdAt(inputStart, 'ask', 'e3a81f55');
  await seedRun(home, {
    recordHistory: true,
    runId: inputRunId,
    manifest: agenticManifest(inputRunId, 'ask', {
      // As a real ask run records it, so Run again can rebuild the command.
      type: 'ask',
      query: 'Which rear rack fits my bike?',
      startedAt: iso(inputStart),
      endedAt: iso(inputStart, 30_000),
      durationMs: 30_000,
      taskOutcome: 'partial',
    }),
    brief: smallBrief(
      inputRunId,
      'Which rear rack fits my bike?',
      'The answer depends on two things the question didn’t say.',
      2,
      0.01,
    ),
    interventions: [
      {
        intervention_id: generateUlid(),
        run_id: inputRunId,
        kind: 'input',
        state: 'recorded',
        raised_at: iso(inputStart, 30_000),
        missing: [
          { label: 'Frame size', reason: null },
          { label: 'Wheel size', reason: null },
        ],
        recovery: 'run_again',
      },
    ],
  });

  const abortedStart = daysBefore(now, 2, 9, 0);
  await seedRun(home, {
    recordHistory: true,
    runId: runIdAt(abortedStart, 'monthly-bills', '62ab90d4'),
    manifest: workflowManifest(runIdAt(abortedStart, 'monthly-bills', '62ab90d4'), {
      workflowName: 'monthly-bills',
      startedAt: iso(abortedStart),
      endedAt: iso(abortedStart, 12_000),
      durationMs: 12_000,
      status: 'aborted',
      taskOutcome: 'aborted',
    }),
    report: '# Report\n\nYou stopped it at step 2 of 7.\n',
  });

  // --- Inbox: a parked (reversible) and a live (irreversible) consent.
  const parkedStart = todayAt(now, 9, 0);
  const parkedRunId = runIdAt(parkedStart, 'monthly-bills', 'c0ffee01');
  const parkedId = generateUlid();
  const parked = consentRequest(parkedRunId, parkedId, {
    stepId: 's4',
    actionKind: 'click',
    host: 'bank.example',
    description: 'Download the November statement from bank.example',
    consequence: 'reversible',
    cost: null,
    requestedAt: iso(parkedStart, 40_000),
    timeoutMs: null,
  });
  await seedRun(home, {
    recordHistory: true,
    runId: parkedRunId,
    manifest: workflowManifest(parkedRunId, {
      workflowName: 'monthly-bills',
      startedAt: iso(parkedStart),
      status: 'paused',
    }),
    files: { 'confirmations.jsonl': `${JSON.stringify(parked)}\n` },
    interventions: [
      {
        intervention_id: parkedId,
        run_id: parkedRunId,
        kind: 'consent',
        state: 'pending',
        raised_at: iso(parkedStart, 40_000),
        request: parked,
        attended_deadline_at: null,
        deadline_basis: 'none',
        unattended_ceiling_ms: 900_000,
        unattended_accrued_ms: 0,
        recovery: 'resume',
      },
    ],
  });

  const liveStart = new Date(now.getTime() - 4 * MINUTE);
  const liveRunId = runIdAt(liveStart, 'do', 'feedc0de');
  const liveId = generateUlid();
  const liveRaised = new Date(now.getTime() - 2 * MINUTE);
  const live = consentRequest(liveRunId, liveId, {
    stepId: 'call-6',
    actionKind: 'click',
    host: 'checkout.example',
    description: 'Place the order',
    consequence: 'irreversible',
    cost: { amount: 2349, currency: 'USD' },
    requestedAt: iso(liveRaised),
    timeoutMs: 10 * MINUTE,
  });
  await seedRun(home, {
    recordHistory: true,
    runId: liveRunId,
    manifest: agenticManifest(liveRunId, 'do', {
      startedAt: iso(liveStart),
      status: 'running',
      endedAt: null,
      durationMs: null,
    }),
    files: {
      'lease.json': await liveLease(liveRunId, iso(liveStart)),
      'confirmations.jsonl': `${JSON.stringify(live)}\n`,
    },
    interventions: [
      {
        intervention_id: liveId,
        run_id: liveRunId,
        kind: 'consent',
        state: 'pending',
        raised_at: iso(liveRaised),
        request: live,
        attended_deadline_at: iso(liveRaised, 10 * MINUTE),
        deadline_basis: 'request_timeout',
        unattended_ceiling_ms: 900_000,
        unattended_accrued_ms: 0,
        recovery: 'none',
      },
    ],
  });

  // --- Inbox › Earlier: a consent nobody answered (timed out) and one denied.
  for (const [days, decision, description] of [
    [2, 'timed_out', 'Renew every library book that is due this week'],
    [4, 'denied', 'Sign up for the Cycle Hub newsletter'],
  ] as const) {
    const start = daysBefore(now, days, 8, 30);
    const runId = runIdAt(start, 'do', decision === 'denied' ? 'de11ed04' : 'ea51e703');
    const id = generateUlid();
    const request = consentRequest(runId, id, {
      stepId: 'call-3',
      actionKind: 'click',
      host: decision === 'denied' ? 'cyclehub.example' : 'library.example',
      description,
      consequence: 'reversible',
      cost: null,
      requestedAt: iso(start, 60_000),
      timeoutMs: 15 * MINUTE,
    });
    await seedRun(home, {
      recordHistory: true,
      runId,
      manifest: agenticManifest(runId, 'do', {
        startedAt: iso(start),
        endedAt: iso(start, 16 * MINUTE),
        durationMs: 16 * MINUTE,
        status: 'paused',
        taskOutcome: 'handoff',
      }),
      interventions: [
        {
          intervention_id: id,
          run_id: runId,
          kind: 'consent',
          state: 'pending',
          raised_at: iso(start, 60_000),
          request,
          attended_deadline_at: iso(start, 16 * MINUTE),
          deadline_basis: 'request_timeout',
          unattended_ceiling_ms: 900_000,
          unattended_accrued_ms: 0,
          recovery: 'run_again',
        },
      ],
    });
    await appendRunLines(home, runId, 'interventions.jsonl', [
      InterventionLogEntry.parse({
        entry: 'resolved',
        intervention_id: id,
        decision: {
          confirmation_id: id,
          decision,
          decided_by: decision === 'denied' ? 'user_app' : 'timeout',
          decided_at: iso(start, 16 * MINUTE),
        },
        reason: decision === 'denied' ? 'answered' : 'request_timeout',
        waited_ms: 15 * MINUTE,
        unattended_accrued_ms: 15 * MINUTE,
      }),
    ]);
  }

  // --- Inbox › Settings changed: a queued research whose length preference drifted.
  const reviewId = generateUlid();
  const queuedAt = iso(new Date(now.getTime() - 50 * MINUTE));
  const record = InvocationRecord.parse({
    schema_version: 1,
    invocation_id: reviewId,
    invocation: {
      invocation_id: reviewId,
      path: ['research'],
      argv: ['Best rear racks for a step-through commuter bike'],
      cwd: home,
    },
    execution_class: 'run',
    state: 'needs_review',
    queued_at: queuedAt,
    updated_at: iso(new Date(now.getTime() - 40 * MINUTE)),
    displayed_effective: {
      settings: [
        { key: 'length', value: 'long', source: { kind: 'preference', key: 'defaults.length' } },
      ],
      content: [],
    },
    run_id: null,
    worker: null,
    review: {
      detected_at: iso(new Date(now.getTime() - 40 * MINUTE)),
      differences: [{ key: 'length', submitted: 'long', current: 'medium', pinnable: true }],
    },
    duplicate_risk_acknowledged: false,
    result: null,
  });
  const invocations = join(home, 'data', 'ui', 'invocations');
  await mkdir(invocations, { recursive: true });
  await writeFile(join(invocations, `${reviewId}.json`), JSON.stringify(record, null, 2));

  // --- Schedules (the daemon is not running in the suite).
  await seedSchedule(home, {
    workflow: 'price-watch-orbit',
    cron: '0 8 * * *',
    notify: 'desktop',
  });
  await seedSchedule(home, {
    workflow: 'monthly-bills',
    cron: '0 9 25 * *',
    params: { account: 'checking' },
    notify: 'desktop',
    pendingConfirmation: { firedAt: iso(parkedStart), runId: parkedRunId },
  });
  await seedSchedule(home, {
    workflow: 'renew-library-books',
    cron: '30 7 * * 1',
    params: { days: '7' },
    notify: 'file',
  });

  return {
    researchRunId,
    parkedReversibleConsentRunId: parkedRunId,
    liveIrreversibleConsentRunId: liveRunId,
  };
}
