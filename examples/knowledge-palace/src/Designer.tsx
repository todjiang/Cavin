import { useRef, useState } from 'react'
import { CavinCanvas } from '@cavin/react'
import type { RelationProperty } from '@cavin/core'
import { modelAdapter, modelError, starter, type Model, type Workspace } from './schema'
import './designer.css'

const key = 'cavin:designer:v1'
const uid = () => 'id' + crypto.randomUUID()

function load(): Workspace {
  try {
    const raw = localStorage.getItem(key)
    if (raw) {
      const data = JSON.parse(raw)
      if (!modelError(data.model, data.graph)) return data
    }
  } catch { /* unavailable or malformed storage */ }
  return starter
}

export function Designer() {
  const [workspace, setWorkspace] = useState(load)
  const [design, setDesign] = useState(true)
  const [failed, setFailed] = useState(false)
  const latest = useRef(workspace)
  const selected = useRef(workspace.model.types[0].id)
  const save = (next: Workspace) => {
    latest.current = next
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setFailed(false)
    } catch { setFailed(true) }
  }
  const { model, graph } = workspace
  const open = (next: Model) => {
    const updated = { model: next, graph: {
      nodes: graph.nodes,
      confirmedEdges: graph.confirmedEdges.map((edge) => ({
        ...edge, label: next.relations.find((r) => r.id === edge.predicate)?.label,
      })),
    } }
    if (!next.types.some((t) => t.id === selected.current)) selected.current = next.types[0].id
    save(updated)
    setWorkspace(updated)
    setDesign(false)
  }
  return (
    <main className="studio">
      {failed && <div role="alert">Browser storage unavailable. Changes are only in this tab.</div>}
      {design ? (
        <SchemaForm workspace={workspace} open={open} />
      ) : (
        <>
          <header>
            <button onClick={() => { setWorkspace(latest.current); setDesign(true) }}>← Edit schema</button>
            <strong>{model.title}</strong>
            <label>New item type
              <select defaultValue={selected.current} onChange={(e) => { selected.current = e.target.value }}>
                {model.types.map((type) => <option key={type.id} value={type.id}>{type.label}</option>)}
              </select>
            </label>
          </header>
          <CavinCanvas adapter={modelAdapter(model, () => selected.current)}
            title={model.title} initialNodes={graph.nodes} initialEdges={graph.confirmedEdges}
            hideReset
            onMutation={(_, result) => {
              if (result.world) save({ model, graph: {
                nodes: result.world.nodes,
                confirmedEdges: result.world.edges.filter((e) => e.kind === 'confirmed'),
              } })
            }} />
        </>
      )}
    </main>
  )
}

