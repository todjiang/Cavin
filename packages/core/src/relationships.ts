import type { WorldEdge } from './edges'
import type { World } from './types'

export interface RelationshipQuery {
  /** Direction applies only to typed links. Untyped associations are two-way. */
  direction?: 'incoming' | 'outgoing' | 'both'
  /** When supplied, follow only these typed predicates. */
  predicates?: readonly string[]
  includeSuggestions?: boolean
}

export interface RelationshipView extends RelationshipQuery {
  label: string
  /** One heading per hop, starting with direct neighbors. */
  levels: readonly string[]
}

export interface RelationshipHit {
  id: string
  via: string
  edge: WorldEdge
}

/** Breadth-first search. Each reachable entity occurs once, at its minimum
    distance. The first equal-length path in adjacency order wins. */
export function relationshipLevels<T>(
  world: World<T>,
  start: string,
  maxDepth: number,
  query: RelationshipQuery = {},
): RelationshipHit[][] {
  const levels: RelationshipHit[][] = []
  if (!world.nodeById.has(start)) return levels
  const seen = new Set([start])
  let frontier = [start]
  while (levels.length < Math.floor(maxDepth)) {
    const next: RelationshipHit[] = []
    for (const via of frontier) {
      for (const edge of world.edgesByNode.get(via) ?? []) {
        if (edge.kind === 'suggested' && !query.includeSuggestions) continue
        if (query.predicates && (!edge.predicate || !query.predicates.includes(edge.predicate))) continue
        const outgoing = via === edge.from
        if (edge.predicate && query.direction === (outgoing ? 'incoming' : 'outgoing')) continue
        const id = outgoing ? edge.to : edge.from
        if (seen.has(id)) continue
        seen.add(id)
        next.push({ id, via, edge })
      }
    }
    if (!next.length) break
    levels.push(next)
    frontier = next.map((hit) => hit.id)
  }
  return levels
}
