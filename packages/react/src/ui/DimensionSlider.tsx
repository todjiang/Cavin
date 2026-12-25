import { TIME_ALL, timeFieldOf, timePointAt, timeRangeOf } from '@cavin/core'
import { useCavin } from '../context'

/**
 * The 4th dimension: the default slider fades/shrinks older items. An adapter
 * with `timeAxis` instead selects an absolute value and hides factor-0 nodes.
 * Rendered only when the adapter flags a numeric field as the time axis.
 */
export function DimensionSlider() {
  const { adapter, view: useView, world: useWorld } = useCavin()
  const timeT = useView((s) => s.timeT)
  const setTimeT = useView((s) => s.setTimeT)
  const world = useWorld((s) => s.world)
  if (!timeFieldOf(adapter)) return null

  const axis = adapter.timeAxis
  if (!axis) {
    return (
      <div className="time-slider hud-panel">
        <span className="time-label">time depth</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={timeT}
          onChange={(e) => setTimeT(Number(e.target.value))}
        />
        <span className="time-hint">{timeT === 0 ? 'all eras' : `newest ${(100 - timeT * 100).toFixed(0)}%`}</span>
      </div>
    )
  }

  const range = timeRangeOf(world.nodes, adapter) ?? axis.domain
  const [min, max] = range
  const showAll = timeT === TIME_ALL
  const allLabel = axis.allLabel ?? 'all'
  const value = timePointAt(range, showAll ? 0 : timeT, axis.step)
  const visible = showAll
    ? world.nodes.length
    : world.nodes.reduce(
        (count, node) => count + (axis.factorOf(node, value) > 0 ? 1 : 0),
        0,
      )
  const markers = axis.markers ?? []
  const activeMarker = showAll ? undefined : markers.find((marker) => marker.value === value)
  const selectValue = (next: number) => {
    const clamped = Math.min(max, Math.max(min, next))
    setTimeT(max === min ? 0 : (clamped - min) / (max - min))
  }

  return (
    <div className={`time-slider time-point hud-panel${showAll ? ' is-all' : ''}`}>
      <div className="time-point-head">
        <span className="time-label">{axis.label ?? 'time point'}</span>
        <button
          type="button"
          className={`time-all${showAll ? ' active' : ''}`}
          onClick={() => setTimeT(TIME_ALL)}
        >
          {allLabel}
        </button>
        <output className="time-point-value">
          {showAll ? allLabel : (axis.formatValue?.(value) ?? value)}
        </output>
      </div>
      <div className="time-point-track">
        <input
          aria-label={axis.label ?? 'time point'}
          aria-valuetext={showAll ? allLabel : (axis.formatValue?.(value) ?? String(value))}
          type="range"
          min={min}
          max={max}
          step={axis.step ?? 1}
          value={showAll ? min : value}
          onChange={(e) => selectValue(Number(e.target.value))}
        />
        {markers.length > 0 && max > min && (
          <div className="time-events" aria-label="timeline events">
            {markers.map((marker) => (
              <button
                key={`${marker.value}:${marker.label}`}
                type="button"
                className={`time-event${!showAll && marker.value === value ? ' active' : ''}`}
                style={{ left: `${((marker.value - min) / (max - min)) * 100}%` }}
                title={`${marker.value} · ${marker.label}`}
                aria-label={`${marker.value} · ${marker.label}`}
                onClick={() => selectValue(marker.value)}
              />
            ))}
          </div>
        )}
      </div>
      <div className="time-point-foot">
        <span className="time-hint">
          {showAll
            ? `${allLabel} ${visible} / ${world.nodes.length}`
            : (axis.formatStatus?.(value, visible, world.nodes.length) ?? `${visible} / ${world.nodes.length} visible`)}
        </span>
        <span className="time-event-current">{activeMarker?.label ?? ''}</span>
      </div>
    </div>
  )
}
