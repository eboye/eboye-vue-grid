<script lang="ts">
// Replaced by the consumer's bundler, so dev-only blocks drop out of production builds (see
// internal/dev.ts). Declared here: a generic <script setup> can't hold declarations.
declare const process: { env: Record<string, string | undefined> }
</script>

<script setup lang="ts" generic="T">
import {
  computed,
  inject,
  nextTick,
  provide,
  shallowRef,
  toRaw,
  useId,
  useSlots,
  watch,
  watchEffect,
} from 'vue'
import { effectivePin, gridTemplate, normalizeColumnState, visibleColumns } from '../core/columns'
import type { RowGroup } from '../core/grouping'
import { localStorageAdapter } from '../core/storage'
import { gridElement, rowKeyAttrs } from '../internal/gridDom'
import { getCellValue, resolveRowKey, type RowKeyGetter } from '../core/value'
import type { RowPatches } from '../core/patch'
import type { MenuHandle } from '../composables/useGridMenus'
import type { DataSource, GridQuery, GroupPath } from '../composables/useDataSource'
import { resolveFeatures } from '../internal/features'
import { MESSAGES_KEY, PARTS_KEY, partOn } from '../internal/messages'
import { warnOnce } from '../internal/dev'
import { supportsHas } from '../internal/supports'
import { useGridTooltip } from '../internal/tooltip'
import {
  GRID_CONTEXT_KEY,
  SELECT_COLUMN_KEY,
  type GridContext,
  type PinnedRowItem,
  type ResolvedColumn,
} from '../internal/context'
import { FORMAT_CONTEXT_KEY, GRID_CONFIG_KEY, resolveFormatContext } from '../registry/plugin'
import { createRendererRegistry, isRendererDefinition } from '../registry/registry'
import { textRenderer } from '../renderers/text'
import type {
  CellActionEvent,
  CellClickEvent,
  CellEditEvent,
  CellsPasteEvent,
  RowMoveEvent,
  CellRange,
  CellAttrsContext,
  CellContext,
  CellRendererDefinition,
  ClassValue,
  ExpanderAttrs,
  ExpanderAttrsContext,
  ExtraAttrs,
  RowAttrsContext,
  ColumnDef,
  ColumnHeaderAttrsContext,
  DataAttrs,
  ColumnHeaderGroup,
  ColumnState,
  FlashMode,
  FilterState,
  GridFeature,
  FilterStateStorage,
  ColumnStateStorage,
  ContextActionEvent,
  CopyEvent,
  Density,
  GridPart,
  HeaderActionEvent,
  HeaderMenuContext,
  MenuItem,
  PinnedRowsState,
  RowKey,
  SortDir,
  SortState,
  PaginationOptions,
  StatusBarOptions,
  StatusBarScope,
  GridMessages,
  GridParts,
  VGridExposed,
  VirtualColumnsOptions,
  VirtualOptions,
} from '../types'
import VGridHeader from './VGridHeader.vue'
import VGridRows from './VGridRows.vue'

const NO_FILTERS: FilterState = Object.freeze({
  columns: Object.freeze({}),
  search: '',
}) as FilterState

const props = withDefaults(
  defineProps<{
    /** The rows (client data), used as-is and never mutated. Omit when using `dataSource`. */
    rows?: readonly T[]
    /** Column definitions, in default display order (see `ColumnDef`). */
    columns: readonly ColumnDef<T>[]
    /** Stable unique id of a row: a property name or `(row) => string | number`. All row state is keyed by it. */
    rowKey: RowKeyGetter<T>
    /**
     * Opt-in features for this grid (added to the app-wide `createVueGrid({ features })`):
     * `sortingFeature`, `filteringFeature`, `serverDataFeature`, `paginationFeature`, or
     * `allFeatures`. Read once, when the grid is created.
     */
    features?: readonly GridFeature[]
    /**
     * Server data: called with the current query (sort, filters, search, page) whenever it changes.
     * The grid cancels superseded requests, shows loading and errors, and sorts / filters / pages
     * nothing itself.
     */
    dataSource?: DataSource<T>
    /** Built-in pagination under the grid (server-side with `dataSource`, client-side otherwise). */
    pagination?: boolean | PaginationOptions
    /**
     * A status bar under the grid (status bar feature): rows that pass the filters ("84 of 200
     * rows"), selected rows, active filters with Clear; `{ summary: ['total'] }` adds the sum and
     * average of those columns over the selected rows. Set `rowCountMode: 'visible'` for the
     * shown tree rows, `fullyExpandedCount` for a supplied total, `groupCounts: true` to announce
     * both counts together, or `backToTop: true` for a
     * scroll button. `#status-bar` replaces its content.
     */
    statusBar?: boolean | StatusBarOptions
    /**
     * Saves an edited cell (editing feature), after `cell-edit`: return a Promise and the cell shows
     * it saving; a rejection keeps the editor open with the error's message. Without it, `cell-edit`
     * alone carries the change.
     */
    saveCell?: (event: CellEditEvent<T>) => unknown
    /**
     * Cell-range selection (range selection feature), as in a spreadsheet: drag across cells or
     * Shift+click to select a block, Shift+arrows to extend it, Ctrl/⌘+A for every cell, Esc to
     * clear; Ctrl/⌘+C copies it. Bind `v-model:range` to read or set it.
     */
    rangeSelection?: boolean
    /**
     * How many changes undo remembers (editing feature): each edit, checkbox flip or paste is one.
     * Ctrl/⌘+Z undoes, Ctrl+Y / Ctrl/⌘+Shift+Z redo; `0` turns undo off. Default `100`.
     */
    undoLimit?: number
    /** Built-in text (translations, wording), over `createVueGrid({ messages })`. */
    messages?: GridMessages
    /** Built-in parts to leave out (`{ progressBar: false }`), over `createVueGrid({ parts })`. */
    parts?: GridParts
    /**
     * `controlled` (default): a header click only updates `v-model:sort` (sort on the server or in
     * your own code). `client`: the grid sorts the rows itself. Ignored with `dataSource`.
     */
    sortMode?: 'controlled' | 'client'
    /** `client` (default): the grid filters its rows. `controlled`: it only emits `update:filters`. */
    filterMode?: 'client' | 'controlled'
    /** Show the filter row: an input under each filterable column's header. */
    filterRow?: boolean
    /** Persist the filter model (`string` = localStorage key). */
    filterStorage?: FilterStateStorage | string
    /** Shown when filters hide every row. Default: `messages.noMatch`, else `No rows match the current filters.` */
    noMatchText?: string
    /** A selection column: `true` = multi-select (with select-all), `'single'` = one row. */
    selectable?: boolean | 'single'
    /** `cascade` (default): selecting a parent selects its children. `independent`: rows alone. */
    selectionMode?: 'cascade' | 'independent'
    /** Rows that can't be selected get a disabled checkbox. */
    isRowSelectable?: (row: T) => boolean
    /**
     * Drop selected keys whose rows are no longer in the data (after a reload, a delete, a new
     * server page). Default: keys are kept, so a selection can span server pages.
     */
    pruneSelection?: boolean
    /** Synchronous child rows of a row: shown in a nested sub-grid when expanded. */
    subRows?: (row: T) => T[] | undefined | null
    /** Lazy child rows, loaded on first expand (cached, with loading / error / retry). */
    loadSubRows?: (row: T) => Promise<T[]>
    /** With `loadSubRows`: which rows get an expander (default: every row). */
    hasSubRows?: (row: T) => boolean
    /** With a `#detail` slot: which rows can expand to show it (default: every row). */
    rowExpandable?: (row: T) => boolean
    /** Column for tree indentation and the tree or shared expander. Defaults to the first visible data column. */
    treeColumnKey?: string
    /** Column for the separate detail expander. Defaults to the first visible data column. */
    detailExpanderColumnKey?: string
    /** Accessible name and data attributes for the tree or shared row expander (attributes feature). */
    treeExpanderAttrs?: (ctx: ExpanderAttrsContext<T>) => ExpanderAttrs | null | undefined
    /** Accessible name and data attributes for the separate detail expander (attributes feature). */
    detailExpanderAttrs?: (ctx: ExpanderAttrsContext<T>) => ExpanderAttrs | null | undefined
    /** Application data attributes for each native data column header (attributes feature). */
    columnHeaderAttrs?: (ctx: ColumnHeaderAttrsContext<T>) => DataAttrs | null | undefined
    /** Pointer cursor on rows (`row-click` is emitted either way). */
    rowClickable?: boolean
    /** Extra classes for a row. */
    rowClass?: (row: T, index: number) => ClassValue
    /**
     * Data row height in pixels, `'auto'` for content sizing (default), or a function of the row.
     * Row virtualization takes precedence and uses its own fixed `virtual.rowHeight`.
     */
    rowHeight?: number | 'auto' | ((row: T) => number | 'auto' | undefined)
    /** Extra attributes for each data row, such as test hooks (`{ 'data-test': ... }`). */
    rowAttrs?: (ctx: RowAttrsContext<T>) => ExtraAttrs | null | undefined
    /**
     * Rows can be moved: a handle column to drag them by, and Alt+↑ / Alt+↓. The grid emits
     * `row-move`; your handler moves the row (`moveRow`). Needs the row reorder feature.
     */
    rowReorder?: boolean
    /** Extra attributes for each cell of a data row, such as test hooks. */
    cellAttrs?: (ctx: CellAttrsContext<T>) => ExtraAttrs | null | undefined
    /** Keys of rows to highlight (e.g. the row being edited). */
    highlightedRows?: readonly RowKey[]
    /** Briefly highlight cells whose value changes (live data, enrichment). Columns can override. */
    flash?: FlashMode
    /**
     * Virtual scrolling: only the rows in view render. Rows share one height (`rowHeight`, px) and
     * the grid needs a bounded height. Needs the virtual scrolling feature.
     */
    virtual?: VirtualOptions | false
    /**
     * Column virtualization: only the columns in view (plus `overscan`) render cells, besides the
     * pinned ones and the checkbox. `true` or `{ overscan, width }`. Needs the column
     * virtualization feature.
     */
    virtualColumns?: VirtualColumnsOptions | boolean
    /** Persist column state (order, hidden, pins, widths): a localStorage key or your own storage. */
    storage?: ColumnStateStorage | string
    /**
     * Pinned columns scroll like the others while together they'd take more than this share of the
     * grid's width (a phone, a narrow panel); pinned again once there's room. `false`: always
     * pinned. Column pinning feature.
     */
    pinnedMaxShare?: number | false
    /** Renderers usable by name in this grid (merged over the app-wide ones). */
    renderers?: CellRendererDefinition[]
    /** Locale for number / date renderers (default: the plugin's, else the browser's). */
    locale?: string
    /** Default ISO 4217 currency for currency renderers. */
    currency?: string
    /** IANA time zone for date renderers and date filters. */
    timeZone?: string
    /** Cell padding scale. */
    density?: Density
    /** Shows a progress bar and sets `aria-busy` (server data sets it by itself). */
    loading?: boolean
    /**
     * While loading with no rows to show yet: placeholder rows in the grid's own columns instead
     * of the `Loading…` line (still read out to screen readers). `true` = 8 rows, or a number.
     */
    skeleton?: boolean | number
    /** Shown when there are no rows. Default: `messages.empty`, else `No data to show.` */
    emptyText?: string
    /** Accessible name of the grid. */
    ariaLabel?: string
    /** Extra classes per part (`root`, `header`, `headerCell`, `row`, `cell`, `subgrid`, `detail`, `empty`), e.g. Tailwind utilities. */
    ui?: Partial<Record<GridPart, ClassValue>>
    /** Right-click menu items for a body cell. Return `null`/`[]` to keep the browser's menu. */
    contextMenu?: (ctx: CellContext<T>) => MenuItem[] | null | undefined
    /**
     * Header right-click menu: `true` = built-in items (sort, pin, move, hide, reset), `false` = off,
     * or a function that receives the built-in items and returns the items to show.
     */
    headerMenu?: boolean | ((ctx: HeaderMenuContext<T>) => MenuItem[] | null | undefined)
    /** Extra rows above the body, not part of the data (row pinning feature). */
    pinnedTopRows?: readonly T[]
    /** Extra rows below the body, not part of the data (row pinning feature). */
    pinnedBottomRows?: readonly T[]
    /**
     * A totals row with each column's `aggregate` (aggregation feature): `true` / `'bottom'` sticks
     * it to the bottom, `'top'` under the header.
     */
    totals?: boolean | 'top' | 'bottom'
    /**
     * The totals row's label, in its first column (unless that column has an aggregate). Default:
     * `messages.total`, else `Total`.
     */
    totalsLabel?: string
    /** Totals row values by column key, instead of computing them (e.g. totals from a server). */
    aggregates?: Record<string, unknown>
    /** Groups start expanded (row grouping feature). Default: collapsed. */
    groupsExpanded?: boolean
    /**
     * Multi-column sort (sorting feature): Shift-click (or Shift+Enter) on a header adds it as the
     * next key, Shift-click again turns it descending, then removes it. `v-model:sorts` holds every
     * key, `v-model:sort` the first; server queries get `sorts` too.
     */
    multiSort?: boolean
  }>(),
  {
    rows: () => [],
    pagination: false,
    headerMenu: true,
    sortMode: 'controlled',
    filterMode: 'client',
    filterRow: false,
    selectable: false,
    selectionMode: 'cascade',
    pruneSelection: false,
    pinnedMaxShare: 0.5,
    rowClickable: false,
    virtual: false,
    loading: false,
    totals: false,
    groupsExpanded: false,
  },
)

