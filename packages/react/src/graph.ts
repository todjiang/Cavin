import type { World } from '@cavin/core'

export interface Link {
  from: string
  to: string
  label: string
  directed: boolean
  suggested?: boolean
  strength?: number
}

export type Structure = 'network' | 'parents' | 'directed'

/** Build an independent traversal index. Parent links always point down.
 * Network links are traversable both ways but keep their original direction. */
export function graphOf<T>(world: World<T>, visible: Set<string>, structure: Structure, suggestions: boolean) {
  const adjacent = new Map<string, Set<string>>()
  const links: Link[] = []
  const incoming = new Set<string>()
  for (const id of visible) adjacent.set(id, new Set())
  const add = (link: Link) => {
    const { from, to } = link
    if (!visible.has(from) || !visible.has(to)) return
    links.push(link)
    adjacent.get(from)!.add(to)
    incoming.add(to)
    if (structure === 'network') adjacent.get(to)!.add(from)
  }
  if (structure !== 'directed') {
    for (const node of world.nodes) {
      if (node.parentId) add({ from: node.parentId, to: node.id, label: 'Child', directed: true })
    }
  }
  if (structure !== 'parents') {
    for (const edge of world.edges) {
      if (structure === 'directed' && !edge.predicate) continue
      const suggested = edge.kind === 'suggested'
      if (suggested && !suggestions) continue
      add({
        from: edge.from, to: edge.to, label: edge.label ?? edge.predicate ?? (suggested ? 'Suggested' : 'Related'),
        directed: !!edge.predicate, strength: edge.strength, suggested,
      })
    }
  }
  const roots = [...visible].filter((id) => !incoming.has(id))
  // A directed cycle may have no natural root. Expose each disconnected
  // component without repeating entities or promoting collapsed descendants.
  if (structure === 'directed') {
    const reached = new Set<string>()
    const mark = (start: string) => {
      const pending = [start]
      while (pending.length) {
        const id = pending.pop()!
        if (reached.has(id)) continue
        reached.add(id)
        for (const child of adjacent.get(id)!) pending.push(child)
      }
    }
    roots.forEach(mark)
    for (const id of visible) if (!reached.has(id)) {
      roots.push(id)
      mark(id)
    }
  }
  let hub: string | undefined
  for (const [id, neighbors] of adjacent) {
    if (!hub || neighbors.size > adjacent.get(hub)!.size) hub = id
  }
  return { adjacent, links, roots, hub }
}

export function branches(adjacency: Map<string, Set<string>>, roots: string[], expanded: Set<string>) {
  const parent = new Map<string, string>()
  const levels = new Map<string, number>()
  const queue = [...roots]
  for (const root of roots) levels.set(root, 0)
  for (const id of queue) {
    if (!expanded.has(id)) continue
    for (const next of adjacency.get(id) ?? []) {
      if (levels.has(next)) continue
      levels.set(next, levels.get(id)! + 1)
      parent.set(next, id)
      queue.push(next)
    }
  }
  return { levels, parent }
}
