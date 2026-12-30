import { useEffect, type RefObject } from 'react'
import { Box, Loader2, MountainSnow } from 'lucide-react'
import { create } from 'zustand'
import { useAlpine } from './alpine/AlpineWallpaper.tsx'
import './desktop-depth.css'

const storageKey = 'hd.desktop3d'

function initialDepth() {
  try {
    return localStorage.getItem(storageKey) === '1'
  } catch {
    return false
  }
}

const useDepth = create<{ enabled: boolean; toggle: () => void }>(set => ({
  enabled: initialDepth(),
  toggle: () => set(({ enabled }) => {
    try {
      localStorage.setItem(storageKey, enabled ? '0' : '1')
    } catch {
      return { enabled: !enabled }
    }
    return { enabled: !enabled }
  }),
}))

export function DepthToggle({ onSelect }: { onSelect?: () => void }) {
  const { enabled, toggle } = useDepth()
  const status = useAlpine(state => state.status)
  const alpine = status !== 'inactive'
  const className = onSelect ? 'home-more-action depth-toggle' : 'depth-toggle'
  const label = alpine ? '3D 图标' : '3D 桌面'
  return <>
    <button type="button" className={className} aria-haspopup="dialog" title="雪松湖畔 · 实时 3D 场景"
      onClick={() => { onSelect?.(); useAlpine.setState({ viewing: true }) }}>
      {status === 'loading' ? <Loader2 size={17} className="motion-safe:animate-spin" aria-hidden /> : <MountainSnow size={17} aria-hidden />}
      {status === 'fallback' ? '观景 · 静态' : '观景'}
    </button>
    <button type="button" className={className}
      aria-label={label} aria-pressed={enabled} title={(enabled ? '关闭' : '开启') + label}
      onClick={() => { toggle(); onSelect?.() }}>
      <Box size={17} aria-hidden />{onSelect || alpine ? label : '3D'}
    </button>
  </>
}

export function useDesktopDepth(board: RefObject<HTMLDivElement | null>, editing: boolean) {
  const enabled = useDepth(state => state.enabled) && !editing
  useEffect(() => {
    const surface = board.current
    if (!enabled || !surface) return
    const scenery = document.querySelector<HTMLElement>('.wallpaper-stage')
    const motion = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)')
    let frame = 0
    let horizontal = 0
    let vertical = 0
    function reset() {
      cancelAnimationFrame(frame)
      frame = 0
      surface?.style.removeProperty('--depth-yaw')
      surface?.style.removeProperty('--depth-pitch')
      surface?.style.removeProperty('--depth-light')
      scenery?.style.removeProperty('--scene-x')
      scenery?.style.removeProperty('--scene-y')
    }
    function move(event: PointerEvent) {
      if (!motion.matches || event.pointerType !== 'mouse') return
      horizontal = event.clientX / window.innerWidth - 0.5
      vertical = Math.max(-0.5, Math.min(0.5, event.clientY / window.innerHeight - 0.5))
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        surface?.style.setProperty('--depth-yaw', horizontal * 10 + 'deg')
        surface?.style.setProperty('--depth-pitch', 8 - vertical * 10 + 'deg')
        surface?.style.setProperty('--depth-light', 50 + horizontal * 90 + '%')
        scenery?.style.setProperty('--scene-x', String(horizontal))
        scenery?.style.setProperty('--scene-y', String(vertical))
      })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('blur', reset)
    document.documentElement.addEventListener('pointerleave', reset)
    motion.addEventListener('change', reset)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('blur', reset)
      document.documentElement.removeEventListener('pointerleave', reset)
      motion.removeEventListener('change', reset)
      reset()
    }
  }, [enabled, board])
  return enabled
}
