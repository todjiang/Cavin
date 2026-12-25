import { layoutConfig } from './config'
import type { LayoutConfig } from './config'
import type { SchemaAdapter } from './adapter'
import type { CavinNode, TreeMutationError, World } from './types'
import type { CavinEdge, EdgeDetails } from './edges'
import type { RelationValidationError } from './ontology'
import { ontologyRelation, validateRelation } from './ontology'
import { deriveWorld, promoteToRootNodes, reparentNodes } from './layout'
import { nearestGroup, subtree } from './tree'

/**
 * The command layer: every structural edit is one serializable command
 * dispatched through `applyCommand` — the single funnel where the mutation
 * semantics (lock shielding, cycle guards, orbit re-join) live. This is the
 * seam for undo/redo, edit history, and (later) CRDT sync: the UI issues
 * exactly the commands a headless script would.
 *
 * The core never prints strings: refusals come back as `error`, successes
 * as presentation-neutral `notice` kinds that the UI maps to toasts.
 */

export type Command<TAttr = unknown> =
  /** Create a root at a world position, in the nearest deepest group. */
  | { type: 'add'; at: [number, number] }
  /** Create an unplaced child of the given node. */
  | { type: 'addChild'; parentId: string }
  /** Merge a patch into the node's attributes (adapter field keys). */
  | { type: 'update'; id: string; patch: Partial<TAttr> }
  /** Move + free-place a node; the movable subtree follows. */
  | { type: 'move'; id: string; to: [number, number] }
  | { type: 'reparent'; id: string; newParentId: string }
  | { type: 'promote'; id: string }
  /** Return a free-placed root to its cluster grid / a dragged child to orbit. */
  | { type: 'resetPlacement'; id: string }
  /** Locking IS confirming: sets `locked` and `confirmed` together. */
  | { type: 'setLocked'; id: string; locked: boolean }
  /** Cascade delete: node + descendants, minus locked branches. */
  | { type: 'remove'; id: string }
  /** Create a directed ontology fact. */
  | { type: 'connect'; from: string; to: string; predicate: string; details?: EdgeDetails }
  /** Replace just the annotations on a confirmed relation. */
  | { type: 'updateEdge'; id: string; details: EdgeDetails }
  | { type: 'confirmEdge'; edge: CavinEdge }
  | { type: 'removeEdge'; id: string }

export interface MutationNotice {
  kind:
    | 'created'
    | 'child-created'
    | 'saved'
    | 'rejoined'
    | 'reparented'
    | 'promoted'
    | 'reset-orbit'
    | 'reset-root'
    | 'locked'
    | 'unlocked'
    | 'deleted'
    | 'edge-confirmed'
    | 'edge-removed'
  count?: number
  /** For reparented: the new parent. */
  targetId?: string
}

export type MutationError = TreeMutationError | RelationValidationError

export interface MutationResult<TAttr = unknown> {
  ok: boolean
  error?: MutationError
  /** The derived world after the command. Absent only for silent no-ops. */
  world?: World<TAttr>
  notice?: MutationNotice
  /** For add / addChild: the id of the created node (selection + editor). */
  createdId?: string
}

/** Framework-generated node ids. Hosts may bring their own on import.
    `rand` is injectable so a full command replay (the same rand the caller
    hands applyCommand) can make id generation deterministic — no
    module-global counter, the last singleton. */
export function newId(rand: () => number = Math.random): string {
  const a = Math.floor(rand() * 1e9).toString(36)
  const b = Math.floor(rand() * 1e9).toString(36)
  return `n-${Date.now().toString(36)}-${a}-${b}`
}

function node<TAttr>(world: World<TAttr>, id: string): CavinNode<TAttr> | undefined {
  return world.nodeById.get(id)
}

function hasSemanticTriple(
  confirmed: CavinEdge[],
  edge: { from: string; to: string; predicate?: string },
): boolean {
  return !!edge.predicate && confirmed.some(
    (item) =>
      item.predicate === edge.predicate && item.from === edge.from && item.to === edge.to,
  )
}

/**
 * Frame-coalesced drag: pointermove can exceed 60Hz, but a drag's position
 * update only needs to land once per frame. The store buffers the latest
 * target and dispatches one `move` command per frame.
 *
 * The move command always re-derives. That is affordable because the O(n²)
 * suggestion sweep no longer lives in deriveWorld — every index
 * (childrenByParent, groups, edges) rebuilds from the same node array, so
 * no World value can carry a stale view of a dragged node.
 */
