// @no-llm
/**
 * REV-003: the cockpit floats its panels over the live browser, which fills
 * the frame, and keeps the centre clear. Real-Chrome geometry (the canvas is
 * the topmost element at the centre) is asserted in
 * `e2e/app-live-view-window.spec.ts`; this pins the structure that produces it.
 */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { COCKPIT_GEOMETRY, CockpitLayout } from '../../../src/features/cockpit/CockpitLayout.js';

function renderLayout() {
  return render(
    <CockpitLayout
      topBar={<p>top</p>}
      status={<p>status</p>}
      understood={<p>understood</p>}
      engine={<p>engine</p>}
      command={<p>command</p>}
      backdrop={<canvas data-testid="view" />}
    />,
  );
}

describe('the cockpit frame (REV-003)', () => {
  it('fills the frame with the backdrop from lg up, hidden from assistive technology', () => {
    const { container } = renderLayout();
    const backdrop = container.querySelector('[data-slot="backdrop"]')!;
    expect(backdrop.getAttribute('aria-hidden')).toBe('true');
    expect(backdrop.className).toMatch(/\blg:absolute\b/u);
    expect(backdrop.className).toMatch(/\blg:inset-0\b/u);
    expect(backdrop.querySelector('[data-testid="view"]')).not.toBeNull();
  });

  it('gives the frame a fixed height from lg up, so panels cannot push the page away', () => {
    const { container } = renderLayout();
    const frame = container.querySelector('[data-part="cockpit"]')!;
    expect(frame.className).toMatch(/\blg:h-\[/u);
  });

  it('keeps a clear centre between the Understood and Engine rails', () => {
    const { container } = renderLayout();
    const middle = container.querySelector('[data-part="cockpit-middle"]')!;
    const children = [...middle.children].map(
      (child) => child.getAttribute('data-panel') ?? child.getAttribute('data-slot'),
    );
    expect(children).toEqual(['understood', 'viewport-window', 'engine']);
    const centre = middle.querySelector('[data-slot="viewport-window"]')!;
    expect(centre.childElementCount).toBe(0);
    expect(centre.getAttribute('aria-hidden')).toBe('true');
  });

  it('lets clicks through only where nothing is drawn: the panels stay interactive', () => {
    const { container } = renderLayout();
    const middle = container.querySelector('[data-part="cockpit-middle"]')!;
    expect(middle.className).toMatch(/\bpointer-events-none\b/u);
    for (const id of ['understood', 'engine']) {
      expect(container.querySelector(`[data-panel="${id}"]`)!.className).toMatch(
        /\bpointer-events-auto\b/u,
      );
    }
    expect(container.querySelector('[data-slot="viewport-window"]')!.className).toMatch(
      /\bpointer-events-none\b/u,
    );
  });

  it('lets each rail scroll its own content instead of growing over the page', () => {
    const { container } = renderLayout();
    for (const id of ['understood', 'engine', 'command']) {
      const plate = container.querySelector(`[data-panel="${id}"] > div`)!;
      expect(plate.className).toMatch(/\boverflow-y-auto\b/u);
    }
  });
});

describe('the running cockpit as Study 02 draws it (FEAT-073)', () => {
  it('pins the rails between the strip and the command bar at 300px and 380px', () => {
    const { container } = renderLayout();
    const middle = container.querySelector('[data-part="cockpit-middle"]')!;

    expect(middle.className).toContain('lg:grid-cols-[300px_minmax(0,1fr)_380px]');
    expect(middle.className).toContain(`lg:top-[${COCKPIT_GEOMETRY.railsTop}]`);
    expect(middle.className).toContain(`lg:bottom-[${COCKPIT_GEOMETRY.railsBottom}]`);
    expect(middle.className).toMatch(/\blg:absolute\b/u);
  });

  it('runs the status strip across the top, 12px in', () => {
    const { container } = renderLayout();
    const strip = container.querySelector('[data-panel="top-bar"]')!;

    expect(strip.className).toMatch(/\blg:absolute\b/u);
    expect(strip.className).toMatch(/\blg:inset-x-3\b/u);
    expect(strip.className).toMatch(/\blg:top-3\b/u);
  });

  it('centres the command bar at the bottom, at most 680px wide', () => {
    const { container } = renderLayout();
    const command = container.querySelector('[data-panel="command"]')!;

    expect(command.className).toMatch(/\blg:left-1\/2\b/u);
    expect(command.className).toMatch(/\blg:-translate-x-1\/2\b/u);
    expect(command.className).toContain('lg:w-[min(680px,calc(100%-1.5rem))]');
    expect(command.className).toMatch(/\blg:bottom-3\b/u);
    // Its heading is for assistive technology only.
    expect(command.querySelector('h2')!.className).toContain('sr-only');
  });

  it('lets Understood size to its content while Engine spans the rail', () => {
    const { container } = renderLayout();
    const understood = container.querySelector('[data-panel="understood"]')!;
    const engine = container.querySelector('[data-panel="engine"]')!;

    expect(understood.className).toMatch(/\blg:self-start\b/u);
    expect(understood.className).not.toMatch(/\blg:h-full\b/u);
    expect(engine.className).toMatch(/\blg:h-full\b/u);
  });

  it('keeps the clear centre click-through and empty', () => {
    const { container } = renderLayout();
    const centre = container.querySelector('[data-slot="viewport-window"]')!;

    expect(centre.className).toMatch(/\bpointer-events-none\b/u);
    expect(centre.childElementCount).toBe(0);
  });

  it('marks Solid on the frame, which drops the glass blur', () => {
    const { container } = render(
      <CockpitLayout
        topBar={<p>top</p>}
        understood={<p>u</p>}
        engine={<p>e</p>}
        command={<p>c</p>}
        surfaces="solid"
      />,
    );

    expect(container.querySelector('[data-part="cockpit"]')!.getAttribute('data-surfaces')).toBe(
      'solid',
    );
  });

  it('makes each panel’s scroll region keyboard-reachable and named', () => {
    const { container } = renderLayout();
    for (const id of ['understood', 'engine', 'command']) {
      const plate = container.querySelector(`[data-panel="${id}"] > div`)!;
      expect(plate.getAttribute('tabindex')).toBe('0');
      expect(plate.getAttribute('aria-labelledby')).toBe(`cockpit-${id}`);
    }
  });
});
