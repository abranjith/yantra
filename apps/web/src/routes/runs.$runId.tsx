/**
 * Run result (`/runs/<id>`, FEAT-066 TASK-005; laid out as Interface Study 02
 * `Run-result` draws it, FEAT-073 TASK-007): the `open` command's in-app
 * adapter.
 *
 * - The header: a breadcrumb back to the Ledger, the outcome in plain words,
 *   the mode and a mono line of when, how long and what it cost, the goal as
 *   the page heading, the actions (Run again, Audit, Open as a page, Show in
 *   folder) and the command `yantra show <id>`.
 * - No tabs: the document sits on a paper card at reading width, with the
 *   evidence column beside it (sticky on a wide window, under it on a narrow
 *   one), and "Files in this run" under the document.
 * - Each artifact renders its own state: a missing, corrupt, older-format or
 *   oversized document shows why and how to recover, and the rest of the
 *   page still renders. Only an unknown run is a route-level error.
 * - A live run shows its state and refreshes on change hints.
 * - The Audit (`/runs/<id>/audit`) is the same header over the audit.
 */

import { createRoute, Link as RouterLink } from '@tanstack/react-router';
import type { ArtifactInventoryItem, RunResultView } from '@yantra/protocol';
import {
  Button,
  Disclosure,
  DisclosurePanel,
  DisclosureTrigger,
  Icon,
  OutcomeBadge,
  Popover,
  PopoverDialog,
  PopoverTrigger,
  buttonStyles,
} from '@yantra/ui';
import { useMemo, type ReactNode } from 'react';

import { rootRoute } from '../app/root-route.js';
import { useRunResult, useRunsChangeInvalidation } from '../data/runs.js';
import { AuditView } from '../features/audit/AuditView.js';
import { displayInvocation, InvocationTwin } from '../features/cockpit/cli-twin.js';
import { formatBytes, formatCost, formatDuration, formatTimestamp } from '../features/format.js';
import { RecoveryActions } from '../features/recovery/RecoveryActions.js';
import { DownloadArtifact, ViewerLink } from '../features/run-result/artifact-links.js';
import { BriefDocument } from '../features/run-result/BriefDocument.js';
import {
  EvidenceProvider,
  firstCitation,
  indexBrief,
  indexSources,
} from '../features/run-result/EvidenceProvider.js';
import { EvidenceSide } from '../features/run-result/EvidenceSide.js';
import { liveDisplayedState } from '../features/run-result/live-state.js';
import { NoDocumentResult } from '../features/run-result/NoDocumentResult.js';
import { SlotState } from '../features/run-result/SlotState.js';
import { TemplatedDocument } from '../features/run-result/TemplatedDocument.js';
import { ShowInFolder } from '../features/viewers/ShowInFolder.js';
import { RpcCallError } from '../host/rpc-client.js';

/** The two views of a run: its result, or its audit. */
export type RunView = 'result' | 'audit';

/** The run's cost, when its document recorded model usage. */
function runCost(view: RunResultView): number | null {
  const document = view.document;
  if (document.kind === 'none' || document.slot.state !== 'ok') return null;
  return document.slot.value.metadata.usage?.cost_usd ?? null;
}

/** The mono line under the outcome: when, how long, what it cost. */
export function metaLine(view: RunResultView): string {
  const parts = [formatTimestamp(view.started_at)];
  if (view.duration_ms !== null) parts.push(formatDuration(view.duration_ms));
  const cost = runCost(view);
  if (cost !== null) parts.push(formatCost(cost));
  return parts.join(' · ');
}

/** "Open as a page": the standalone brief.html, when the run wrote one. */
function OpenAsPage({ view }: { readonly view: RunResultView }): ReactNode {
  if (!view.artifacts.some((item) => item.path === 'brief.html')) return null;
  return (
    <DownloadArtifact runId={view.run_id} path="brief.html" variant="quiet">
      <Icon name="action.openExternal" size={16} />
      Open as a page
    </DownloadArtifact>
  );
}

/** "Show in folder": the command that opens the run's folder, in a popover. */
function ShowInFolderAction({ runId }: { readonly runId: string }): ReactNode {
  return (
    <PopoverTrigger>
      <Button size="sm" variant="quiet">
        Show in folder
      </Button>
      <Popover placement="bottom start">
        <PopoverDialog aria-label="Show in folder" className="flex max-w-md flex-col gap-2 p-3">
          <p className="text-caption text-ink-2">
            The app can’t open folders yet. In a terminal, this opens the run’s folder:
          </p>
          <ShowInFolder runId={runId} />
        </PopoverDialog>
      </Popover>
    </PopoverTrigger>
  );
}