function SchemaForm({ workspace, open }: { workspace: Workspace; open: (model: Model) => void }) {
  const [draft, setDraft] = useState(workspace.model)
  const [active, setActive] = useState(draft.types[0].id)
  const type = draft.types.find((item) => item.id === active)
  const relation = draft.relations.find((item) => item.id === active)
  const error = modelError(draft, workspace.graph)
  const change = (fn: (next: Model) => void) => {
    const next = structuredClone(draft)
    fn(next)
    setDraft(next)
  }
  const update = (patch: Partial<NonNullable<typeof relation>>) =>
    change((m) => Object.assign(m.relations.find((r) => r.id === active)!, patch))
  const endpoint = (id: string) => draft.types.find((t) => t.id === id)?.label || 'Choose type'
  const fields = type?.fields ?? relation?.properties ?? []
  const used = draft.relations.some((r) => r.domain === active || r.range === active)
  const editFields = (fn: (items: RelationProperty[]) => void) => change((m) => {
    if (type) fn(m.types.find((t) => t.id === active)!.fields)
    else fn(m.relations.find((r) => r.id === active)!.properties ??= [])
  })
  return (
    <div className="schema">
      <header>
        <a href="./">CAVIN</a>
        <strong>Schema designer</strong>
        <button onClick={() => open(workspace.model)}>Discard changes</button>
        <button className="apply" disabled={!!error} onClick={() => open(draft)}>Apply &amp; open canvas →</button>
      </header>
      {error && <div role="alert">{error}</div>}
      <div className="columns">
        <section>
          <label>Workspace name<input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
          <h2>Entity types <button onClick={() => {
            const id = uid()
            change((m) => m.types.push({ id, label: 'New type', fields: [] }))
            setActive(id)
          }}>＋ Type</button></h2>
          {draft.types.map((t) => (
            <button className="tile" key={t.id} aria-pressed={active === t.id} onClick={() => setActive(t.id)}>
              <b>{t.label || 'Untitled'}</b>
              <small>{['Name', ...t.fields.map((f) => f.label)].join(' · ')}</small>
            </button>
          ))}
          <h2>Relationships <button onClick={() => {
            const id = uid()
            change((m) => m.relations.push({
              id, iri: 'ex:' + id, label: 'New relation', domain: type?.id ?? m.types[0].id,
              range: m.types[0].id, properties: [], strength: { label: 'Strength', min: 0, max: 100 },
            }))
            setActive(id)
          }}>＋ Relation</button></h2>
          {draft.relations.map((r) => (
            <button className="tile" key={r.id} aria-pressed={active === r.id} onClick={() => setActive(r.id)}>
              <b>{r.label || 'Untitled'}</b>
              <small>{endpoint(r.domain)} → {endpoint(r.range)}</small>
            </button>
          ))}
          {!workspace.graph.nodes.length && <button onClick={() => {
            const id = uid()
            setDraft({ title: 'My workspace', types: [{ id, label: 'Item', fields: [] }], relations: [] })
            setActive(id)
          }}>Start blank</button>}
          <p>{workspace.graph.nodes.length} items · {workspace.graph.confirmedEdges.length} connections · Saved in this browser on apply</p>
        </section>
        <section key={active}>
          <small>{type ? 'ENTITY TYPE' : 'RELATIONSHIP'}</small>
          <h1>{type?.label ?? relation?.label}</h1>
          {type && <label>Type name<input value={type.label} onChange={(e) =>
            change((m) => { m.types.find((t) => t.id === active)!.label = e.target.value })} /></label>}
          {relation && <>
            <label>Relation name<input value={relation.label} onChange={(e) => update({ label: e.target.value })} /></label>
            <div className="row">
              {(['domain', 'range'] as const).map((side) => (
                <label key={side}>{side === 'domain' ? 'From' : 'To'}
                  <select value={relation[side]} onChange={(e) => update({ [side]: e.target.value })}>
                    {draft.types.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <h2><label><input type="checkbox" checked={!!relation.strength} onChange={(e) =>
              update({ strength: e.target.checked ? { label: 'Strength', min: 0, max: 100 } : undefined })} /> Measure strength</label></h2>
            {relation.strength && <div className="row">
              {(['label', 'min', 'max'] as const).map((part) => {
                const scale = relation.strength!
                return <label key={part}>{part === 'label' ? 'Strength label' : part === 'min' ? 'Minimum' : 'Maximum'}
                  <input type={part === 'label' ? 'text' : 'number'} step="any"
                    value={Number.isNaN(scale[part]) ? '' : scale[part]}
                    onChange={(e) => update({ strength: { ...scale, [part]: part === 'label' ? e.target.value : e.target.valueAsNumber } })} />
                </label>
              })}
            </div>}
          </>}
          <h2>{type ? 'Fields' : 'Properties'}
            <button onClick={() => editFields((items) => items.push({
              key: uid(), label: type ? 'New field' : 'New property', kind: 'text',
            }))}>＋ {type ? 'Field' : 'Property'}</button>
          </h2>
          {type && <p>Name is required for every item.</p>}
          {fields.map((field, i) => (
            <div className="row" key={field.key}>
              <input aria-label="Field name" value={field.label}
                onChange={(e) => editFields((items) => { items[i].label = e.target.value })} />
              <select aria-label="Field format" value={'time' in field && field.time ? 'year' : field.kind}
                onChange={(e) => {
                  const value = e.target.value
                  if (type) change((m) => {
                    const field = m.types.find((t) => t.id === active)!.fields[i]
                    field.kind = value === 'text' ? 'text' : 'number'
                    field.time = value === 'year'
                  })
                  else editFields((items) => { items[i].kind = value as RelationProperty['kind'] })
                }}>
                <option value="text">Text</option><option value="number">Number</option>
                {type && <option value="year">Year</option>}
                {relation && <option value="boolean">Yes / No</option>}
              </select>
              <button aria-label={'Remove ' + field.label} onClick={() => editFields((items) => items.splice(i, 1))}>×</button>
            </div>
          ))}
          <footer>
            <button disabled={!!type && (used || draft.types.length === 1)} onClick={() => {
              const remaining = draft.types.filter((t) => t.id !== active)
              setDraft({ ...draft, types: remaining, relations: draft.relations.filter((r) => r.id !== active) })
              setActive(remaining[0].id)
            }}>Remove {type ? 'type' : 'relation'}</button>
            {type && used && <p>Change dependent relations before removing this type.</p>}
          </footer>
        </section>
      </div>
    </div>
  )
}
