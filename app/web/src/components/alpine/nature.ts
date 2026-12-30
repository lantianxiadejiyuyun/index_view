import { Color, Float32BufferAttribute, Mesh, type BufferGeometry, type Group, type Material, type Scene } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { batch, fetchAsset, scanned, seeded, type Point, type SurfaceMaps } from './geometry.ts'
import { underDeck } from './lodge.ts'
import { foliage, type Breeze } from './foliage.ts'
import { lupines } from './lupines.ts'

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)

export async function loadNature(signal: AbortSignal) {
  const [fir, boulders, ferns, meadow, understory] = await Promise.all(
    ['silver-fir', 'boulders', 'fern', 'meadow', 'understory'].map(async file => {
      const response = await fetchAsset(file + '.glb', signal)
      const bytes = await response.arrayBuffer()
      signal.throwIfAborted()
      return loader.parseAsync(bytes, '')
    })
  )
  return { fir: fir!.scene, boulders: boulders!.scene, ferns: ferns!.scene, meadow: meadow!.scene, understory: understory!.scene }
}

function groups(scene: Scene, source: Group, material: Material, shadows = true) {
  const collection: ReturnType<typeof batch>[] = []
  source.updateMatrixWorld()
  source.traverse(object => {
    if (!(object instanceof Mesh)) return
    const geometry: BufferGeometry = object.geometry
    const packed = geometry.getAttribute('position')
    const positions = new Float32BufferAttribute(new Float32Array(packed.count * 3), 3)
    for (let index = 0; index < packed.count; index++) {
      positions.setXYZ(index, packed.getX(index), packed.getY(index), packed.getZ(index))
    }
    positions.applyMatrix4(object.matrixWorld)
    geometry.setAttribute('position', positions)
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    collection.push(batch(scene, geometry, material, shadows, 12))
  })
  return collection
}

export function addNature(scene: Scene, maps: SurfaceMaps, models: Awaited<ReturnType<typeof loadNature>>,
  heightAt: (east: number, depth: number) => number, compact: boolean, breeze: Breeze) {
  const random = seeded(4847)
  const pine = foliage(scanned(maps, 'fir'), breeze)
  pine.color.set('#d6ffeb')
  pine.vertexColors = true
  const fern = foliage(scanned(maps, 'fern'), breeze)
  const meadow = foliage(scanned(maps, 'meadow'), breeze)
  const bark = scanned(maps, 'bark')
  const granite = scanned(maps, 'rock')
  bark.normalScale.set(1, -1)
  granite.normalScale.set(1, -1)
  const firs = [0, 1, 2].map(index => [
    ...groups(scene, models.fir.getObjectByName('Needles' + index) as Group, pine),
    ...groups(scene, models.fir.getObjectByName('Cedar' + index) as Group, bark),
  ])
  const stones = groups(scene, models.boulders, granite)
  const ferns = groups(scene, models.ferns, fern)
  const grasses = groups(scene, models.meadow, meadow, false)

  const trees = [
    [-8.55, 10.9, .88, .35, 1], [.42, -6.82, 1.09, 2.63, 2], [9.5, -1.3, 1.11, 1.86, 0],
    [3.65, -9.2, 1.18, 3.8, 1], [10.15, -6.8, 1.34, 4.68, 0], [-19.4, 2.1, 1.12, 2.58, 2],
    [11.6, .1, 1.31, 2.07, 2], [-11.65, 10.4, 1.16, 1.16, 0],
  ] as const
  for (const [east, depth, size, yaw, variant] of trees) {
    if (compact && (depth < -7 || Math.abs(east) > 11)) continue
    const position: Point = [east, heightAt(east, depth) - .16, depth]
    const girth = size * (.85 + Math.cos(yaw) * .15)
    for (const part of firs[variant]!) {
      part.add(position, [girth, size, girth], yaw < 2 ? '#e9fffd' : '#ffefc5', [.018 * Math.sin(yaw), yaw, .026 * Math.cos(yaw)])
    }
  }
  const visible = (east: number, depth: number) => depth > -5 && !(east > 3.2 && east < 7.1 && depth > -.4)
  for (let index = 0; index < 2400; index++) {
    const east = random() * 28 - 14
    const depth = random() * 18 - 4.6
    const level = heightAt(east, depth)
    if (level < -.38 || !visible(east, depth)) continue
    const yaw = random() * 6.28
    const position: Point = [east, level - .04, depth]
    if (level <= .37 && random() < .49) {
      const size = .14 + random() ** 2 * .73
      stones[index % stones.length]!.add(position, [size, size * .92, size], '#ebf4f1', [.15, yaw, .12 * random()])
    }
    if (level < .21 || underDeck(east, depth) || (compact && index % 2)) continue
    const size = random() * .86 + .63
    if (random() < .32) {
      const tint = new Color('#87b977').lerp(new Color('#edff98'), random())
      ferns[index % ferns.length]!.add(position, [size, size * 1.07, size], tint, [.09, yaw, -.07])
    } else {
      const tint = new Color('#a4ca78').lerp(new Color('#ffdd95'), random() ** 2)
      grasses[index % grasses.length]!.add(position, [size * 1.7, size * 2.1, size * 1.7], tint, [0, yaw, 0])
    }
  }
  for (const [east, depth, size] of [[-7.35, 8.9, 1.16], [-6.55, 9.03, .5], [-5.23, 10.4, .53], [1.23, -1.7, .6],
    [1.48, -.69, .46], [2.18, .62, .27], [7.95, 1.86, .52], [9.88, 1.45, .87],
    [-9.5, 8.2, 1.37], [-8.3, 7.9, .62], [-7.8, 8.6, .44], [-9, 9, .73], [1.7, -.5, .42], [1.28, -.8, .27]] as const) {
    stones[Math.floor(random() * stones.length)]!.add([east, -.12, depth], [size, size, size], '#ffffff', [.1, random() * 6, .22])
  }
  for (const set of [...firs, stones, ferns, grasses]) set.forEach(group => group.finish())
  undergrowth(scene, heightAt, models.understory, maps, compact, breeze)
}

