import { describe, expect, it } from 'vitest'
import { TIME_ALL } from '@cavin/core'
import { createViewStore } from './view-store'

describe('view store time state', () => {
  it('supports an unfiltered absolute-axis default and normalized year positions', () => {
    const view = createViewStore({ initialTimeT: TIME_ALL })
    expect(view.getState().timeT).toBe(TIME_ALL)
    view.getState().setTimeT(0.25)
    expect(view.getState().timeT).toBe(0.25)
    view.getState().setTimeT(TIME_ALL)
    expect(view.getState().timeT).toBe(TIME_ALL)
  })
})