/** Sort state: a header click cycles asc → desc → none. Header UI needs the sorting feature. */
const sort = defineModel<SortState | null>('sort', { default: null })
/** Every sort key, the first one first (`multi-sort`). `sort` is the first of them. */
const sorts = defineModel<SortState[]>('sorts', { default: () => [] })
/** Column order, hidden columns, runtime pins and resized widths (persisted with `storage`). */
const columnState = defineModel<ColumnState | undefined>('columnState', { default: undefined })
/** Keys of expanded rows. Controls both sub-grids and details unless `detailExpanded` is set. */
const expanded = defineModel<RowKey[]>('expanded', { default: () => [] })
/** Keys of open detail panels. Pass an array (including `[]`) to control details separately. */
const detailExpanded = defineModel<RowKey[]>('detailExpanded')
/** Keys of selected rows. Needs the selection feature. */
const selected = defineModel<RowKey[]>('selected', { default: () => [] })
/** Column filters and quick search: `{ columns: Record<key, ColumnFilter>, search }`. Needs the filtering feature. */
const filters = defineModel<FilterState | null>('filters', { default: null })
/** Current page (1-based); resets to 1 when sort or filters change. Needs the pagination feature. */
const page = defineModel<number>('page', { default: 1 })
/** Rows per page. Needs the pagination feature. */
const pageSize = defineModel<number>('pageSize', { default: 25 })
/** Top-level rows pinned above / below the body, by key: `{ top, bottom }`. Needs the row pinning feature. */
const pinnedRows = defineModel<PinnedRowsState | null>('pinnedRows', { default: null })
/**
 * Column keys to group the rows by, outermost first (`['region', 'status']`, or one key). Group rows
 * show the value, the row count and the columns' aggregates. Needs the row grouping feature.
 */
const groupBy = defineModel<readonly string[] | string | null>('groupBy', { default: null })
/**
 * Server data: every row matching the query is selected, not just the loaded ones (set from the
 * "Select all N rows" banner; ends when filters change or a row is unticked). Act on the query
 * then, not on `selected`. Needs the selection feature.
 */
const selectAllMatching = defineModel<boolean>('selectAllMatching', { default: false })
/**
 * Server data with row grouping: groups selected by query, by their paths, without loading their
 * rows (a group's checkbox). Act on these with `selected` and the filters. Ends when the filters or
 * the grouping change. Needs the selection and row grouping features.
 */
const selectedGroups = defineModel<GroupPath[]>('selectedGroups', { default: () => [] })
/**
 * The selected block of cells (`range-selection`): `{ start, end }` corner cells by row key and
 * column key, or null. One cell alone is no range. Needs the range selection feature.
 */
const range = defineModel<CellRange | null>('range', { default: null })

const emit = defineEmits<{
  /** The combined query (sort, filters, search, page) — on mount and whenever it changes. */
  'query-change': [query: GridQuery]
  /** A `dataSource` call failed. The grid shows an error with Retry, above the rows from before if any. */
  'load-error': [error: unknown]
  /** A row was clicked (not on a link, button or input inside it, nor a `clickable` column). */
  'row-click': [row: T, event: MouseEvent | KeyboardEvent]
  /** A cell of a `clickable: true` column was clicked. */
  'cell-click': [event: CellClickEvent<T>]
  /** A renderer emitted an action (buttons, toggles, menus, edit, copy). */
  'cell-action': [event: CellActionEvent<T>]
  /** A cell was edited (editing feature): update your data with `value`. The grid doesn't. */
  'cell-edit': [event: CellEditEvent<T>]
  /**
   * A paste finished (range selection + editing): every changed cell (each also a `cell-edit`), the
   * cells left alone and why, and the `save-cell` calls that failed.
   */
  'cells-paste': [event: CellsPasteEvent<T>]
  /**
   * A fill finished (the fill handle, Ctrl/⌘+D): every changed cell (each also a `cell-edit`,
   * `source: 'fill'`), the cells left alone and why, and the saves that failed.
   */
  'cells-fill': [event: CellsPasteEvent<T>]
  /**
   * A replace in the find bar finished: every changed cell (each also a `cell-edit`,
   * `source: 'replace'`), the cells left alone and why, and the saves that failed.
   */
  'cells-replace': [event: CellsPasteEvent<T>]
  /**
   * Cells were cleared (Delete / Backspace, or Ctrl/⌘+X after copying them): every changed cell
   * (each also a `cell-edit`, `source: 'clear'` / `'cut'`), the cells left alone and why, and
   * the saves that failed.
   */
  'cells-clear': [event: CellsPasteEvent<T>]
  /** A row was dragged or moved with Alt+↑ / Alt+↓ (row reorder feature): move it in your rows. */
  'row-move': [event: RowMoveEvent<T>]
  /** `loadSubRows` rejected for a row. */
  'sub-rows-error': [event: { row: T; error: unknown }]
  /** An item of the body-cell context menu was chosen. */
  'context-action': [event: ContextActionEvent<T>]
  /** A custom item of the header menu was chosen (built-in items act by themselves). */
  'header-action': [event: HeaderActionEvent<T>]
  /** Rows or a cell were copied to the clipboard (export feature: `copyRows()`, Ctrl/⌘+C). */
  copy: [event: CopyEvent<T>]
}>()

defineSlots<{
  /** A column's body cell, replacing its renderer: `#cell-<key>`. */
  [key: `cell-${string}`]: (scope: {
    row: T
    value: unknown
    rowKey: RowKey
    rowIndex: number
    depth: number
    column: ColumnDef<T>
  }) => unknown
  /** A column's header label: `#header-<key>`. For controls use `#column-actions-<key>`. */
  [key: `header-${string}`]: (scope: { column: ColumnDef<T> }) => unknown
  /** Interactive content beside the header label and sort button: `#column-actions-<key>`. */
  [key: `column-actions-${string}`]: (scope: { column: ColumnDef<T> }) => unknown
  /** Decorative artwork for sortable headers. Direction is null when the column is unsorted. */
  'sort-icon'?: (scope: { column: ColumnDef<T>; direction: SortDir | null }) => unknown
  /** Content of a grouped column header. The top group row is level 0. */
  'column-group'?: (scope: { group: ColumnHeaderGroup; level: number }) => unknown
  /** A column's cell in the totals row and in group rows (aggregation, row grouping); `group` in group rows. */
  [key: `total-${string}`]: (scope: {
    value: unknown
    column: ColumnDef<T>
    group?: RowGroup<T>
  }) => unknown
  /** The value of a group row grouped by this column (row grouping feature): `#group-<key>`. */
  [key: `group-${string}`]: (scope: {
    value: unknown
    count: number
    rows: readonly T[]
    column: ColumnDef<T>
    group: RowGroup<T>
  }) => unknown
  /** Expandable detail row. `close()` collapses the panel and returns focus to its row expander. */
  detail?: (scope: { row: T; rowKey: RowKey; depth: number; close: () => void }) => unknown
  /** Shown when there are no rows. */
  empty?: () => unknown
  /** Shown when filters hide every row, instead of the message and its Clear filters button. */
  'no-match'?: (scope: { clearFilters: () => void; filterCount: number }) => unknown
  /**
   * A failed server request (server data): `stale` when the rows from before stay on screen (the
   * notice above them), else in place of the rows. `retry()` asks again.
   */
  'load-error'?: (scope: { error: unknown; retry: () => Promise<void>; stale: boolean }) => unknown
  /** Selection with server data: the "Select all N rows" banner. */
  'select-all-banner'?: (scope: {
    total: number
    page: number
    all: boolean
    selectAll: () => void
    clearSelection: () => void
  }) => unknown
  /** The status bar's content (status bar feature): replaces the counts and the summary. */
  'status-bar'?: (scope: StatusBarScope) => unknown
  /** Shown while loading with no rows yet. */
  loading?: () => unknown
  /** Shown while a row's lazy children load. */
  'sub-rows-loading'?: (scope: { row: T }) => unknown
  /** Above the grid: put a search box, column menu, filter summary or batch actions here. */
  toolbar?: (scope: {
    columns: readonly ColumnDef<T>[]
    columnState: ColumnState
    setColumnState: (state: ColumnState) => void
    filters: FilterState
    setFilters: (state: FilterState) => void
    clearFilters: () => void
    /** Active column filters + search. */
    activeFilterCount: number
    /** Keys of the selected rows (selection feature). */
    selected: readonly RowKey[]
    /** How many rows are selected: every matching row with `selectAllMatching`. */
    selectedCount: number
    /** Server data with row grouping: groups selected by query (`v-model:selected-groups`). */
    selectedGroups: GroupPath[]
    /** Every row matching the query is selected (server data, "Select all N rows"). */
    selectAllMatching: boolean
    /** Clears the selection (and "all matching"). */
    clearSelection: () => void
    /** Range selection feature: opens the find bar (`{ replace: true }`: with the replace row). */
    openFind: (options?: { replace?: boolean; text?: string }) => void
    /** Editing feature: undo / redo the last change in the grid, for your own buttons. */
    undo: () => Promise<boolean>
    redo: () => Promise<boolean>
    canUndo: boolean
    canRedo: boolean
  }) => unknown
}>()

