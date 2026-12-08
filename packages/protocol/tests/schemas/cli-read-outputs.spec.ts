import { describe, expect, it } from 'vitest';

import {
  CLI_READ_OUTPUT_SCHEMAS,
  ConfigPathResult,
  DaemonStatusResult,
  SchedulesResult,
} from '../../src/index.js';

const FIXTURES: Readonly<Record<keyof typeof CLI_READ_OUTPUT_SCHEMAS, unknown>> = {
  ConfigPathResult: {
    schemaVersion: '0.2',
    kind: 'config.path',
    rows: [{ name: 'home', path: '/x', source: 'default' }],
  },
  ConfigListResult: { schemaVersion: '0.2', kind: 'config.list', config: {} },
  ConfigGetResult: { schemaVersion: '0.2', kind: 'config.get', key: 'x', value: 1 },
  ConfigValidateResult: {
    schemaVersion: '0.2',
    kind: 'config.validate',
    valid: true,
    path: '/x/config.yaml',
  },
  ModelListResult: { schemaVersion: '0.2', kind: 'model.list', rows: [] },
  SitesListResult: { schemaVersion: '0.2', kind: 'sites', rows: [] },
  BrowserListResult: {
    schemaVersion: '0.2',
    kind: 'browser_list',
    selection: { source: 'auto', executablePath: null, origin: 'default' },
    effective: { status: 'unavailable' },
    managed: {},
  },
  TemplateListResult: { schemaVersion: '0.2', kind: 'template_list', tag: null, items: [] },
  TemplateShowResult: {
    schemaVersion: '0.2',
    kind: 'template_show',
    name: 'x',
    path: '/x.md',
    markdown: '',
    template: { name: 'x', description: null, guidance: null, tags: [], hash: 'h', slotCount: 0 },
    slots: [],
  },
  ShowResult: {
    schemaVersion: '0.2',
    kind: 'show',
    item: { kind: 'workflow', name: 'x', yaml: '{}', locatorCounts: {} },
  },
  SchedulesResult: [],
  UsageResult: {
    schemaVersion: '0.2',
    kind: 'usage',
    rows: [],
    totals: { taskCount: 0, totalCostUsd: 0 },
  },
  DaemonStatusResult: {
    running: false,
    pid: null,
    schedulesLoaded: 0,
    nextFires: [],
    pendingConfirmations: 0,
  },
  ProfileResult: {
    schemaVersion: '0.2',
    kind: 'profile',
    profilePath: '/profile.yaml',
    preferences: [],
  },
  PrefsResult: { schemaVersion: '0.2', kind: 'prefs', rows: [] },
};

describe('@no-llm generated-surface CLI read schemas', () => {
  it('parses one representative document for every schema', () => {
    for (const [name, schema] of Object.entries(CLI_READ_OUTPUT_SCHEMAS)) {
      expect(schema.safeParse(FIXTURES[name as keyof typeof FIXTURES]).success).toBe(true);
    }
  });

  it('requires schemaVersion on every envelope', () => {
    for (const [name, schema] of Object.entries(CLI_READ_OUTPUT_SCHEMAS)) {
      if (schema === SchedulesResult || schema === DaemonStatusResult) continue;
      const fixture = { ...(FIXTURES[name as keyof typeof FIXTURES] as Record<string, unknown>) };
      delete fixture.schemaVersion;
      expect(schema.safeParse(fixture).success).toBe(false);
    }
  });

  it('describes every config-path field for generated documentation', () => {
    expect(ConfigPathResult.description).toContain('config path');
    expect(ConfigPathResult.shape.rows.description).toBeTruthy();
  });
});

describe('@no-llm ScheduleRow upcoming (FEAT-073)', () => {
  const row = {
    id: 'sch-1',
    workflowName: 'price-watch-orbit',
    cronExpr: '0 8 * * *',
    params: {},
    notifyTarget: 'desktop',
    onConfirm: 'park',
    enabled: true,
    createdAt: '2026-11-20T08:00:00.000Z',
    lastFireAt: null,
    nextFireAt: '2026-11-26T08:00:00.000Z',
    pendingConfirmation: false,
  };

  it('parses rows written before upcoming existed', () => {
    expect(SchedulesResult.parse([row])[0]?.upcoming).toBeUndefined();
  });

  it('round-trips upcoming fires and refuses more than 50', () => {
    const upcoming = ['2026-11-26T08:00:00.000Z', '2026-11-27T08:00:00.000Z'];
    expect(SchedulesResult.parse([{ ...row, upcoming }])[0]?.upcoming).toEqual(upcoming);
    expect(SchedulesResult.parse([{ ...row, upcoming: [] }])[0]?.upcoming).toEqual([]);
    const tooMany = Array.from({ length: 51 }, () => '2026-11-26T08:00:00.000Z');
    expect(() => SchedulesResult.parse([{ ...row, upcoming: tooMany }])).toThrow();
  });

  it('parses rows written before upcomingDays existed (REV-004)', () => {
    expect(SchedulesResult.parse([row])[0]?.upcomingDays).toBeUndefined();
  });

  it('round-trips per-day counts and refuses bad ones (REV-004)', () => {
    const upcomingDays = [
      { date: '2026-11-25', count: 0 },
      { date: '2026-11-26', count: 100 },
    ];
    expect(SchedulesResult.parse([{ ...row, upcomingDays }])[0]?.upcomingDays).toEqual(
      upcomingDays,
    );
    expect(SchedulesResult.parse([{ ...row, upcomingDays: [] }])[0]?.upcomingDays).toEqual([]);
    const day = (date: string, count: number) => [{ ...row, upcomingDays: [{ date, count }] }];
    expect(() => SchedulesResult.parse(day('2026-11-26', 101))).toThrow();
    expect(() => SchedulesResult.parse(day('2026-11-26', -1))).toThrow();
    expect(() => SchedulesResult.parse(day('2026-11-26', 1.5))).toThrow();
    expect(() => SchedulesResult.parse(day('26/11/2026', 1))).toThrow();
    expect(() =>
      SchedulesResult.parse([
        { ...row, upcomingDays: [{ date: '2026-11-26', count: 1, extra: true }] },
      ]),
    ).toThrow();
    const eight = Array.from({ length: 8 }, () => ({ date: '2026-11-26', count: 1 }));
    expect(() => SchedulesResult.parse([{ ...row, upcomingDays: eight }])).toThrow();
  });
});
