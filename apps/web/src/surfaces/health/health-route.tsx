import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type {
  DoctorCheck,
  DoctorResult,
  InvocationState,
  InvocationSummary,
} from '@yantra/protocol';
import { createInvocationId } from '@yantra/protocol/commands';
import {
  Button,
  cn,
  Disclosure,
  DisclosurePanel,
  DisclosureTrigger,
  Icon,
  Tooltip,
  TooltipTrigger,
} from '@yantra/ui';
import { useEffect, useState, type ReactNode } from 'react';

import { PageHeader } from '../../app/shell/PageHeader.js';
import { useRpc } from '../../host/app-rpc.js';

import { AgentSmokePanel } from './agent-smoke-panel.js';
import {
  attentionChecks,
  checkedWords,
  HEALTH_INTRO,
  healthCounts,
  remediationTwin,
} from './health-model.js';
import { HostEnvironmentPanel } from './host-environment.js';
import { PossibleOrphansPanel } from './possible-orphans.js';
import {
  REMEDIATION_ROUTE_PATHS,
  resolveRemediations,
  type RemediationAction,
} from './remediations.js';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isTerminalState(state: InvocationState): boolean {
  return (
    state === 'finished' ||
    state === 'discarded' ||
    state === 'never_started' ||
    state === 'needs_review'
  );
}

function invokeButtonLabel(defaultLabel: string, state: InvocationState | null): string {
  if (state === null) return defaultLabel;
  switch (state) {
    case 'queued':
    case 'reserved':
      return 'Queued…';
    case 'spawning':
    case 'claimed':
      return 'Starting…';
    case 'running':
      return 'Running…';
    case 'start_unknown':
      return 'Checking…';
    default:
      return defaultLabel;
  }
}

interface ActiveRemediationRun {
  readonly remediationId: string;
  readonly summary: InvocationSummary;
}

/**
 * Health (`/health`, FEAT-071 TASK-006/TASK-007): renders every `yantra doctor`
 * check from an in-process `read.doctor` call, browser and search provenance,
 * and engineered remediation actions from `REMEDIATION_CATALOG`.
 */