const slots = useSlots()
const config = inject(GRID_CONFIG_KEY, undefined)
const root = shallowRef<HTMLElement>()

const formatContext = computed(() =>
  resolveFormatContext(
    { locale: props.locale, currency: props.currency, timeZone: props.timeZone },
    config,
  ),
)
provide(FORMAT_CONTEXT_KEY, formatContext)

/** Built-in text and parts: the grid's own over the app's. */
const messages = computed<GridMessages>(() => ({ ...config?.messages, ...props.messages }))
const parts = computed<GridParts>(() => ({ ...config?.parts, ...props.parts }))
provide(MESSAGES_KEY, messages)
provide(PARTS_KEY, parts)
const part = (name: keyof GridParts) => partOn(parts.value, name)
const totalsLabel = computed(() => props.totalsLabel ?? messages.value.total ?? 'Total')

const getKey = (row: T) => resolveRowKey(row, props.rowKey)

// Features are opt-in, so a grid only bundles what the app registers. Composables can't be added
// later, so the set is fixed when the grid is created.
const features = resolveFeatures(config?.features, props.features)

// ── Column state ────────────────────────────────────────────────────────────────────────────
const storageAdapter = computed<ColumnStateStorage | undefined>(() =>
  typeof props.storage === 'string' ? localStorageAdapter(props.storage) : props.storage,
)
const storedState = shallowRef(storageAdapter.value?.load() ?? null)
watch(storageAdapter, (adapter) => (storedState.value = adapter?.load() ?? null))

/**
 * The columns as laid out. Without the pinning feature, pins are ignored; without the visibility
 * feature, `hidden` is — in the defs and in the (stored) state alike.
 */
const layoutColumns = computed<readonly ColumnDef<T>[]>(() => {
  const keepPins = !!features.columnPinning
  const keepHidden = !!features.columnVisibility
  if (keepPins && keepHidden) return props.columns
  return props.columns.map((c) =>
    (!keepPins && c.pinned) || (!keepHidden && c.hidden)
      ? { ...c, pinned: keepPins ? c.pinned : undefined, hidden: keepHidden ? c.hidden : undefined }
      : c,
  )
})
const effectiveState = computed<ColumnState>(() => {
  const state = normalizeColumnState(layoutColumns.value, columnState.value ?? storedState.value)
  return {
    ...state,
    hidden: features.columnVisibility ? state.hidden : [],
    pinned: features.columnPinning ? state.pinned : undefined,
    widths: features.columnResizing ? state.widths : undefined,
  }
})

function setColumnState(next: ColumnState) {
  const normalized = normalizeColumnState(layoutColumns.value, next)
  columnState.value = normalized
  storageAdapter.value?.save(normalized)
}

// ── Renderers & resolved columns ────────────────────────────────────────────────────────────
const registry = computed(() =>
  createRendererRegistry([textRenderer], config?.renderers, props.renderers),
)

const camel = (name: string) => name.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())

function resolveRenderer(col: ColumnDef<T>): {
  component: ResolvedColumn['component']
  definition?: CellRendererDefinition
  /** The named renderer isn't registered: rendered as text, without the column's (foreign) options. */
  fallback?: boolean
} {
  const renderer = col.renderer ?? 'text'
  // A definition object (`renderer: currencyRenderer`) — the tree-shakeable form.
  if (isRendererDefinition(renderer))
    return { component: toRaw(renderer.component), definition: renderer }
  // toRaw: columns kept in ref()/reactive() would otherwise hand Vue a reactive component.
  if (typeof renderer !== 'string') return { component: toRaw(renderer) }
  const definition = registry.value.get(renderer)
  if (definition) return { component: toRaw(definition.component), definition }
  if (process.env.NODE_ENV !== 'production') {
    warnOnce(
      `renderer:${renderer}`,
      `Unknown renderer "${renderer}" (column "${col.key}"); falling back to "text". ` +
        `Pass the definition (renderer: ${camel(renderer)}Renderer) or register it by name: ` +
        `createVueGrid({ renderers: [${camel(renderer)}Renderer] }) / <VGrid :renderers="[…]">.`,
    )
  }
  return { component: textRenderer.component, definition: textRenderer, fallback: true }
}

/** `virtual`, when the virtual scrolling feature is on. */
const virtualOptions = computed(() => (features.virtualScrolling ? props.virtual || false : false))
const isVirtual = computed(() => !!virtualOptions.value)
const dataRowHeight = computed(() => {
  const option = props.rowHeight
  if (isVirtual.value || option === undefined || option === 'auto') return
  return (row: T) => {
    const height = typeof option === 'function' ? option(row) : option
    if (typeof height === 'number' && Number.isFinite(height) && height > 0) return `${height}px`
  }
})
const selectMode = computed<false | 'multi' | 'single'>(() =>
  !features.selection
    ? false
    : props.selectable === 'single'
      ? 'single'
      : props.selectable
        ? 'multi'
        : false,
)
/** Pins don't apply right now: the pinned columns would take too much of a narrow grid (`pinned-max-share`). */
const pinsDropped = shallowRef(false)
/** A column's pin side as laid out: from the column state, unless pins are dropped. */
const pinOf = (def: ColumnDef<T>, state: ColumnState) =>
  pinsDropped.value ? undefined : effectivePin(def, state)

// ── Row reordering ──────────────────────────────────────────────────────────────────────────
const rowMoves = features.rowReorder?.useRowReorder<T>({
  root,
  on: () => !!props.rowReorder,
  // a moved row would jump back while the rows are sorted or grouped
  enabled: () =>
    !!props.rowReorder && !sort.value && !sorts.value.length && !grouping?.active.value,
  walk: (visit) => walk(sourceRows.value, visit),
  getKey: (row) => getKey(row),
  emit: (e) => emit('row-move', e),
})

const resolvedColumns = computed<ResolvedColumn[]>(() => {
  const state = effectiveState.value
  const data = visibleColumns(layoutColumns.value, state)
  const expanderColumn = (key: string | undefined) =>
    (key === undefined ? undefined : data.find((column) => column.key === key)) ?? data[0]
  const treeColumn = expanderColumn(props.treeColumnKey)
  const detailColumn = expanderColumn(props.detailExpanderColumnKey)
  const list: ResolvedColumn[] = []
  const pinStart = data.some((c) => pinOf(c, state) === 'left') ? 'left' : undefined
  if (props.rowReorder && rowMoves) list.push(rowMoves.column(pinStart))
  if (selectMode.value) {
    list.push({
      key: SELECT_COLUMN_KEY,
      kind: 'select',
      def: { key: SELECT_COLUMN_KEY, width: 'var(--vg-select-column-width)' },
      component: undefined,
      definition: undefined,
      options: {},
      align: 'center',
      pinned: pinStart,
      pinEdge: false,
      isTree: false,
      isDetail: false,
    })
  }
  data.forEach((def) => {
    const { component, definition, fallback } = resolveRenderer(def)
    const options = fallback
      ? {}
      : { ...(definition?.defaults as object), ...(def.rendererOptions as object) }
    list.push({
      key: def.key,
      kind: 'data',
      def,
      component,
      definition,
      options,
      plainText: component === textRenderer.component && Object.keys(options).length === 0,
      align: def.align ?? definition?.align ?? 'start',
      pinned: pinOf(def, state),
      pinEdge: false,
      isTree: def === treeColumn,
      isDetail: def === detailColumn,
    })
  })
  // The pin edge is found in CSS (`:has()`); the class is only a fallback for engines without it.
  if (!supportsHas()) {
    const lastLeft = list.findLastIndex((c) => c.pinned === 'left')
    const firstRight = list.findIndex((c) => c.pinned === 'right')
    if (lastLeft >= 0) list[lastLeft]!.pinEdge = true
    if (firstRight >= 0) list[firstRight]!.pinEdge = true
  }
  return list
})

// ── Column resizing ─────────────────────────────────────────────────────────────────────────
const resize = features.columnResizing?.useColumnResize({
  root,
  defOf: (key) => props.columns.find((c) => c.key === key),
  state: () => effectiveState.value,
  setState: setColumnState,
})
/** Explicit widths take precedence over the content-sized default. */
const resizedWidth = ({ key, initialAutoSize }: ColumnDef<T>) => {
  if (resize?.live.value?.key === key) return resize.live.value.width
  const widths = effectiveState.value.widths
  if (widths && Object.hasOwn(widths, key)) return widths[key]
  return initialAutoSize ? resize?.initialWidth(key) : undefined
}
const canResize = (col: ColumnDef) => !!resize && col.resizable !== false
/**
 * Columns as sized: resized widths applied (for the grid template and the pinned offsets). A
 * resized track is a plain length (already clamped to `minWidth` / `maxWidth`): a `minmax()` track
 * stays at its minimum whenever the columns overflow the grid, so it would never grow.
 */
const withWidth = (c: ResolvedColumn, width: string | undefined) =>
  width ? { ...c, def: { ...c.def, width, minWidth: undefined }, sized: true } : c
const sizedColumns = computed(() =>
  resolvedColumns.value.map((c) =>
    withWidth(c, c.kind === 'data' ? resizedWidth(c.def) : undefined),
  ),
)

// ── Column virtualization ───────────────────────────────────────────────────────────────────
const statePinnedKeys = computed(() => {
  const state = effectiveState.value
  return visibleColumns(layoutColumns.value, state)
    .filter((column) => effectivePin(column, state))
    .map((column) => column.key)
})
const cols = features.columnVirtualization?.useVirtualColumns({
  root,
  options: () => props.virtualColumns,
  columns: () => sizedColumns.value,
  keepSized: (key) => statePinnedKeys.value.includes(key),
})

const columnTemplate = (columns: typeof sizedColumns.value) =>
  cols?.active.value ? cols.template(columns) : gridTemplate(columns.map((c) => c.def))
const template = computed(() => columnTemplate(sizedColumns.value))

const groupDepth = (column: ColumnDef<T>) => column.groupPath?.length ?? (column.group ? 1 : 0)
const groupLevels = computed(() =>
  features.columnGroups
    ? resolvedColumns.value.reduce(
        (depth, column) => Math.max(depth, column.kind === 'data' ? groupDepth(column.def) : 0),
        0,
      )
    : 0,
)
const hasGroups = computed(() => groupLevels.value > 0)
/** Header rows above the body, including each group level. */
const headerRows = computed(() => groupLevels.value + 1)

