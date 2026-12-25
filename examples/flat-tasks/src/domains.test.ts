import { describe, expect, it } from 'vitest'
import { deriveWorld, relationshipLevels, runAdapterConformance } from '@cavin/core'
import { createDomain, domains } from './domains'

describe.each(Object.values(domains))('$noun graph', (domain) => {
  const { adapter, nodes, edges } = createDomain(domain)
  it('accepts valid entities and rejects malformed input', () => {
    expect(runAdapterConformance(adapter, {
      valid: nodes, malformed: [null, {}, { ...nodes[0], attributes: { name: 'bad', value: '2' } }],
    }).failures).toEqual([])
  })
  it('traces the same chain in either direction', () => {
    const world = deriveWorld(nodes, adapter, undefined, edges)
    const [forward, reverse] = adapter.relationshipViews!
    const ids = (start: string, view: typeof forward) =>
      relationshipLevels(world, start, view.levels.length, view).flat().map((hit) => hit.id)
    expect(ids(nodes[0].id, forward)).toEqual(domain.names.slice(1))
    expect(ids(nodes[3].id, reverse)).toEqual(domain.names.slice(0, 3).reverse())
    expect(ids(nodes[0].id, reverse)).toEqual([])
  })
})
