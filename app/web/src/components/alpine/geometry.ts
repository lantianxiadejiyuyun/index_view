import {
  AdditiveBlending, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, Euler, Float32BufferAttribute,
  InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry,
  Quaternion, ShaderMaterial, SphereGeometry, TubeGeometry, Vector3, type Material, type Object3D, type Texture,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

export type Point = [number, number, number]
const materials = ['timber', 'rock', 'fir', 'bark', 'sprig', 'understory', 'fern', 'meadow', 'ground'] as const
export const scans = materials.flatMap(name => [name, `${name}-surface`] as const)
export const surfaces = ['pine', 'stone', 'granite', 'noise', 'ridge', 'evening', ...scans] as const
export type SurfaceMaps = Record<typeof surfaces[number], Texture<ImageBitmap>>

export async function fetchAsset(file: string, signal: AbortSignal) {
  const response = await fetch('/assets/alpine/' + file + '?v=3', { signal, cache: 'force-cache' })
  if (!response.ok) throw new Error('Cannot load ' + file)
  return response
}

export function scanned(maps: SurfaceMaps, name: typeof materials[number]) {
  const surface = maps[`${name}-surface`]
  const material = new MeshStandardMaterial({ map: maps[name], normalMap: surface, roughnessMap: surface })
  material.defines = { ...material.defines, USE_PACKED_NORMALMAP: '' }
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
      float roughnessFactor = roughness * texture2D(roughnessMap, vRoughnessMapUv).b;
    `)
    if (name === 'timber') {
      shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `
        #include <uv_vertex>
        #ifdef USE_INSTANCING
        vec3 edges = vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        vec2 face = abs(normal.x) > .7 ? edges.zy : (abs(normal.y) > .7 ? edges.xz : edges.xy);
        vec2 grain = face.x > face.y ? uv.yx * face.yx : uv * face;
        vMapUv = grain * vec2(.52,.22) + fract(instanceMatrix[3].xy * 2.713);
        vNormalMapUv = vMapUv;
        vRoughnessMapUv = vMapUv;
        #endif
      `)
    }
  }
  material.customProgramCacheKey = () => name === 'timber' ? 'timber' : 'scanned'
  return material
}

export function seeded(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

export function batch(scene: Object3D, geometry: BufferGeometry, material: Material, shadows = true, cellSize = 0) {
  const cells = new Map<string, { matrices: Matrix4[]; colors: Color[] }>()
  function add(position: Point, size: Point, color: Color | string, rotation: Point | Quaternion = [0, 0, 0]) {
    const key = cellSize ? Math.floor(position[0] / cellSize) + ':' + Math.floor(position[2] / cellSize) : ''
    let cell = cells.get(key)
    if (!cell) {
      cell = { matrices: [], colors: [] }
      cells.set(key, cell)
    }
    const orientation = rotation instanceof Quaternion ? rotation : new Quaternion().setFromEuler(new Euler(...rotation, 'YXZ'))
    cell.matrices.push(new Matrix4().compose(new Vector3(...position), orientation, new Vector3(...size)))
    cell.colors.push(new Color(color))
  }
  function finish() {
    for (const { matrices, colors } of cells.values()) {
      const mesh = new InstancedMesh(geometry, material, matrices.length)
      matrices.forEach((matrix, index) => {
        mesh.setMatrixAt(index, matrix)
        mesh.setColorAt(index, colors[index]!)
      })
      mesh.castShadow = shadows
      mesh.receiveShadow = shadows
      scene.add(mesh)
    }
    cells.clear()
  }
  return { add, finish }
}

export function timber(scene: Object3D, maps: SurfaceMaps) {
  const random = seeded(157)
  const cube = new RoundedBoxGeometry(1, 1, 1, 2, .021)
  const oak = scanned(maps, 'timber')
  oak.normalScale.setScalar(.72)
  oak.roughness = .86
  const planks = batch(scene, cube, oak)
  const metal = batch(scene, cube, new MeshStandardMaterial({
    metalness: .66, roughness: .66, roughnessMap: maps.stone, bumpMap: maps.stone, bumpScale: .002,
  }))
  const logs = batch(scene, new CylinderGeometry(.45, .5, 1, 24), oak)
  const light = batch(scene, new SphereGeometry(.5, 18, 12), new MeshBasicMaterial(), false)
  const bloom = batch(scene, new PlaneGeometry(), new ShaderMaterial({
    transparent: true, blending: AdditiveBlending, depthWrite: false,
    vertexShader: `
      varying vec3 tint;
      varying vec2 delta;
      void main() {
        tint = instanceColor;
        delta = position.xy * 2.;
        vec4 center = modelViewMatrix * instanceMatrix[3];
        center.xy += position.xy * vec2(instanceMatrix[0].x, instanceMatrix[1].y);
        center.z += .045;
        gl_Position = projectionMatrix * center;
      }
    `,
    fragmentShader: `
      varying vec3 tint;
      varying vec2 delta;
      void main() {
        float falloff = max(1. - length(delta), 0.);
        gl_FragColor = vec4(tint, pow(falloff, 3.6));
      }
    `,
  }), false)
  const up = new Vector3(0, 1, 0)

  function box(position: Point, size: Point, color: string, rotation?: Point) {
    planks.add(position, size, new Color(color).multiplyScalar(1.52 + random() * .32), rotation)
  }
  function beam(from: Point, to: Point, width: number, color: string, round = false, depth = width) {
    const axis = new Vector3(...to).sub(new Vector3(...from))
    const middle = new Vector3(...from).addScaledVector(axis, .5)
    const dimensions: Point = [width, axis.length(), depth]
    const orientation = new Quaternion().setFromUnitVectors(up, axis.normalize())
    const solids = round ? logs : planks
    solids.add(middle.toArray(), dimensions, new Color(color).multiplyScalar(1.5), orientation)
  }
  function bulb(position: Point, width: number, height: number, spread: number) {
    light.add(position, [width, height, width], new Color('#ffb561').multiplyScalar(4))
    bloom.add(position, [spread, spread, 1], '#ff9a51')
  }
  function finish() {
    for (const group of [planks, metal, logs, light, bloom]) group.finish()
  }
  return { box, beam, iron: metal.add, bulb, finish }
}

export function cord(scene: Object3D, points: Point[], radius: number, material: Material) {
  const path = new CatmullRomCurve3(points.map(point => new Vector3(...point)))
  const rope = new Mesh(new TubeGeometry(path, Math.max(24, points.length * 4), radius, 8), material)
  rope.castShadow = rope.receiveShadow = true
  scene.add(rope)
}

export function terrain(columns: number, rows: number, sample: (across: number, along: number) => Point) {
  const geometry = new BufferGeometry()
  const vertices = []
  const indices = []
  const uvs = []
  for (let row = 0; row <= rows; row++) {
    for (let col = 0; col <= columns; col++) {
      const across = col / columns
      const along = row / rows
      vertices.push(...sample(across, along))
      uvs.push(across, 1 - along)
      if (col < columns && row < rows) {
        const start = row * (columns + 1) + col
        const next = start + columns + 1
        indices.push(start, next, start + 1, start + 1, next, next + 1)
      }
    }
  }
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}
