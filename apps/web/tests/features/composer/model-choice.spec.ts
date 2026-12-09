import type { EffectiveOptionView, EffectiveOptions, ModelListRow } from '@yantra/protocol';
import { describe, expect, it } from 'vitest';

import {
  buildComposerModel,
  composerArgv,
  type ComposerPath,
  type ComposerValues,
} from '../../../src/features/composer/composer-model.js';
import {
  NONE_KEY,
  baselineOf,
  currentLabel,
  modelChoiceState,
  pickModel,
  pickNone,
  sourceNote,
  type ModelBaseline,
} from '../../../src/features/composer/model-choice.js';

const HAIKU: ModelListRow = {
  provider: 'anthropic',
  id: 'claude-haiku-4-5',
  input: ['text', 'image'],
  credential: 'env',
  default: true,
};
const SONNET: ModelListRow = {
  provider: 'anthropic',
  id: 'claude-sonnet-4-5',
  input: ['text', 'image'],
  credential: 'keychain',
  default: false,
};
const LLAMA: ModelListRow = {
  provider: 'ollama',
  id: 'llama3.1:8b',
  input: ['text'],
  credential: 'absent',
  default: false,
};
const ROWS = [HAIKU, SONNET, LLAMA];

const PREFERENCE = { kind: 'preference', key: 'agent.model' } as const;
const BASELINE: ModelBaseline = {
  provider: 'anthropic',
  id: 'claude-haiku-4-5',
  source: PREFERENCE,
};

function view(
  option: string,
  flag: string,
  value: string,
  source = PREFERENCE,
): EffectiveOptionView {
  return { option, flag, value, source };
}

/** Effective options as the host resolves them: provider and model unless `--no-llm`. */
function effectiveFor(path: ComposerPath, values: ComposerValues): EffectiveOptions {
  const none = values.options.llm === true;
  const provider = values.options.provider;
  const model = values.options.model;
  return {
    path: [path],
    mode: none ? 'deterministic' : 'llm',
    options: none
      ? []
      : [
          typeof provider === 'string'
            ? view('provider', '--provider', provider, { kind: 'flag' } as never)
            : view('provider', '--provider', 'anthropic'),
          typeof model === 'string'
            ? view('model', '--model', model, { kind: 'flag' } as never)
            : view('model', '--model', 'claude-haiku-4-5'),
        ],
  };
}

function values(options: ComposerValues['options'] = {}): ComposerValues {
  return { positional: 'q', options };
}

function modelOf(path: ComposerPath, vals: ComposerValues, resolved = true) {
  return buildComposerModel({
    path,
    values: vals,
    effective: resolved ? effectiveFor(path, vals) : null,
  });
}

describe('@no-llm model choice: the current model', () => {
  it('is the effective model with its source when nothing is set', () => {
    const state = modelChoiceState(modelOf('ask', values()), ROWS, 'ask', BASELINE);

    expect(state.current).toEqual({
      kind: 'model',
      provider: 'anthropic',
      id: 'claude-haiku-4-5',
      source: PREFERENCE,
    });
    expect(state.setHere).toBe(false);
    expect(currentLabel(state.current)).toBe('claude-haiku-4-5');
  });

  it('is No AI when --no-llm is set', () => {
    const state = modelChoiceState(modelOf('ask', values({ llm: true })), ROWS, 'ask', BASELINE);

    expect(state.current).toEqual({ kind: 'none' });
    expect(state.selectedKey).toBe(NONE_KEY);
    expect(state.setHere).toBe(true);
    expect(currentLabel(state.current)).toBe('No AI');
  });

  it('takes a set provider and model over the effective ones', () => {
    const vals = values({ provider: 'ollama', model: 'llama3.1:8b' });
    // Effective values not loaded yet: the set values still win.
    const state = modelChoiceState(modelOf('research', vals, false), ROWS, 'research', BASELINE);

    expect(state.current).toEqual({
      kind: 'model',
      provider: 'ollama',
      id: 'llama3.1:8b',
      source: { kind: 'flag' },
    });
    expect(state.setHere).toBe(true);
    expect(state.entries.find((entry) => entry.key === state.selectedKey)?.id).toBe('llama3.1:8b');
  });

  it('is unknown before anything resolves and nothing names a model', () => {
    const state = modelChoiceState(modelOf('ask', values(), false), [], 'ask', null);

    expect(state.current).toEqual({ kind: 'unknown' });
    expect(state.selectedKey).toBeNull();
    expect(currentLabel(state.current)).toBe('Default model');
  });

  it('falls back to the baseline while the composer probe is still loading', () => {
    const state = modelChoiceState(modelOf('ask', values(), false), ROWS, 'ask', BASELINE);

    expect(state.current).toMatchObject({ kind: 'model', id: 'claude-haiku-4-5' });
  });

  it('finds the provider of a model set alone from the registry', () => {
    const state = modelChoiceState(
      modelOf('ask', values({ model: 'claude-sonnet-4-5' }), false),
      ROWS,
      'ask',
      BASELINE,
    );

    expect(state.current).toMatchObject({ provider: 'anthropic', id: 'claude-sonnet-4-5' });
  });
});

describe('@no-llm model choice: modes', () => {
  it.each([
    ['ask', true, true],
    ['research', true, true],
    ['do', true, false],
    ['run', false, false],
    ['resume', false, false],
  ] as const)('%s: visible %s, No AI %s', (path, visible, allowNone) => {
    const state = modelChoiceState(modelOf(path, values()), ROWS, path, BASELINE);

    expect(state.visible).toBe(visible);
    expect(state.allowNone).toBe(allowNone);
  });
});

