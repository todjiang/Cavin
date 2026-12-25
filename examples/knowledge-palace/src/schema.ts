import { validateRelation } from '@cavin/core'
import type { CavinNode, OntologyRelation, SchemaAdapter, WorldSnapshot } from '@cavin/core'

export type Attributes = { name: string; type: string; [key: string]: string | number }
export type EntityField = { key: string; label: string; kind: 'text' | 'number'; time?: boolean }
export type EntityType = { id: string; label: string; fields: EntityField[] }
export type Model = { title: string; types: EntityType[]; relations: OntologyRelation[] }
export type Workspace = { model: Model; graph: WorldSnapshot<Attributes> }

export const starter: Workspace = {
  model: {
    title: 'Service map',
    types: [
      { id: 'service', label: 'Service', fields: [{ key: 'replicas', label: 'Replicas', kind: 'number' }] },
      { id: 'team', label: 'Team', fields: [{ key: 'channel', label: 'Channel', kind: 'text' }] },
    ],
    relations: [{
      id: 'owns', iri: 'ex:owns', label: 'Owns', domain: 'team', range: 'service',
      strength: { label: 'Ownership share', min: 0, max: 100 },
      properties: [
        { key: 'since', label: 'Since', kind: 'number' },
        { key: 'primary', label: 'Primary owner', kind: 'boolean' },
      ],
    }],
  },
  graph: { nodes: [], confirmedEdges: [] },
}

export function modelAdapter(model: Model, selectedType = () => model.types[0].id): SchemaAdapter<Attributes> {
  const type = (id: string) => model.types.find((item) => item.id === id)
  return {
    noun: 'item',
    fields: [{ key: 'name', label: 'Name', kind: 'text' }],
    extraFieldsOf: (node) => type(node.attributes.type)?.fields ?? [],
    labelOf: (node) => node.attributes.name,
    typeOf: (node) => node.attributes.type,
    searchTextOf: (node) => [node.attributes.name, type(node.attributes.type)?.label,
      ...Object.values(node.attributes)].join(' '),
    ontology: {
      context: { ex: 'https://cavin.example/schema#' },
      nodeBaseIri: 'https://cavin.example/items/',
      classes: model.types.map(({ id, label }) => ({ id, label, iri: 'ex:' + id })),
      relations: model.relations,
    },
    relationshipViews: [
      { label: 'All connections', levels: ['Direct', 'Two links away', 'Three links away'] },
      ...model.relations.map((r) => ({
        label: r.label, predicates: [r.id], direction: 'outgoing' as const,
        levels: ['Direct', 'Two links away', 'Three links away'],
      })),
    ],
    createDefault() {
      const item = type(selectedType()) ?? model.types[0]
      return { name: 'New ' + item.label, type: item.id }
    },
    validate(raw) {
      const n = raw as CavinNode<Attributes> | null
      if (!n || typeof n.id !== 'string' || typeof n.attributes?.name !== 'string' ||
          !n.attributes.name.trim() || !Array.isArray(n.position) || n.position.length !== 2 ||
          !n.position.every(Number.isFinite) || !Array.isArray(n.groupPath) ||
          !n.groupPath.every((s) => typeof s === 'string') || !n.state || typeof n.state !== 'object') return null
      const item = type(n.attributes.type)
      if (!item) return null
      for (const [key, value] of Object.entries(n.attributes)) {
        if (key === 'name' || key === 'type') continue
        const field = item.fields.find((f) => f.key === key)
        if (!field || (field.kind === 'text' ? typeof value !== 'string' : !Number.isFinite(value))) return null
      }
      return n
    },
  }
}

function validNames(items: { label: string }[]) {
  const names = items.map((item) => item.label.trim().toLowerCase())
  return !names.includes('') && new Set(names).size === names.length
}

export function modelError(model: Model, graph: Workspace['graph']): string | undefined {
  if (!model.title.trim() || !model.types.length) return 'Give this workspace a name and at least one type.'
  if (!validNames(model.types)) return 'Give each entity type a unique name.'
  if (!validNames(model.relations)) return 'Give each relation a unique name.'
  for (const type of model.types) {
    if (!validNames([{ label: 'Name' }, ...type.fields])) return 'Use unique field names in ' + type.label + '.'
  }
  for (const r of model.relations) {
    if (![r.domain, r.range].every((id) => model.types.some((type) => type.id === id))) {
      return 'Choose both endpoint types for ' + r.label + '.'
    }
    const scale = r.strength
    if (scale && (!Number.isFinite(scale.min) || !Number.isFinite(scale.max) || scale.min >= scale.max)) {
      return 'The maximum must exceed the minimum for ' + r.label + '.'
    }
    if (!validNames([...(r.properties ?? []), ...(scale ? [scale] : [])])) return 'Use unique property names in ' + r.label + '.'
  }
  const adapter = modelAdapter(model)
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  for (const node of graph.nodes) {
    if (!adapter.validate(node)) return 'This change conflicts with saved fields on ' + node.attributes.name + '.'
  }
  for (const edge of graph.confirmedEdges) {
    if (!validateRelation(byId, edge, adapter).ok) return 'This change conflicts with a saved connection from ' +
      byId.get(edge.from)?.attributes.name + '. Edit or unlink it first.'
  }
}