export function applyCommand<TAttr>(
  world: World<TAttr>,
  cmd: Command<TAttr>,
  adapter: SchemaAdapter<TAttr>,
  config: LayoutConfig = layoutConfig,
  rand: () => number = Math.random,
  /** Caller-owned machine suggestions for the next world. Pass the current
      world's list (the default) when the command cannot change what
      suggestEdges reads (top-level group, layout vectors); pass a provider
      `(nodes) => CavinEdge[]` to recompute against the MUTATED nodes — the
      provider is evaluated per-derive with each case's final node array and
      never called when a command is rejected. */
  suggested?: CavinEdge[] | ((nodes: CavinNode<TAttr>[]) => CavinEdge[]),
): MutationResult<TAttr> {
  // Re-derive with the world's own edge lists (world.edges also carries the
  // merged renderable view; the two sources split back out here).
  const confirmed = world.edges.filter((e) => e.kind === 'confirmed')
  const resolveSuggested =
    typeof suggested === 'function' ? suggested : () => suggested ??
      world.edges.filter((e) => e.kind === 'suggested')
  const derive = (nodes: CavinNode<TAttr>[]): World<TAttr> =>
    deriveWorld(nodes, adapter, world, confirmed, config, resolveSuggested(nodes))

  switch (cmd.type) {
    case 'add': {
      const group = nearestGroup(world, cmd.at)
      const groupPath = group ? [...group.path] : []
      const id = newId(rand)
      const created: CavinNode<TAttr> = {
        id,
        position: [...cmd.at] as [number, number],
        groupPath,
        attributes: adapter.createDefault({ groupPath }),
        state: { placed: true },
      }
      return {
        ok: true,
        world: derive([...world.nodes, created]),
        createdId: id,
        notice: { kind: 'created' },
      }
    }

    case 'addChild': {
      const parent = node(world, cmd.parentId)
      if (!parent) return { ok: false, error: 'missing' }
      if (parent.state.locked) return { ok: false, error: 'locked-node' }
      const angle = rand() * Math.PI * 2
      const radius =
        config.layout.childSpawnRadiusMin + rand() * config.layout.childSpawnRadiusSpread
      const relOffset: [number, number] = [Math.cos(angle) * radius, Math.sin(angle) * radius]
      const id = newId(rand)
      const created: CavinNode<TAttr> = {
        id,
        parentId: parent.id,
        position: [parent.position[0] + relOffset[0], parent.position[1] + relOffset[1]],
        groupPath: [...parent.groupPath],
        attributes: adapter.createDefault({ groupPath: parent.groupPath, parentId: parent.id }),
        state: { relOffset },
      }
      return {
        ok: true,
        world: derive([...world.nodes, created]),
        createdId: id,
        notice: { kind: 'child-created' },
      }
    }

    case 'update': {
      const n = node(world, cmd.id)
      if (!n) return { ok: false, error: 'missing' }
      if (n.state.locked) return { ok: false, error: 'locked-node' }
      return {
        ok: true,
        world: derive(
          world.nodes.map((m) =>
            m.id === cmd.id ? { ...m, attributes: { ...m.attributes, ...cmd.patch } } : m,
          ),
        ),
        notice: { kind: 'saved' },
      }
    }

    case 'move': {
      const n = node(world, cmd.id)
      if (!n) return { ok: false, error: 'missing' }
      if (n.state.locked) return { ok: false, error: 'locked-node' }
      // First move detaches the node from its orbit/cluster (`placed: true`);
      // later moves (the drag fast path) are pure position updates. Both
      // re-derive — derive is cheap now that suggestions live outside it, and
      // a full derive keeps every index consistent with nodeById.
      const delta: [number, number] = [cmd.to[0] - n.position[0], cmd.to[1] - n.position[1]]
      if (delta[0] === 0 && delta[1] === 0) return { ok: true }
      const firstDetach = !n.state.placed
      const movable = subtree(world, cmd.id)
      return {
        ok: true,
        world: derive(
          world.nodes.map((m) => {
            if (m.id === cmd.id) {
              return {
                ...m,
                position: cmd.to,
                state: firstDetach ? { ...m.state, placed: true } : m.state,
              }
            }
            if (movable.has(m.id)) {
              return {
                ...m,
                position: [m.position[0] + delta[0], m.position[1] + delta[1]] as [number, number],
              }
            }
            return m
          }),
        ),
      }
    }

    case 'reparent': {
      const res = reparentNodes(world.nodes, cmd.id, cmd.newParentId, rand, config)
      if (!res.ok || !res.nodes) return { ok: false, error: res.error }
      return {
        ok: true,
        world: derive(res.nodes),
        notice:
          res.kind === 'rejoined'
            ? { kind: 'rejoined' }
            : { kind: 'reparented', targetId: cmd.newParentId },
      }
    }

    case 'promote': {
      const res = promoteToRootNodes(world.nodes, cmd.id)
      if (!res.ok || !res.nodes) return { ok: false, error: res.error }
      return { ok: true, world: derive(res.nodes), notice: { kind: 'promoted' } }
    }

    case 'resetPlacement': {
      const n = node(world, cmd.id)
      if (!n) return { ok: false, error: 'missing' }
      if (n.state.locked) return { ok: false, error: 'locked-node' }
      if (!n.state.placed) return { ok: false, error: 'noop' }
      return {
        ok: true,
        world: derive(
          world.nodes.map((m) =>
            m.id === cmd.id ? { ...m, state: { ...m.state, placed: false } } : m,
          ),
        ),
        notice: { kind: n.parentId ? 'reset-orbit' : 'reset-root' },
      }
    }

    case 'setLocked': {
      const n = node(world, cmd.id)
      if (!n) return { ok: false, error: 'missing' }
      return {
        ok: true,
        world: derive(
          world.nodes.map((m) =>
            m.id === cmd.id
              ? { ...m, state: { ...m.state, locked: cmd.locked, confirmed: cmd.locked } }
              : m,
          ),
        ),
        notice: { kind: cmd.locked ? 'locked' : 'unlocked' },
      }
    }

    case 'remove': {
      const n = node(world, cmd.id)
      if (!n) return { ok: false, error: 'missing' }
      if (n.state.locked) return { ok: false, error: 'locked-node' }
      const doomed = subtree(world, cmd.id)
      // Connections are weak references: prune confirmed edges touching the
      // deleted subtree (suggested ones belong to the caller's list).
      const edges = confirmed.filter((e) => !doomed.has(e.from) && !doomed.has(e.to))
      return {
        ok: true,
        world: deriveWorld(
          world.nodes.filter((m) => !doomed.has(m.id)),
          adapter,
          world,
          edges,
          config,
          resolveSuggested(world.nodes.filter((m) => !doomed.has(m.id))),
        ),
        notice: { kind: 'deleted', count: doomed.size },
      }
    }

    case 'updateEdge': {
      const old = confirmed.find((e) => e.id === cmd.id)
      if (!old) return { ok: false, error: 'missing' }
      if (node(world, old.from)?.state.locked) return { ok: false, error: 'locked-node' }
      if (node(world, old.to)?.state.locked) return { ok: false, error: 'locked-target' }
      const edge = { ...old, strength: cmd.details.strength, properties: cmd.details.properties }
      const validation = validateRelation(world.nodeById, edge, adapter)
      if (!validation.ok) return validation
      const edges = confirmed.map((item) => item === old ? edge : item)
      return {
        ok: true,
        world: deriveWorld(world.nodes, adapter, world, edges, config, resolveSuggested(world.nodes)),
        notice: { kind: 'saved' },
      }
    }

    case 'connect': {
      const { from, to, predicate } = cmd
      const relation = adapter.ontology
        ? ontologyRelation(adapter.ontology, predicate)
        : undefined
      const edge: CavinEdge = {
        id: `rel:${newId(rand)}`,
        from,
        to,
        createdAt: Date.now(),
        label: relation?.label,
        strength: cmd.details?.strength,
        properties: cmd.details?.properties,
        predicate,
      }
      const validation = validateRelation(world.nodeById, edge, adapter)
      if (!validation.ok) return validation
      if (hasSemanticTriple(confirmed, edge)) return { ok: true }
      const edges = [...confirmed, edge]
      return {
        ok: true,
        world: deriveWorld(world.nodes, adapter, world, edges, config, resolveSuggested(world.nodes)),
        notice: { kind: 'edge-confirmed' },
      }
    }

    case 'confirmEdge': {
      const { from, to } = cmd.edge
      const validation = validateRelation(world.nodeById, cmd.edge, adapter)
      if (!validation.ok) return validation
      // Confirming preserves the suggested edge's pair identity, so the
      // confirmed edge shadows the suggestion in world.edges.
      if (confirmed.some((e) => e.id === cmd.edge.id) || hasSemanticTriple(confirmed, cmd.edge)) {
        return { ok: true }
      }
      const edges: CavinEdge[] = [
        ...confirmed,
        {
          id: cmd.edge.id,
          from,
          to,
          createdAt: cmd.edge.createdAt,
          label: cmd.edge.label,
          strength: cmd.edge.strength,
          properties: cmd.edge.properties,
          ...(cmd.edge.predicate ? { predicate: cmd.edge.predicate } : {}),
        },
      ]
      return {
        ok: true,
        world: deriveWorld(world.nodes, adapter, world, edges, config, resolveSuggested(world.nodes)),
        notice: { kind: 'edge-confirmed' },
      }
    }

    case 'removeEdge': {
      const edges = confirmed.filter((e) => e.id !== cmd.id)
      if (edges.length === confirmed.length) return { ok: true }
      return {
        ok: true,
        world: deriveWorld(world.nodes, adapter, world, edges, config, resolveSuggested(world.nodes)),
        notice: { kind: 'edge-removed' },
      }
    }
  }
}
