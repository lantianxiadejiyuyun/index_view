import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ImagePlus, Sun, X } from 'lucide-react'
import { create } from 'zustand'
import { ALPINE_SCENE } from '../../lib/wallpapers.ts'
import { useApp } from '../../store/app.ts'
import { defaultLight, setLight, useLight } from './light.ts'
import type { TextureStatus } from './textures.ts'
import './alpine.css'

type AlpineState = {
  status: 'inactive' | 'loading' | 'ready' | 'fallback'
  viewing: boolean
}

export const useAlpine = create<AlpineState>(() => ({ status: 'inactive', viewing: false }))

const qualityKey = 'hd.alpine.quality'

function initialQuality() {
  try {
    return localStorage.getItem(qualityKey) === 'light' ? 'light' : 'ultra'
  } catch {
    return 'ultra'
  }
}

function LightPanel({ textures }: { textures: TextureStatus }) {
  const light = useLight()
  const detail = typeof textures === 'number' ? `正在提升贴图 · ${Math.round(textures * 100)}%` : {
    base: '2K 基础贴图', limited: '2K 贴图 · 已适配设备', partial: '部分高清贴图未加载', ready: '8K 木材、苔岩和林地 · 4K 植被',
  }[textures]
  return <div className="alpine-light" role="group" aria-label="光影设置" id="alpine-light">
    {(['density', 'shafts'] as const).map(field => <label key={field}>
      <span>{field === 'density' ? '体积雾' : '丁达尔光束'}</span>
      <output>{light[field]}%</output>
      <input type="range" min="0" max="200" step="5" value={light[field]}
        aria-label={field === 'density' ? '体积雾' : '丁达尔光束'} aria-valuetext={light[field] + '%'}
        disabled={field === 'shafts' && light.density === 0}
        onChange={event => setLight({ [field]: event.currentTarget.valueAsNumber })} />
    </label>)}
    <div>
      <span>{light.density === 0 ? '开启雾效后光束可见' : detail}</span>
      <button type="button" onClick={() => setLight(defaultLight)}>重置</button>
    </div>
  </div>
}

export function AlpineWallpaper({ style, applyTo }: { style: CSSProperties; applyTo: 'light' | 'dark' | null }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const viewer = useRef<HTMLDialogElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [quality, setQuality] = useState(initialQuality)
  const [progress, setProgress] = useState(0)
  const [textures, setTextures] = useState<TextureStatus>('base')
  const [showLight, setShowLight] = useState(false)
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'failed'>('idle')
  const canEdit = useApp(state => state.canEdit)
  const { status, viewing } = useAlpine()
  const streaming = status === 'ready' && typeof textures === 'number'

  async function apply() {
    if (!applyTo || !canEdit) return
    setSaveStatus('saving')
    try {
      await useApp.getState().saveSettings({
        [`wallpaper_${applyTo}_type`]: 'image',
        [`wallpaper_${applyTo}_value`]: ALPINE_SCENE.url,
      })
      setSaveStatus('idle')
    } catch {
      setSaveStatus('failed')
    }
  }

  useEffect(() => {
    const target = canvas.current!
    const dialog = viewer.current!
    const controller = new AbortController()
    const { signal } = controller
    setProgress(0)
    setTextures('base')
    useAlpine.setState({ status: 'loading' })
    function fallback() {
      if (signal.aborted) return
      controller.abort()
      setShowLight(false)
      useAlpine.setState({ status: 'fallback' })
    }
    target.addEventListener('webglcontextlost', fallback, { signal })
    void import('./motion.ts').then(module => {
      if (!signal.aborted) return module.startAlpine(target, dialog, signal, {
        compact: quality === 'light',
        progress: setProgress,
        textures: setTextures,
        ready: () => useAlpine.setState({ status: 'ready' }),
        fallback,
      })
    }).catch(fallback)
    return () => controller.abort()
  }, [attempt, quality])

  useEffect(() => () => useAlpine.setState({ status: 'inactive' }), [])

  useEffect(() => {
    const dialog = viewer.current!
    if (viewing) dialog.showModal()
    else setShowLight(false)
    return () => dialog.close()
  }, [viewing])

  return <>
    <div className="landscape-scene alpine-scene absolute inset-0" style={viewing ? undefined : style}
      data-status={status} data-textures={typeof textures === 'number' ? 'streaming' : textures}>
      <picture>
        <source media="(max-aspect-ratio: 4/5)" srcSet={ALPINE_SCENE.portrait} />
        <img src={ALPINE_SCENE.url} alt="" className="absolute inset-0 size-full object-cover" />
      </picture>
      <canvas ref={canvas} key={quality + attempt} aria-hidden className="absolute inset-0 size-full" />
    </div>
    <dialog ref={viewer} className="alpine-viewer" aria-label="雪松湖畔观景"
      onPointerDown={event => { if (event.target === viewer.current) setShowLight(false) }}
      onCancel={event => {
        if (showLight) {
          event.preventDefault()
          setShowLight(false)
        }
      }}
      onClose={event => {
        if (!event.currentTarget.open) useAlpine.setState({ viewing: false })
      }}>
      <button className="alpine-exit" type="button" onClick={() => viewer.current?.close()}>
        <X size={16} aria-hidden />退出观景
      </button>
      <div className="alpine-quality" role="group" aria-label="渲染画质">
        {(['ultra', 'light'] as const).map(mode => <button type="button" key={mode} aria-pressed={mode === quality}
          title={mode === 'ultra' && streaming ? `高清贴图加载中 · ${Math.round(textures * 100)}%` : undefined}
          onClick={() => {
            setQuality(mode)
            setShowLight(false)
            try { localStorage.setItem(qualityKey, mode) } catch { return }
          }}>
          {mode === 'ultra' ? '极致' : '轻量'}
          {mode === 'ultra' && streaming && <progress className="alpine-stream" aria-label="高清贴图加载进度" value={textures} />}
        </button>)}
        {status === 'ready' && <button type="button" className="alpine-sun" aria-expanded={showLight}
          aria-controls="alpine-light" onClick={() => setShowLight(!showLight)}>
          <Sun size={15} aria-hidden />光影
        </button>}
      </div>
      {showLight && status === 'ready' && <LightPanel textures={textures} />}
      {canEdit && applyTo && status === 'ready' && <button type="button" className="alpine-apply"
        disabled={saveStatus === 'saving'} onClick={() => void apply()}>
        <ImagePlus size={16} aria-hidden />
        {saveStatus === 'failed' ? '保存失败，点击重试' : saveStatus === 'saving' ? '正在保存…' : `设为${applyTo === 'dark' ? '深色' : '浅色'}主题壁纸`}
      </button>}
      <div key={status} role="status" className="alpine-message" data-status={status}>
        {status === 'ready' ? <>
          <span className="alpine-mouse">左右环视 · 上移拉远 · 下移拉近 · Esc 退出</span>
          <span className="alpine-touch">拖动环视和推拉镜头 · 双击回到原位</span>
          <span className="alpine-reduced">已减少动态效果 · 拖动或按方向键切换视角</span>
        </> : status === 'fallback' ? <>
          <span>静态预览 · 请检查网络或 WebGL 2 支持</span>
          <button type="button" onClick={() => setAttempt(value => value + 1)}>重新加载</button>
        </> : <>
          {progress < 1 ? '正在加载模型与基础材质…' : '正在准备光照与湖面倒影…'}
          <progress aria-label="场景材质加载进度" value={progress < 1 ? progress : undefined} />
        </>}
      </div>
    </dialog>
  </>
}
