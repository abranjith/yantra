/**
 * Table: virtualized, cursor-paged and accessible (TASK-011).
 *
 * Built on React Aria's `Table` inside `Virtualizer` with `TableLayout`, so
 * 10,000 rows render with a bounded DOM. Paging is the caller's business:
 * the table renders React Aria's load-more sentinel row and calls
 * `onLoadMore` when it scrolls into view, only while `loadState` is `idle`.
 */

import type { CSSProperties, Key, ReactNode } from 'react';
import {
  Cell,
  Collection,
  Column,
  Row,
  Table as AriaTable,
  TableBody,
  TableHeader,
  TableLayout,
  TableLoadMoreItem,
  Virtualizer,
} from 'react-aria-components';

import { cn, focusRing } from '../lib/cn.js';

import { Button } from './Button.js';

export interface TableColumn<T> {
  readonly id: string;
  /** One line; a longer label is cut with an ellipsis and shown whole on hover. */
  readonly header: string;
  /** What the column holds, shown on hover after the header. */
  readonly description?: string;
  readonly cell: (row: T) => ReactNode;
  /** Exactly one column names each row for assistive technology. */
  readonly isRowHeader?: boolean;
  readonly width?: number | `${number}fr` | `${number}%`;
  readonly align?: 'start' | 'end';
  /** `engine` sets the cell in the mono voice (IDs, URLs, refs). */
  readonly voice?: 'body' | 'engine';
}

/**
 * `idle`: more may load; `loading`: a page is in flight; `error`: the last
 * page failed (a Retry row shows); `exhausted`: there is nothing more.
 */
export type TableLoadState = 'idle' | 'loading' | 'error' | 'exhausted';

interface TableBaseProps<T extends object> {
  readonly columns: readonly TableColumn<T>[];
  readonly rows: readonly T[];
  readonly getRowKey: (row: T) => string;
  readonly onRowAction?: (key: string) => void;
  readonly loadState?: TableLoadState;
  readonly onLoadMore?: () => void;
  readonly emptyState: ReactNode;
  /** Fixed row height in px, so the virtualizer never measures. Default 40. */
  readonly rowHeight?: number;
  /** The scroll viewport's height (any CSS length). Default 24rem. */
  readonly height?: string;
  /**
   * `single`: click, Enter or Space selects a row (it never navigates); the
   * selected row shows an Ion bar on a tint. Pair with `selectedKey` and
   * `onSelectionChange`; `onRowAction` then fires on double click only.
   */
  readonly selectionMode?: 'none' | 'single';
  readonly selectedKey?: string | null;
  readonly onSelectionChange?: (key: string | null) => void;
  /**
   * Rows that head a group (a day): drawn full width by `renderGroupRow`,
   * never selectable and never an action.
   */
  readonly isGroupRow?: (row: T) => boolean;
  readonly renderGroupRow?: (row: T) => ReactNode;
  readonly className?: string;
}

/** An accessible name is required, by `aria-label` or `aria-labelledby`. */
export type TableProps<T extends object> = TableBaseProps<T> &
  (
    | { readonly 'aria-label': string; readonly 'aria-labelledby'?: never }
    | { readonly 'aria-labelledby': string; readonly 'aria-label'?: never }
  );

/** A developer contract broken at render time (not a runtime data error). */
export class TableContractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TableContractError';
  }
}

/**
 * @throws {TableContractError} unless exactly one column is the row header;
 *   without one, screen readers cannot name rows.
 */
export function assertOneRowHeader(columns: readonly TableColumn<never>[]): void {
  const headers = columns.filter((column) => column.isRowHeader === true).length;
  if (headers !== 1) {
    throw new TableContractError(
      `Drshya Table needs exactly one column with isRowHeader; found ${String(headers)}.`,
    );
  }
}

const CELL = 'flex h-full items-center truncate px-3 text-ink';

function LoadMoreRow({
  loadState,
  onLoadMore,
}: {
  readonly loadState: TableLoadState;
  readonly onLoadMore: (() => void) | undefined;
}): ReactNode {
  if (loadState === 'exhausted' || onLoadMore === undefined) {
    return null;
  }
  // React Aria shows the sentinel's children only while `isLoading`; the
  // error row reuses that slot, without onLoadMore, so it never auto-retries.
  return (
    <TableLoadMoreItem
      isLoading={loadState !== 'idle'}
      {...(loadState === 'idle' ? { onLoadMore } : {})}
      className="text-ink-2"
    >
      {loadState === 'error' ? (
        <span className="flex h-full items-center gap-3 px-3">
          <span className="text-signal-failed-ink">Couldn’t load more</span>
          <Button size="sm" variant="secondary" icon="action.retry" onPress={onLoadMore}>
            Retry
          </Button>
        </span>
      ) : (
        <span className="flex h-full items-center px-3" role="status">
          Loading more…
        </span>
      )}
    </TableLoadMoreItem>
  );
}

