import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { fieldValueOf, labelOf, timeFieldOf, type FieldDescriptor } from '@cavin/core'
import { useCavin } from '../context'
import { buildPalette } from '../presentation'
import { branches, graphOf, type Structure } from '../graph'
import { DimensionSlider } from './DimensionSlider'

export type Layout = 'Map' | 'Network' | 'Hierarchy' | 'Timeline'
const paths: Record<Layout, string> = {
  Map: 'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2z M9 3v16 M15 5v16',
  Network: 'M5 8a3 3 0 1 0 0-6 3 3 0 1 0 0 6 M19 12a3 3 0 1 0 0-6 3 3 0 1 0 0 6 M8 22a3 3 0 1 0 0-6 3 3 0 1 0 0 6 M8 6l8 2 M6 8l2 8 M10 17l7-6',
  Hierarchy: 'M9 3h6v5H9z M2 16h6v5H2z M16 16h6v5h-6z M12 8v4 M5 16v-4h14v4',
  Timeline: 'M3 12h18 M6 4v8 M12 12v8 M18 7v5',
}

export function LayoutBar({ mode, change }: { mode: Layout; change: (mode: Layout) => void }) {
  return <nav className="layout-bar" aria-label="Canvas layout">
    {(Object.keys(paths) as Layout[]).map((name) => (
      <button key={name} aria-pressed={mode === name} onClick={() => change(name)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
          <path d={paths[name]} />
        </svg>{name}
      </button>
    ))}
  </nav>
}

function useData() {
  const { adapter, view, world: store, config } = useCavin()
  const world = store((s) => s.world)
  const selected = view((s) => s.selectedId)
  const time = view((s) => s.timeT)
  const palette = useMemo(() => buildPalette(adapter, world, config), [adapter, world, config])
  const nodes = useMemo(() => world.nodes.filter((n) => palette.timeVisible(n, time)), [world, palette, time])
  const name = (id: string) => labelOf(adapter, world.nodeById.get(id)!)
  const color = (id: string) => palette.nodeColor(world.nodeById.get(id)!)
  return { adapter, world, selected, nodes, name, color, select: view.getState().select, cfg: config.explorer }
}

export function Explorer({ mode }: { mode: Exclude<Layout, 'Map'> }) {
  const { adapter, world, view } = useCavin()
  const selected = view((s) => s.selectedId)
  const [directed, setDirected] = useState(false)
  const structure = mode === 'Network' ? 'network' : directed ? 'directed' : 'parents'
  return <div className={'explorer' + (selected ? ' inspecting' : '')}>
    <div className="explore-tools">
      <strong>{mode}</strong>
      {mode === 'Hierarchy' && <select aria-label="Hierarchy source" value={structure}
        onChange={(e) => setDirected(e.target.value === 'directed')}>
        <option value="parents">Parents and children</option>
        <option value="directed">Directed relationships</option>
      </select>}
      <button onClick={() => {
        const cam = view.getState().cam
        world.getState().addNode([cam.x, cam.y])
      }}>New {adapter.noun}</button>
    </div>
    {mode === 'Timeline' ? <Timeline /> : <Graph key={structure} structure={structure} />}
    {adapter.timeAxis && <DimensionSlider />}
  </div>
}

function Reveal({ current }: { current: string | null }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (current) ref.current?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [current])
  return current ? <span ref={ref} /> : null
}

