import { describe, expect, it } from 'vitest'
import { deriveWorld, type SchemaAdapter } from '@cavin/core'
import { branches, graphOf } from './graph'

const adapter: SchemaAdapter<string> = {
  noun: 'item', fields: [], labelOf: (node) => node.id, createDefault: () => '', validate: () => null,
}
const ids = new Set(['a', 'b', 'c', 'd', 'e'])
const world = deriveWorld([...ids].map((id) => ({
  id, attributes: id, groupPath: [], state: {}, position: [0, 0] as [number, number],
  parentId: id === 'b' ? 'a' : undefined,
})), adapter, undefined, ['ac', 'cd', 'dc', 'eb', 'be'].map((id) => ({
  id, from: id[0], to: id[1], predicate: 'uses', createdAt: 0,
})), undefined, [{ id: 'hint', from: 'a', to: 'e', createdAt: 0 }])

describe('canvas projections', () => {
  it('distinguishes tree ancestry from directed paths and includes isolated cycles', () => {
    const tree = graphOf(world, ids, 'parents', false)
    expect([...tree.adjacent.get('a')!]).toEqual(['b'])
    const directed = graphOf(world, ids, 'directed', false)
    expect(directed.roots).toEqual(['a', 'b'])
    const { levels } = branches(directed.adjacent, directed.roots, ids)
    expect(levels.size).toBe(ids.size)
    expect(levels.get('d')).toBe(2)
  })
  it('traverses either direction and prunes a collapsed branch without changing saved edges', () => {
    const net = graphOf(world, ids, 'network', false)
    const open = branches(net.adjacent, ['d'], ids)
    expect(open.levels.get('a')).toBe(2)
    expect([...branches(net.adjacent, ['d'], new Set(['d'])).levels.keys()]).toEqual(['d', 'c'])
    expect(net.adjacent.get('a')!.has('e')).toBe(false)
    expect(graphOf(world, ids, 'network', true).adjacent.get('a')!.has('e')).toBe(true)
  })
  it('removes filtered endpoints from every branch', () => {
    const tree = graphOf(world, new Set(['b', 'c']), 'parents', false)
    expect(tree.roots).toEqual(['b', 'c'])
    expect(tree.links).toEqual([])
  })
})
