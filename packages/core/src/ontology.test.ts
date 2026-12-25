import type { EdgeDetails } from './edges'
import { applyCommand } from './commands'
import { relationshipLevels } from './relationships'
import { indexEdgesByNode, mergeEdges } from './edges'
import { describe, expect, it } from 'vitest'
import type { SchemaAdapter } from './adapter'
import { deriveWorld } from './layout'
import { validateRelation, worldToJsonLd } from './ontology'
import type { OntologySchema } from './ontology'
import type { CavinNode } from './types'

interface Attrs {
  name: string
  kind?: string
}

const ontology: OntologySchema = {
  context: { ex: 'https://example.test/ontology#' },
  nodeBaseIri: 'https://example.test/instances/',
  classes: [
    { id: 'Person', iri: 'ex:Person', label: 'Person' },
    { id: 'Ruler', iri: 'ex:Ruler', label: 'Ruler', parent: 'Person' },
    { id: 'Place', iri: 'ex:Place', label: 'Place' },
  ],
  relations: [
    { id: 'hasRetainer', iri: 'ex:hasRetainer', label: 'has retainer', domain: 'Ruler', range: 'Person' },
    { id: 'mentorOf', iri: 'ex:mentorOf', label: 'mentor of', domain: 'Person', range: 'Person' },
    { id: 'locatedIn', iri: 'ex:locatedIn', label: 'located in', domain: 'Person', range: 'Place' },
  ],
}

function node(id: string, kind?: string): CavinNode<Attrs> {
  return {
    id,
    position: [0, 0],
    groupPath: [],
    attributes: { name: id, kind },
    state: {},
  }
}

const adapter: SchemaAdapter<Attrs> = {
  noun: 'item',
  labelOf: (n) => n.attributes.name,
  fields: [{ key: 'name', label: 'Name', kind: 'text' }],
  validate: (raw) => raw as CavinNode<Attrs>,
  createDefault: () => ({ name: 'new' }),
  ontology,
  typeOf: (n) => n.attributes.kind,
}

const nodes = [node('ruler', 'Ruler'), node('person', 'Person'), node('place', 'Place')]
const byId = new Map(nodes.map((n) => [n.id, n]))

describe('validateRelation', () => {
  it('accepts directed relations and follows the class parent for is-a checks', () => {
    expect(validateRelation(byId, { from: 'ruler', to: 'person', predicate: 'hasRetainer' }, adapter)).toEqual({ ok: true })
    expect(validateRelation(byId, { from: 'ruler', to: 'person', predicate: 'mentorOf' }, adapter)).toEqual({ ok: true })
    expect(validateRelation(byId, { from: 'person', to: 'place', predicate: 'locatedIn' }, adapter)).toEqual({ ok: true })
  })

  it('checks domain and range in from → to order', () => {
    expect(validateRelation(byId, { from: 'person', to: 'ruler', predicate: 'hasRetainer' }, adapter)).toEqual({ ok: false, error: 'invalid-domain' })
    expect(validateRelation(byId, { from: 'person', to: 'ruler', predicate: 'locatedIn' }, adapter)).toEqual({ ok: false, error: 'invalid-range' })
  })

  it('rejects unknown predicates and missing or unknown node types', () => {
    expect(validateRelation(byId, { from: 'ruler', to: 'person', predicate: 'ghost' }, adapter)).toEqual({ ok: false, error: 'unknown-predicate' })
    expect(validateRelation(byId, { from: 'ruler', to: 'place' }, adapter)).toEqual({ ok: true })
    const untyped = new Map(byId).set('person', node('person'))
    expect(validateRelation(untyped, { from: 'ruler', to: 'person', predicate: 'hasRetainer' }, adapter)).toEqual({ ok: false, error: 'missing-node-type' })
    const unknown = new Map(byId).set('person', node('person', 'Ghost'))
    expect(validateRelation(unknown, { from: 'ruler', to: 'person', predicate: 'hasRetainer' }, adapter)).toEqual({ ok: false, error: 'unknown-node-type' })
  })

  it('rejects missing endpoints and self-links', () => {
    expect(validateRelation(byId, { from: 'ruler', to: 'ghost', predicate: 'hasRetainer' }, adapter)).toEqual({ ok: false, error: 'missing' })
    expect(validateRelation(byId, { from: 'ruler', to: 'ruler', predicate: 'hasRetainer' }, adapter)).toEqual({ ok: false, error: 'self' })
  })
})

