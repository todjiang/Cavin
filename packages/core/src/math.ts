/**
 * Shared easing / time math. Kept dependency-free so every module (derive,
 * lod, presentation) can import it without pulling in layout semantics.
 */

/** Sentinel for an unfiltered view of an absolute point-time axis. */
export const TIME_ALL = -1

/** smoothstep(a, b, x) */
export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * Time-dimension factor in [0,1]: at timeT=0 everything is bright; as the
 * slider moves right, nodes older than the cutoff dim/shrink away (older =
 * dimmer). The domain is data-derived — `timeRangeOf` over the adapter's
 * time-axis field — never module-load time.
 */
export function timeFactor(t: number, range: [number, number], timeT: number): number {
  const [min, max] = range
  const cutoff = min + timeT * (max - min)
  const ramp = 0.12 * (max - min)
  return smoothstep(cutoff, cutoff + ramp, t)
}

/** Convert the view store's normalized timeT to an absolute, snapped value. */
export function timePointAt(range: [number, number], timeT: number, step = 1): number {
  const [min, max] = range
  if (min === max) return min
  const t = Math.min(1, Math.max(0, timeT))
  const raw = min + t * (max - min)
  const snapped = step > 0 ? min + Math.round((raw - min) / step) * step : raw
  return Math.min(max, Math.max(min, snapped))
}
