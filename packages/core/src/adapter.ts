import type { RelationshipView } from './relationships'
import type { OntologySchema } from './ontology'
import type { CavinNode } from './types'

/**
 * The plug point. One object per host dataset — the only code an integrator
 * must write. The core and the React canvas never read schema fields by
 * name; every field access goes through this interface.
 */
/**
 * Declarative schema for one host attribute field. Beyond `key`, the kinds
 * carry positional semantics the accessors rely on:
 *
 * - EVERY `tags`-kind field contributes: `tagsOf` concatenates the values of
 *   all tags-kind fields, in declaration order.
 * - The FIRST `multiline`-kind field is the body: `bodyOf` reads only the
 *   first one and ignores further multiline fields.
 * - At most ONE field should carry `time: true`: the first one found drives
 *   the time axis (`timeOf` / `timeRangeOf` / the dimension slider).
 * - `number`-kind values must be stored as JS numbers (not strings) or the
 *   time axis and sliders will not see them.
 */
export interface FieldDescriptor<TAttr = unknown> {
  /** Key into TAttr. */
  key: keyof TAttr & string
  label: string
  kind: 'text' | 'multiline' | 'tags' | 'number' | 'readonly'
  /** Placeholder / empty-state copy for the editor. */
  placeholder?: string
  /** Flags the (numeric) field that drives the time-dimension slider.
      Exactly one field should carry it; the slider renders only when set. */
  time?: boolean
  /** Timeline rendering. Timestamps are Unix milliseconds. */
  timeFormat?: 'timestamp' | 'year'
}

export interface TimeAxisMarker {
  value: number
  label: string
}

/** Optional absolute point-in-time behavior layered over a flagged time field.
    Without it, the React slider keeps its original recency-dimming semantics. */
export interface TimeAxis<TAttr = unknown> {
  /** Fixed absolute domain, e.g. [184, 280] for a historical dataset. */
  domain: [number, number]
  /** Absolute input/snapping step; defaults to 1. */
  step?: number
  label?: string
  /** Copy for the unfiltered `TIME_ALL` mode; defaults to "all". */
  allLabel?: string
  markers?: TimeAxisMarker[]
  /** Presentation factor at the selected absolute value; 0 hides the node. */
  factorOf(node: CavinNode<TAttr>, value: number): number
  formatValue?(value: number): string
  /** Extra temporal readout for the detail panel, e.g. a lifespan. */
  formatNode?(node: CavinNode<TAttr>): string | undefined
  /** Status copy for the slider's visible/total counts. */
  formatStatus?(value: number, visible: number, total: number): string
}

export interface SchemaAdapter<TAttr = unknown> {
  /** Human name for an item ("note", "task", "organism") — drives all copy. */
  noun: string

  /** One-line label for chips, minimap, breadcrumb, toasts, search hits. */
  labelOf(node: CavinNode<TAttr>): string

  /** Optional longer text for search indexing; default searches labelOf. */
  searchTextOf?(node: CavinNode<TAttr>): string

  /** Optional color for a group path; default = deterministic hue rotation
      over the top-level group (first-encounter order). Any CSS color works;
      an `hsl(H, S%, L%)` form also feeds the alpha-channel (hue) variants. */
  colorOf?(groupPath: string[]): string

  /** Field descriptors driving the detail panel, search, and validation. */
  fields: FieldDescriptor<TAttr>[]
  /** Optional per-class fields in addition to the shared fields. */
  extraFieldsOf?(node: CavinNode<TAttr>): FieldDescriptor<TAttr>[]

  /** Optional absolute point-in-time axis. Requires one `time: true` field;
      omit to retain the default normalized recency-dimming slider. */
  timeAxis?: TimeAxis<TAttr>

  /** Decode/validate a persisted record. Returns null to drop malformed
      data — never throws. Also the migration seam: hosts accepting a legacy
      persisted shape decode it here into a CavinNode. */
  validate(raw: unknown): CavinNode<TAttr> | null

  /** Attributes for a newly created node in the given group context. */
  createDefault(ctx: { groupPath: string[]; parentId?: string }): TAttr

  /** Optional initial-layout hint, e.g. an embedding vector. When present,
      the scatter layout uses it for similarity-scaled spread; when absent,
      layout is pure deterministic jitter. */
  layoutVectorOf?(node: CavinNode<TAttr>): number[] | undefined

  /** Optional semantic schema. Spatial groupPath remains independent. */
  ontology?: OntologySchema
  /** Optional named traversals in the selected entity panel. */
  relationshipViews?: readonly RelationshipView[]
  /** Host-local ontology class id for this instance. */
  typeOf?(node: CavinNode<TAttr>): string | undefined
}
