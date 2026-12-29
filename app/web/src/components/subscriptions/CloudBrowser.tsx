import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Home, Keyboard, Maximize, RefreshCw } from 'lucide-react'
import { apiResponse, errorMessage, jsonBody } from '../../lib/api.ts'
import type { SubscriptionSource } from '../../lib/subscriptions.ts'
import { Modal } from '../Modal.tsx'

type Action = { type: string; value?: string | number; x?: number; y?: number }
const specialKeys = ['Enter', 'Tab', 'Backspace', 'Delete', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']
const control = 'flex size-10 shrink-0 items-center justify-center rounded-xl hover:bg-line/10 disabled:opacity-40'

export function CloudBrowser({ source, onClose }: { source: SubscriptionSource; onClose: () => void }) {
  const [origin, setOrigin] = useState(new URL(source.website).origin)
  const [frame, setFrame] = useState('')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const screen = useRef<HTMLImageElement>(null)
  const keyboard = useRef<HTMLTextAreaElement>(null)
  const gesture = useRef<{ start: number; last: number; moved: boolean } | null>(null)
  const send = useRef<(action: Action) => void>(() => {})

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const mobile = window.innerWidth < 700
    const queue: Action[] = []
    let timer: number
    let active = false
    let current = ''
    let lastInput = Date.now()
    async function poll() {
      if (active || signal.aborted) return
      if (document.hidden || Date.now() - lastInput > 300000) {
        timer = window.setTimeout(poll, 1000)
        return
      }
      active = true
      try {
        const response = await apiResponse(`/api/subscriptions/sources/${source.id}/browser`,
          jsonBody({ mobile, actions: queue.splice(0, 100) }), { signal })
        const blob = await response.blob()
        if (signal.aborted) return
        if (blob.type !== 'image/jpeg') throw new Error('云浏览器响应异常')
        const previous = current
        current = URL.createObjectURL(blob)
        setFrame(current)
        setOrigin(response.headers.get('X-Site-Origin') ?? '')
        if (previous) URL.revokeObjectURL(previous)
        active = false
        timer = window.setTimeout(poll, queue.length ? 0 : Date.now() - lastInput < 2500 ? 160 : 1250)
      } catch (reason) {
        if (!signal.aborted) setError(errorMessage(reason, '无法打开官网'))
      }
    }
    send.current = action => {
      lastInput = Date.now()
      queue.push(action)
      if (!active) {
        window.clearTimeout(timer)
        timer = window.setTimeout(poll, 30)
      }
    }
    const image = screen.current!
    const scroll = (event: WheelEvent) => {
      event.preventDefault()
      const rect = image.getBoundingClientRect()
      send.current({ type: 'wheel', x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height, value: event.deltaY })
    }
    image.addEventListener('wheel', scroll, { passive: false })
    timer = window.setTimeout(poll, 0)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
      image.removeEventListener('wheel', scroll)
      if (current) URL.revokeObjectURL(current)
    }
  }, [source.id, attempt])

  function pointer(event: PointerEvent<HTMLImageElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width
    const y = (event.clientY - rect.top) / rect.height
    if (event.type === 'pointerdown') {
      event.currentTarget.setPointerCapture(event.pointerId)
      gesture.current = { start: event.clientY, last: event.clientY, moved: false }
      return
    }
    const drag = gesture.current
    if (!drag) return
    if (Math.abs(drag.start - event.clientY) > 6) drag.moved = true
    if (drag.moved && drag.last !== event.clientY) {
      send.current({ type: 'wheel', x, y, value: (drag.last - event.clientY) * event.currentTarget.naturalHeight / rect.height })
      drag.last = event.clientY
    }
    if (event.type === 'pointerup') {
      if (!drag.moved) {
        send.current({ type: 'click', x, y })
        if (event.pointerType === 'mouse') keyboard.current?.focus({ preventScroll: true })
      }
      gesture.current = null
    }
  }

  return createPortal(
    <Modal open size="editor" title={source.name + ' · 云浏览器'} onClose={onClose}>
      <div className="flex h-full flex-col bg-surface text-fg">
        <div className="flex items-center gap-1 px-2 py-1">
          <button className={control} title="返回" onClick={() => send.current({ type: 'back' })}><ArrowLeft size={17} /></button>
          <button className={control} title="官网首页" onClick={() => send.current({ type: 'home' })}><Home size={17} /></button>
          <button className={control} title="刷新" onClick={() => send.current({ type: 'reload' })}><RefreshCw size={16} /></button>
          <span className="min-w-0 flex-1 truncate text-center text-xs" title={origin}>{origin}</span>
          <button className={control} title="输入文字" onClick={() => keyboard.current?.focus()}><Keyboard size={18} /></button>
          {document.fullscreenEnabled && <button className={control} title="切换全屏" onClick={event => {
            if (document.fullscreenElement) void document.exitFullscreen()
            else void event.currentTarget.closest<HTMLElement>('[role=dialog]')?.requestFullscreen()
          }}><Maximize size={16} /></button>}
        </div>
        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black/10">
          <textarea ref={keyboard} aria-label="云浏览器键盘" className="absolute left-0 top-0 size-px opacity-0" autoComplete="off" autoCapitalize="off" spellCheck={false}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return
              const key = (event.ctrlKey || event.metaKey) && event.key === 'a' ? 'Control+a' : event.key
              if (!specialKeys.includes(key) && key !== 'Control+a') return
              event.preventDefault()
              event.stopPropagation()
              send.current({ type: 'key', value: key === 'Tab' && event.shiftKey ? 'Shift+Tab' : key })
            }}
            onBeforeInput={event => {
              if ((event.nativeEvent as InputEvent).inputType === 'deleteContentBackward') send.current({ type: 'key', value: 'Backspace' })
            }}
            onInput={event => {
              if ((event.nativeEvent as InputEvent).isComposing) return
              const value = event.currentTarget.value
              event.currentTarget.value = ''
              if (value) send.current({ type: 'text', value })
            }}
            onCompositionEnd={event => {
              if (event.currentTarget.value) send.current({ type: 'text', value: event.currentTarget.value })
              event.currentTarget.value = ''
            }} />
          <img ref={screen} alt="官网操作区域" draggable={false} hidden={!frame || !!error} src={frame || undefined}
            className="max-h-full max-w-full touch-none select-none"
            onPointerDown={pointer} onPointerMove={pointer} onPointerUp={pointer} onPointerCancel={() => { gesture.current = null }} />
          {error ? <div className="p-5 text-center text-sm">{error}
            <button className="ml-3 underline" onClick={() => { setFrame(''); setError(''); setAttempt(value => value + 1) }}>重试</button>
          </div> : !frame && <p className="text-sm">正在连接云浏览器…</p>}
        </div>
      </div>
    </Modal>, document.body)
}