// ── Sorting ─────────────────────────────────────────────────────────────────────────────────
const sortable = (col: ColumnDef<T>) => !!features.sorting && !!col.sortable

const unsorted = (rows: readonly T[]) => rows as T[]
/** A column's value to sort by: its `sortValue`, its renderer's, or the cell value. */
function sortValueOf(col: ColumnDef<T>): (row: T) => unknown {
  if (col.sortValue) return col.sortValue
  // Resolved from the column itself, not from the visible columns: sorting by a hidden column still
  // uses its renderer's sort value, and resizing or reordering columns doesn't re-sort every row.
  const { definition, fallback } = resolveRenderer(col)
  if (!definition?.sortValue) return (row) => getCellValue(row, col)
  const options = fallback
    ? {}
    : { ...(definition.defaults as object), ...(col.rendererOptions as object) }
  return (row) => definition.sortValue!(getCellValue(row, col), options)
}
const sorting = features.sorting?.useSorting<T>({
  sort,
  sorts,
  multiSort: () => !!props.multiSort,
  client: () => clientSort.value,
  columns: () => props.columns,
  valueOf: sortValueOf,
})
/** The client-side sort as a function, with its reactive inputs read once (for many levels). */
const makeSorter = () => sorting?.sorter() ?? unsorted
const sortRowsFn = (rows: readonly T[]): T[] => makeSorter()(rows)
/** The sort keys in effect (just `sort` without the sorting feature). */
const sortList = computed<SortState[]>(
  () => sorting?.list.value ?? (sort.value ? [sort.value] : []),
)
const setSorts = (next: SortState[]) => sorting?.set(next)
/** A header click: sort by that column alone; with Shift (`multi-sort`), add it as the next key. */
const onSort = (key: string, add = false) => sorting?.onSort(key, add)

// ── Expansion & sub-rows ────────────────────────────────────────────────────────────────────
const sub = features.subGrids?.useSubRows<T>({
  getKey,
  subRows: () => props.subRows,
  loadSubRows: () => props.loadSubRows,
  hasSubRows: () => props.hasSubRows,
  onError: (row, error) => emit('sub-rows-error', { row, error }),
  // Cascading selection: children loaded under a selected parent arrive selected.
  onLoaded: (row, rows) => {
    if (!sel || !cascadeSelection.value || !selected.value.includes(getKey(row))) return
    const next = new Set(selected.value)
    walk(rows, (child) => {
      if (sel.isRowSelectable(child)) next.add(getKey(child))
    })
    if (next.size !== selected.value.length) selected.value = [...next]
  },
})
// A different loader means different children: forget the cached ones.
watch(
  () => props.loadSubRows,
  () => sub?.clear(),
)

const treeMode = computed(() => !!sub && !!(props.subRows || props.loadSubRows))
const hasDetail = computed(() => !!slots.detail)
const detailEligibility = computed(() => {
  if (!hasDetail.value) return undefined
  const isGroup = grouping?.active.value ? grouping.isGroup : undefined
  const rowExpandable = props.rowExpandable
  return (row: T) => !isGroup?.(row) && (rowExpandable?.(row) ?? true)
})
const canShowDetail = (row: T) => detailEligibility.value?.(row) ?? false
const expandedSet = computed(() => new Set(expanded.value))
const detailExpandedSet = computed(() =>
  detailExpanded.value === undefined ? undefined : new Set(detailExpanded.value),
)
const separateDetails = computed(() => detailExpandedSet.value !== undefined)
/** Known child rows (sub-grids only). */
const childrenOf = (row: T) => (treeMode.value ? sub?.children(row) : undefined)

function canExpand(row: T): boolean {
  if (treeMode.value && sub?.mayHaveChildren(row)) return true
  return !separateDetails.value && canShowDetail(row)
}

function toggleExpandedKey(keys: ReadonlySet<RowKey>, key: RowKey): RowKey[] {
  const next = new Set(keys)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return [...next]
}

function toggleExpanded(row: T) {
  expanded.value = toggleExpandedKey(expandedSet.value, getKey(row))
}

function toggleDetail(key: RowKey) {
  if (detailExpandedSet.value)
    detailExpanded.value = toggleExpandedKey(detailExpandedSet.value, key)
}

/** Close from inside a detail panel and restore focus before removing its controls. */
function closeDetail(key: RowKey) {
  const separate = detailExpandedSet.value
  const keys = separate ?? expandedSet.value
  if (!keys.has(key)) return
  const expander = separate ? '.vg-detail-expander' : '.vg-expander'
  gridElement<HTMLButtonElement>(
    root.value,
    `.vg-row${rowKeyAttrs(key)} > .vg-cell ${expander}`,
  )?.focus()
  const next = toggleExpandedKey(keys, key)
  if (separate) detailExpanded.value = next
  else expanded.value = next
}

// ── Filtering ───────────────────────────────────────────────────────────────────────────────
const gridId = useId()
// One popover tooltip for everything in the grid (`tipAttrs` marks what has one).
const tooltip = useGridTooltip(gridId)
const tipEl = tooltip.tip
// The quick search covers the visible columns. Kept stable while only widths, pins or order change,
// so resizing a column doesn't re-run the search over every row.
const searchColumns = computed<ColumnDef<T>[]>((prev) => {
  const next = resolvedColumns.value
    .filter((c) => c.kind === 'data')
    .map((c) => c.def as ColumnDef<T>)
  return prev && prev.length === next.length && next.every((c) => prev.includes(c)) ? prev : next
})
const filt = features.filtering?.useFilters<T>({
  model: filters,
  storage: () => props.filterStorage,
  mode: () => (serverMode.value ? 'controlled' : props.filterMode),
  columns: () => props.columns,
  visibleColumns: () => searchColumns.value,
  definitionOf: (col) => resolveRenderer(col).definition,
  rows: (): readonly T[] => sourceRows.value,
  childrenOf,
  getKey,
  timeZone: () => props.timeZone ?? config?.timeZone,
  // read out after filtering: the status bar's row count (server data: once the page has loaded)
  shownCount: (): { shown: number; total: number | undefined } | undefined =>
    isLoading.value
      ? undefined
      : serverMode.value
        ? { shown: ds?.total.value ?? sourceRows.value.length, total: undefined }
        : { shown: filteredTopRows.value.length, total: sourceRows.value.length },
  messages: () => messages.value,
  format: () => formatContext.value,
})
const filterIdFor = (key: string) =>
  `vg-filter-${gridId}-${Array.from(key, (char) => char.codePointAt(0)!.toString(16)).join('-')}`
function openFilter(key: string) {
  const el = document.getElementById(filterIdFor(key))
  if (el && !el.matches(':popover-open')) el.showPopover?.()
}
const filterState = computed<FilterState>(() => filt?.state.value ?? NO_FILTERS)
const activeFilterCount = computed(() => filt?.activeCount.value ?? 0)
/** Client mode: filter one level of rows, then sort it. */
const prepareRows = (rows: readonly T[]) => sortRowsFn(filt ? filt.apply(rows) : rows)

// ── Server data & query ─────────────────────────────────────────────────────────────────────
/** With a data source the backend sorts, filters and pages; the grid only shows what it returns. */
const serverMode = computed(() => !!features.serverData && !!props.dataSource)
const clientSort = computed(() => !serverMode.value && props.sortMode === 'client')
const paginated = computed(() => !!features.pagination && !!props.pagination && !isVirtual.value)

// `page` / `page-size` come from the app: never slice or query with 0, negative or NaN values.
const currentPageSize = computed(() => {
  const n = Math.floor(pageSize.value)
  return Number.isFinite(n) && n >= 1 ? n : 25
})
const currentPage = computed(() => {
  const n = Math.floor(page.value)
  return Number.isFinite(n) && n >= 1 ? n : 1
})

/** Server data, grouped: the grouped column keys the query carries (row grouping feature). */
const serverGroupBy = computed<string[] | undefined>(() => {
  if (
    !features.serverGrouping ||
    !features.rowGrouping ||
    !serverMode.value ||
    groupBy.value == null
  )
    return undefined
  const keys = typeof groupBy.value === 'string' ? [groupBy.value] : groupBy.value
  const known = [...new Set(keys)].filter((k) => props.columns.some((c) => c.key === k))
  return known.length ? known : undefined
})
/** A sort key as the server reads it: with `field`, the column's `sortField` (else its key). */
const forServer = (s: SortState): SortState => ({
  ...s,
  field: props.columns.find((c) => c.key === s.key)?.sortField ?? s.key,
})
const query = computed<GridQuery>(() => ({
  sort: sortList.value[0] ? forServer(sortList.value[0]) : null,
  ...(props.multiSort ? { sorts: sortList.value.map(forServer) } : {}),
  filters: filterState.value,
  page: paginated.value ? currentPage.value : 1,
  pageSize: paginated.value ? currentPageSize.value : null,
  ...(serverGroupBy.value ? { groupBy: serverGroupBy.value, groupPath: [] } : {}),
}))

const ds = features.serverData?.useDataSource<T>({
  source: () => props.dataSource,
  query: (): GridQuery => query.value,
  getKey,
  onError: (error) => emit('load-error', error),
})

const sourceRows = computed<readonly T[]>(() => {
  if (!serverMode.value || !ds) return props.rows
  return ds.matchesGrouping.value ? ds.rows.value : []
})
const isLoading = computed(() => props.loading || !!ds?.loading.value)
/** Placeholder rows while loading with nothing to show yet (`skeleton`). */
const skeletonRows = computed(() =>
  isLoading.value && props.skeleton
    ? Math.max(1, Math.floor(props.skeleton === true ? 8 : props.skeleton) || 1)
    : 0,
)
const loadError = computed(() => (serverMode.value ? ds?.error.value : undefined))
const hasInitialSizing = computed(() => props.columns.some((column) => column.initialAutoSize))
resize?.watchInitial(
  () =>
    hasInitialSizing.value && !isLoading.value && !loadError.value
      ? (cols?.rendered.value ?? resolvedColumns.value)
          .filter((column) => column.kind === 'data' && column.def.initialAutoSize)
          .map((column) => column.key)
      : [],
  (keys) =>
    columnTemplate(
      sizedColumns.value.map((column) =>
        keys.has(column.key) ? withWidth(column, 'max-content') : column,
      ),
    ),
)
const reload = async () => {
  sub?.clear()
  await ds?.reload()
}
const reloadSubRows = (key?: RowKey) => sub?.clear(key)

// A new sort or filter starts again at page 1.
watch(
  () => JSON.stringify([sortList.value, filterState.value]),
  () => {
    if (page.value !== 1) page.value = 1
  },
)
// One event for apps that fetch on their own (stores, GraphQL…): coalesced per tick, deduplicated.
watch(
  () => JSON.stringify(query.value),
  () => emit('query-change', query.value),
  { immediate: true, flush: 'post' },
)

