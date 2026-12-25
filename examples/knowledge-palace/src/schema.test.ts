import { describe, expect, it } from 'vitest'
import { runAdapterConformance } from '@cavin/core/testing'
import type { CavinNode } from '@cavin/core'
import { modelAdapter, modelError, starter, type Attributes } from './schema'

const adapter = modelAdapter(starter.model)
const nodes: CavinNode<Attributes>[] = ['team', 'service'].map((type) => ({
  id: type, position: [0, 0], groupPath: [], state: {}, attributes: { name: type, type },
}))
const graph = { nodes, confirmedEdges: [{
  id: 'e', from: 'team', to: 'service', predicate: 'owns', createdAt: 0,
  strength: 80, properties: { primary: false, since: 2020 },
}] }

describe('designer workspace', () => {
  it('decodes multiple entity types and rejects unknown classes and malformed values', () => {
    expect(runAdapterConformance(adapter, { valid: nodes, malformed: [
      null, {}, { ...nodes[0], attributes: { name: 'bad', type: 'unknown' } },
      { ...nodes[1], attributes: { name: 'bad', type: 'service', replicas: 'three' } },
    ] }).failures).toEqual([])
  })
  it('allows renames but protects existing connections across schema edits', () => {
    const model = structuredClone(starter.model)
    model.types[0].label = 'Component'
    model.relations[0].label = 'Maintains'
    expect(modelError(model, graph)).toBeUndefined()
    model.relations[0].strength!.max = 50
    expect(modelError(model, graph)).toMatch(/connection/)
    model.relations = []
    expect(modelError(model, graph)).toMatch(/connection/)
  })
  it('prevents ambiguous labels and changes that invalidate saved entity fields', () => {
    const model = structuredClone(starter.model)
    model.types[0].fields[0].label = ' name '
    expect(modelError(model, graph)).toMatch(/unique/)
    model.types[0].fields = []
    expect(modelError(model, { ...graph, nodes: [
      nodes[0], { ...nodes[1], attributes: { ...nodes[1].attributes, replicas: 2 } },
    ] })).toMatch(/fields/)
  })
})
