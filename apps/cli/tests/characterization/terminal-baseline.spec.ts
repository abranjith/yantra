import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { COMMAND_REGISTRY } from '@yantra/protocol';
import { describe, expect, it } from 'vitest';

import { buildProgram } from '../../src/program.js';
import { walkCommandTree } from '../registry/walk-tree.js';

import {
  normalize,
  normalizeSeparators,
  runTerminalScenario,
  runTerminalProcessScenario,
  snapshotTree,
} from './harness.js';
import { actionScenarios } from './scenarios.js';

const baselines = new URL('./baselines/', import.meta.url);
const scenarios = COMMAND_REGISTRY.commands.map((entry) => ({
  id: entry.id,
  argv: [...entry.path, '--help'],
}));

describe('@no-llm pre-migration terminal characterization', () => {
  it('covers every command path in the recursively generated help tree', () => {
    const paths = [...walkCommandTree(buildProgram())]
      .filter((node) => node.kind !== 'root')
      .map((node) => node.path.join(' '));
    expect(scenarios.map((row) => row.argv.slice(0, -1).join(' '))).toEqual(paths);
  });

  it.each(scenarios)('$id retains its terminal baseline', async ({ id, argv }) => {
    const home = await mkdtemp(join(tmpdir(), 'yantra-characterization-'));
    try {
      const actual = await runTerminalScenario({ argv, home });
      const path = new URL(`${id}.json`, baselines);
      if (process.env.CAPTURE_TERMINAL_BASELINES === '1') {
        await mkdir(baselines, { recursive: true });
        await writeFile(path, `${JSON.stringify(actual, null, 2)}\n`);
      }
      const expected: unknown = JSON.parse(await readFile(path, 'utf8'));
      expect(actual).toEqual(expected);
      expect({ ...actual, stderr: `${actual.stderr}changed\n` }).not.toEqual(expected);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it('normalizes run identities and times across separate artifact trees', async () => {
    const homes = await Promise.all([1, 2].map(() => mkdtemp(join(tmpdir(), 'yantra-tree-'))));
    try {
      for (const [index, home] of homes.entries()) {
        await writeFile(
          join(home, 'manifest.json'),
          JSON.stringify({
            id: index
              ? 'bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb'
              : 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
            time: index ? '2026-02-02T01:02:03.000Z' : '2026-01-01T01:02:03.000Z',
            home,
          }),
        );
      }
      expect(await snapshotTree(homes[0]!)).toEqual(await snapshotTree(homes[1]!));
      expect(normalize('unchanged stderr', homes[0]!)).toBe('unchanged stderr');
    } finally {
      await Promise.all(homes.map((home) => rm(home, { recursive: true, force: true })));
    }
  });

  it('normalizes the checkout path in plain and JSON-escaped diagnostics', () => {
    const missing = join(process.cwd(), 'missing.md');
    expect(normalize(missing, '/fixture-home')).toBe('<cwd>/missing.md');
    expect(normalize(JSON.stringify(missing), '/fixture-home')).toBe('"<cwd>/missing.md"');
  });

  it('normalizes every separator under the home path, plain and JSON-escaped', () => {
    const home = join(tmpdir(), 'yantra-sep-home');
    const nested = join(home, 'data', 'templates', 'fixture.md');
    expect(normalize(nested, home)).toBe('<home>/data/templates/fixture.md');
    expect(normalize(JSON.stringify({ path: nested }), home)).toBe(
      '{"path":"<home>/data/templates/fixture.md"}',
    );
  });

  describe('normalizeSeparators', () => {
    it.each([
      ['plain Windows path', '<home>\\data\\runs', '<home>/data/runs'],
      ['JSON-escaped Windows path', '"<home>\\\\data\\\\index.db"', '"<home>/data/index.db"'],
      ['checkout path', '<cwd>\\src\\a.ts', '<cwd>/src/a.ts'],
      ['bare root', '{"path":"<home>"}', '{"path":"<home>"}'],
      [
        'path ending at a quote',
        '"<home>\\\\config.yaml","x":"a\\\\b"',
        '"<home>/config.yaml","x":"a\\\\b"',
      ],
      [
        'path ending at whitespace',
        'at <home>\\a.md and C:\\other',
        'at <home>/a.md and C:\\other',
      ],
    ])('spells a %s with forward slashes on win32', (_name, input, expected) => {
      expect(normalizeSeparators(input, 'win32')).toBe(expected);
    });

    it.each(['linux', 'darwin'] as const)('leaves backslash escapes alone on %s', (platform) => {
      const value = '{"message":"wrote <home>/config.yaml\\nnext"}';
      expect(normalizeSeparators(value, platform)).toBe(value);
    });

    it('makes a Windows-recorded baseline equal POSIX output', () => {
      const windows = '{"rows":[{"path":"<home>\\\\data\\\\runs"}]}';
      const posix = '{"rows":[{"path":"<home>/data/runs"}]}';
      expect(normalizeSeparators(windows, 'win32')).toBe(normalizeSeparators(posix, 'linux'));
    });
  });

  it.concurrent.each(actionScenarios)(
    '%s retains its action baseline',
    async (id, argv) => {
      const home = await mkdtemp(join(tmpdir(), 'yantra-action-'));
      try {
        const actual = await runTerminalProcessScenario({ argv, home });
        const path = new URL(`${id}.json`, baselines);
        if (process.env.CAPTURE_TERMINAL_BASELINES === '1') {
          await mkdir(baselines, { recursive: true });
          await writeFile(path, `${JSON.stringify(actual, null, 2)}\n`);
        }
        expect(actual).toEqual(JSON.parse(await readFile(path, 'utf8')));
      } finally {
        await rm(home, { recursive: true, force: true });
      }
    },
    30_000,
  );

  it('intercepts process.exit without killing the worker', async () => {
    const home = await mkdtemp(join(tmpdir(), 'yantra-exit-'));
    try {
      const actual = await runTerminalScenario({ argv: ['run', 'missing-workflow'], home });
      expect(actual.exitCode).toBe(1);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});