/** Pre-order walk over the rows that pass the filters and every known child row (sync or loaded). */
function walk(rows: readonly T[], visit: (row: T) => void) {
  for (const row of rows) {
    if (filt && !filt.isVisible(row)) continue
    visit(row)
    const kids = childrenOf(row)
    if (kids) walk(kids, visit)
  }
}

// ── Selection ───────────────────────────────────────────────────────────────────────────────
const cascadeSelection = computed(
  () => selectMode.value === 'multi' && props.selectionMode === 'cascade' && treeMode.value,
)
const sel = features.selection?.useSelection<T>({
  selected,
  mode: () => selectMode.value,
  cascade: () => cascadeSelection.value,
  isRowSelectable: () => props.isRowSelectable,
  getKey,
  rows: (): readonly T[] => sourceRows.value,
  children: childrenOf,
  visibleChildren: (row) => (childrenOf(row) ?? []).filter((kid) => !filt || filt.isVisible(kid)),
  walk,
  view: () => ({ rows: windowRows.value, ctx: context }),
  prune: () => props.pruneSelection,
  allMatching: selectAllMatching,
  matchingTotal: () => (serverMode.value ? ds?.total.value : undefined),
  matchKey: () => JSON.stringify(filterState.value),
})
// With server groups, the header checkbox selects the current page's top-level groups.
const allState = computed(() =>
  grouping?.server.value ? grouping.allServerState.value : (sel?.allState.value ?? 'none'),
)
const hasSelectableRows = computed(() =>
  grouping?.server.value ? grouping.groups.value.length > 0 : !!sel?.selectableKeys.value.length,
)
const toggleAll = () => (grouping?.server.value ? grouping.toggleAllServer() : sel?.toggleAll())

// ── Row grouping ────────────────────────────────────────────────────────────────────────────
// It groups the body's rows (`topRows`, below); the context, virtual layout and menu learn about
// group rows from it.
const grouping = features.rowGrouping?.useRowGrouping<T>({
  groupBy: () => groupBy.value,
  setGroupBy: (keys) => (groupBy.value = keys),
  columns: () => props.columns,
  rows: () => topRows.value,
  sort: () => (features.sorting ? sortList.value : []),
  expandedByDefault: () => props.groupsExpanded,
  selected,
  cascade: () => cascadeSelection.value,
  walk,
  server: features.serverGrouping?.useServerGroups<T>({
    top: () => (serverGroupBy.value ? ds?.groups.value : undefined),
    revision: () => ds?.revision.value,
    load: (path, signal) =>
      props.dataSource!({ ...query.value, groupPath: path, page: 1, pageSize: null }, { signal }),
    selectedGroups,
    selected,
    getKey,
    onError: (error) => emit('load-error', error),
  }),
})
/** Selected rows, plus (server groups) the rows of the selected groups. */
const selectedTotal = computed(
  () =>
    (sel?.count.value ?? 0) + (serverGroupBy.value ? (grouping?.selectedGroupCount.value ?? 0) : 0),
)
// Groups are selected by query: a new filter or grouping makes them mean something else.
watch(
  () => JSON.stringify([filterState.value, serverGroupBy.value]),
  () => {
    if (selectedGroups.value.length) selectedGroups.value = []
  },
)
if (process.env.NODE_ENV !== 'production' && features.rowGrouping && !features.serverGrouping)
  watchEffect(() => {
    if (props.dataSource && groupBy.value?.length)
      warnOnce(
        'feature:serverGrouping',
        'A grid with a data source is grouped, but only the rows it has loaded are grouped. For ' +
          'groups across all the data from the server, add serverGroupingFeature.',
      )
  })
if (process.env.NODE_ENV !== 'production')
  watch(
    () =>
      serverGroupBy.value &&
      ds?.matchesGrouping.value &&
      !ds.loading.value &&
      !ds.error.value &&
      !ds.groups.value,
    (ignored) => {
      if (ignored)
        warnOnce(
          'server-groups',
          'The data source got a grouped query (query.groupBy) but returned rows, not groups: only ' +
            'the loaded rows are grouped. Return { groups: [{ value, count, aggregates? }] } for ' +
            'groups across all the data.',
        )
    },
  )

// ── Pinned columns, drag & keyboard ─────────────────────────────────────────────────────────
const pinning = features.columnPinning
// Pins pause while the pinned columns (from the column state) would crowd out the rest.
const pinFit = pinning?.usePinFit(root, {
  share: () => props.pinnedMaxShare,
  pinnedKeys: () => {
    const keys = statePinnedKeys.value
    const own = resolvedColumns.value.filter((c) => c.kind !== 'data').map((c) => c.key)
    return keys.length ? [...own, ...keys] : keys
  },
})
if (pinFit) watch(pinFit.dropped, (v) => (pinsDropped.value = v), { immediate: true })
const pinOffsets = pinning?.usePinnedOffsets(root, () => sizedColumns.value)
pinning?.useScrollEdges(root, () => template.value)
const canPin = (col: ColumnDef<T>) => !!pinning && col.pinnable !== false

const reorder = features.columnReorder
const canReorder = (key: string) =>
  !!reorder && props.columns.find((c) => c.key === key)?.reorderable !== false

const drag = reorder?.useColumnDrag({
  canDrag: canReorder,
  canDrop: (from, to) =>
    reorder.moveColumn(layoutColumns.value, effectiveState.value, from, to) !==
    effectiveState.value,
  onDrop: (from, to) => {
    const side = drag?.target.value?.side ?? 'before'
    const next = reorder.moveColumnRelative(
      layoutColumns.value,
      effectiveState.value,
      from,
      to,
      side,
    )
    if (next !== effectiveState.value) setColumnState(next)
  },
  // Touch: a header held and released in place opens its menu (`menus` is set up below).
  onHold: (key, el, x, y) => {
    const col = props.columns.find((c) => c.key === key)
    if (col) menus?.openHeaderMenuAt(col, x, y, el)
  },
})
/** A header `pointerdown`: drag to reorder (and, on touch, hold for the menu). */
function onHeaderPointerDown(event: PointerEvent, key: string) {
  if (drag) return drag.onPointerDown(event, key)
  const col = props.columns.find((c) => c.key === key)
  if (col) menus?.holdHeader(col, event, event.currentTarget as HTMLElement)
}

/** Swaps a column with its visible neighbour (keyboard Alt+←/→ and the header menu). */
function moveColumnBy(key: string, direction: -1 | 1): boolean {
  if (!reorder) return false
  const data = resolvedColumns.value.filter((c) => c.kind === 'data')
  const neighbour = data[data.findIndex((c) => c.key === key) + direction]
  if (!neighbour) return false
  const next = reorder.moveColumn(layoutColumns.value, effectiveState.value, key, neighbour.key)
  if (next === effectiveState.value) return false
  setColumnState(next)
  return true
}

const keyboardNav = !!features.keyboardNavigation
const keyboard = features.keyboardNavigation?.useGridKeyboard(root, {
  revealColumn: cols && ((i) => cols.reveal(resolvedColumns.value[i]?.key ?? '')),
  moveColumn(key, direction) {
    if (!moveColumnBy(key, direction)) return
    nextTick(() =>
      keyboard?.focusCell(
        root.value?.querySelector<HTMLElement>(`.vg-header > [data-col-key="${CSS.escape(key)}"]`),
      ),
    )
  },
  resizeColumn: resize
    ? (key, delta) => {
        const col = props.columns.find((c) => c.key === key)
        if (col && canResize(col)) resize.step(key, delta)
      }
    : undefined,
})
const ownsEvent = (event: Event) =>
  (event.target as Element | null)?.closest?.('.vg') === root.value
const onKeyDown = (event: KeyboardEvent) => {
  if (!ownsEvent(event)) return
  if (editing?.onHistoryKey(event)) return // Ctrl/⌘+Z, Ctrl+Y
  // the range's keys first: Shift+arrows extend it, Ctrl/⌘+C copies it rather than rows
  if (cellRange?.onKeyDown(event)) return
  keyboard?.onKeyDown(event)
  if (part('copyShortcut')) exporter?.onKeyDown(event)
}
const onFocusIn = (event: FocusEvent) => {
  if (!ownsEvent(event)) return
  keyboard?.onFocusIn(event)
  cellRange?.onFocusIn(event)
}
const onPointerDown = (event: PointerEvent) => {
  if (ownsEvent(event)) cellRange?.onPointerDown(event)
}
/** ARIA grid with keyboard navigation; a plain table (and tabbable controls) without it. */
const gridRole = computed(() =>
  !keyboardNav ? 'table' : context.treeMode.value ? 'treegrid' : 'grid',
)

// ── Context menus ───────────────────────────────────────────────────────────────────────────
const menuRef = shallowRef<MenuHandle>()
const menus = features.menus?.useMenus<T>({
  menu: menuRef,
  messages: () => messages.value,
  columns: () => layoutColumns.value,
  columnState: () => effectiveState.value,
  setColumnState,
  sort,
  sorts: () => sortList.value,
  setSorts,
  multiSort: () => !!props.multiSort,
  sortable,
  pinnable: canPin,
  reorderable: (col) => canReorder(col.key),
  hideColumn:
    features.columnVisibility &&
    ((key) =>
      setColumnState(features.columnVisibility!.setColumnHidden(effectiveState.value, key, true))),
  resize: resize && {
    can: canResize,
    isResized: (key) => !!effectiveState.value.widths?.[key],
    fit: (key) => void resize.autosize(key),
    reset: (key) => resize.reset(key),
  },
  moveColumnBy,
  contextMenu: () => props.contextMenu,
  headerMenu: () => props.headerMenu,
  grouping: grouping?.menu,
  onContextAction: (event) => emit('context-action', event),
  onHeaderAction: (event) => emit('header-action', event),
  filters: filt && {
    isActive: (key) => filt.isActive(key),
    anyActive: () => filt.activeCount.value > 0,
    open: (key) => openFilter(key),
    clear: (key) => filt.setColumnFilter(key, undefined),
    clearAll: () => filt.clearAll(),
  },
})

// ── Pinned rows & totals ────────────────────────────────────────────────────────────────────
/** Reads `row-key` once, for passes over many rows. */
const keyReader = () => {
  const rowKey = props.rowKey
  return (row: T) => resolveRowKey(row, rowKey)
}
const PinnedRows = features.rowPinning?.PinnedRows ?? features.aggregation?.PinnedRows

/** Top-level rows that pass the filters (every page): what the totals cover. */
const filteredTopRows = computed(() => (filt ? filt.apply(sourceRows.value) : sourceRows.value))

