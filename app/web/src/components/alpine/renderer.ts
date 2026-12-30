import {
  DirectionalLight, EquirectangularReflectionMapping, Fog, HemisphereLight, InstancedMesh, Mesh, PCFShadowMap, PerspectiveCamera,
  Scene, Vector3, WebGLRenderer, type BufferGeometry, type Material,
} from 'three'
import { buildLand } from './land.ts'
import { loadNature } from './nature.ts'
import { buildShore } from './lodge.ts'
import { lakeSurface } from './water.ts'
import { enhanceMaps, loadMaps, type TextureStatus } from './textures.ts'

export async function createAlpineScene(canvas: HTMLCanvasElement, signal: AbortSignal, compact: boolean,
  progress: (fraction: number) => void) {
  const context = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' })
  if (!context) throw new Error('WebGL 2 unavailable')
  const releaseContext = () => {
    if (!context.isContextLost()) context.getExtension('WEBGL_lose_context')?.loseContext()
  }
  signal.addEventListener('abort', releaseContext, { once: true })
  const [maps, nature] = await Promise.all([loadMaps(signal, compact, progress), loadNature(signal)])
  signal.throwIfAborted()
  const renderer = new WebGLRenderer({ canvas, context, alpha: false })
  const maxEdge = Math.min(renderer.capabilities.maxTextureSize, context.getParameter(context.MAX_RENDERBUFFER_SIZE))
  renderer.debug.onShaderError = () => { throw new Error('Alpine shader compilation failed') }
  const world = new Scene()
  maps.evening.mapping = EquirectangularReflectionMapping
  world.environment = maps.evening
  world.environmentIntensity = .46
  const camera = new PerspectiveCamera(44, 1, .25, 360)
  const sun = new DirectionalLight('#ffd9a0', 4.9)
  sun.position.set(-.41, .225, -1).normalize().multiplyScalar(61)
  const lake = lakeSurface(world, renderer, camera, sun, maps.noise, maps.evening, compact)
  function dispose() {
    const materials = new Set<Material>()
    const geometries = new Set<BufferGeometry>()
    world.traverse(item => {
      if (item instanceof InstancedMesh) item.dispose()
      if (item instanceof Mesh) {
        geometries.add(item.geometry)
        materials.add(item.material)
      }
    })
    materials.forEach(material => material.dispose())
    geometries.forEach(geometry => geometry.dispose())
    lake.dispose()
    sun.shadow.dispose()
    renderer.dispose()
    releaseContext()
  }
  signal.removeEventListener('abort', releaseContext)
  signal.addEventListener('abort', dispose, { once: true })
  world.fog = new Fog('#a6b3b7', 32, 172)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(Math.min(renderer.capabilities.maxTextureSize, compact ? 2048 : 4096))
  Object.assign(sun.shadow.camera, { left: -29, right: 29, top: 18, bottom: -18, near: .5, far: 106 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.bias = -.00024
  sun.shadow.normalBias = .024
  sun.shadow.radius = 2.5
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  world.add(sun, new HemisphereLight('#c7e4ff', '#efbc98', 1.04))
  const breeze = { value: 0 }
  buildLand(world, maps, compact, nature, breeze)
  buildShore(world, maps)
  const focus = new Vector3()
  await lake.prepare()
  signal.throwIfAborted()

  function resize() {
    const width = Math.max(1, canvas.clientWidth)
    const height = Math.max(1, canvas.clientHeight)
    const ratio = Math.min(Math.max(compact ? 1 : 1.5, devicePixelRatio), maxEdge / Math.max(width, height),
      Math.sqrt((compact ? 2500000 : 8294400) / (width * height)))
    renderer.setSize(Math.round(width * ratio), Math.round(height * ratio), false)
    camera.aspect = width / height
    camera.fov = Math.min(68, 45 + Math.max(0, 1.35 - camera.aspect) * 26)
    camera.updateProjectionMatrix()
    lake.resize(canvas.width, canvas.height)
  }

  function draw(horizontal: number, forward: number, seconds: number, moved: boolean, density = 1, shafts = 1, wind = 0) {
    const narrow = Math.min(1, Math.max(0, (1.2 - camera.aspect) * 1.6))
    const distance = 23.7 + narrow * 1.6 - forward * 5.1
    const turn = horizontal * .29
    focus.set(.57 + narrow * 3.85 + forward * 1.45, 2.74 - forward * .52, -4.6)
    camera.position.set(-1.2 + narrow * 2.4 + Math.sin(turn) * distance, 4.55 - forward * 1.55, -4.6 + distance * Math.cos(turn))
    camera.lookAt(focus)
    const flutter = wind !== breeze.value
    breeze.value = wind
    lake.draw(seconds, moved || flutter, density, shafts)
  }
  async function enhance(report: (status: TextureStatus) => void, redraw: () => void) {
    if (!compact) await enhanceMaps(world, renderer, maps, signal, report, redraw)
  }
  return { resize, draw, enhance }
}
