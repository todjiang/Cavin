import { useState } from 'react'
import type { EdgeDetails, OntologyRelation, WorldEdge } from '@cavin/core'
import { useCavin } from '../context'

export function readDetails(form: HTMLFormElement, relation: OntologyRelation): EdgeDetails {
  const data = new FormData(form)
  const details: EdgeDetails = {}
  if (data.get('strength')) details.strength = Number(data.get('strength'))
  const entries = (relation.properties ?? []).flatMap(({ key, kind }) => {
    const raw = data.get('prop-' + key)
    if (!raw) return []
    return [[key, kind === 'boolean' ? raw === 'true' : kind === 'number' ? Number(raw) : raw]]
  })
  if (entries.length) details.properties = Object.fromEntries(entries)
  return details
}

export function EdgeFields({ relation, edge }: { relation: OntologyRelation; edge?: EdgeDetails }) {
  const scale = relation.strength
  return (
    <>
      {scale && (
        <label className="edge-field">{scale.label} ({scale.min}–{scale.max})
          <input className="detail-input" type="number" name="strength" step="any"
            min={scale.min} max={scale.max} defaultValue={edge?.strength} />
        </label>
      )}
      {relation.properties?.map(({ key, label, kind }) => {
        const value = String(edge?.properties?.[key] ?? '')
        return (
          <label key={key} className="edge-field">{label}
            {kind === 'boolean' ? (
              <select className="detail-input" name={'prop-' + key} defaultValue={value}>
                <option value="">Unset</option><option value="true">Yes</option><option value="false">No</option>
              </select>
            ) : (
              <input className="detail-input" type={kind} step={kind === 'number' ? 'any' : undefined}
                name={'prop-' + key} defaultValue={value} />
            )}
          </label>
        )
      })}
    </>
  )
}

export function EdgeAnnotations({ edge, relation, locked }: {
  edge: WorldEdge
  relation: OntologyRelation
  locked: boolean
}) {
  const { world } = useCavin()
  const [editing, setEditing] = useState(false)
  if (!relation.strength && !relation.properties?.length) return null
  if (editing && !locked) return (
    <form className="edge-details" onSubmit={(event) => {
      event.preventDefault()
      if (world.getState().updateEdge(edge.id, readDetails(event.currentTarget, relation)).ok) setEditing(false)
    }}>
      <EdgeFields relation={relation} edge={edge} />
      <div className="detail-actions">
        <button className="detail-btn primary">Save relation</button>
        <button type="button" className="detail-btn" onClick={() => setEditing(false)}>Cancel</button>
      </div>
    </form>
  )
  return (
    <div className="edge-details">
      {edge.strength !== undefined && <div>{relation.strength?.label} · {edge.strength}</div>}
      {relation.properties?.map(({ key, label }) => {
        const value = edge.properties?.[key]
        return value === undefined ? null : <div key={key}>{label} · {String(value)}</div>
      })}
      {!locked && <button className="detail-btn" onClick={() => setEditing(true)}>Edit relation</button>}
    </div>
  )
}
