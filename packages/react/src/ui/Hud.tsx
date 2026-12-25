import { useRef, useState } from 'react'
import { groupsByDepth, leafGroups, worldToJsonLd } from '@cavin/core'
import { useCavin } from '../context'
import { DimensionSlider } from './DimensionSlider'

/**
 * Top-left HUD: heading, breadcrumb, live counts, add/reset actions and the
 * LOD/font sliders. Copy is adapter-driven (noun); the counts are generic
 * (nodes · deepest-level groups · top-level groups).
 */
export function Hud({ hideReset }: { hideReset?: boolean }) {
  const { adapter, title, view: useView, world: useWorld } = useCavin()
  const [tuning, setTuning] = useState(false)
  const zoom = useView((s) => s.cam.zoom)
  const zRooms = useView((s) => s.zRooms)
  const zCards = useView((s) => s.zCards)
  const setZRooms = useView((s) => s.setZRooms)
  const setZCards = useView((s) => s.setZCards)
  const labelFont = useView((s) => s.labelFont)
  const setLabelFont = useView((s) => s.setLabelFont)
  const breadcrumb = useView((s) => s.breadcrumb)
  const world = useWorld((s) => s.world)
  const addNode = useWorld((s) => s.addNode)
  const resetDemo = useWorld((s) => s.resetDemo)

  const exportOntology = () => {
    const blob = new Blob([JSON.stringify(worldToJsonLd(world, adapter), null, 2)], {
      type: 'application/ld+json',
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'cavin-ontology.jsonld'
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
    useWorld.getState().toast('JSON-LD exported')
  }

  // Two-step confirm for the destructive reset: first click arms, second fires.
  const [arming, setArming] = useState(false)
  const armTimer = useRef<number | undefined>(undefined)
  const onReset = () => {
    if (!arming) {
      setArming(true)
      armTimer.current = window.setTimeout(() => setArming(false), 3000)
      return
    }
    window.clearTimeout(armTimer.current)
    setArming(false)
    resetDemo()
  }

  const topCount = (groupsByDepth(world)[0] ?? []).length
  const leafCount = leafGroups(world).length
  const nounPlural = `${adapter.noun}${world.nodes.length === 1 ? '' : 's'}`

  return (
    <div className="hud">
      <div className="hud-top">
        <div className={'hud-panel' + (tuning ? ' show-tuning' : '')}>
          <div className="hud-title">CAVIN{title ? ` · ${title}` : ''}</div>
          <div className="hud-breadcrumb">{breadcrumb || '—'}</div>
          <div className="hud-counts">
            {world.nodes.length} {nounPlural} · {leafCount} groups · {topCount} top ·
            zoom {(zoom * 100).toFixed(0)}%
          </div>
          <div className="hud-actions">
            <button className="hud-button tuning-toggle" aria-expanded={tuning}
              onClick={() => setTuning(!tuning)}>Display</button>
            <button
              className="hud-button"
              title={`New ${adapter.noun} at the viewport center (N)`}
              onClick={() => {
                const { cam } = useView.getState()
                addNode([cam.x, cam.y])
              }}
            >
              ＋ new {adapter.noun}
            </button>
            {adapter.ontology && (
              <button
                className="hud-button"
                title="Download confirmed typed relations as a JSON-LD instance graph"
                onClick={exportOntology}
              >
                export JSON-LD
              </button>
            )}
            {!hideReset && <button
              className={`hud-button${arming ? ' danger' : ''}`}
              title="Clear saved edits and restore the seeded demo data"
              onClick={onReset}
            >
              {arming ? 'reset — sure?' : 'reset demo'}
            </button>}
          </div>
          <label className="hud-slider">
            <span>group labels @ zoom ≥ {zRooms.toFixed(2)}</span>
            <input
              type="range"
              min={0.05}
              max={0.8}
              step={0.01}
              value={zRooms}
              onChange={(e) => setZRooms(Number(e.target.value))}
            />
          </label>
          <label className="hud-slider">
            <span>child labels @ zoom ≥ {zCards.toFixed(2)}</span>
            <input
              type="range"
              min={0.1}
              max={1.5}
              step={0.01}
              value={zCards}
              onChange={(e) => setZCards(Number(e.target.value))}
            />
          </label>
          <label className="hud-slider">
            <span>label font · {labelFont}px</span>
            <input
              type="range"
              min={10}
              max={18}
              step={1}
              value={labelFont}
              onChange={(e) => setLabelFont(Number(e.target.value))}
            />
          </label>
        </div>
        <div className="hud-help">
          drag to pan · wheel to zoom
          <br />
          click node for details · drag label to move
          <br />
          double-click to edit · wheel zoom opens deeper levels
          <br />
          N new · C new child · L lock · Del delete
        </div>
      </div>
      <DimensionSlider />
    </div>
  )
}
