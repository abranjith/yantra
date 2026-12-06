/**
 * Library › Templates (FEAT-073 TASK-010, Interface Study 02
 * `Library-templates`): the saved templates as a selectable list beside a
 * preview of the selected one.
 *
 * - The list (`yantra template list`): name, description, tags and when it
 *   was edited. The selection is the URL's `?selected=`; the first template
 *   when none is named.
 * - The preview (`yantra template show <name>`): Outline (the guidance and
 *   each slot in words) or File (the Markdown verbatim). A list slot with no
 *   maximum gets an Amber note.
 * - Actions: Use in a run (Mission with the template set), Check it
 *   (`yantra template lint`, its result shown here), Copy path, Remove
 *   (`yantra template remove`, confirmed), and the CLI twin.
 * - The toolbar: Add a template file (`template save`) and New template
 *   (`template new`). `?do=` opens either form, or Check a template, from
 *   the command palette.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link as RouterLink, useNavigate } from '@tanstack/react-router';
import type {
  CommandResultMessage,
  InvocationSummary,
  TemplateListResult,
  TemplateListRow,
  TemplateShowResult,
} from '@yantra/protocol';
import { findLeaf } from '@yantra/protocol/commands';
import {
  Button,
  buttonStyles,
  cn,
  Dialog,
  DialogTrigger,
  Icon,
  SegmentedControl,
  Tooltip,
  TooltipTrigger,
} from '@yantra/ui';
import { useEffect, useId, useState, type ReactNode } from 'react';

import { useToasts } from '../../app/shell/toasts.js';
import { commandTemplate } from '../../generated/command-template.js';
import { buildInvocation } from '../../generated/form-model.js';
import { GeneratedForm } from '../../generated/GeneratedForm.js';
import { readDocument, readFailure } from '../../generated/read-document.js';
import { invokeCommand } from '../../generated/use-invocation.js';
import { useRpc } from '../../host/app-rpc.js';
import { displayInvocation, InvocationTwin } from '../cockpit/cli-twin.js';

import {
  documentGuidance,
  outlineSlots,
  unboundedNote,
  type OutlineSlot,
} from './template-outline.js';

/** What a template is, over the list. */
export const TEMPLATES_INTRO =
  'A template shapes the document a run writes: its headings, tables and guidance for the model. Use one with Ask, Research or Do.';

const EDITED = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

/** "edited 12 Nov". */
export function editedWords(iso: string): string {
  const time = Date.parse(iso);
  return Number.isNaN(time) ? 'edited —' : `edited ${EDITED.format(new Date(time))}`;
}

/** The toolbar and palette actions, in the order the toolbar draws them. */
const PAGE_ACTIONS = [
  { command: 'template save', label: 'Add a template file', primary: false, toolbar: true },
  { command: 'template new', label: 'New template', primary: true, toolbar: true },
  { command: 'template lint', label: 'Check a template', primary: false, toolbar: false },
] as const;

/** Every saved template. */
function useTemplates() {
  const rpc = useRpc();
  return useQuery({
    queryKey: ['templates'],
    queryFn: async () =>
      (await readDocument(rpc, { method: 'read.template.list' })) as TemplateListResult,
  });
}

/** One template's show document. */
function useTemplate(name: string | undefined) {
  const rpc = useRpc();
  return useQuery({
    queryKey: ['template-show', name],
    enabled: name !== undefined,
    queryFn: async () =>
      (await readDocument(rpc, {
        method: 'read.template.show',
        args: [name ?? ''],
      })) as TemplateShowResult,
  });
}

/** Re-reads the templates when a command the page started finishes. */
function useRefreshOnResult(): void {
  const rpc = useRpc();
  const client = useQueryClient();
  useEffect(
    () =>
      rpc.on('invocation.result', () => {
        void client.invalidateQueries({ queryKey: ['templates'] });
        void client.invalidateQueries({ queryKey: ['template-show'] });
      }),
    [rpc, client],
  );
}

/** A toolbar or palette action: the command's generated form in a dialog. */
function ActionDialog({
  command: path,
  label,
  primary,
  defaultOpen,
}: {
  readonly command: string;
  readonly label: string;
  readonly primary: boolean;
  readonly defaultOpen: boolean;
}): ReactNode {
  const command = findLeaf(path.split(' '));
  if (command === undefined) return null;
  return (
    <DialogTrigger defaultOpen={defaultOpen}>
      <TooltipTrigger>
        <Button variant={primary ? 'primary' : 'secondary'}>{label}</Button>
        <Tooltip className="max-w-96 type-engine">{commandTemplate(command)}</Tooltip>
      </TooltipTrigger>
      <Dialog title={label}>
        <GeneratedForm command={command} cwd="/" />
      </Dialog>
    </DialogTrigger>
  );
}