const pins = features.rowPinning?.usePinnedRows<T>({
  model: pinnedRows,
  rows: () => sourceRows.value,
  keyOf: keyReader,
  retainMissing: () => serverMode.value,
  extraTop: () => props.pinnedTopRows,
  extraBottom: () => props.pinnedBottomRows,
})
const totals = features.aggregation?.useTotals<T>({
  totals: () => props.totals,
  given: () => props.aggregates,
  rows: () => filteredTopRows.value,
  columns: () => props.columns,
})
const NO_PINNED: readonly PinnedRowItem[] = []
/** The sticky sections' rows: the totals (top or bottom) around the pinned rows. */
const pinnedItems = computed(() => {
  if (!pins && !totals) return { top: NO_PINNED, bottom: NO_PINNED }
  const at = totals?.at.value
  const total = at ? [totals.item.value] : []
  return {
    top: [...(at === 'top' ? total : []), ...(pins?.items.value.top ?? [])],
    bottom: [...(pins?.items.value.bottom ?? []), ...(at === 'bottom' ? total : [])],
  }
})
const pinnedTopCount = computed(() => pinnedItems.value.top.length)

/** Pins a top-level row above or below the body (`null` unpins it). */
function pinRow(key: RowKey, side: 'top' | 'bottom' | null) {
  if (pins) pins.pinRow(key, side)
  else if (process.env.NODE_ENV !== 'production')
    warnOnce('feature:rowPinning', 'pinRow() needs the row pinning feature (rowPinningFeature).')
}

// ── Virtualisation ──────────────────────────────────────────────────────────────────────────
/** The body's top-level rows: filtered and sorted, without the pinned ones. */
const topRows = computed(() => {
  const all = sortRowsFn(filteredTopRows.value)
  const pinned = pins?.keys.value
  if (!pinned?.size) return all
  const key = keyReader()
  return all.filter((row) => !pinned.has(key(row)))
})
/** The body's top level: the rows, or their groups (row grouping; type-erased like the rows). */
const displayRows = computed<readonly T[]>(() =>
  grouping?.active.value ? (grouping.groups.value as unknown as T[]) : topRows.value,
)
// How the body nests: shared by virtual scrolling's layout and the cell range's row order.
const levelKeyOf = grouping ? () => grouping.keyOf(keyReader()) : keyReader
const openKeys = () => grouping?.expanded(expandedSet.value) ?? expandedSet.value
const subRowsReader = () => {
  const tree = treeMode.value && sub ? sub.snapshot : null
  return grouping ? grouping.tree(tree) : tree
}
const isGroupReader = () => (grouping?.active.value ? grouping.isGroup : undefined)
const levelPreparer = () => {
  const visible = filt?.visibleKeys.value ?? null
  const sorter = makeSorter()
  const key = keyReader()
  const prepare = (rows: readonly T[]) =>
    sorter(visible ? rows.filter((row) => visible.has(key(toRaw(row)))) : rows)
  return grouping ? grouping.preparer(prepare) : prepare
}
const virt = features.virtualScrolling?.useVirtualRows<T>({
  root,
  options: () => virtualOptions.value,
  rows: () => displayRows.value,
  keyOf: levelKeyOf,
  expanded: openKeys,
  detailExpanded: () => detailExpandedSet.value,
  subRows: subRowsReader,
  detailEligibility: () => detailEligibility.value,
  preparer: levelPreparer,
})
const onScroll = () => virt?.onScroll()
/** Virtual mode: positions of every visible row, detail row and sub-grid. */
const virtualLayout = computed(() => virt?.layout.value ?? null)
/** Rows on all pages: the server's total, or the filtered client rows (top-level groups when grouped). */
const totalRows = computed(() =>
  serverMode.value ? (ds?.total.value ?? sourceRows.value.length) : displayRows.value.length,
)
const windowRows = computed(() => {
  if (paginated.value && !serverMode.value) {
    const start = (currentPage.value - 1) * currentPageSize.value
    return displayRows.value.slice(start, start + currentPageSize.value)
  }
  return displayRows.value
})
const visibleRows = computed<readonly T[]>(() => {
  const top = windowRows.value
  const readTree = subRowsReader()
  const isGroup = isGroupReader()
  if (!readTree && !isGroup) return top

  const key = levelKeyOf()
  const tree = readTree?.(key)
  const open = openKeys()
  const prepare = levelPreparer()
  const rows: T[] = []
  const walk = (level: readonly T[]) => {
    for (const row of level) {
      if (!isGroup?.(row)) rows.push(row)
      if (!tree || !open.has(key(row)) || !tree.mayHaveChildren(row)) continue
      const children = tree.children(row)
      if (children?.length) walk(prepare(children))
    }
  }
  walk(top)
  return rows
})
const virtualBodyCount = computed(() => Math.max(1, virtualLayout.value?.rowCount ?? 0))
// Stay on a page that exists — when filters shrink the rows, the page size grows, the app sets an
// out-of-range page, or the server's total shrinks — and write it back, so the pager and the rows
// agree. (Server mode: once a response has said how many rows there are.)
watch(
  [
    paginated,
    totalRows,
    currentPageSize,
    currentPage,
    () => page.value,
    () => !serverMode.value || ds?.total.value !== undefined,
  ],
  ([on, total, size, current, raw, totalKnown]) => {
    if (!on) return
    const last =
      totalKnown && Number.isFinite(total)
        ? Math.max(1, Math.ceil(total / size))
        : Number.POSITIVE_INFINITY
    const next = Math.min(current, last)
    if (raw !== next) page.value = next
  },
  { immediate: true },
)

// ── Export & copy ───────────────────────────────────────────────────────────────────────────
const exporter = features.export?.useExport<T>({
  columns: () => resolvedColumns.value,
  allColumns: () => props.columns,
  resolve: resolveRenderer,
  format: () => formatContext.value,
  getKey,
  isGroup: (row) => !!grouping?.isGroup(row),
  groupRows: (group) => grouping?.rowsIn(group as never) ?? [],
  rows: (which) =>
    which === 'page'
      ? windowRows.value
      : grouping?.server.value
        ? (grouping.groups.value as unknown as T[]) // their loaded rows (groupRows)
        : sortRowsFn(which === 'all' ? sourceRows.value : filteredTopRows.value),
  children: childrenOf,
  prepare: (rows, filtered) => (filtered ? prepareRows : sortRowsFn)(rows),
  selected,
  isImplicitlySelected: (row) =>
    !!grouping?.serverSelected(row) ||
    (serverMode.value && selectAllMatching.value && !!sel?.isRowSelectable(row)),
  hasImplicitSelection: () =>
    (serverMode.value && selectAllMatching.value) ||
    (!!grouping?.server.value && selectedGroups.value.length > 0),
  extraRows: () => [...(props.pinnedTopRows ?? []), ...(props.pinnedBottomRows ?? [])],
  pinnedRows: () => {
    const items = pins?.items.value
    return items
      ? [...items.top, ...items.bottom].flatMap((item) =>
          item.kind === 'row' && item.selectable ? [item.row as T] : [],
        )
      : []
  },
  totals: () => !!totals?.at.value && { values: totals.values.value, label: totalsLabel.value },
  onCopy: (event) => emit('copy', event),
})

// ── Editing ─────────────────────────────────────────────────────────────────────────────────
const availableDataRows = computed(() =>
  grouping?.server.value
    ? grouping.groups.value.flatMap((group) => grouping.rowsIn(group))
    : sourceRows.value,
)
const editing = features.editing?.useEditing<T>({
  root,
  messages: () => messages.value,
  emit: (event) => emit('cell-edit', event),
  save: () => props.saveCell,
  rows: () => availableDataRows.value,
  columns: () => props.columns,
  preload: () => features.editing!.preload(),
  locale: () => formatContext.value.locale,
  timeZone: () => formatContext.value.timeZone,
  historyLimit: () => props.undoLimit ?? 100,
  undoKeys: () => part('undoShortcut'),
  children: childrenOf,
  getKey,
  onTravel: (cells) => cellRange?.selectCells(cells),
})

// ── Cell range ──────────────────────────────────────────────────────────────────────────────
const cellRange = features.rangeSelection?.useCellRange<T>({
  root,
  enabled: () => !!props.rangeSelection,
  model: range,
  rows: () => visibleRows.value,
  columns: () => resolvedColumns.value.filter((c) => c.kind === 'data'),
  getKey,
  format: () => formatContext.value,
  onCopy: (event) => emit('copy', event),
  paste:
    editing &&
    (async (cells) => {
      const result = await editing.pasteCells(cells)
      emit('cells-paste', result)
      return result
    }),
  pasteKeys: () => part('pasteShortcut'),
  fill:
    editing &&
    (async (cells) => {
      const result = await editing.fillCells(cells)
      emit('cells-fill', result)
      return result
    }),
  fillOn: () => part('fillHandle'),
  replace:
    editing &&
    (async (cells) => {
      const result = await editing.replaceCells(cells)
      emit('cells-replace', result)
      return result
    }),
  findKeys: () => part('findShortcut'),
  clear:
    editing &&
    (async (cells, source) => {
      const result = await editing.clearCells(cells, source)
      emit('cells-clear', result)
      return result
    }),
  clearKeys: () => part('clearShortcut'),
  scrollToRow: (key) => scrollToRow(key),
  scrollToColumn: (key) => scrollToColumn(key),
  preloadFind: () => features.rangeSelection!.preloadFind(),
})

// ── Status bar ──────────────────────────────────────────────────────────────────────────────
const statusBar = features.statusBar?.useStatusBar<T>({
  options: () => props.statusBar,
  rowCount: () =>
    grouping?.server.value
      ? (ds?.rowTotal.value ?? grouping.groups.value.reduce((n, g) => n + g.count, 0))
      : serverMode.value
        ? (ds?.total.value ?? sourceRows.value.length)
        : filteredTopRows.value.length,
  totalRowCount: () => (serverMode.value ? undefined : sourceRows.value.length),
  visibleRowCount: () => {
    const pinned = pins?.items.value
    const count = grouping?.active.value ? undefined : virtualLayout.value?.dataRowCount
    return (
      (count ?? visibleRows.value.length) + (pinned?.top.length ?? 0) + (pinned?.bottom.length ?? 0)
    )
  },
  scrollToTop,
  rows: () => availableDataRows.value,
  selection: sel && { count: selectedTotal },
  selected,
  allMatching: selectAllMatching,
  filterCount: activeFilterCount,
  canClear: !!features.filtering,
  clearFilters: () => clearFilters(),
  children: childrenOf,
  getKey,
  columns: () => props.columns,
  resolve: resolveRenderer,
  format: formatContext,
  range: () => cellRange?.cells.value ?? null,
})

