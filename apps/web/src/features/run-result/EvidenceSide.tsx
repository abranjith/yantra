/**
 * The evidence pane of the Run result page (FEAT-066 TASK-006): renders the
 * one selected citation from {@link useEvidence}, beside the document.
 *
 * - A source opens in source mode with its quote and back-references.
 * - An action opens in action mode; an id the run did not record (or any
 *   action of an older Brief without `actions`) shows "Action evidence not
 *   recorded for this run".
 * - "Supports" buttons scroll to and focus the citing claim.
 */

import { ActionEvidence, EvidencePane, SourceEvidence } from '@yantra/ui';
import { useEffect, useRef, type ReactNode } from 'react';

import { formatTimestamp } from '../format.js';

import { evidenceKey, useEvidence } from './EvidenceProvider.js';

/** Scrolls to a claim and moves focus to it (a user action). */
export function goToClaim(targetId: string): void {
  const target = document.getElementById(targetId);
  if (target === null) return;
  target.scrollIntoView?.({ block: 'center' });
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus();
}

/** The wide-window breakpoint (Tailwind `lg`): below it the column stacks under the document. */
const WIDE = '(min-width: 64rem)';

/** The hint the column shows while no evidence is selected. */
export const EVIDENCE_HINT = 'Select any number in the Brief to see what supports it.';

/** The selected evidence, or the hint; see the module comment. */
function Selected(): ReactNode {
  const evidence = useEvidence();
  const selected = evidence.selected;
  if (selected === null) {
    return <p className="text-caption text-ink-2">{EVIDENCE_HINT}</p>;
  }
  const ref = selected.ref;
  const backReferences = evidence.index.backRefs.get(evidenceKey(ref)) ?? [];
  // Only a reader's chip press moves focus; the first citation shown on load does not.
  const autoFocus = selected.origin !== null;

  if (ref.kind === 'source') {
    const source = evidence.index.sources.get(ref.n);
    return (
      <EvidencePane
        heading={`Source ${String(ref.n)}`}
        onClose={evidence.close}
        backReferences={backReferences}
        backReferencesLabel="Supports"
        onBackReference={goToClaim}
        autoFocus={autoFocus}
      >
        {source === undefined ? (
          <p className="text-ink-2">Source not recorded for this run</p>
        ) : (
          <SourceEvidence source={source} formatTime={formatTimestamp} />
        )}
      </EvidencePane>
    );
  }
  return (
    <EvidencePane
      heading={`Action ${ref.id}`}
      onClose={evidence.close}
      backReferences={backReferences}
      backReferencesLabel="Supports"
      onBackReference={goToClaim}
      autoFocus={autoFocus}
    >
      <ActionEvidence
        action={evidence.index.actions?.get(ref.id) ?? null}
        onShowCapture={evidence.showCapture}
      />
    </EvidencePane>
  );
}

/**
 * The evidence column (Interface Study 02 `Run-result`, FEAT-073): a heading,
 * the hint, and the selected evidence. It opens on the document's first
 * citation. On a narrow window, where it sits under the document, a chip
 * press scrolls it into view.
 */
export function EvidenceSide(): ReactNode {
  const evidence = useEvidence();
  const column = useRef<HTMLDivElement>(null);
  const selected = evidence.selected;
  useEffect(() => {
    if (selected?.origin == null) return;
    const wide = typeof window.matchMedia === 'function' && window.matchMedia(WIDE).matches;
    if (!wide) column.current?.scrollIntoView?.({ block: 'start' });
  }, [selected]);
  return (
    <div ref={column} data-part="evidence-column" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="type-label text-ink-3">Evidence</h2>
        {selected === null ? null : <p className="text-caption text-ink-2">{EVIDENCE_HINT}</p>}
      </div>
      <div aria-live="polite">
        <Selected />
      </div>
    </div>
  );
}