function undergrowth(scene: Scene, heightAt: (east: number, depth: number) => number, models: Group,
  maps: SurfaceMaps, compact: boolean, breeze: Breeze) {
  const random = seeded(7331)
  const groundCover = foliage(scanned(maps, 'understory'), breeze)
  const stand = (name: string, shadow = false) => groups(scene, models.getObjectByName(name) as Group, groundCover, shadow)
  const shrubs = stand('Shrub', true)
  const rushes = stand('Sedge')
  const vincas = stand('Vinca')
  const daisies = stand('Daisy')
  const spires = lupines(scene, breeze)
  const clear = (east: number, depth: number) => !underDeck(east, depth) && !(east > 3.6 && east < 7.2 && depth > -.68)
  function place(set: typeof shrubs, east: number, depth: number, size: number, tint: string, stretch = 1) {
    const plant = set[Math.floor(random() * set.length)]!
    plant.add([east, heightAt(east, depth) - .026, depth], [size, size * stretch, size], tint,
      [(random() - .5) * .18, random() * Math.PI * 2, (random() - .5) * .21])
  }
  for (let index = 0; index < (compact ? 1550 : 3700); index++) {
    const east = random() * 33 - 16.5
    const depth = random() * 21 - 7
    const ground = heightAt(east, depth)
    if (ground < .04 || ground > 2.6 || !clear(east, depth)) continue
    const patch = Math.sin(east * 2.5 + depth * .9) + .6 * Math.cos(depth * 4.4 - east)
    if (patch + random() < .12) continue
    if (ground > .33 && random() < .23 && Math.abs(east - 5) > 3.36) {
      place(shrubs, east, depth, .27 + .59 * random(), random() < .33 ? '#e1be74' : '#91c980')
    } else if (depth > -4.5) {
      place(rushes, east, depth, .75 + random() * 1.64, random() < .27 ? '#ffd49a' : '#cbe889', 1.12)
    }
  }
  const edges = seeded(3961)
  for (const side of [-1, 1]) {
    for (let clump = 0; clump < (compact ? 14 : 42); clump++) {
      const east = side * (13.5 + edges() * 7.5)
      const depth = 2.3 + edges() * 15.8
      if (heightAt(east, depth) < .21) continue
      if (clump % 3 === 0) place(shrubs, east, depth, .42 + edges() * .64, '#bee3a0')
      for (let blade = 0; blade < 7; blade++) {
        const across = east + (edges() - .5) * 1.88
        const along = depth + (edges() - .5) * 1.51
        if (heightAt(across, along) < .026) continue
        place(rushes, across, along, .98 + edges() * 1.61, edges() < .36 ? '#ffdc9c' : '#c6db77')
      }
    }
  }
  for (const [center, bank] of [[-6.92, 10.9], [-8.1, 9.5], [-8, 12.9], [1.35, -2.8], [2, -1.2],
    [7.96, .21], [9.46, -.1], [11.6, -1.37], [-14.1, 6.86], [-6.52, 11.82]] as const) {
    const tint = random() > .57 ? '#ffc5a7' : '#e1e2ff'
    for (let index = 0; index < (compact ? 20 : 45); index++) {
      const east = center + (random() - .5) * 2.07
      const depth = bank + (random() - .5) * 1.72
      if (heightAt(east, depth) < .17 || !clear(east, depth)) continue
      const size = .66 + .79 * random()
      const choice = random()
      if (choice < .48) place([spires], east, depth, size, tint, .81 + random() * .36)
      else if (choice < .66) place(vincas, east, depth, size * 1.26, '#fffbee')
      else place(daisies, east, depth, size * 1.66, '#fffed7', 1.16)
    }
  }
  for (const group of [...shrubs, ...rushes, ...vincas, ...daisies, spires]) group.finish()
}