function Graph({ structure }: { structure: Structure }) {
  const { world, nodes, name, color, selected, select, cfg } = useData()
  const network = structure === 'network'
  const [suggestions, setSuggestions] = useState(true)
  const scroller = useRef<HTMLDivElement>(null)
  const graph = useMemo(() => graphOf(world, new Set(nodes.map((n) => n.id)), structure, suggestions),
    [world, nodes, structure, suggestions])
  const [limits, setLimits] = useState(new Map<string, number>())
  const adjacency = useMemo(() => {
    if (!network) return graph.adjacent
    const limited = new Map<string, Set<string>>()
    for (const [id, neighbors] of graph.adjacent) {
      const cap = limits.get(id) ?? cfg.branchSize
      limited.set(id, neighbors.size <= cap ? neighbors : new Set([...neighbors].slice(0, cap)))
    }
    return limited
  }, [graph, network, limits, cfg])
  const [origin, setOrigin] = useState(selected ?? graph.hub)
  const root = origin && graph.adjacent.has(origin) ? origin : graph.hub
  const roots = network ? (root ? [root] : []) : graph.roots
  const [expanded, setExpanded] = useState(() => new Set(roots))
  const [limit, setLimit] = useState(cfg.pageSize)
  const { levels, parent } = branches(adjacency, roots, expanded)
  const marker = useId()
  const focus = (id: string) => {
    scroller.current?.scrollTo(0, 0)
    setOrigin(id)
    setExpanded(new Set([id]))
  }
  // Search and detail-panel navigation can jump outside the open branches.
  useEffect(() => {
    if (!selected || !graph.adjacent.has(selected) || levels.has(selected)) return
    if (network) focus(selected)
    else {
      const path = branches(graph.adjacent, graph.roots, new Set(graph.adjacent.keys())).parent
      const next = new Set(expanded)
      let cur = path.get(selected)
      while (cur) {
        next.add(cur)
        cur = path.get(cur)
      }
      setExpanded(next)
    }
  }, [selected, graph])

  const toggle = (id: string) => {
    const next = new Set(expanded)
    if (next.has(id)) next.delete(id)
    else {
      next.add(id)
      if (network) {
        const child = [...graph.adjacent.get(id)!].find((target) => !levels.has(target))
        requestAnimationFrame(() => {
          const el = Array.from(scroller.current?.querySelectorAll<HTMLElement>('[data-node]') ?? [])
            .find((item) => item.dataset.node === child)
          el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        })
      }
    }
    if (selected && !branches(adjacency, roots, next).levels.has(selected)) select(null)
    setExpanded(next)
  }
  const more = (id: string) => {
    const size = adjacency.get(id)!.size
    const left = graph.adjacent.get(id)!.size - size
    if (!expanded.has(id) || !left) return null
    return <button className="more-links" aria-label={'Show more connections for ' + name(id)}
      onClick={() => {
        setLimits(new Map(limits).set(id, size + cfg.branchSize))
        requestAnimationFrame(() => {
          const target = [...graph.adjacent.get(id)!].slice(size).find((next) => !levels.has(next))
          Array.from(scroller.current?.querySelectorAll<HTMLElement>('[data-node]') ?? [])
            .find((item) => item.dataset.node === target)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        })
      }}>Show {Math.min(left, cfg.branchSize)} more · {left} left</button>
  }
  const control = (id: string) => {
    const neighbors = graph.adjacent.get(id)!
    const count = network ? [...neighbors].filter((other) => levels.get(other) === undefined || parent.get(other) === id).length : neighbors.size
    if (!count && !(expanded.has(id) && neighbors.size)) return null
    return <button className="branch-toggle" aria-expanded={expanded.has(id)}
      aria-label={(expanded.has(id) ? 'Collapse ' : 'Expand ') + name(id)}
      onClick={() => toggle(id)}>
      <svg width="14" height="14" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d={expanded.has(id) ? 'M2 8h12' : 'M2 8h12M8 2v12'} />
      </svg>{!expanded.has(id) && count}
    </button>
  }
  const item = (id: string, hint: string) => (
    <button className="entity-name" title={name(id)} onClick={() => select(id)}>
      <i style={{ background: color(id) }} />
      <span><b>{name(id)}</b><small>{hint}</small></span>
    </button>
  )
  const children = new Map<string, string[]>()
  for (const [child, owner] of parent) {
    if (!children.has(owner)) children.set(owner, [])
    children.get(owner)!.push(child)
  }
  const rows: string[] = []
  const stack = [...roots].reverse()
  while (stack.length) {
    const id = stack.pop()!
    rows.push(id)
    const kids = children.get(id) ?? []
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i])
  }
  const shown = Math.max(limit, selected ? rows.indexOf(selected) + 1 : 0)
  const { nodeWidth: w, nodeHeight: h, columnGap, rowGap, padding } = cfg
  const columns: string[][] = []
  for (const [id, depth] of levels) (columns[depth] ??= []).push(id)
  const space = (id: string) => h + rowGap + (expanded.has(id) && adjacency.get(id)!.size < graph.adjacent.get(id)!.size ? h : 0)
  const height = Math.max(0, ...columns.map((col) => col.reduce((sum, id) => sum + space(id), 0))) + padding * 2
  const width = columns.length * (w + columnGap) - columnGap + padding * 2
  const positions = new Map<string, { x: number; y: number }>()
  columns.forEach((col, depth) => {
    let y = col.length === 1 && height <= (h + rowGap) * cfg.centerRows ? (height - space(col[0])) / 2 : padding
    for (const id of col) {
      positions.set(id, { x: padding + depth * (w + columnGap), y })
      y += space(id)
    }
  })
  const hints = new Map<string, string>()
  const links = graph.links.filter((link) => {
    if (!levels.has(link.from) || !levels.has(link.to)) return false
    const text = link.label + (link.strength === undefined ? '' : ' · ' + link.strength)
    if (parent.get(link.to) === link.from) hints.set(link.to, text)
    if (parent.get(link.from) === link.to) hints.set(link.from, link.label === 'Child' ? 'Parent' : text)
    return true
  })
  return <>
    <div className="explore-options">
      {network ? <>
        {world.edges.some((e) => e.kind === 'suggested') && <label><input type="checkbox" checked={suggestions} onChange={() => setSuggestions(!suggestions)} /> Suggestions</label>}
        {selected && selected !== root && <button onClick={() => focus(selected)}>Focus selection</button>}
      </> : <button onClick={() => setExpanded(new Set(graph.adjacent.keys()))}>Expand all</button>}
      <button onClick={() => { setExpanded(new Set()); select(null) }}>Collapse all</button>
      <small aria-live="polite">{levels.size} of {nodes.length} visible</small>
    </div>
    <div className="explore-scroll" ref={scroller}>
      {!rows.length ? <p className="explore-empty">No visible items. Create an item or check the time filter.</p>
      : network ? (
        <div className="network-plane" style={{ width, height }}>
          <svg width={width} height={height} aria-hidden="true">
            <defs><marker id={marker} markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto">
              <path d="M0 0L6 3L0 6" fill="#89afcc" />
            </marker></defs>
            {links.map(({ from, to, directed, suggested, label }, i) => {
              const a = positions.get(from)!
              const b = positions.get(to)!
              const x = a.x + (a.x <= b.x ? w : 0)
              const end = b.x + (a.x >= b.x ? w : 0)
              const mid = a.x === b.x ? x + padding : (x + end) / 2
              return <path key={i} d={`M${x} ${a.y + h/2} C${mid} ${a.y + h/2} ${mid} ${b.y + h/2} ${end} ${b.y + h/2}`}
                stroke={selected === from || selected === to ? '#78e4c7' : '#6287a8'} fill="none"
                strokeWidth="1.6" strokeDasharray={suggested ? '5 5' : undefined}
                markerEnd={directed ? `url(#${marker})` : undefined}><title>{label}</title></path>
            })}
          </svg>
          {[...positions].map(([id, { x, y }]) => (
            <div className="graph-node" data-node={id} key={id} data-active={selected === id}
              style={{ left: x, top: y, width: w, height: h }}>
              {item(id, hints.get(id) ?? (graph.adjacent.get(id)?.size ? 'Starting point' : 'No connections'))}
              {control(id)}{more(id)}<Reveal current={selected === id ? id : null} />
            </div>
          ))}
        </div>
      ) : <>
        {rows.slice(0, shown).map((id) => (
          <div key={id} className="tree-row" data-active={selected === id} style={{ marginLeft: levels.get(id)! * cfg.indent }}>
            {control(id)}
            {item(id, hints.get(id) ?? (structure === 'parents' ? 'Root' : 'Starting point'))}
            <small>{graph.adjacent.get(id)!.size || ''}</small>
            <Reveal current={selected === id ? id : null} />
          </div>
        ))}
        {shown < rows.length && <button onClick={() => setLimit(shown + cfg.pageSize)}>Show more</button>}
      </>}
    </div>
  </>
}