describe('@no-llm model choice: entries', () => {
  it('lists the registered models, in registry order, with their facts', () => {
    const state = modelChoiceState(modelOf('ask', values()), ROWS, 'ask', BASELINE);

    expect(state.entries.map((entry) => [entry.id, entry.isDefault, entry.credential])).toEqual([
      ['claude-haiku-4-5', true, 'env'],
      ['claude-sonnet-4-5', false, 'keychain'],
      ['llama3.1:8b', false, 'absent'],
    ]);
    expect(state.entries.every((entry) => entry.note === null)).toBe(true);
    expect(new Set(state.entries.map((entry) => entry.key)).size).toBe(3);
  });

  it.each([
    [{ kind: 'default' } as const, 'built-in default'],
    [{ kind: 'env', name: 'YANTRA_AGENT_MODEL' } as const, 'from YANTRA_AGENT_MODEL'],
    [PREFERENCE, 'your preference'],
  ])('adds an unregistered current model labelled by its source (%o)', (source, note) => {
    const baseline: ModelBaseline = { provider: 'anthropic', id: 'claude-opus-4-1', source };
    const state = modelChoiceState(modelOf('ask', values(), false), [SONNET], 'ask', baseline);

    expect(state.entries.map((entry) => [entry.id, entry.note])).toEqual([
      ['claude-sonnet-4-5', null],
      ['claude-opus-4-1', note],
    ]);
    expect(state.selectedKey).toBe(state.entries[1]?.key);
  });

  it('with an empty registry, lists only the model that applies', () => {
    const baseline: ModelBaseline = {
      provider: 'anthropic',
      id: 'claude-haiku-4-5',
      source: { kind: 'default' },
    };
    const state = modelChoiceState(modelOf('ask', values()), [], 'ask', baseline);

    expect(state.entries).toHaveLength(1);
    expect(state.entries[0]).toMatchObject({ id: 'claude-haiku-4-5', note: 'built-in default' });
  });

  it('keeps the default model choosable while No AI is chosen', () => {
    const state = modelChoiceState(modelOf('ask', values({ llm: true })), [], 'ask', BASELINE);

    expect(state.entries.map((entry) => entry.id)).toEqual(['claude-haiku-4-5']);
    expect(state.selectedKey).toBe(NONE_KEY);
  });

  it('lists a model set here that the registry lacks, and the baseline too', () => {
    const vals = values({ provider: 'openai', model: 'gpt-x' });
    const state = modelChoiceState(modelOf('ask', vals), [], 'ask', BASELINE);

    expect(state.entries.map((entry) => [entry.id, entry.note])).toEqual([
      ['claude-haiku-4-5', 'your preference'],
      ['gpt-x', 'set for this run'],
    ]);
  });

  it('labels every source kind', () => {
    expect(sourceNote({ kind: 'config', key: 'x' })).toBe('from your settings');
    expect(sourceNote({ kind: 'flag' })).toBe('set for this run');
    expect(sourceNote({ kind: 'schedule' } as never)).toBe('from the schedule');
    expect(sourceNote({ kind: 'workflow' } as never)).toBe('from the workflow');
  });
});

describe('@no-llm model choice: picking', () => {
  it('sets nothing when the effective model is picked', () => {
    const next = pickModel(values({ provider: 'ollama', model: 'llama3.1:8b' }), HAIKU, BASELINE);

    expect(next.options).toEqual({});
  });

  it('sets provider and model for another model, and clears --no-llm', () => {
    const next = pickModel(values({ llm: true, depth: '3' }), SONNET, BASELINE);

    expect(next.options).toEqual({
      depth: '3',
      provider: 'anthropic',
      model: 'claude-sonnet-4-5',
    });
    expect(composerArgv(modelOf('ask', next))).toEqual([
      'q',
      '--provider',
      'anthropic',
      '--model',
      'claude-sonnet-4-5',
    ]);
  });

  it('picking the default after No AI clears --no-llm and sets nothing else', () => {
    const next = pickModel(values({ llm: true }), HAIKU, BASELINE);

    expect(next.options).toEqual({});
  });

  it('sets both flags when no baseline is known', () => {
    const next = pickModel(values(), HAIKU, null);

    expect(next.options).toEqual({ provider: 'anthropic', model: 'claude-haiku-4-5' });
  });

  it('No AI sets --no-llm and clears provider and model, keeping other options', () => {
    const next = pickNone(values({ provider: 'ollama', model: 'llama3.1:8b', depth: '2' }));

    expect(next.options).toEqual({ depth: '2', llm: true });
    expect(next.positional).toBe('q');
  });

  it('never changes the values it was given', () => {
    const before = values({ llm: true });

    pickModel(before, SONNET, BASELINE);
    pickNone(values());

    expect(before.options).toEqual({ llm: true });
  });
});

describe('@no-llm model choice: the baseline', () => {
  it('reads the model and provider the host resolves with no flags', () => {
    const baseline = baselineOf(
      [view('provider', '--provider', 'anthropic'), view('model', '--model', 'claude-haiku-4-5')],
      ROWS,
    );

    expect(baseline).toEqual(BASELINE);
  });

  it('finds the provider in the registry when the host names only a model', () => {
    expect(baselineOf([view('model', '--model', 'llama3.1:8b')], ROWS)?.provider).toBe('ollama');
    expect(baselineOf([view('model', '--model', 'unknown')], ROWS)?.provider).toBe('');
  });

  it('falls back to the registry row the profile selects, or nothing', () => {
    expect(baselineOf(null, ROWS)).toMatchObject({ id: 'claude-haiku-4-5' });
    expect(baselineOf([], [SONNET])).toBeNull();
  });
});
