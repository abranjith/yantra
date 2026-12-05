/**
 * The Inbox (`/inbox`; laid out as Interface Study 02 `Inbox` draws it,
 * FEAT-073 TASK-008): decisions only you can make, in three sections.
 *
 * - **Needs you now**: consents a live run is waiting on.
 * - **Waiting for you**: parked consents, changed settings, missing
 *   information, handoffs and unclear starts.
 * - **Earlier**: decided and expired consents, as a compact list.
 *
 * The count beside the title, the top bar's badge and the Bindu are one
 * number: Now plus Waiting (the window's interventions store, REV-005).
 */

import { createRoute } from '@tanstack/react-router';
import type { InboxItem } from '@yantra/protocol';
import type { ReactNode } from 'react';

import { rootRoute } from '../app/root-route.js';
import { PageHeader } from '../app/shell/PageHeader.js';
import { inboxSections } from '../features/inbox/inbox-model.js';
import {
  EarlierList,
  HandoffCard,
  InputCard,
  NeedsReviewCard,
  StartUnknownCard,
} from '../features/inbox/InboxCards.js';
import { ConsentCard } from '../features/interventions/ConsentCard.js';
import { useInterventions } from '../features/interventions/interventions-context.js';
import {
  useInterventionsStore,
  type InterventionsStore,
} from '../features/interventions/interventions-store.js';

function Card({
  item,
  store,
}: {
  readonly item: InboxItem;
  readonly store: InterventionsStore;
}): ReactNode {
  switch (item.kind) {
    case 'consent_live':
    case 'consent_parked':
      return <ConsentCard item={item} store={store} />;
    case 'needs_review':
      return <NeedsReviewCard item={item} store={store} />;
    case 'input':
      return <InputCard item={item} />;
    case 'handoff':
      return <HandoffCard item={item} store={store} />;
    case 'start_unknown':
      return <StartUnknownCard item={item} store={store} />;
    case 'expired':
      return null;
  }
}

function Section({
  id,
  title,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="type-label text-ink-2">
        {title}
      </h2>
      {children}
    </section>
  );
}

function InboxPage(): ReactNode {
  // The window's store (REV-005): the shell started it, so the badge, the
  // Bindu and this page show one count.
  const store = useInterventions();
  const state = useInterventionsStore(store);
  const sections = inboxSections(state.items);

  return (
    <section className="flex max-w-4xl flex-col gap-8">
      <PageHeader
        eyebrow={null}
        title="Inbox"
        description="Decisions only you can make. Nothing here goes ahead until you answer."
        aside={
          <p className="type-engine text-caption text-ink-2" aria-live="polite">
            {state.count} waiting
          </p>
        }
      />
      {state.error !== null ? <p role="alert">{state.error}</p> : null}
      {state.loading && state.items.length === 0 ? <p role="status">Loading…</p> : null}
      {!state.loading && state.items.length === 0 ? (
        <p className="text-ink-2">Nothing needs you. Decisions will show up here.</p>
      ) : null}
      {sections.now.length === 0 ? null : (
        <Section id="inbox-now" title="Needs you now">
          {sections.now.map((item) => (
            <Card key={item.item_id} item={item} store={store} />
          ))}
        </Section>
      )}
      {sections.waiting.length === 0 ? null : (
        <Section id="inbox-waiting" title="Waiting for you">
          {sections.waiting.map((item) => (
            <Card key={item.item_id} item={item} store={store} />
          ))}
        </Section>
      )}
      {sections.earlier.length === 0 ? null : (
        <Section id="inbox-earlier" title="Earlier">
          <EarlierList items={sections.earlier} />
        </Section>
      )}
    </section>
  );
}

export const inboxRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/inbox',
  component: InboxPage,
});