/** The Drshya data table. */
export function Table<T extends object>(props: TableProps<T>): ReactNode {
  const {
    columns,
    rows,
    getRowKey,
    onRowAction,
    loadState = 'exhausted',
    onLoadMore,
    emptyState,
    rowHeight = 40,
    height = '24rem',
    selectionMode = 'none',
    selectedKey = null,
    onSelectionChange,
    isGroupRow,
    renderGroupRow,
    className,
  } = props;
  assertOneRowHeader(columns);
  const selecting = selectionMode === 'single';
  const groupKeys = isGroupRow === undefined ? [] : rows.filter(isGroupRow).map(getRowKey);

  const label =
    props['aria-label'] === undefined
      ? { 'aria-labelledby': props['aria-labelledby'] }
      : { 'aria-label': props['aria-label'] };
  return (
    <div
      style={{ '--table-height': height } as CSSProperties}
      className={cn(
        'h-(--table-height) overflow-hidden rounded-control border border-rule',
        className,
      )}
    >
      <Virtualizer layout={TableLayout} layoutOptions={{ rowHeight, headingHeight: rowHeight }}>
        <AriaTable
          {...label}
          {...(onRowAction === undefined || selecting
            ? {}
            : { onRowAction: (key: Key) => onRowAction(String(key)) })}
          {...(selecting
            ? {
                selectionMode: 'single' as const,
                selectionBehavior: 'toggle' as const,
                selectedKeys: selectedKey === null ? [] : [selectedKey],
                onSelectionChange: (keys: 'all' | Set<Key>) => {
                  const first = keys === 'all' ? undefined : [...keys][0];
                  onSelectionChange?.(first === undefined ? null : String(first));
                },
              }
            : {})}
          {...(groupKeys.length === 0
            ? {}
            : { disabledKeys: groupKeys, disabledBehavior: 'all' as const })}
          className="h-full w-full overflow-auto bg-surface text-body"
        >
          <TableHeader columns={columns} className="sticky top-0 z-10 bg-sunken">
            {(column) => (
              <Column
                id={column.id}
                {...(column.isRowHeader === true ? { isRowHeader: true } : {})}
                {...(column.width === undefined ? {} : { width: column.width })}
                className={focusRing({
                  className: cn(
                    'type-label flex h-full items-center border-b border-rule px-3 text-ink-2',
                    column.align === 'end' && 'justify-end',
                  ),
                })}
              >
                {/* The heading row has a fixed height, so the label stays on one line. */}
                <span
                  className="min-w-0 truncate"
                  title={
                    column.description === undefined
                      ? column.header
                      : `${column.header}: ${column.description}`
                  }
                >
                  {column.header}
                </span>
              </Column>
            )}
          </TableHeader>
          <TableBody
            renderEmptyState={() => (
              <div className="flex h-full items-center justify-center p-6 text-ink-2">
                {emptyState}
              </div>
            )}
          >
            <Collection items={rows} dependencies={[columns, selectedKey]}>
              {(row) =>
                isGroupRow?.(row) === true ? (
                  <Row
                    id={getRowKey(row)}
                    data-group-row="true"
                    className={focusRing({
                      className: 'border-b border-rule bg-bg -outline-offset-2',
                    })}
                  >
                    <Cell
                      colSpan={columns.length}
                      className="flex h-full items-end px-3 pb-1.5 type-label text-ink-3"
                    >
                      {renderGroupRow?.(row) ?? null}
                    </Cell>
                  </Row>
                ) : (
                  <Row
                    id={getRowKey(row)}
                    columns={columns}
                    {...(selecting && onRowAction !== undefined
                      ? { onDoubleClick: () => onRowAction(getRowKey(row)) }
                      : {})}
                    // A virtualized row is a thin box and its cells are placed on their
                    // own, so hover and selection are painted on the cells.
                    className={focusRing({
                      className: cn(
                        'group/row border-b border-rule -outline-offset-2',
                        selecting && 'cursor-default',
                      ),
                    })}
                  >
                    {(column) => (
                      <Cell
                        className={focusRing({
                          className: cn(
                            CELL,
                            'group-hover/row:bg-sunken',
                            selecting
                              ? 'group-data-[selected]/row:bg-accent/14'
                              : 'group-data-[selected]/row:bg-sunken',
                            // The selected row's Ion bar sits on its first cell.
                            selecting &&
                              column.id === columns[0]?.id &&
                              'group-data-[selected]/row:current-bar',
                            // Mono runs wide, so the engine voice is set a step smaller.
                            column.voice === 'engine' && 'type-engine text-caption',
                            column.align === 'end' && 'justify-end',
                            '-outline-offset-2',
                          ),
                        })}
                      >
                        {column.cell(row)}
                      </Cell>
                    )}
                  </Row>
                )
              }
            </Collection>
            <LoadMoreRow loadState={loadState} onLoadMore={onLoadMore} />
          </TableBody>
        </AriaTable>
      </Virtualizer>
    </div>
  );
}