function RunHeader({
  view,
  current,
}: {
  readonly view: RunResultView;
  readonly current: RunView;
}): ReactNode {
  return (
    <header className="flex max-w-[980px] flex-col gap-2.5">
      <nav aria-label="Breadcrumb">
        <ol className="flex flex-wrap items-center gap-2 text-caption text-ink-2">
          <li>
            <RouterLink
              to="/runs"
              activeOptions={{ exact: true }}
              className="text-ink-2 hover:text-ink"
            >
              Ledger
            </RouterLink>
          </li>
          <li aria-hidden="true" className="text-ink-3">
            ›
          </li>
          {current === 'audit' ? (
            <>
              <li>
                <RouterLink
                  to="/runs/$runId"
                  params={{ runId: view.run_id }}
                  activeOptions={{ exact: true }}
                  className="type-engine text-ink-2 hover:text-ink"
                >
                  {view.run_id}
                </RouterLink>
              </li>
              <li aria-hidden="true" className="text-ink-3">
                ›
              </li>
              <li aria-current="page" className="text-ink">
                Audit
              </li>
            </>
          ) : (
            <li aria-current="page" className="type-engine text-ink">
              {view.run_id}
            </li>
          )}
        </ol>
      </nav>
      <div className="flex flex-wrap items-center gap-3">
        <OutcomeBadge
          className="vt-run-outcome"
          status={view.status}
          taskOutcome={view.task_outcome ?? undefined}
          displayedState={liveDisplayedState(view)}
        />
        {view.mode === 'unknown' ? null : (
          <span data-part="mode" className="type-label text-ink-2">
            {view.mode}
          </span>
        )}
        <span data-part="meta" data-volatile="" className="type-engine text-caption text-ink-2">
          {metaLine(view)}
        </span>
      </div>
      {/* The finish (FEAT-067) morphs the cockpit's goal here and may focus this heading. */}
      <h1
        tabIndex={-1}
        data-focus-target="run-heading"
        className="vt-run-goal max-w-[980px] text-title font-semibold text-ink"
      >
        {view.title}
      </h1>
      {view.outcome_reason === null || view.live !== null ? null : (
        <p data-part="outcome-reason" className="max-w-[980px] text-ink-2">
          {view.outcome_reason}
        </p>
      )}
      {view.live?.state === 'unknown_owner' ? (
        <p role="note" className="text-signal-partial-ink">
          Status unknown — the owner of this run can’t be verified.
        </p>
      ) : null}
      <div data-part="run-actions" className="flex flex-wrap items-center gap-2 pt-1">
        {view.live === null ? <RecoveryActions runId={view.run_id} /> : null}
        {current === 'audit' ? (
          <RouterLink
            to="/runs/$runId"
            params={{ runId: view.run_id }}
            className={buttonStyles({ variant: 'secondary', size: 'sm' })}
          >
            Result
          </RouterLink>
        ) : (
          <RouterLink
            to="/runs/$runId/audit"
            params={{ runId: view.run_id }}
            className={buttonStyles({ variant: 'secondary', size: 'sm' })}
          >
            Audit
          </RouterLink>
        )}
        <OpenAsPage view={view} />
        <ShowInFolderAction runId={view.run_id} />
      </div>
      <InvocationTwin
        invocation={displayInvocation(['show'], [view.run_id])}
        variant="bar"
        label="The same command in a terminal"
        className="max-w-[640px]"
      />
    </header>
  );
}

/** The document and its evidence column. */
export function DocumentRegion({ view }: { readonly view: RunResultView }): ReactNode {
  const document = view.document;
  const index = useMemo(() => {
    if (document.kind === 'brief' && document.slot.state === 'ok')
      return indexBrief(document.slot.value);
    if (document.kind === 'templated_report' && document.slot.state === 'ok') {
      return indexSources(document.slot.value.sources);
    }
    return indexSources([]);
  }, [document]);
  const first = useMemo(
    () =>
      document.kind === 'brief' && document.slot.state === 'ok'
        ? firstCitation(document.slot.value, index)
        : index.sources.size === 0
          ? null
          : { kind: 'source' as const, n: Math.min(...index.sources.keys()) },
    [document, index],
  );

  if (document.kind === 'none') {
    return <NoDocumentResult view={view} files={<FilesRegion view={view} />} />;
  }
  if (document.slot.state !== 'ok') {
    return (
      <div className="flex flex-col gap-6">
        <SlotState
          slot={document.slot}
          label={document.kind === 'brief' ? 'Brief' : 'document'}
          runId={view.run_id}
          artifacts={view.artifacts}
        />
        <FilesDisclosure view={view} />
      </div>
    );
  }
  const hasEvidence = index.sources.size > 0 || (index.actions?.size ?? 0) > 0;
  return (
    <EvidenceProvider index={index} initialRef={first}>
      <div className="flex flex-wrap items-start gap-6">
        <div
          data-part="document-card"
          className="flex min-w-0 max-w-[860px] flex-[999_1_640px] flex-col gap-6 rounded-frame border border-rule bg-surface px-8 pt-7 pb-6"
        >
          {document.kind === 'brief' ? (
            <BriefDocument brief={document.slot.value} runId={view.run_id} />
          ) : (
            <TemplatedDocument report={document.slot.value} />
          )}
          <FilesDisclosure view={view} />
        </div>
        {hasEvidence ? (
          <div
            data-part="evidence-side"
            className="min-w-0 max-w-[420px] flex-[1_1_340px] lg:sticky lg:top-5"
          >
            <EvidenceSide />
          </div>
        ) : null}
      </div>
    </EvidenceProvider>
  );
}

