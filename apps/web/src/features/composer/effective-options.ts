/**
 * The composer's effective-options read (`read.effective_options`), shared by
 * the composer's probe and the model choice's baseline so both use one cache
 * entry when no option is set.
 */

import type { EffectiveOptions } from '@yantra/protocol';

import type { AppRpc } from '../../host/app-rpc.js';

import type { ComposerPath } from './composer-model.js';

/** A stand-in operand, so effective values are not re-read on every keystroke. */
export const PROBE_OPERAND = 'composer-probe';

/** The query for the effective options of `path` with `argv`, from `cwd`. */
export function effectiveQuery(
  rpc: AppRpc,
  path: ComposerPath,
  argv: readonly string[],
  cwd: string | null,
) {
  return {
    queryKey: ['effective-options', path, argv, cwd],
    queryFn: () =>
      rpc.request<EffectiveOptions>('read.effective_options', { path: [path], argv, cwd }),
  };
}
