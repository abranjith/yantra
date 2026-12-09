/**
 * A host for the composer's model choice (FEAT-074): three registered models
 * and an effective-options read that resolves provider and model the way the
 * real host does (a flag, else the profile; nothing under `--no-llm`).
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import {
  CLI_READ_SCHEMA_VERSION,
  type EffectiveOptions,
  type ModelListResult,
  type ModelListRow,
} from '@yantra/protocol';
import type { ReactNode } from 'react';

import { Composer, type ComposerProps } from '../../src/features/composer/Composer.js';
import { RpcProvider } from '../../src/host/app-rpc.js';

import { readAnswer } from './cli-documents.js';
import { FakeRpc } from './fake-rpc.js';

const HOME = process.platform === 'win32' ? 'C:\\Users\\u' : '/home/u';

export const MODEL_ROWS: readonly ModelListRow[] = [
  {
    provider: 'anthropic',
    id: 'claude-haiku-4-5',
    input: ['text', 'image'],
    credential: 'env',
    default: true,
  },
  {
    provider: 'anthropic',
    id: 'claude-sonnet-4-5',
    input: ['text', 'image'],
    credential: 'keychain',
    default: false,
  },
  { provider: 'ollama', id: 'llama3.1:8b', input: ['text'], credential: 'absent', default: false },
];

/** `yantra model list --json` for `rows`. */
export function modelList(rows: readonly ModelListRow[]): ModelListResult {
  return { schemaVersion: CLI_READ_SCHEMA_VERSION, kind: 'model.list', rows: [...rows] };
}

export function flagValue(argv: readonly string[], flag: string): string | undefined {
  const at = argv.indexOf(flag);
  return at === -1 ? undefined : argv[at + 1];
}

/** A host resolving provider and model like the real read: flag, else the profile. */
export function modelHost(rows: readonly ModelListRow[] = MODEL_ROWS): FakeRpc {
  return new FakeRpc()
    .answer('read.mission_context', { home: HOME, platform: process.platform })
    .answer('read.template.list', {
      schema: null,
      value: { kind: 'template_list', items: [{ name: 'weekly-digest' }] },
      next_cursor: null,
    })
    .answer('read.model.list', readAnswer('ModelListResult', modelList(rows)))
    .answer('read.effective_options', (params): EffectiveOptions => {
      const argv = params.argv as string[];
      const none = argv.includes('--no-llm');
      const provider = flagValue(argv, '--provider');
      const model = flagValue(argv, '--model');
      const preference = { kind: 'preference', key: 'agent.model' } as const;
      return {
        path: params.path as string[],
        mode: none ? 'deterministic' : 'llm',
        options: none
          ? []
          : [
              {
                option: 'provider',
                flag: '--provider',
                value: provider ?? 'anthropic',
                source: provider === undefined ? preference : { kind: 'flag' },
              },
              {
                option: 'model',
                flag: '--model',
                value: model ?? 'claude-haiku-4-5',
                source: model === undefined ? preference : { kind: 'flag' },
              },
              {
                option: 'thinking',
                flag: '--thinking',
                value: 'off',
                source: { kind: 'default' },
              },
            ],
      };
    });
}

export function renderComposer(rpc: FakeRpc, props: ComposerProps = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = (children: ReactNode) => (
    <RpcProvider rpc={rpc}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </RpcProvider>
  );
  return render(wrap(<Composer {...props} />));
}

/** The model chip, once it names a model. */
export async function chip(name: RegExp | string = /^Model for this run: /u): Promise<HTMLElement> {
  return screen.findByRole('button', { name });
}

export function twinText(): string {
  return document.querySelector('[data-part="command"]')?.textContent ?? '';
}
