import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  appendRunLines,
  createSandboxHome,
  namesOnlyKeychain,
  runCli,
  seedCredentialRef,
  seedProfile,
  seedRun,
  seedSchedule,
  seedTemplate,
  seedWorkflow,
  type SandboxHome,
} from './app-home.js';

const REAL_HOME = join(homedir(), '.yantra');

/** Names and mtimes under the real `~/.yantra`, three levels deep (a new run dir shows). */
function snapshot(root: string, depth = 3): Map<string, number> {
  const seen = new Map<string, number>();
  const walk = (dir: string, level: number): void => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      const path = join(dir, name);
      try {
        const info = statSync(path);
        seen.set(path, info.mtimeMs);
        if (info.isDirectory() && level < depth) walk(path, level + 1);
      } catch {
        // Vanished meanwhile.
      }
    }
  };
  if (existsSync(root)) {
    seen.set(root, statSync(root).mtimeMs);
    walk(root, 1);
  }
  return seen;
}

const WORKFLOW = {
  version: 1,
  name: 'seed-check',
  description: 'A seeded workflow.',
  security_class: 'public',
  params: { day: { type: 'string', example: null, required: false } },
  secrets: [],
  cookies: 'none',
  steps: [
    {
      id: 's1',
      verb: 'navigate',
      url: 'https://shop.example/a',
      scope: null,
      requires_confirmation: false,
      confirmation_description: null,
      expected_cost: null,
      consequence: null,
    },
  ],
  outputs: [],
};

describe('@no-llm app-home seeders', () => {
  let sandbox: SandboxHome;
  let before: Map<string, number>;

  beforeAll(async () => {
    before = snapshot(REAL_HOME);
    sandbox = createSandboxHome('yantra-e2e-seed-');
    await seedWorkflow(sandbox.home, WORKFLOW);
    await seedTemplate(sandbox.home, 'seed-template', '---\nname: seed-template\n---\n# Title\n');
    await seedProfile(sandbox.home, 'defaults.length', 'long');
    await seedCredentialRef(sandbox.home, { kind: 'search', provider: 'tavily' });
    await seedSchedule(sandbox.home, {
      workflow: 'seed-check',
      cron: '0 8 * * *',
      pendingConfirmation: { firedAt: '2026-11-25T08:00:00.000Z', runId: null },
    });
    await seedRun(sandbox.home, {
      runId: '20261125T080000Z-do-0badc0de',
      events: [
        {
          kind: 'goal_echo',
          display: 'goal: "x"',
          received_chars: 1,
          truncated: false,
          at: '2026-11-25T08:00:00.000Z',
        },
      ],
      interventions: [
        {
          intervention_id: '01JDG5W8Q4X3S2R1P0N9M8K7J0',
          run_id: '20261125T080000Z-do-0badc0de',
          kind: 'handoff',
          state: 'recorded',
          raised_at: '2026-11-25T08:00:01.000Z',
          handoff: { blocker: 'Sign in needed.', safest_next_action: 'Sign in, then resume.' },
          recovery: 'resume',
        },
      ],
    });
  }, 120_000);

  afterAll(() => {
    sandbox.dispose();
  });

  it('writes nothing outside the sandbox', () => {
    const after = snapshot(REAL_HOME);

    expect([...after.keys()].filter((path) => !before.has(path))).toEqual([]);
    expect(
      [...after].filter(([path, mtime]) => before.get(path) !== mtime).map(([path]) => path),
    ).toEqual([]);
  });

  it('writes everything inside the sandbox', async () => {
    const data = join(sandbox.home, 'data');

    expect(existsSync(join(data, 'workflows', 'seed-check.yaml'))).toBe(true);
    expect(existsSync(join(data, 'templates', 'seed-template.md'))).toBe(true);
    expect(await runCli(sandbox.home, ['prefs', 'get', 'defaults.length'])).toContain('"long"');
    expect(JSON.parse(await runCli(sandbox.home, ['schedules', '--json']))).toEqual([
      expect.objectContaining({ workflowName: 'seed-check', pendingConfirmation: true }),
    ]);
    expect(readFileSync(join(sandbox.home, 'config.yaml'), 'utf8')).toContain(
      'api_key: ${secret:tavily.api_key}',
    );
  });

  it('writes gap-free run events and raised interventions', () => {
    const run = join(sandbox.home, 'data', 'runs', '20261125T080000Z-do-0badc0de');
    const events = readFileSync(join(run, 'run-events.jsonl'), 'utf8').trim().split('\n');
    const interventions = readFileSync(join(run, 'interventions.jsonl'), 'utf8').trim().split('\n');

    expect(events.map((line) => (JSON.parse(line) as { seq: number }).seq)).toEqual([1]);
    expect((JSON.parse(interventions[0]!) as { entry: string }).entry).toBe('raised');
  });

  it('refuses a document that does not match its schema', async () => {
    await expect(
      seedRun(sandbox.home, { runId: 'bad-brief', brief: { title: 'no id' } }),
    ).rejects.toThrow();
    await expect(
      seedRun(sandbox.home, {
        runId: 'bad-event',
        events: [{ kind: 'not_a_kind' } as never],
      }),
    ).rejects.toThrow();
    await expect(seedWorkflow(sandbox.home, { ...WORKFLOW, steps: [] })).rejects.toThrow();
  });

  it('appends lines to an existing run file', async () => {
    await appendRunLines(sandbox.home, '20261125T080000Z-do-0badc0de', 'extra.jsonl', [
      { a: 1 },
      { b: 2 },
    ]);

    const text = readFileSync(
      join(sandbox.home, 'data', 'runs', '20261125T080000Z-do-0badc0de', 'extra.jsonl'),
      'utf8',
    );
    expect(text).toBe('{"a":1}\n{"b":2}\n');
  });

  it('seeds a credential reference as configuration only, never through the keychain', async () => {
    const calls: string[][] = [];
    const record = (_home: string, args: readonly string[]): Promise<string> => {
      calls.push([...args]);
      return Promise.resolve('');
    };

    await seedCredentialRef(sandbox.home, { kind: 'search', provider: 'brave' }, record);
    await seedCredentialRef(
      sandbox.home,
      { kind: 'model', provider: 'anthropic', id: 'm', key: 'model.api_key' },
      record,
    );

    expect(calls).toEqual([
      ['config', 'set', 'search.brave.api_key', '${secret:brave.api_key}'],
      ['model', 'add', 'm', '--provider', 'anthropic', '--api-key-ref', '${secret:model.api_key}'],
    ]);
    expect(calls.some((args) => args[0] === 'secret')).toBe(false);
  });

  it('keeps a names-only keychain that never returns a real value', async () => {
    const keychain = namesOnlyKeychain(['a.key']);

    await keychain.set('yantra', 'b.key', 'SECRET-VALUE');

    expect(await keychain.list('yantra')).toEqual([{ account: 'a.key' }, { account: 'b.key' }]);
    expect(await keychain.get('yantra', 'b.key')).toBe('placeholder');
    expect(await keychain.get('yantra', 'missing')).toBeNull();
    expect(await keychain.delete('yantra', 'a.key')).toBe(true);
    expect(await keychain.delete('yantra', 'a.key')).toBe(false);
  });

  it('restores YANTRA_HOME when disposed', () => {
    const outer = process.env.YANTRA_HOME;
    const inner = createSandboxHome('yantra-e2e-seed-inner-');

    expect(process.env.YANTRA_HOME).toBe(inner.home);
    inner.dispose();
    expect(process.env.YANTRA_HOME).toBe(outer);
    expect(existsSync(inner.home)).toBe(false);
  });
});
