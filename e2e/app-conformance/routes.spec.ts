import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ROUTE_ID_PATTERN, STUDY02_ARTBOARDS, conformanceRoutes } from './routes.js';

const NAVIGATION = resolve(
  import.meta.dirname,
  '..',
  '..',
  'apps',
  'web',
  'src',
  'app',
  'navigation.ts',
);

const SEED = {
  researchRunId: '20261125T140212Z-research-3f9a1c07',
  parkedReversibleConsentRunId: '20261125T090000Z-monthly-bills-c0ffee01',
  liveIrreversibleConsentRunId: '20261125T141000Z-do-feedc0de',
};

/**
 * Every path the app's navigation knows: the `path:` entries and the
 * `UNLISTED_PATHS` array. Read as text, because the e2e package cannot import
 * app source (its tsconfig `rootDir` refuses it).
 */
function knownPaths(): Set<string> {
  const source = readFileSync(NAVIGATION, 'utf8');
  const paths = new Set([...source.matchAll(/\bpath: '([^']+)'/gu)].map((match) => match[1]!));
  const unlisted = /UNLISTED_PATHS[^=]*=\s*\[([\s\S]*?)\];/u.exec(source)?.[1] ?? '';
  for (const match of unlisted.matchAll(/'([^']+)'/gu)) paths.add(match[1]!);
  return paths;
}

describe('@no-llm conformance route table', () => {
  const routes = conformanceRoutes(SEED);

  it('covers every Study 02 artboard and names no other', () => {
    const artboards = new Set(routes.map((route) => route.artboard));

    expect([...artboards].sort()).toEqual([...STUDY02_ARTBOARDS].sort());
  });

  it('draws each artboard once, except Main, which also has its model choice open', () => {
    const counts = new Map<string, string[]>();
    for (const route of routes)
      counts.set(route.artboard, [...(counts.get(route.artboard) ?? []), route.id]);

    expect(counts.get('Main')).toEqual(['mission', 'mission-model-open']);
    for (const [artboard, ids] of counts) {
      if (artboard !== 'Main') expect({ artboard, ids: ids.length }).toEqual({ artboard, ids: 1 });
    }
  });

  it('opens the model choice only after the chip names the seeded default', () => {
    const open = routes.find((route) => route.id === 'mission-model-open');

    expect(open).toMatchObject({ path: '/mission', pattern: '/mission', artboard: 'Main' });
    expect(open?.setup).toBeTypeOf('function');
    expect(routes.find((route) => route.id === 'mission')?.setup).toBeTypeOf('function');
  });

  it('maps every route to a page the navigation knows', () => {
    const paths = knownPaths();

    expect(paths.size).toBeGreaterThan(10);
    for (const route of routes) {
      expect({ id: route.id, known: paths.has(route.pattern) }).toEqual({
        id: route.id,
        known: true,
      });
    }
  });

  it('fills each pattern with a concrete path', () => {
    for (const route of routes) {
      const pathname = route.path.split('?', 1)[0]!;
      const pattern = new RegExp(`^${route.pattern.replace(/\$[A-Za-z]+/gu, '[^/]+')}$`, 'u');

      expect({ id: route.id, matches: pattern.test(pathname) }).toEqual({
        id: route.id,
        matches: true,
      });
      expect(route.path).not.toContain('$');
    }
  });

  it('uses unique, filesystem-safe ids', () => {
    const ids = routes.map((route) => route.id);

    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(ROUTE_ID_PATTERN);
  });

  it('has a ready selector for every route', () => {
    for (const route of routes) expect(route.ready.trim().length).toBeGreaterThan(0);
  });

  it('rejects unsafe ids', () => {
    for (const id of ['Ledger', 'a/b', '..', 'with space', 'x'.repeat(49), 'con:1', '']) {
      expect(ROUTE_ID_PATTERN.test(id)).toBe(false);
    }
  });
});
