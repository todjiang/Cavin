import { useEffect, useRef } from 'react'
import type { PointerEvent as ReactPointerEvent, MouseEvent as ReactMouseEvent } from 'react'
import type { Camera } from '@cavin/core'
import { focusForSelection, nearestGroup, revealZoom } from '@cavin/core'
import { useCavin } from '../context'
import { resolveHotkey } from '../keymap'
import { DotsCanvas } from './DotsCanvas'
import { ClusterLabels } from './ClusterLabels'
import { NodeLabelLayer } from './NodeLabelLayer'

/**
 * Miro-style infinite canvas: drag to pan, wheel to zoom-to-cursor.
 * Owns the DOM world transform (updated every frame from the store camera),
 * the focus animation on selection, ESC to release, and the breadcrumb.
 * Editing entry points: double-click empty space creates a note at the cursor,
 * N creates one at the viewport center, C adds a child to the selection,
 * L locks it, Delete removes it. Interaction tuning comes from the resolved
 * per-instance config (context), not the module defaults.
 */
export function Board() {
  const { view: useView, world: useWorld, config, frame } = useCavin()
  const containerRef = useRef<HTMLDivElement>(null)
  const worldRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const anim = useRef<{ active: boolean; target: Camera; rate: number }>({
    active: false,
    target: { x: 0, y: 0, zoom: 1 },
    rate: config.camera.focusRate,
  })
  const selectedId = useView((s) => s.selectedId)

  // Frame loop: apply world transform, run focus animation, update breadcrumb.
  useEffect(() => {
    let raf = 0
    let lastBreadcrumb = ''
    let lastCrumbAt = 0
    let lastCam: Camera | null = null
    let lastCrumbCam: Camera | null = null
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const s = useView.getState()
      const container = containerRef.current
      if (container) {
        // Board is the single viewport source for every layer (paint loops
        // read it back via the frame holder) and the single driver of the
        // focus-blend animation — the only place the blend advances.
        frame.setViewport({ w: container.clientWidth, h: container.clientHeight })
        frame.advanceFocus(s.selectedId != null && focusForSelection(useWorld.getState().world, s.selectedId) != null)
      }

      if (anim.current.active) {
        const t = anim.current.target
        const r = anim.current.rate
        const c = s.cam
        const next = {
          x: c.x + (t.x - c.x) * r,
          y: c.y + (t.y - c.y) * r,
          zoom: c.zoom + (t.zoom - c.zoom) * r,
        }
        if (
          Math.abs(next.x - t.x) < 1 &&
          Math.abs(next.y - t.y) < 1 &&
          Math.abs(next.zoom - t.zoom) / t.zoom < 0.01
        ) {
          anim.current.active = false
          s.setCam(t)
        } else {
          s.setCam(next)
        }
      }

      // Write the world transform only when the camera actually moved.
      if (s.cam !== lastCam) {
        lastCam = s.cam
        const container = containerRef.current
        const world = worldRef.current
        if (container && world) {
          const { cam } = useView.getState()
          world.style.transform = `translate(${container.clientWidth / 2}px, ${container.clientHeight / 2}px) scale(${cam.zoom}) translate(${-cam.x}px, ${-cam.y}px)`
        }
      }

      // Breadcrumb only needs recomputing when the camera moved.
      if (s.cam !== lastCrumbCam) {
        lastCrumbCam = s.cam
        if (now - lastCrumbAt > 200) {
          lastCrumbAt = now
          const { cam } = useView.getState()
          // Breadcrumb = the nearest group's full path, taken at the deepest
          // grouping level present (tree.nearestGroup).
          const best = nearestGroup(useWorld.getState().world, [cam.x, cam.y])
          const crumb = best ? best.path.join(' / ') : ''
          if (crumb !== lastBreadcrumb) {
            lastBreadcrumb = crumb
            useView.getState().setBreadcrumb(crumb)
          }

          // Weak centering while passing through a room: if the deepest
          // entered room drifts far from the viewport center, ease the
          // camera target a little toward it so the walls close around
          // you instead of sliding off-screen. Deliberately gentle —
          // explicit pans always win (they reset the target directly).
          if (anim.current.active) {
            const { zCards, selectedId } = useView.getState()
            const world = useWorld.getState().world
            const sc = frame.scene(world, cam, zCards, selectedId, frame.getViewport(), config.scene.recenterMargin)
            let deep: { m: (typeof sc.entries)[number]['morph']; d: number } | null = null
            for (const v of sc.entries) {
              if (v.offscreen) continue
              if (v.morph.pass <= 0.5) continue
              const d = world.depthById.get(v.node.id) ?? 0
              if (!deep || d > deep.d) deep = { m: v.morph, d }
            }
            if (deep) {
              const t = anim.current.target
              const offX = (deep.m.pos[0] - t.x) * t.zoom
              const offY = (deep.m.pos[1] - t.y) * t.zoom
              if (offX * offX + offY * offY > config.interaction.recenterDistance ** 2) {
                t.x += (deep.m.pos[0] - t.x) * config.interaction.recenterRate
                t.y += (deep.m.pos[1] - t.y) * config.interaction.recenterRate
              }
            }
          }
        }
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [useView, useWorld, config, frame])

  // Wheel = zoom to cursor (non-passive so we can preventDefault).
  useEffect(() => {
    const el = containerRef.current!
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const s = useView.getState()
      const rect = el.getBoundingClientRect()
      const px = e.clientX - rect.left - rect.width / 2
      const py = e.clientY - rect.top - rect.height / 2
      // Normalize Firefox line-mode deltas (~16px/line) to pixel-mode.
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      const z0 = s.cam.zoom
      const z1 = Math.min(
        s.maxZoom,
        Math.max(s.minZoom, z0 * Math.exp(-delta * config.camera.wheelSpeed)),
      )
      // While a selection focus is active the constellation is the content:
      // anchor the zoom to the selected node instead of the cursor, so a
      // wheel gesture can never fling the ring off-screen.
      const world = useWorld.getState().world
      const anchor =
        s.selectedId && focusForSelection(world, s.selectedId)
          ? world.nodeById.get(s.selectedId)
          : undefined
      const ax = anchor ? (anchor.position[0] - s.cam.x) * z0 : px
      const ay = anchor ? (anchor.position[1] - s.cam.y) * z0 : py
      const wx = s.cam.x + ax / z0
      const wy = s.cam.y + ay / z0
      anim.current.target = { x: wx - ax / z1, y: wy - ay / z1, zoom: z1 }
      anim.current.rate = config.camera.wheelRate
      anim.current.active = true
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [useView, useWorld, config])

  // Click a node label → ease the camera to it. Zoom past the pass-through
  // point (zoom = hierarchy), so selecting a parent lands you *inside* its
  // room with the family spread around you, not hovering above the ring.
  useEffect(() => {
    if (!selectedId) return
    const world = useWorld.getState().world
    const node = world.nodeById.get(selectedId)
    if (!node) return
    const { cam, zRooms, zCards } = useView.getState()
    const depth = world.depthById.get(selectedId) ?? 0
    const hasKids = (world.childrenByParent.get(selectedId)?.length ?? 0) > 0
    const targetZoom = hasKids
      ? revealZoom(depth + 1, zCards, config) * config.interaction.focusKidsZoom
      : Math.max(
          zRooms * config.interaction.focusMinZoom,
          revealZoom(depth, zCards, config) * config.interaction.focusLeafZoom,
        )
    anim.current.target = {
      x: node.position[0],
      y: node.position[1],
      zoom: Math.min(useView.getState().maxZoom, Math.max(cam.zoom, targetZoom)),
    }
    anim.current.rate = config.camera.focusRate
    anim.current.active = true
  }, [selectedId, useView, useWorld, config])

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    drag.current = { x: e.clientX, y: e.clientY, moved: false }
    anim.current.active = false
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    const s = useView.getState()
    const dx = e.clientX - drag.current.x
    const dy = e.clientY - drag.current.y
    if (Math.abs(dx) + Math.abs(dy) > 2) drag.current.moved = true
    drag.current.x = e.clientX
    drag.current.y = e.clientY
    s.setCam({ ...s.cam, x: s.cam.x - dx / s.cam.zoom, y: s.cam.y - dy / s.cam.zoom })
  }
  const onPointerUp = () => {
    if (drag.current && !drag.current.moved) {
      useView.getState().select(null)
      useWorld.getState().setEditing(null)
    }
    drag.current = null
  }

  // Double-click empty canvas → create a note at the cursor (cards/chips
  // stopPropagation on double-click, so this only fires on empty space).
  const onDoubleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    const el = containerRef.current!
    const rect = el.getBoundingClientRect()
    const { cam } = useView.getState()
    const px = e.clientX - rect.left - rect.width / 2
    const py = e.clientY - rect.top - rect.height / 2
    useWorld.getState().addNode([cam.x + px / cam.zoom, cam.y + py / cam.zoom])
  }

  return (
    <div
      ref={containerRef}
      className="board"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onDoubleClick={onDoubleClick}
    >
      <DotsCanvas />
      <div ref={worldRef} className="world">
        <ClusterLabels />
      </div>
      <NodeLabelLayer />
    </div>
  )
}

export function CanvasKeys() {
  const { view: useView, world: useWorld, keymap } = useCavin()
  // Keyboard: the one hotkey policy (keymap.ts) — ESC release, Delete/L/N/C
  // on the selection. Guards (typing targets, IME, modifiers) live there.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const action = resolveHotkey(keymap, e)
      if (!action) return
      const view = useView.getState()
      const worldStore = useWorld.getState()
      e.preventDefault()
      switch (action) {
        case 'select-none':
          view.select(null)
          worldStore.setEditing(null)
          break
        case 'delete':
          if (view.selectedId) worldStore.removeNode(view.selectedId)
          break
        case 'toggle-lock':
          if (view.selectedId) worldStore.toggleLock(view.selectedId)
          break
        case 'add-child':
          if (view.selectedId) worldStore.addChild(view.selectedId)
          break
        case 'add-node':
          worldStore.addNode([view.cam.x, view.cam.y])
          break
        case 'focus-search':
          break // owned by SearchBox
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [useView, useWorld, keymap])

  return null
}