function FileAction({
  item,
  runId,
}: {
  readonly item: ArtifactInventoryItem;
  readonly runId: string;
}) {
  if (item.exposure === 'typed') return <span className="text-ink-2">Shown on this page</span>;
  if (item.exposure === 'download') {
    return (
      <DownloadArtifact runId={runId} path={item.path}>
        Download
      </DownloadArtifact>
    );
  }
  return (
    <ViewerLink runId={runId} path={item.path}>
      View
    </ViewerLink>
  );
}

/** Every public file of the run. */
export function FilesRegion({ view }: { readonly view: RunResultView }): ReactNode {
  if (view.artifacts.length === 0)
    return <p className="text-ink-2">No files recorded for this run.</p>;
  return (
    <div className="flex flex-col gap-2">
      <ul aria-label="Run files" className="flex flex-col gap-1">
        {view.artifacts.map((item) => (
          <li key={item.path} data-file={item.path} className="flex flex-wrap items-center gap-3">
            <span className="type-engine text-ink">{item.path}</span>
            <span className="text-ink-2">{formatBytes(item.bytes)}</span>
            <FileAction item={item} runId={view.run_id} />
          </li>
        ))}
      </ul>
      {view.artifacts_truncated ? (
        <p role="note" className="text-ink-2">
          Only the first {view.artifacts.length} files are listed.
        </p>
      ) : null}
    </div>
  );
}

/** "Files in this run", collapsed under the document. */
function FilesDisclosure({ view }: { readonly view: RunResultView }): ReactNode {
  return (
    <Disclosure data-part="run-files" className="border-t border-rule pt-3">
      <DisclosureTrigger headingLevel={2}>
        Files in this run · {String(view.artifacts.length)}
        {view.artifacts_truncated ? '+' : ''}
      </DisclosureTrigger>
      <DisclosurePanel>
        <FilesRegion view={view} />
      </DisclosurePanel>
    </Disclosure>
  );
}

/** The Run result page for one run, or its Audit. */
export function RunPage({
  runId,
  view: current = 'result',
}: {
  readonly runId: string;
  readonly view?: RunView;
}): ReactNode {
  const result = useRunResult(runId);
  useRunsChangeInvalidation();

  if (result.isError) {
    const notFound = result.error instanceof RpcCallError && result.error.reason === 'not_found';
    return (
      <div className="flex flex-col gap-3">
        <h1 className="type-headline text-ink">
          {notFound ? 'Run not found' : 'Couldn’t load this run'}
        </h1>
        <p className="text-ink-2">
          {notFound ? `There is no run ${runId}.` : result.error.message}
        </p>
        <div className="flex items-center gap-3">
          {notFound ? null : (
            <Button size="sm" icon="action.retry" onPress={() => void result.refetch()}>
              Retry
            </Button>
          )}
          <RouterLink to="/runs" className="text-accent-ink underline underline-offset-2">
            Back to the Ledger
          </RouterLink>
        </div>
      </div>
    );
  }
  if (result.data === undefined) {
    return (
      <p role="status" className="text-ink-2">
        Loading run…
      </p>
    );
  }
  const view = result.data;
  return (
    <div className="flex flex-col gap-6" data-run-view={current}>
      <RunHeader view={view} current={current} />
      {current === 'audit' ? (
        <AuditView runId={view.run_id} artifacts={view.artifacts} />
      ) : (
        <DocumentRegion view={view} />
      )}
    </div>
  );
}

function RunResultPage(): ReactNode {
  const { runId } = runRoute.useParams();
  return <RunPage runId={runId} />;
}

/** `/runs/$runId`. */
export const runRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/runs/$runId',
  component: RunResultPage,
});
