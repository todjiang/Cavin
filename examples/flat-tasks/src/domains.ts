import { layoutNodes } from '@cavin/core'
import type { CavinEdge, CavinNode, SchemaAdapter } from '@cavin/core'

interface Entity {
  name: string
  value: number
  year: number
}

interface Domain {
  noun: string
  metric: string
  predicate: string
  verb: string
  forward: string[]
  reverse: string[]
  names: string[]
  groups: string[]
}

export const domains = {
  project: {
    noun: 'service', metric: 'Replicas', predicate: 'dependsOn', verb: 'depends on',
    forward: ['Direct dependencies', 'Indirect dependencies', 'Third-level dependencies'],
    reverse: ['Direct consumers', 'Indirect consumers', 'Third-level consumers'],
    groups: ['Storefront', 'Sales', 'Supply', 'Logistics'],
    names: ['Checkout', 'Orders', 'Inventory', 'Warehouse'],
  },
  game: {
    noun: 'character', metric: 'Level', predicate: 'trains', verb: 'trains',
    forward: ['Apprentices', 'Second generation', 'Third generation'],
    reverse: ['Mentors', 'Grandmasters', 'Founders'],
    groups: ['Forest', 'Coast', 'Mountains', 'Valley'],
    names: ['Rowan', 'Lyra', 'Ash', 'Vale'],
  },
}

export function createDomain(domain: Domain) {
  const { noun, metric, predicate, verb, forward, reverse, names } = domain
  const adapter: SchemaAdapter<Entity> = {
    noun,
    labelOf: (node) => node.attributes.name,
    fields: [
      { key: 'name', label: 'Name', kind: 'text' },
      { key: 'year', label: 'Year', kind: 'number', time: true },
      { key: 'value', label: metric, kind: 'number', placeholder: metric },
    ],
    createDefault: () => ({ name: 'New ' + noun, value: 1, year: new Date().getFullYear() }),
    validate(raw) {
      const n = raw as Partial<CavinNode<Entity>> | null
      if (!n || typeof n.id !== 'string' || typeof n.attributes?.name !== 'string' ||
          !n.attributes.name.trim() || !Number.isFinite(n.attributes.year) || !Number.isFinite(n.attributes.value) ||
          !Array.isArray(n.position) || n.position.length !== 2 || !n.position.every(Number.isFinite) ||
          !Array.isArray(n.groupPath) || !n.groupPath.every((part) => typeof part === 'string')) return null
      return {
        id: n.id, attributes: n.attributes, groupPath: n.groupPath, position: n.position,
        parentId: typeof n.parentId === 'string' ? n.parentId : undefined,
        state: { locked: n.state?.locked === true, confirmed: n.state?.confirmed === true, placed: n.state?.placed === true },
      }
    },
    typeOf: () => noun,
    ontology: {
      context: { ex: 'https://cavin.example/' + noun + '#' },
      nodeBaseIri: 'https://cavin.example/' + noun + '/',
      classes: [{ id: noun, label: noun, iri: 'ex:' + noun }],
      relations: [{ id: predicate, label: verb, iri: 'ex:' + predicate, domain: noun, range: noun,
        strength: { label: 'Strength', min: 0, max: 100 },
        properties: [{ key: 'notes', label: 'Notes', kind: 'text' }],
      }],
    },
    relationshipViews: [
      { label: verb, direction: 'outgoing', predicates: [predicate], levels: forward },
      { label: reverse[0], direction: 'incoming', predicates: [predicate], levels: reverse },
    ],
  }
  const nodes: CavinNode<Entity>[] = names.map((name, i) => ({
    id: name, attributes: { name, value: i + 1, year: 2020 + i }, groupPath: [domain.groups[i]], state: {}, position: [0, 0],
  }))
  const edges: CavinEdge[] = names.slice(1).map((to, i) => ({
    id: predicate + i, from: names[i], to, predicate, label: verb, createdAt: 0,
  }))
  return { adapter, nodes: layoutNodes(nodes, adapter), edges }
}
