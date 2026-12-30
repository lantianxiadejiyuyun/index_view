import {
  Mesh, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Texture, type Scene, type WebGLRenderer,
} from 'three'
import { fetchAsset, scans, surfaces, type SurfaceMaps } from './geometry.ts'

export type TextureStatus = 'base' | 'limited' | 'ready' | 'partial' | number

async function loadMap(name: keyof SurfaceMaps, signal: AbortSignal, compact: boolean, upgrade = false) {
  const file = (upgrade ? 'ultra/' : '') + name + (name === 'ridge' ? '.png' : '.webp')
  const response = await fetchAsset(file, signal)
  const kind = name.split('-')[0]!
  const flip = !['rock', 'bark', 'fern', 'meadow', 'fir', 'understory', 'ridge'].includes(kind)
  const blob = await response.blob()
  signal.throwIfAborted()
  const image = await createImageBitmap(blob, {
    imageOrientation: flip ? 'flipY' : 'from-image', premultiplyAlpha: 'none', colorSpaceConversion: 'none',
    ...(compact && ['pine', 'evening', 'granite'].includes(kind) ? { resizeWidth: 2048, resizeQuality: 'high' } : {}),
  })
  if (signal.aborted) {
    image.close()
    signal.throwIfAborted()
  }
  const map = new Texture(image)
  if (name !== 'evening') map.onUpdate = () => image.close()
  map.needsUpdate = true
  if (name !== 'noise' && name !== 'ridge' && !name.endsWith('-surface')) map.colorSpace = SRGBColorSpace
  if (['noise', 'stone', 'timber', 'ground', 'bark', 'fir'].includes(kind)) map.wrapS = map.wrapT = RepeatWrapping
  if (['granite', 'rock', 'ground', 'timber', 'bark', 'fir', 'fern', 'meadow', 'understory', 'sprig'].includes(kind)) {
    map.anisotropy = compact ? 4 : 16
  }
  return map
}

function release(map: Texture<ImageBitmap>) {
  map.dispose()
  map.image.close()
}

export async function loadMaps(signal: AbortSignal, compact: boolean, progress: (fraction: number) => void) {
  const maps = {} as SurfaceMaps
  let completed = 0
  signal.addEventListener('abort', () => Object.values(maps).forEach(release), { once: true })
  await Promise.all(surfaces.map(async name => {
    maps[name] = await loadMap(name, signal, compact)
    progress(++completed / surfaces.length)
  }))
  return maps
}

export async function enhanceMaps(world: Scene, renderer: WebGLRenderer, maps: SurfaceMaps, signal: AbortSignal,
  report: (status: TextureStatus) => void, redraw: () => void) {
  const device = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } }
  const touchOnly = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches
  if (renderer.capabilities.maxTextureSize < 8192 || (device.deviceMemory ?? 8) < 8 || device.connection?.saveData || touchOnly) {
    report('limited')
    return
  }
  const materials = new Set<MeshStandardMaterial>()
  world.traverse(item => {
    if (item instanceof Mesh && item.material instanceof MeshStandardMaterial) materials.add(item.material)
  })
  let completed = 0
  let failed = false
  report(0)
  for (const name of scans) {
    await new Promise(requestAnimationFrame)
    if (signal.aborted) return
    let replacement: Texture<ImageBitmap> | undefined
    try {
      replacement = await loadMap(name, signal, false, true)
      const expectedWidth = /^(timber|rock|ground)(-|$)/.test(name) ? 8192 : 4096
      if (replacement.image.width < expectedWidth || replacement.image.height < expectedWidth) failed = true
      const context = renderer.getContext()
      renderer.initTexture(replacement)
      if (context.isContextLost() || context.getError() !== context.NO_ERROR) {
        release(replacement)
        if (!signal.aborted) report('partial')
        return
      }
    } catch {
      if (replacement) release(replacement)
      if (signal.aborted) return
      failed = true
      continue
    }
    const previous = maps[name]
    for (const material of materials) {
      if (material.map === previous) material.map = replacement
      if (material.normalMap === previous) material.normalMap = replacement
      if (material.roughnessMap === previous) material.roughnessMap = replacement
    }
    maps[name] = replacement
    release(previous)
    if (['fir', 'fern', 'meadow', 'understory', 'sprig'].includes(name)) renderer.shadowMap.needsUpdate = true
    report(++completed / scans.length)
    redraw()
  }
  report(failed ? 'partial' : 'ready')
}