export function HealthSurface(): ReactNode {
  const rpc = useRpc();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [activeRun, setActiveRun] = useState<ActiveRemediationRun | null>(null);
  const [invokeError, setInvokeError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['health', 'doctor'],
    queryFn: () => rpc.request<DoctorResult>('read.doctor', { refresh: false }),
  });

  const rerun = useMutation({
    mutationFn: () => rpc.request<DoctorResult>('read.doctor', { refresh: true }),
    onSuccess: (fresh) => {
      queryClient.setQueryData(['health', 'doctor'], fresh);
    },
  });

  const invokeRemediation = useMutation({
    mutationFn: async ({
      remediationId,
      path,
      argv,
    }: {
      readonly remediationId: string;
      readonly path: readonly string[];
      readonly argv: readonly string[];
    }) => {
      setInvokeError(null);
      const summary = await rpc.request<InvocationSummary>('command.invoke', {
        invocation: {
          invocation_id: createInvocationId(),
          path: [...path],
          argv: [...argv],
          cwd: '/',
        },
        displayed_effective: { settings: [], content: [] },
      });
      return { remediationId, summary };
    },
    onSuccess: ({ remediationId, summary }) => {
      if (isTerminalState(summary.state)) {
        setActiveRun(null);
        rerun.mutate();
        return;
      }
      setActiveRun({ remediationId, summary });
    },
    onError: (err) => {
      setActiveRun(null);
      setInvokeError(err instanceof Error ? err.message : 'Failed to run remediation.');
    },
  });

  const activeInvocationId = activeRun?.summary.invocation_id ?? null;

  useEffect(() => {
    if (activeInvocationId === null) return undefined;

    const finishAndRefresh = (): void => {
      setActiveRun(null);
      rerun.mutate();
    };

    const offResult = rpc.on('invocation.result', (params) => {
      if (params.invocation_id === activeInvocationId) {
        finishAndRefresh();
      }
    });

    const offChanged = rpc.on('invocation.changed', () => {
      void rpc
        .request<InvocationSummary>('read.invocation', { invocation_id: activeInvocationId })
        .then((fresh) => {
          if (isTerminalState(fresh.state)) {
            finishAndRefresh();
          } else {
            setActiveRun((prev) =>
              prev?.summary.invocation_id === activeInvocationId
                ? { ...prev, summary: fresh }
                : prev,
            );
          }
        })
        .catch(() => {
          // Best-effort refresh; invocation.result will still trigger completion.
        });
    });

    return () => {
      offResult();
      offChanged();
    };
  }, [rpc, activeInvocationId, rerun]);

  const data = query.data;
  const error = query.error ?? rerun.error;

  const handleAction = (remediationId: string, action: RemediationAction): void => {
    if (action.kind === 'invoke') {
      invokeRemediation.mutate({
        remediationId,
        path: action.path,
        argv: action.argv,
      });
      return;
    }
    if (action.kind === 'navigate') {
      void navigate({
        to: REMEDIATION_ROUTE_PATHS[action.route],
        search: action.params,
      });
    }
  };

  const counts = healthCounts(data?.checks ?? []);
  const attention = attentionChecks(data?.checks ?? []);
  const passed = (data?.checks ?? []).filter((check) => check.status === 'ok');

  const remediationButtons = (check: DoctorCheck): ReactNode => {
    const actionable = resolveRemediations(check).filter((item) => item.action.kind !== 'text');
    if (actionable.length === 0) return null;
    return actionable.map((item) => {
      const isThisActive = activeRun?.remediationId === item.id;
      const isThisInvoking =
        invokeRemediation.isPending && invokeRemediation.variables?.remediationId === item.id;
      const disabled =
        item.action.kind === 'invoke' && (isThisActive || isThisInvoking || rerun.isPending);
      const label =
        item.action.kind === 'invoke'
          ? invokeButtonLabel(
              item.label,
              isThisActive ? activeRun.summary.state : isThisInvoking ? 'spawning' : null,
            )
          : item.label;
      return (
        <Button
          key={item.id}
          size="sm"
          variant="secondary"
          isDisabled={disabled}
          onPress={() => {
            handleAction(item.id, item.action);
          }}
        >
          {label}
        </Button>
      );
    });
  };

  return (
    <section className="flex max-w-215 flex-col gap-6">
      <PageHeader
        title="Health"
        path="/health"
        eyebrow={null}
        description={HEALTH_INTRO}
        aside={
          query.dataUpdatedAt > 0 ? (
            <span data-volatile className="text-caption text-ink-3">
              Checked {checkedWords(query.dataUpdatedAt)}
            </span>
          ) : null
        }
        actions={
          <TooltipTrigger>
            <Button
              variant="secondary"
              isDisabled={query.isLoading || rerun.isPending}
              onPress={() => {
                rerun.mutate();
              }}
            >
              {rerun.isPending ? 'Checking…' : 'Check again'}
            </Button>
            <Tooltip className="type-engine">yantra doctor --refresh</Tooltip>
          </TooltipTrigger>
        }
      />

      {error !== null && error !== undefined ? (
        <p
          role="alert"
          className="rounded-frame border border-rule bg-surface p-4 text-caption text-signal-failed-ink"
        >
          {error instanceof Error ? error.message : 'Couldn’t run the checks.'}
        </p>
      ) : null}

      {invokeError !== null ? (
        <p
          role="alert"
          className="rounded-frame border border-rule bg-surface p-4 text-caption text-signal-failed-ink"
        >
          {invokeError}
        </p>
      ) : null}

      {query.isLoading ? <p className="text-caption text-ink-2">Running the checks…</p> : null}

      {data !== undefined ? (
        <>
          <div
            role="status"
            data-part="health-summary"
            data-testid="health-summary"
            data-overall={data.overall}
            className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-frame border border-rule bg-surface px-4 py-3 text-body text-ink-2"
          >
            <span className="inline-flex items-center gap-1.5">
              <Icon name="outcome.fulfilled" size={16} className="text-signal-fulfilled-ink" />
              <b className="text-ink">{counts.passed}</b> passed
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Icon name="outcome.partial" size={16} className="text-signal-partial-ink" />
              <b className="text-ink">{counts.warn}</b> to look at
            </span>
            {counts.fail === 0 ? null : (
              <span className="inline-flex items-center gap-1.5">
                <Icon name="outcome.failed" size={16} className="text-signal-failed-ink" />
                <b className="text-ink">{counts.fail}</b> to fix
              </span>
            )}
          </div>

          {attention.length === 0 ? null : (
            <section aria-labelledby="health-attention" className="flex flex-col gap-2.5">
              <h2 id="health-attention" className="type-label text-ink-3">
                Needs attention
              </h2>
              <ul data-testid="health-attention" className="flex flex-col gap-2.5">
                {attention.map((check) => {
                  const twin = remediationTwin(check);
                  const buttons = remediationButtons(check);
                  return (
                    <li
                      key={check.id}
                      data-check={check.id}
                      data-status={check.status}
                      className={cn(
                        'flex items-start gap-3 rounded-frame border bg-surface p-4',
                        check.status === 'fail' ? 'border-signal-failed' : 'border-signal-partial',
                      )}
                    >
                      <Icon
                        name={check.status === 'fail' ? 'outcome.failed' : 'outcome.partial'}
                        size={20}
                        className={
                          check.status === 'fail'
                            ? 'mt-0.5 text-signal-failed-ink'
                            : 'mt-0.5 text-signal-partial-ink'
                        }
                      />
                      <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-6 gap-y-3">
                        <div className="min-w-0 flex-[1_1_320px]">
                          <p className="text-body font-semibold text-ink">{check.title}</p>
                          <p className="text-caption text-ink-2">
                            {[check.summary, check.remediation]
                              .filter((part): part is string => part !== undefined && part !== '')
                              .join(' ')}
                          </p>
                        </div>
                        {buttons === null && twin === null ? null : (
                          <div className="flex flex-col items-start gap-2">
                            {buttons === null ? null : (
                              <div className="flex flex-wrap gap-2">{buttons}</div>
                            )}
                            {twin === null ? null : (
                              <code
                                aria-label="The same command in a terminal"
                                className="rounded-chip border border-rule bg-sunken px-2 py-1 type-engine text-micro text-ink-2"
                              >
                                {twin}
                              </code>
                            )}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {passed.length === 0 ? null : (
            <section aria-labelledby="health-passed" className="flex flex-col gap-2.5">
              <h2 id="health-passed" className="type-label text-ink-3">
                Passed
              </h2>
              <ul
                data-testid="health-passed"
                className="rounded-frame border border-rule bg-surface"
              >
                {passed.map((check) => (
                  <li
                    key={check.id}
                    data-check={check.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-rule px-4 py-2.5 text-caption first:border-t-0"
                  >
                    <Icon name="nav.check" size={16} className="text-signal-fulfilled-ink" />
                    <span className="shrink-0 text-ink">{check.title}</span>
                    <span
                      title={check.summary}
                      className="min-w-0 flex-1 truncate text-right type-engine text-micro text-ink-3"
                    >
                      {check.summary}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-4">
            <HostEnvironmentPanel />
            <PossibleOrphansPanel />
            <AgentSmokePanel />
          </div>

          <Disclosure>
            <DisclosureTrigger headingLevel={2}>Browser and search details</DisclosureTrigger>
            <DisclosurePanel>
              <ProvenanceDetails data={data} />
            </DisclosurePanel>
          </Disclosure>
        </>
      ) : null}
    </section>
  );
}

/** Where the browser and search choices came from (`yantra doctor` provenance). */
function ProvenanceDetails({ data }: { readonly data: DoctorResult }): ReactNode {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-micro text-ink-2">
        Platform <span className="type-engine text-ink">{data.platform}</span> · Node{' '}
        <span className="type-engine text-ink">{data.nodeVersion}</span> · Protocol{' '}
        <span className="type-engine text-ink">{data.version}</span>
      </p>
      {data.browser !== undefined ? (
        <section
          aria-labelledby="health-browser-heading"
          className="flex flex-col gap-2 rounded-frame border border-rule bg-surface p-4 text-caption"
        >
          <h2 id="health-browser-heading" className="font-medium text-ink">
            Browser provenance
          </h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-micro">
            <dt className="text-ink-2">Selection</dt>
            <dd className="type-engine text-ink">
              {data.browser.source} ({data.browser.origin}
              {data.browser.ownership !== undefined ? `, ${data.browser.ownership}` : ''})
            </dd>
            {data.browser.executablePath !== undefined ? (
              <>
                <dt className="text-ink-2">Executable</dt>
                <dd className="type-engine break-all text-ink">{data.browser.executablePath}</dd>
              </>
            ) : null}
            {data.browser.browserVersion !== undefined ? (
              <>
                <dt className="text-ink-2">Browser version</dt>
                <dd className="type-engine text-ink">{data.browser.browserVersion}</dd>
              </>
            ) : null}
            <dt className="text-ink-2">Compatibility</dt>
            <dd className="type-engine text-ink">{data.browser.compatibility}</dd>
            <dt className="text-ink-2">Managed build</dt>
            <dd className="type-engine text-ink">
              {data.browser.managedBuild ?? 'absent'} ({data.browser.managedRoot})
            </dd>
            <dt className="text-ink-2">Superseded builds</dt>
            <dd className="type-engine text-ink">
              {String(data.browser.orphanCount)} ({formatBytes(data.browser.reclaimableBytes)}{' '}
              reclaimable)
            </dd>
          </dl>
          {data.browser.remediation !== undefined ? (
            <p className="mt-1 text-micro text-ink-2">{data.browser.remediation}</p>
          ) : null}
        </section>
      ) : null}

      {data.search !== undefined ? (
        <section
          aria-labelledby="health-search-heading"
          className="flex flex-col gap-2 rounded-frame border border-rule bg-surface p-4 text-caption"
        >
          <h2 id="health-search-heading" className="font-medium text-ink">
            Search provenance
          </h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-micro">
            <dt className="text-ink-2">Provider</dt>
            <dd className="type-engine text-ink">{data.search.provider}</dd>
            <dt className="text-ink-2">Kind</dt>
            <dd className="type-engine text-ink">{data.search.kind}</dd>
            <dt className="text-ink-2">Selected via</dt>
            <dd className="type-engine text-ink">{data.search.via}</dd>
          </dl>
        </section>
      ) : null}
    </div>
  );
}