if (process.env.NODE_ENV !== 'production') {
  watchEffect(() => {
    const seen = new Set<RowKey>()
    for (const row of sourceRows.value) {
      const key = getKey(row)
      if (seen.has(key)) {
        warnOnce(
          `dup:${String(key)}`,
          `Duplicate row key "${String(key)}". Row keys must be unique.`,
        )
        break
      }
      seen.add(key)
    }
  })
  // A feature-dependent option without its feature does nothing: say which feature to add.
  const missing = (feature: string, what: string) =>
    warnOnce(
      `feature:${feature}`,
      `${what} needs the ${feature} feature. Add ${feature}Feature: <VGrid :features="[${feature}Feature]"> ` +
        `or createVueGrid({ features: [${feature}Feature] }) (allFeatures for everything).`,
    )
  watchEffect(() => {
    const col = (flag: 'sortable' | 'filterable') => props.columns.find((c) => c[flag])?.key
    if (!features.sorting && col('sortable'))
      missing('sorting', `Column "${col('sortable')}" is sortable; that`)
    if (!features.filtering && (col('filterable') || props.filterRow || filters.value))
      missing('filtering', 'Filtering (`filterable` columns, `filter-row`, `v-model:filters`)')
    if (!features.serverData && props.dataSource) missing('serverData', '`data-source`')
    if (!features.pagination && props.pagination) missing('pagination', '`pagination`')
    if (!features.virtualScrolling && props.virtual) missing('virtualScrolling', '`virtual`')
    if (!features.columnVirtualization && props.virtualColumns)
      missing('columnVirtualization', '`virtual-columns`')
    if (!features.columnResizing && hasInitialSizing.value)
      missing('columnResizing', 'Column `initialAutoSize`')
    if (!features.rowReorder && props.rowReorder) missing('rowReorder', '`row-reorder`')
    if (!features.selection && props.selectable) missing('selection', '`selectable`')
    if (!features.subGrids && (props.subRows || props.loadSubRows))
      missing('subGrids', '`sub-rows` / `load-sub-rows`')
    const groupedCol = props.columns.find(groupDepth)?.key
    if (!features.columnGroups && groupedCol)
      missing('columnGroups', `Column "${groupedCol}" has a \`group\` or \`groupPath\`; that`)
    const hiddenCol = props.columns.find((c) => c.hidden)?.key ?? columnState.value?.hidden?.[0]
    if (!features.columnVisibility && hiddenCol)
      missing('columnVisibility', `Column "${hiddenCol}" is hidden; that`)
    const pinnedCol = props.columns.find((c) => c.pinned)?.key
    if (!features.columnPinning && pinnedCol)
      missing('columnPinning', `Column "${pinnedCol}" is pinned; that`)
    if (!features.menus && (props.contextMenu || typeof props.headerMenu === 'function'))
      missing('menus', '`context-menu` / a `header-menu` function')
    if (!features.rowPinning && (pinnedRows.value || props.pinnedTopRows || props.pinnedBottomRows))
      missing('rowPinning', '`pinned-rows` / `pinned-top-rows` / `pinned-bottom-rows`')
    if (!features.aggregation && props.totals) missing('aggregation', '`totals`')
    if (!features.statusBar && props.statusBar) missing('statusBar', '`status-bar`')
    const editCol = props.columns.find((c) => c.editable)?.key
    if (!features.editing && editCol)
      missing('editing', `Column "${editCol}" is \`editable\`; that`)
    if (!features.rangeSelection && props.rangeSelection)
      missing('rangeSelection', '`range-selection`')
    if (
      !features.attributes &&
      (props.rowAttrs ||
        props.cellAttrs ||
        props.columnHeaderAttrs ||
        props.treeExpanderAttrs ||
        props.detailExpanderAttrs)
    )
      missing('attributes', 'Row, cell, header, and expander attributes')
    const exportCol = props.columns.find((c) => c.exportValue)?.key
    if (!features.export && exportCol)
      missing('export', `Column "${exportCol}" has an \`exportValue\`; that`)
    const groupKeys =
      groupBy.value == null
        ? []
        : typeof groupBy.value === 'string'
          ? [groupBy.value]
          : groupBy.value
    if (!features.rowGrouping && groupKeys.length) missing('rowGrouping', '`group-by`')
    const unknownGroup = groupKeys.find((k) => !props.columns.some((c) => c.key === k))
    if (features.rowGrouping && unknownGroup !== undefined)
      warnOnce(
        `group-by:${unknownGroup}`,
        `\`group-by\` names "${unknownGroup}", which is not a column key; it is ignored.`,
      )
  })
  watch(
    () => props.features,
    () =>
      warnOnce(
        'features-changed',
        '`features` is read once, when the grid is created; changes are ignored.',
      ),
  )
}

// ── Events ──────────────────────────────────────────────────────────────────────────────────
const highlighted = computed(() => new Set(props.highlightedRows ?? []))

const context: GridContext = {
  keyboardNav,
  messages,
  parts,
  cellRole: keyboardNav ? 'gridcell' : 'cell',
  rovingTabindex: keyboardNav ? -1 : undefined,
  columns: resolvedColumns,
  slots,
  ui: computed(() => props.ui ?? {}),
  getKey,
  sortRows: prepareRows,
  sortable,
  SortMarker: features.sorting?.SortMarker,
  SortIcon: features.sorting?.SortIcon,
  editing: editing && { ...editing, Editor: features.editing!.Editor },
  range: cellRange,
  resize: resize && {
    Handle: features.columnResizing!.Handle,
    can: canResize,
    start: (event, key) => resize.onPointerDown(event, key),
    autosize: (key) => void resize.autosize(key),
    step: (key, delta) => resize.step(key, delta),
    isSized: (key) => !!effectiveState.value.widths?.[key] || resize.resizing.value === key,
  },
  headerRows,
  pinnedTopCount,
  totals: totals && {
    values: totals.values,
    label: totalsLabel,
  },
  treeMode,
  hasDetail,
  separateDetails,
  canShowDetail,
  canExpand,
  isExpanded: (key) => expandedSet.value.has(key),
  isDetailExpanded: (key) => (detailExpandedSet.value ?? expandedSet.value).has(key),
  toggleExpanded,
  toggleDetail,
  closeDetail,
  children: (row) => childrenOf(row),
  subRowState: (row) => sub?.state(row),
  ensureSubRows: (row) => sub?.ensure(row),
  retrySubRows: (row) => sub?.retry(row),
  selectMode,
  Checkbox: features.selection?.Checkbox,
  isRowSelectable: (row) => sel?.isRowSelectable(row) ?? false,
  rowCheckState: (row) => sel?.rowCheckState(row) ?? 'none',
  toggleRow: (row, range) => sel?.toggleRow(row, range),
  isHighlighted: (key) => highlighted.value.has(key),
  rowClass: (row, index) => props.rowClass?.(row, index),
  dataRowHeight,
  attrs: features.attributes?.useExtraAttrs(props, resolvedColumns),
  rowClickable: computed(() => props.rowClickable),
  flash: computed(() => props.flash ?? false),
  filters: filt && {
    FilterButton: features.filtering!.FilterButton,
    FilterInput: features.filtering!.FilterInput,
    state: filt.state,
    setSearch: filt.setSearch,
    setColumnFilter: filt.setColumnFilter,
    isActive: filt.isActive,
    typeOf: (col) => filt.typeOf(col as ColumnDef<T>),
    filterRow: computed(() => props.filterRow),
    distinct: filt.distinct,
    idFor: filterIdFor,
    open: openFilter,
  },
  virtual: isVirtual,
  virtualRows: virt?.context,
  cols,
  reorder: rowMoves,
  shownColumns: cols?.rendered ?? resolvedColumns,
  // with column virtualization, also the cell's track (`grid-column`)
  pinStyle: (key) => {
    const offset = pinOffsets?.value[key]
    const place = cols?.place(key)
    return offset === undefined ? place : { '--vg-pin-offset': offset, ...place }
  },
  onRowClick: (row, _key, event) => emit('row-click', row, event),
  onCellClick: (row, rowKey, column, event) =>
    emit('cell-click', {
      row,
      rowKey,
      column: column.def,
      value: getCellValue(row, column.def),
      event,
    }),
  onCellAction: (row, rowKey, column, name, payload) =>
    emit('cell-action', { name, payload, row, rowKey, column: column.def }),
  onCellContextMenu: (row, rowKey, column, event, el) =>
    menus?.openCellMenu(
      { row, rowKey, column: column.def, value: getCellValue(row, column.def) },
      event,
      el,
    ),
  onHeaderContextMenu: (column, event, el) => menus?.openHeaderMenu(column.def, event, el),
  onCellPointerDown: menus
    ? (row, rowKey, column, event, el) =>
        menus.holdCell(
          { row, rowKey, column: column.def, value: getCellValue(row, column.def) },
          event,
          el,
        )
    : undefined,
}
grouping?.extend(context, features.rowGrouping!.GroupCells)
provide(GRID_CONTEXT_KEY, context)

// ── Imperative API ──────────────────────────────────────────────────────────────────────────
function scrollToTop() {
  root.value?.scrollTo({ top: 0 })
}

function scrollToRow(key: RowKey) {
  if (virt?.scrollToKey(key)) return
  const cell = root.value?.querySelector<HTMLElement>(
    `[data-row-key="${CSS.escape(String(key))}"] > .vg-cell`,
  )
  cell?.scrollIntoView?.({ block: 'nearest' })
}

/** Scrolls a column into view sideways (with column virtualization, renders it first). */
function scrollToColumn(key: string): Promise<void> {
  if (cols?.active.value) return cols.reveal(key)
  root.value
    ?.querySelector<HTMLElement>(`:scope > .vg-header > [data-col-key="${CSS.escape(key)}"]`)
    ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  return Promise.resolve()
}

function expandAll() {
  const keys: RowKey[] = []
  const detailKeys: RowKey[] = []
  const separate = separateDetails.value
  walk(sourceRows.value, (row) => {
    if (canExpand(row)) keys.push(getKey(row))
    if (separate && canShowDetail(row)) detailKeys.push(getKey(row))
  })
  expanded.value = keys
  if (separate) detailExpanded.value = detailKeys
  grouping?.setAll(true)
}

function collapseAll() {
  expanded.value = []
  if (separateDetails.value) detailExpanded.value = []
  grouping?.setAll(false)
}

/** Field patches for lazily loaded child rows (top-level rows belong to the app: patch those). */
function patchLoadedRows(patches: RowPatches<T>): number {
  return (
    (sub?.patchLoaded(patches) ?? 0) +
    (serverMode.value ? (ds?.patch(patches) ?? 0) + (grouping?.patchLoaded?.(patches) ?? 0) : 0)
  )
}

function setFilters(state: FilterState) {
  if (filt) filt.setFilters(state)
  else if (process.env.NODE_ENV !== 'production')
    warnOnce('feature:filtering', 'setFilters() needs the filtering feature (filteringFeature).')
}
const clearFilters = () => filt?.clearAll()
/** Clears the selection, "all matching" included. */
const clearSelection = () => {
  sel?.clear()
  if (selectedGroups.value.length) selectedGroups.value = []
}

/** The export feature's methods; without it they warn (dev) and do nothing. */
function viaExport<
  K extends 'getCsv' | 'exportCsv' | 'getXlsx' | 'exportXlsx' | 'print' | 'copyRows',
