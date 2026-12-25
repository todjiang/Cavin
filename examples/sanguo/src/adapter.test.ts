import { describe, expect, it } from 'vitest'
import { runAdapterConformance } from '@cavin/core'
import { sanguoAdapter } from './adapter'
import { generateSanguoNodes } from './generate'
import { buildSanguoWorld } from './app-data'

describe('sanguoAdapter conformance', () => {
  it('passes the @cavin/core/testing suite', () => {
    const nodes = generateSanguoNodes()
    const result = runAdapterConformance(sanguoAdapter, {
      valid: nodes.slice(0, 10),
      malformed: [null, undefined, 'x', {}, { id: 'x' }, { id: 'x', attributes: { name: '曹' } }],
    })
    expect(result.failures).toEqual([])
  })

  it('the built world derives with labels everywhere and confirmed relations', () => {
    const { nodes, confirmedEdges } = buildSanguoWorld()
    expect(nodes.length).toBeGreaterThan(0)
    expect(confirmedEdges.length).toBeGreaterThan(0)
    const untitled = nodes.filter((n) => sanguoAdapter.labelOf(n) === '')
    expect(untitled).toEqual([])
  })
})

describe('sanguo absolute timeline', () => {
  it('uses the fixed historical domain and inclusive lifespan factors', () => {
    const nodes = generateSanguoNodes()
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const axis = sanguoAdapter.timeAxis!
    expect(axis.domain).toEqual([184, 280])
    expect(axis.markers?.some((m) => m.value === 208 && m.label === '赤壁之战')).toBe(true)

    const chong = byId.get('cao-chong')!
    expect(axis.factorOf(chong, 195)).toBe(0)
    expect(axis.factorOf(chong, 196)).toBe(1)
    expect(axis.factorOf(chong, 208)).toBe(1)
    expect(axis.factorOf(chong, 209)).toBe(0)
    expect(axis.formatNode?.(chong)).toBe('生卒：196–208')

    const wenji = byId.get('cai-wenji')!
    expect(axis.factorOf(wenji, 176)).toBe(0)
    expect(axis.factorOf(wenji, 280)).toBe(1)
    expect(axis.formatNode?.(wenji)).toBe('生卒：177–?')
  })

  it('keeps wholly undated people visible instead of inventing dates', () => {
    const undated = generateSanguoNodes().find(
      (n) => n.attributes.timeSpan.start === undefined && n.attributes.timeSpan.end === undefined,
    )!
    expect(sanguoAdapter.timeAxis!.factorOf(undated, 208)).toBe(1)
    expect(sanguoAdapter.timeAxis!.formatNode?.(undated)).toContain('生卒：不详')
  })
})

describe('sanguo fresh-node suggestion contract', () => {
  it('a brand-new person attracts zero machine-suggested connections', async () => {
    const { applyCommand, deriveWorld } = await import('@cavin/core')
    const { nodes, confirmedEdges } = buildSanguoWorld()
    const world = deriveWorld(nodes, sanguoAdapter, undefined, confirmedEdges)
    const res = applyCommand(world, { type: 'add', at: [0, 0] }, sanguoAdapter)
    const id = res.createdId!
    // The panel lists connections from edgesByNode — it must be confirmed
    // edges only (none for a fresh node), never machine suggestions.
    const edges = res.world!.edgesByNode.get(id) ?? []
    expect(edges).toEqual([])
    // ...and no existing person gains a ghost row pointing at the new one.
    let ghosts = 0
    for (const [nid, list] of res.world!.edgesByNode) {
      if (nid === id) continue
      if (list.some((e) => e.kind === 'suggested' && (e.from === id || e.to === id))) ghosts++
    }
    expect(ghosts).toBe(0)
  })
})