function Timeline() {
  const { nodes, adapter, name, color, selected, select, cfg } = useData()
  const [reverse, setReverse] = useState(false)
  const [limit, setLimit] = useState(cfg.pageSize)
  const [key, setKey] = useState('')
  const time = timeFieldOf(adapter)
  const fields = new Map<string, FieldDescriptor>()
  if (time) fields.set(time.key, time)

  if (adapter.extraFieldsOf) for (const n of nodes) {
    for (const f of adapter.extraFieldsOf(n)) if (f.time) fields.set(f.key, f)
  }
  const field = fields.get(key) ?? fields.values().next().value
  if (!field) return <p className="explore-empty">No time field available. Add a Year field in the schema designer and create an item of that type.</p>
  const rows = nodes.map((n) => {
    const raw = fieldValueOf(n, field)
    return { id: n.id, value: typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined }
  }).sort((a, b) => a.value === undefined ? (b.value === undefined ? 0 : 1)
    : b.value === undefined ? -1 : (a.value - b.value) * (reverse ? -1 : 1))
  const shown = Math.max(limit, rows.findIndex((r) => r.id === selected) + 1)
  const format = (value?: number) => {
    if (value === undefined) return 'Undated'
    if (field.time && adapter.timeAxis?.formatValue) return adapter.timeAxis.formatValue(value)
    if (field.timeFormat === 'timestamp' && Number.isFinite(new Date(value).getTime())) return new Date(value).toISOString().slice(0, 10)
    return String(value)
  }
  return <>
    <div className="explore-options">
      <label>Order by <select aria-label="Timeline field" value={field.key} onChange={(e) => setKey(e.target.value)}>
        {[...fields].map(([id, f]) => <option key={id} value={id}>{f.label}</option>)}
      </select></label>
      <button onClick={() => setReverse(!reverse)}>{reverse ? 'Newest first' : 'Oldest first'}</button>
      <small>{rows.length} items</small>
    </div>
    <div className="explore-scroll">
      {rows.slice(0, shown).map(({ id, value }) => (
        <div key={id} className="time-entry" data-active={selected === id}>
          <button onClick={() => select(id)}>
            <time>{format(value)}</time><i style={{ background: color(id) }} />
            <b>{name(id)}</b>
          </button>
          <Reveal current={selected === id ? id : null} />
        </div>
      ))}
      {shown < rows.length && <button onClick={() => setLimit(shown + cfg.pageSize)}>Show more</button>}
    </div>
  </>
}