/** A palette action with no toolbar button, opened at once. */
function OpenedAction({
  command: path,
  label,
}: {
  readonly command: string;
  readonly label: string;
}): ReactNode {
  const [open, setOpen] = useState(true);
  const command = findLeaf(path.split(' '));
  if (command === undefined || !open) return null;
  return (
    <Dialog title={label} isOpen onOpenChange={setOpen}>
      <GeneratedForm command={command} cwd="/" />
    </Dialog>
  );
}

/** One template in the list. */
function TemplateCard({
  row,
  selected,
}: {
  readonly row: TemplateListRow;
  readonly selected: boolean;
}): ReactNode {
  const navigate = useNavigate();
  return (
    <li>
      <button
        type="button"
        aria-pressed={selected}
        onClick={() => {
          void navigate({ to: '/templates', search: { selected: row.name }, replace: true });
        }}
        data-template={row.name}
        className={cn(
          'flex w-full flex-col gap-2 rounded-frame border p-4 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
          selected
            ? 'border-accent bg-surface ring-1 ring-accent ring-inset'
            : 'border-rule hover:border-rule-strong',
        )}
      >
        <span className="type-engine text-body font-semibold break-all text-ink">{row.name}</span>
        {row.description === null ? null : (
          <span className="text-body text-ink">{row.description}</span>
        )}
        <span className="flex flex-wrap items-center gap-1.5 text-caption text-ink-3">
          {row.tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex h-5 items-center rounded-full border border-rule-strong px-2 text-ink-2"
            >
              {tag}
            </span>
          ))}
          <span data-volatile>{editedWords(row.modified)}</span>
        </span>
      </button>
    </li>
  );
}

/** One slot of the Outline. */
function OutlineRow({ slot }: { readonly slot: OutlineSlot }): ReactNode {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 border-t border-rule py-3">
      <span className="text-lead font-semibold text-ink">{slot.heading}</span>
      <span className="inline-flex h-5.5 items-center self-start rounded-chip border border-rule bg-sunken px-2 type-engine text-micro whitespace-nowrap text-ink-2">
        {slot.kind}
      </span>
      <span className="col-span-2 text-caption text-ink-2">{slot.detail}</span>
      {slot.guidance === null ? null : (
        <span className="col-span-2 text-caption text-ink-2 italic">
          <span className="mr-1.5 type-engine text-micro text-ink-3 not-italic">guidance:</span>
          {slot.guidance}
        </span>
      )}
    </li>
  );
}

/** The result of `yantra template lint`, once it is known. */
type CheckState =
  | { readonly status: 'idle' }
  | { readonly status: 'checking'; readonly invocationId: string | null }
  | {
      readonly status: 'done';
      readonly outcome: CommandResultMessage | null;
      readonly exitCode: number;
    }
  | { readonly status: 'failed'; readonly message: string };

/** Starts `yantra template lint <name>` and follows it to its result. */
function useCheck(name: string): readonly [CheckState, () => void] {
  const rpc = useRpc();
  const [state, setState] = useState<CheckState>({ status: 'idle' });
  const invocationId = state.status === 'checking' ? state.invocationId : null;

  useEffect(() => {
    if (invocationId === null) return undefined;
    const offResult = rpc.on('invocation.result', (params) => {
      if (params.invocation_id !== invocationId) return;
      const outcome = params.outcome as CommandResultMessage;
      setState({ status: 'done', outcome, exitCode: outcome.exit_code });
    });
    const offChanged = rpc.on('invocation.changed', (params) => {
      const summary = params as unknown as InvocationSummary;
      if (summary.invocation_id !== invocationId || summary.result === null) return;
      const exitCode = summary.result.exit_code;
      // The result notice carries the output; this keeps the page from
      // waiting forever if it was missed.
      setState((current) =>
        current.status === 'checking' ? { status: 'done', outcome: null, exitCode } : current,
      );
    });
    return () => {
      offResult();
      offChanged();
    };
  }, [rpc, invocationId]);

  const start = (): void => {
    const command = findLeaf(['template', 'lint']);
    if (command === undefined) return;
    setState({ status: 'checking', invocationId: null });
    invokeCommand(rpc, buildInvocation(command, { 'name-or-path': name }, '/'))
      .then((summary) => {
        setState((current) =>
          current.status === 'checking'
            ? { status: 'checking', invocationId: summary.invocation_id }
            : current,
        );
      })
      .catch((error: unknown) => {
        setState({
          status: 'failed',
          message: error instanceof Error ? error.message : String(error),
        });
      });
  };
  return [state, start] as const;
}

