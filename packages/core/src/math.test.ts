import { describe, expect, it } from 'vitest'
import { timePointAt } from './math'

describe('timePointAt', () => {
  it('maps normalized time to inclusive absolute endpoints', () => {
    expect(timePointAt([184, 280], 0)).toBe(184)
    expect(timePointAt([184, 280], 1)).toBe(280)
    expect(timePointAt([184, 280], (190 - 184) / (280 - 184))).toBe(190)
    expect(timePointAt([184, 280], (209 - 184) / (280 - 184))).toBe(209)
  })

  it('snaps to the requested step and clamps normalized input', () => {
    expect(timePointAt([190, 200], 0.44, 2)).toBe(194)
    expect(timePointAt([190, 200], -1)).toBe(190)
    expect(timePointAt([190, 200], 2)).toBe(200)
    expect(timePointAt([208, 208], 0.7)).toBe(208)
  })
})