>(name: K): VGridExposed[K] {
  return ((options?: object) => {
    if (exporter) return (exporter[name] as (o?: object) => unknown)(options)
    if (process.env.NODE_ENV !== 'production')
      warnOnce('feature:export', `${name}() needs the export feature (exportFeature).`)
    if (name === 'getXlsx') return Promise.reject(new Error('getXlsx() needs the export feature'))
    return name === 'getCsv'
      ? ''
      : name === 'copyRows'
        ? Promise.resolve(false)
        : name === 'exportXlsx' || name === 'print'
          ? Promise.resolve()
          : undefined
  }) as VGridExposed[K]
}
const getCsv = viaExport('getCsv')
const exportCsv = viaExport('exportCsv')
const getXlsx = viaExport('getXlsx')
const exportXlsx = viaExport('exportXlsx')
const print = viaExport('print')
const copyRows = viaExport('copyRows')

/** The range selection feature's methods; without it they warn (dev) and do nothing. */
function noRange(name: string) {
  if (process.env.NODE_ENV !== 'production')
    warnOnce(
      'feature:rangeSelection',
      `${name}() needs the range selection feature (rangeSelectionFeature) and \`range-selection\`.`,
    )
}
const selectRange = (next: CellRange | null) =>
  cellRange ? cellRange.select(next) : noRange('selectRange')
const getRangeValues = () => cellRange?.values() ?? (noRange('getRangeValues'), [])
const copyRange = () => cellRange?.copyRange() ?? (noRange('copyRange'), Promise.resolve(false))
const openFind = (options?: { replace?: boolean; text?: string }) =>
  cellRange ? cellRange.openFind(options) : noRange('openFind')
const closeFind = () => cellRange?.closeFind()
const clearRange = () => cellRange?.clearRange() ?? (noRange('clearRange'), Promise.resolve(null))
const cutRange = () => cellRange?.cutRange() ?? (noRange('cutRange'), Promise.resolve(null))
const fillDown = () => cellRange?.fillDown() ?? (noRange('fillDown'), Promise.resolve(null))
const pasteText = (text: string) =>
  cellRange?.pasteText(text) ?? (noRange('pasteText'), Promise.resolve(null))

/** Undo / redo (editing feature); without it they warn (dev) and do nothing. */
function noEditing(name: string) {
  if (process.env.NODE_ENV !== 'production')
    warnOnce('feature:editing', `${name}() needs the editing feature (editingFeature).`)
}
const undo = () => editing?.undo() ?? (noEditing('undo'), Promise.resolve(false))
const redo = () => editing?.redo() ?? (noEditing('redo'), Promise.resolve(false))
const canUndo = () => !!editing?.canUndo()
const canRedo = () => !!editing?.canRedo()
const clearHistory = () => editing?.clearHistory()

const startEdit = (rowKey: RowKey, columnKey: string) =>
  editing?.startAt(rowKey, columnKey) ?? false
const stopEdit = (cancel = false) => editing?.stop(cancel)

defineExpose<VGridExposed<T>>({
  scrollToTop,
  scrollToRow,
  scrollToColumn,
  getVisibleRows: () => visibleRows.value,
  expandAll,
  collapseAll,
  setColumnState,
  patchLoadedRows,
  setFilters,
  clearFilters,
  openFilter,
  reload,
  reloadSubRows,
  pinRow,
  getCsv,
  exportCsv,
  getXlsx,
  exportXlsx,
  print,
  copyRows,
  clearSelection,
  startEdit,
  stopEdit,
  selectRange,
  getRangeValues,
  copyRange,
  pasteText,
  fillDown,
  openFind,
  closeFind,
  clearRange,
  cutRange,
  undo,
  redo,
  canUndo,
  canRedo,
  clearHistory,
})
</script>

<template>
  <div
    :class="['vg-root', ui?.root]"
    :data-density="density ?? config?.density"
    v-on="tooltip.on"
    @scroll.capture="tooltip.hide"
  >
    <div v-if="slots.toolbar" class="vg-toolbar">
      <slot
        name="toolbar"
        :columns="columns"
        :column-state="effectiveState"
        :set-column-state="setColumnState"
        :filters="filterState"
        :set-filters="setFilters"
        :clear-filters="clearFilters"
        :active-filter-count="activeFilterCount"
        :selected="selected"
        :selected-count="selectedTotal"
        :selected-groups="selectedGroups"
        :select-all-matching="selectAllMatching"
        :clear-selection="clearSelection"
        :open-find="openFind"
        :undo="undo"
        :redo="redo"
        :can-undo="canUndo()"
        :can-redo="canRedo()"
      />
    </div>
    <template v-if="features.selection && sel?.banner.value && part('selectAllBanner')">
      <slot
        name="select-all-banner"
        v-bind="sel.banner.value"
        :select-all="() => (selectAllMatching = true)"
        :clear-selection="clearSelection"
      >
        <component
          :is="features.selection.Banner"
          v-bind="sel.banner.value"
          @select-all="selectAllMatching = true"
          @clear="clearSelection"
        />
      </slot>
    </template>
    <!-- A failed request keeps the rows already shown: say they're out of date. (With no rows, the
         empty row says it instead.) The next request clears it. -->
    <!-- the error notices and "no match" come with their features (server data, filtering) -->
    <component
      :is="features.serverData.LoadError"
      v-if="loadError && windowRows.length && part('loadErrorNotice') && features.serverData"
      :error="loadError"
      :retry="reload"
      stale
      :render="slots['load-error']"
    />
    <!-- after filtering, how many rows match: read out by screen readers (filtering feature) -->
    <span v-if="filt" class="vg-sr-only" role="status">{{ filt.announcement.value }}</span>
    <div class="vg-viewport">
      <component
        :is="features.rangeSelection.FindBar"
        v-if="cellRange?.find.open.value && features.rangeSelection"
        :range="cellRange"
      />
      <div v-if="isLoading && part('progressBar')" class="vg-progress" aria-hidden="true" />
      <div
        ref="root"
        :class="[
          'vg',
          {
            'vg-virtual': isVirtual,
            'vg-is-dragging': drag?.dragging.value,
            'vg-is-resizing': resize?.resizing.value,
            'vg-has-groups': hasGroups,
            'vg-pins-dropped': pinsDropped,
            'vg-grouped': grouping?.active.value,
            'vg-has-pinned-rows': pinnedItems.top.length || pinnedItems.bottom.length,
            'vg-has-cell-menu': !!menus && !!contextMenu,
          },
        ]"
        :role="gridRole"
        tabindex="0"
        :aria-label="ariaLabel"
        :aria-busy="isLoading || undefined"
        :aria-rowcount="
          virtualLayout
            ? virtualBodyCount + headerRows + pinnedItems.top.length + pinnedItems.bottom.length
            : undefined
        "
        :aria-colcount="resolvedColumns.length"
        :aria-multiselectable="
          (keyboardNav && (selectMode === 'multi' || (!!cellRange && rangeSelection))) || undefined
        "
        :style="{
          '--vg-columns': template,
          '--vg-row-height': virtualOptions ? `${virtualOptions.rowHeight}px` : undefined,
        }"
        @scroll.passive="onScroll"
        @keydown="onKeyDown"
        @focusin="onFocusIn"
        @pointerdown="onPointerDown"
      >
        <component
          :is="features.columnGroups.GroupRow"
          v-if="hasGroups && features.columnGroups"
          :levels="groupLevels"
          :indexed="!!virtualLayout"
        />
        <VGridHeader
          :aria-rowindex="virtualLayout ? headerRows : undefined"
          :sorts="sortList"
          :all-state="allState"
          :has-selectable-rows="hasSelectableRows"
          :dragging="drag?.dragging.value ?? null"
          :drop-target="drag?.target.value ?? null"
          :can-reorder="canReorder"
          @sort="onSort"
          @toggle-all="toggleAll"
          @drag-start="onHeaderPointerDown"
          @header-click="(event: MouseEvent) => drag?.consumeClick(event)"
        />
        <component
          :is="PinnedRows"
          v-if="PinnedRows && pinnedItems.top.length"
          position="top"
          :items="pinnedItems.top"
          :aria-start="virtualLayout ? headerRows + 1 : undefined"
        />
        <template v-if="windowRows.length">
          <VGridRows :rows="windowRows" presorted :layout="virtualLayout ?? undefined" />
        </template>
        <div
          v-else
          role="row"
          class="vg-empty-row"
          :aria-rowindex="virtualLayout ? headerRows + pinnedTopCount + 1 : undefined"
        >
          <div
            :role="context.cellRole"
            :tabindex="context.rovingTabindex"
            :class="['vg-empty', ui?.empty, { 'vg-sr-only': skeletonRows }]"
          >
            <slot v-if="isLoading" name="loading">{{ messages.loading ?? 'Loading…' }}</slot>
            <component
              :is="features.serverData.LoadError"
              v-else-if="loadError && features.serverData"
              :error="loadError"
              :retry="reload"
              :render="slots['load-error']"
            />
            <component
              :is="features.filtering.NoMatch"
              v-else-if="(serverMode || rows.length) && activeFilterCount && features.filtering"
              :clear-filters="clearFilters"
              :filter-count="activeFilterCount"
              :text="noMatchText"
              :render="slots['no-match']"
            />
            <slot v-else name="empty">{{ emptyText ?? messages.empty ?? 'No data to show.' }}</slot>
          </div>
        </div>
        <template v-if="skeletonRows && !windowRows.length">
          <div
            v-for="n in skeletonRows"
            :key="n"
            class="vg-row vg-skeleton-row"
            :class="{ 'vg-row-virtual': isVirtual }"
            aria-hidden="true"
          >
            <div
              v-for="col in context.shownColumns.value"
              :key="col.key"
              :class="['vg-cell', `vg-align-${col.align}`, col.pinned && `vg-pin-${col.pinned}`]"
              :style="context.pinStyle(col.key)"
            >
              <span v-if="col.kind === 'data'" class="vg-skeleton" />
            </div>
          </div>
        </template>
        <component
          :is="PinnedRows"
          v-if="PinnedRows && pinnedItems.bottom.length"
          position="bottom"
          :items="pinnedItems.bottom"
          :aria-start="
            virtualLayout ? headerRows + pinnedItems.top.length + virtualBodyCount + 1 : undefined
          "
        />
      </div>
    </div>
    <component
      :is="features.statusBar.StatusBar"
      v-if="statusBar?.enabled.value && features.statusBar"
      :bar="statusBar"
      :render="slots['status-bar']"
    />
    <component
      :is="features.pagination.Pagination"
      v-if="paginated && features.pagination"
      v-model:page="page"
      v-model:page-size="pageSize"
      class="vg-grid-pagination"
      :total="totalRows"
      v-bind="typeof pagination === 'object' ? pagination : {}"
    />
    <component
      :is="features.menus.Menu"
      v-if="features.menus && menus"
      ref="menuRef"
      :items="menus.items.value"
      :label="menus.label.value"
      placement="point"
      @select="menus.onSelect"
    />
    <div
      ref="tipEl"
      popover="hint"
      role="tooltip"
      class="vg-tooltip"
      :style="{ 'position-anchor': tooltip.anchor }"
    />
  </div>
</template>