/** The lint result, inline under the preview. */
function CheckResult({ state }: { readonly state: CheckState }): ReactNode {
  if (state.status === 'idle') return null;
  if (state.status === 'checking') {
    return (
      <p role="status" data-part="check-result" className="text-caption text-ink-2">
        Checking…
      </p>
    );
  }
  if (state.status === 'failed') {
    return (
      <p role="alert" data-part="check-result" className="text-caption text-signal-failed-ink">
        Couldn’t check it. {state.message}
      </p>
    );
  }
  const outcome = state.outcome;
  if (state.exitCode === 0) {
    return (
      <p role="status" data-part="check-result" className="flex items-center gap-2 text-caption">
        <Icon name="outcome.fulfilled" size={16} className="text-signal-fulfilled-ink" />
        <span className="font-semibold text-signal-fulfilled-ink">No problems found.</span>
        <span className="text-ink-2">yantra template lint read every slot.</span>
      </p>
    );
  }
  const detail =
    outcome === null
      ? `It stopped with exit code ${String(state.exitCode)}.`
      : outcome.type === 'error'
        ? [outcome.message, outcome.remediation].filter((part) => part !== null).join(' ')
        : (outcome.text ?? `It stopped with exit code ${String(state.exitCode)}.`);
  return (
    <div role="alert" data-part="check-result" className="flex flex-col gap-1 text-caption">
      <p className="flex items-center gap-2 font-semibold text-signal-failed-ink">
        <Icon name="outcome.failed" size={16} />
        Problems found
      </p>
      <p className="whitespace-pre-wrap text-ink-2">{detail}</p>
    </div>
  );
}

/** Copies the template's path. */
function CopyPath({ path }: { readonly path: string }): ReactNode {
  const toasts = useToasts();
  return (
    <Button
      variant="secondary"
      onPress={() => {
        navigator.clipboard.writeText(path).then(
          () => toasts?.add({ title: 'Path copied', tone: 'info' }),
          () => toasts?.add({ title: 'Couldn’t copy the path', tone: 'failed' }),
        );
      }}
    >
      Copy path
    </Button>
  );
}

/** Remove: the `template remove` form, which asks before it deletes. */
function RemoveAction({ name }: { readonly name: string }): ReactNode {
  const command = findLeaf(['template', 'remove']);
  if (command === undefined) return null;
  return (
    <DialogTrigger>
      <Button variant="quiet">Remove</Button>
      <Dialog title={`Remove ${name}`}>
        <GeneratedForm command={command} cwd="/" initialValues={{ name }} />
      </Dialog>
    </DialogTrigger>
  );
}

