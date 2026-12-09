// @no-llm
/**
 * The window and tab icon (fix app-ui-defects): the app declared none, so the
 * window showed the browser's generic icon. It now carries the Yantra mark,
 * and the built page must reference it where the host serves files
 * (`/assets/…`; any other file path is a 404) and as a file, because the
 * CSP's `img-src 'self' blob:` refuses a `data:` icon.
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The `href` of the page's `rel="icon"` link, or null. */
function iconHref(html: string): string | null {
  const link = /<link\b[^>]*\brel="icon"[^>]*>/u.exec(html)?.[0];
  return link === undefined ? null : (/\bhref="([^"]+)"/u.exec(link)?.[1] ?? null);
}

const outDir = mkdtempSync(join(tmpdir(), 'yantra-favicon-'));

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

describe('@no-llm App icon', () => {
  it('declares the Yantra mark as an SVG icon in the page source', () => {
    const html = readFileSync(join(WEB_ROOT, 'index.html'), 'utf8');
    const href = iconHref(html);
    expect(href).toBe('/src/app/yantra-mark.svg');
    expect(html).toMatch(/<link\b[^>]*\btype="image\/svg\+xml"/u);
  });

  it('draws the TopBar mark: the circle, the square and the Ion center point', () => {
    const svg = readFileSync(join(WEB_ROOT, 'src', 'app', 'yantra-mark.svg'), 'utf8');
    expect(svg).toContain('viewBox="0 0 24 24"');
    expect(svg).toContain('r="10.5"');
    expect(svg).toContain('d="M12 3.2 20.8 12 12 20.8 3.2 12Z"');
    expect(svg).toContain('r="2.2"');
    // Readable on a dark title bar too.
    expect(svg).toContain('prefers-color-scheme: dark');
  });

  it('builds to a hashed file under /assets/, never an inline data: URI', async () => {
    await build({
      root: WEB_ROOT,
      configFile: join(WEB_ROOT, 'vite.config.ts'),
      logLevel: 'silent',
      build: { outDir, emptyOutDir: true },
    });
    const href = iconHref(readFileSync(join(outDir, 'index.html'), 'utf8'));
    expect(href).toMatch(/^\/assets\/yantra-mark-[\w-]+\.svg$/u);
    const built = readFileSync(join(outDir, href!.slice(1)), 'utf8');
    expect(built).toContain('<svg');
  }, 120_000);
});
