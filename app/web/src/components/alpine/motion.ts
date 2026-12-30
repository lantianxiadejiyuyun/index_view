import { useApp } from '../../store/app.ts'
import { createAlpineScene } from './renderer.ts'
import { useLight } from './light.ts'
import type { TextureStatus } from './textures.ts'

type SceneOptions = {
  compact: boolean
  progress: (fraction: number) => void
  textures: (status: TextureStatus) => void
  ready: () => void
  fallback: () => void
}

export async function startAlpine(canvas: HTMLCanvasElement, viewer: HTMLDialogElement,
  signal: AbortSignal, options: SceneOptions) {
  const scene = await createAlpineScene(canvas, signal, options.compact, options.progress)
  signal.throwIfAborted()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let editing = useApp.getState().editMode
  let horizontal = 0
  let forward = 0
  let targetX = 0
  let targetY = 0
  let frame = 0
  let timer = 0
  let last = 0
  let seconds = 1
  let wind = 0
  let resized = true
  let changed = false
  let first = true

  function schedule() {
    clearTimeout(timer)
    if (!signal.aborted && !document.hidden && !frame) frame = requestAnimationFrame(draw)
  }

  function draw(now: number) {
    frame = 0
    const delta = Math.min(.1, (now - last) / 1000)
    last = now
    const frozen = reduced.matches || editing
    const blend = frozen ? 1 : 1 - Math.exp(-delta * 8)
    const moved = resized || changed || horizontal !== targetX || forward !== targetY
    horizontal += (targetX - horizontal) * blend
    forward += (targetY - forward) * blend
    if (Math.abs(targetX - horizontal) < .0004) horizontal = targetX
    if (Math.abs(targetY - forward) < .0004) forward = targetY
    if (!frozen) seconds += delta
    if (viewer.open && !frozen && !options.compact) wind += delta
    try {
      if (resized) scene.resize()
      resized = false
      changed = false
      const { density, shafts } = useLight.getState()
      scene.draw(horizontal, forward, seconds, moved, density / 100, shafts / 100, wind)
      if (first) {
        first = false
        options.ready()
        void scene.enhance(options.textures, () => {
          changed = true
          schedule()
        }).catch(() => { if (!signal.aborted) options.textures('partial') })
      }
    } catch {
      options.fallback()
      return
    }
    if (horizontal !== targetX || forward !== targetY) schedule()
    else if (!frozen) timer = window.setTimeout(schedule, viewer.open ? 25 : 52)
  }

  function aim(across: number, depth: number) {
    targetX = Math.max(-1, Math.min(1, across))
    targetY = Math.max(-1, Math.min(1, depth))
    schedule()
  }
  function reset() { aim(0, 0) }
  function move(event: PointerEvent) {
    if (editing || !event.isPrimary || (viewer.open && event.target !== viewer)) return
    if ((reduced.matches || event.pointerType !== 'mouse') && !(viewer.open && event.buttons === 1)) return
    aim(event.clientX / innerWidth * 2 - 1, event.clientY / innerHeight * 2 - 1)
  }
  function stop() {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    frame = 0
  }
  const observer = new ResizeObserver(() => { resized = true; schedule() })
  observer.observe(canvas)
  const stopLight = useLight.subscribe(schedule)
  const unsubscribe = useApp.subscribe(state => {
    if (state.editMode === editing) return
    editing = state.editMode
    reset()
  })
  window.addEventListener('pointermove', move, { signal, passive: true })
  window.addEventListener('blur', reset, { signal })
  document.documentElement.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse') reset()
  }, { signal })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop()
    else schedule()
  }, { signal })
  reduced.addEventListener('change', reset, { signal })
  viewer.addEventListener('toggle', reset, { signal })
  viewer.addEventListener('dblclick', event => { if (event.target === viewer) reset() }, { signal })
  viewer.addEventListener('keydown', event => {
    if (event.target instanceof HTMLInputElement) return
    switch (event.key) {
      case 'ArrowLeft': aim(targetX - .18, targetY); break
      case 'ArrowRight': aim(targetX + .18, targetY); break
      case 'ArrowUp': aim(targetX, targetY - .18); break
      case 'ArrowDown': aim(targetX, targetY + .18); break
      case 'Home': reset(); break
      default: return
    }
    event.preventDefault()
  }, { signal })
  signal.addEventListener('abort', () => {
    stop()
    observer.disconnect()
    stopLight()
    unsubscribe()
  }, { once: true })
  schedule()
}