describe('worldToJsonLd', () => {
  it('deriveWorld filters invalid semantic facts but keeps legacy associations', () => {
    const world = deriveWorld(
      nodes,
      adapter,
      undefined,
      [
        { id: 'invalid', from: 'person', to: 'ruler', createdAt: 1, predicate: 'hasRetainer' },
        { id: 'legacy', from: 'person', to: 'place', createdAt: 1 },
      ],
    )
    expect(world.edges.map((edge) => edge.id)).toEqual(['legacy'])
  })

  it('exports only valid confirmed semantic facts, with stable instance identities', () => {
    const world = deriveWorld(
      nodes,
      adapter,
      undefined,
      [
        { id: 'valid', from: 'ruler', to: 'person', createdAt: 1, predicate: 'hasRetainer' },
        { id: 'legacy', from: 'person', to: 'place', createdAt: 1, label: 'near' },
        { id: 'invalid', from: 'person', to: 'ruler', createdAt: 1, predicate: 'hasRetainer' },
      ],
      undefined,
      [{ id: 'suggested', from: 'person', to: 'place', createdAt: 0, predicate: 'locatedIn' }],
    )
    const before = JSON.stringify({ nodes: world.nodes, edges: world.edges })
    const first = worldToJsonLd(world, adapter)
    const second = worldToJsonLd(world, adapter)

    expect(first).toEqual(second)
    expect(JSON.stringify({ nodes: world.nodes, edges: world.edges })).toBe(before)
    const graph = first['@graph'] as Record<string, unknown>[]
    expect(graph).toHaveLength(3)
    expect(graph[0]).toMatchObject({
      '@id': 'https://example.test/instances/ruler',
      '@type': 'ex:Ruler',
      label: 'ruler',
      'ex:hasRetainer': [{ '@id': 'https://example.test/instances/person' }],
    })
    expect(graph[1]).not.toHaveProperty('ex:hasRetainer')
    expect(graph[1]).not.toHaveProperty('ex:locatedIn')
    expect(graph[2]).not.toHaveProperty('ex:locatedIn')
  })

  it('is empty for hosts without an ontology', () => {
    const plain: SchemaAdapter<Attrs> = { ...adapter, ontology: undefined, typeOf: undefined }
    const world = deriveWorld(nodes, plain)
    expect(worldToJsonLd(world, plain)).toEqual({ '@context': {}, '@graph': [] })
  })
})

describe('relationshipLevels', () => {
  const people = ['a', 'b', 'c', 'd'].map((id) => node(id, 'Person'))
  const edges = ['ab', 'bc', 'ca', 'ad', 'dc'].map((id) => ({
    id, from: id[0], to: id[1], predicate: 'mentorOf', createdAt: 0,
  }))
  const world = deriveWorld(people, adapter, undefined, edges)
  it('deduplicates converging paths, excludes cycles and honors depth', () => {
    const query = { direction: 'outgoing' } as const
    const levels = relationshipLevels(world, 'a', 5, query)
    expect(levels.map((level) => level.map((hit) => hit.id))).toEqual([['b', 'd'], ['c']])
    expect(levels[1][0].via).toBe('b')
    expect(relationshipLevels(world, 'a', 1, query)).toEqual(levels.slice(0, 1))
    expect(relationshipLevels(world, 'a', 3, { predicates: ['locatedIn'] })).toEqual([])
    expect(relationshipLevels(world, 'missing', 3)).toEqual([])
  })
  it('keeps associations two-way and suggestions opt-in', () => {
    const links = mergeEdges([{ ...edges[0], predicate: undefined }],
      [{ ...edges[1], predicate: undefined }], new Set(['a', 'b', 'c']))
    const graph = { ...world, edges: links, edgesByNode: indexEdgesByNode(links) }
    expect(relationshipLevels(graph, 'b', 1, { direction: 'outgoing' })[0].map((h) => h.id)).toEqual(['a'])
    expect(relationshipLevels(graph, 'b', 1, { includeSuggestions: true })[0]).toHaveLength(2)
  })
})

describe('relationship annotations', () => {
  const annotated: SchemaAdapter<Attrs> = {
    ...adapter,
    ontology: { ...ontology, relations: [{
      ...ontology.relations[0], strength: { label: 'Trust', min: -5, max: 5 },
      properties: [
        { key: 'active', label: 'Active', kind: 'boolean' },
        { key: 'year', label: 'Year', kind: 'number' },
        { key: 'source', label: 'Source', kind: 'text' },
      ],
    }] },
  }
  const initial = deriveWorld(nodes, annotated)
  const triple = { from: 'ruler', to: 'person', predicate: 'hasRetainer' }
  const details = { strength: 0, properties: { active: false, year: 0, source: 'archive' } }
  it('preserves identity through edits and supports clearing all optional values', () => {
    const connected = applyCommand(initial, { type: 'connect', ...triple, details }, annotated).world!
    const { id, createdAt } = connected.edges[0]
    expect(connected.edges[0]).toMatchObject(details)
    const changed = applyCommand(connected, { type: 'updateEdge', id, details: { strength: -5 } }, annotated).world!
    expect(changed.edges[0]).toMatchObject({ id, createdAt, ...triple, strength: -5 })
    expect(changed.edges[0].properties).toBeUndefined()
    expect(connected.edges[0]).toMatchObject(details)
    const cleared = applyCommand(changed, { type: 'updateEdge', id, details: {} }, annotated).world!
    expect(cleared.edges[0].strength).toBeUndefined()
  })
  it('validates confirmations, updates, locks and imported values', () => {
    const edge = { ...triple, ...details, id: 'fact', createdAt: 0 }
    const confirmed = applyCommand(initial, { type: 'confirmEdge', edge }, annotated).world!
    expect(confirmed.edges[0]).toMatchObject(details)
    const cases: EdgeDetails[] = [{ strength: 6 }, { strength: NaN }, { properties: { active: 'false' } },
      { properties: { year: Infinity } }, { properties: { unknown: 'x' } }]
    for (const invalid of cases) {
      expect(applyCommand(confirmed, { type: 'updateEdge', id: 'fact', details: invalid }, annotated).error)
        .toBe('invalid-details')
      expect(deriveWorld(nodes, annotated, undefined, [{ ...edge, ...invalid }]).edges).toHaveLength(0)
    }
    const locked = applyCommand(confirmed, { type: 'setLocked', id: 'person', locked: true }, annotated).world!
    expect(applyCommand(locked, { type: 'updateEdge', id: 'fact', details: {} }, annotated).error).toBe('locked-target')
  })
})