/** The selected template's preview. */
function Preview({ name }: { readonly name: string }): ReactNode {
  const headingId = useId();
  const shown = useTemplate(name);
  const [view, setView] = useState<'outline' | 'file'>('outline');
  const [check, startCheck] = useCheck(name);
  if (shown.isPending) {
    return (
      <section aria-label="Template preview" aria-busy="true" className={PREVIEW}>
        <p role="status" className="p-6 text-ink-2">
          Loading…
        </p>
      </section>
    );
  }
  if (shown.isError) {
    return (
      <section aria-label="Template preview" className={PREVIEW}>
        <p role="alert" className="p-6 text-signal-failed-ink">
          Couldn’t load {name}. {readFailure(shown.error)}
        </p>
      </section>
    );
  }
  const document = shown.data;
  const slots = outlineSlots(document.slots);
  const unbounded = slots.filter((slot) => slot.unbounded);
  return (
    <section aria-labelledby={headingId} data-part="template-preview" className={PREVIEW}>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5 border-b border-rule px-5.5 py-4.5">
        <div className="min-w-0 flex-[1_1_240px]">
          <h2 id={headingId} className="type-engine text-lead font-semibold break-all text-ink">
            {document.name}
          </h2>
          <p data-volatile className="type-engine text-micro break-all text-ink-3">
            {document.path}
          </p>
        </div>
        <SegmentedControl
          aria-label="View"
          options={[
            { id: 'outline', label: 'Outline' },
            { id: 'file', label: 'File' },
          ]}
          value={view}
          onChange={(next) => {
            setView(next === 'file' ? 'file' : 'outline');
          }}
        />
      </div>
      {unbounded.map((slot) => {
        const note = unboundedNote(slot);
        return (
          <div
            key={slot.key}
            role="note"
            className="mx-5.5 mt-4 flex items-start gap-2.5 rounded-control border border-signal-partial bg-signal-partial/8 px-3 py-2.5 text-body"
          >
            <Icon
              name="status.info"
              size={16}
              className="mt-0.5 shrink-0 text-signal-partial-ink"
            />
            <span>
              <b className="font-semibold">{note.title}</b>{' '}
              <span className="text-ink-2">{note.advice}</span>
            </span>
          </div>
        );
      })}
      {view === 'outline' ? (
        <div data-part="outline" className="flex flex-col px-5.5 pt-4.5 pb-2">
          <p className="mb-3 text-body text-ink-2 italic">{documentGuidance(document.template)}</p>
          <ul aria-label="Slots" className="flex flex-col">
            {slots.map((slot) => (
              <OutlineRow key={slot.key} slot={slot} />
            ))}
          </ul>
        </div>
      ) : (
        <pre
          aria-label="Template file"
          className="mx-5.5 mt-4.5 mb-2 overflow-auto rounded-control border border-rule bg-sunken p-4 type-engine text-caption whitespace-pre-wrap break-words text-ink"
        >
          {document.markdown}
        </pre>
      )}
      <div className="flex flex-col gap-3 px-5.5 pt-4 pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <RouterLink
            to="/mission"
            search={{ template: document.name }}
            className={buttonStyles({ variant: 'primary' })}
          >
            Use in a run
          </RouterLink>
          <Button variant="secondary" isPending={check.status === 'checking'} onPress={startCheck}>
            Check it
          </Button>
          <CopyPath path={document.path} />
          <RemoveAction name={document.name} />
          <span className="flex-1" />
          <InvocationTwin
            invocation={displayInvocation(['template', 'show'], [document.name])}
            variant="bar"
          />
        </div>
        <CheckResult state={check} />
      </div>
    </section>
  );
}

const PREVIEW =
  'flex min-w-0 flex-[999_1_560px] flex-col rounded-frame border border-rule bg-surface';

/** See the module comment. */
export function TemplatesView({
  selected,
  openAction,
}: {
  /** `?selected=`: the template to preview. */
  readonly selected?: string | undefined;
  /** `?do=`: a page action to open at once. */
  readonly openAction?: string | undefined;
}): ReactNode {
  const templates = useTemplates();
  useRefreshOnResult();
  const rows = templates.data?.items ?? [];
  const current = rows.find((row) => row.name === selected) ?? rows[0];
  const opened = PAGE_ACTIONS.find((action) => !action.toolbar && action.command === openAction);
  return (
    <div className="flex flex-col gap-5.5">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <p className="min-w-0 flex-[1_1_420px] text-body text-ink-2">{TEMPLATES_INTRO}</p>
        {PAGE_ACTIONS.filter((action) => action.toolbar).map((action) => (
          <ActionDialog
            key={action.command}
            command={action.command}
            label={action.label}
            primary={action.primary}
            defaultOpen={action.command === openAction}
          />
        ))}
      </div>
      {templates.isPending ? (
        <p role="status" className="text-ink-2">
          Loading…
        </p>
      ) : templates.isError ? (
        <p role="alert" className="text-signal-failed-ink">
          Couldn’t load saved templates. {readFailure(templates.error)}
        </p>
      ) : current === undefined ? (
        <p className="rounded-control border border-rule bg-surface px-4 py-3 text-ink-2">
          No saved templates yet. Start one with New template, or add a Markdown template file.
        </p>
      ) : (
        <div className="flex flex-wrap items-start gap-5">
          <ul
            aria-label="Saved templates"
            data-part="template-list"
            className="flex max-w-115 min-w-0 flex-[1_1_360px] flex-col gap-2.5"
          >
            {rows.map((row) => (
              <TemplateCard key={row.name} row={row} selected={row.name === current.name} />
            ))}
          </ul>
          <Preview key={current.name} name={current.name} />
        </div>
      )}
      {opened === undefined ? null : <OpenedAction command={opened.command} label={opened.label} />}
    </div>
  );
}
