import { useState } from 'react'
import { labelOf, relationshipLevels, type RelationshipView } from '@cavin/core'
import { useCavin } from '../context'

export function RelationshipExplorer({ nodeId, views }: {
  nodeId: string
  views: readonly RelationshipView[]
}) {
  const { adapter, world: useWorld, view: useView } = useCavin()
  const world = useWorld((s) => s.world)
  const select = useView((s) => s.select)
  const [index, setIndex] = useState(0)
  const [open, setOpen] = useState(false)
  const view = views[index] ?? views[0]
  const levels = open ? relationshipLevels(world, nodeId, view.levels.length, view) : []
  const name = (id: string) => labelOf(adapter, world.nodeById.get(id)!)

  return (
    <details className="detail-children" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="detail-children-title">Relationship levels</summary>
      <select className="detail-input" aria-label="Relationship view" value={index}
        onChange={(event) => setIndex(Number(event.target.value))}>
        {views.map((item, i) => <option key={i} value={i}>{item.label}</option>)}
      </select>
      {levels.length === 0 && <div className="detail-empty">No matching connections</div>}
      {levels.map((hits, depth) => (
        <div key={depth}>
          <div className="detail-children-title">{view.levels[depth]} · {hits.length}</div>
          {hits.map(({ id, via, edge }) => (
            <button key={id} className="detail-child-row" onClick={() => select(id)}>
              <span className="detail-child-name">{name(id)}</span>
              {via !== nodeId && <span className="parent-option-crumb">via {name(via)}</span>}
              {edge.kind === 'suggested' && <span className="parent-option-crumb">suggested</span>}
            </button>
          ))}
        </div>
      ))}
    </details>
  )
}
