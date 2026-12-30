import { BufferGeometry, Float32BufferAttribute, type Scene } from 'three'
import { batch, scanned, seeded, type Point, type SurfaceMaps } from './geometry.ts'
import { foliage, type Breeze } from './foliage.ts'

function treePart() {
  const vertices: number[] = []
  const indices: number[] = []
  const uvs: number[] = []
  const colors: number[] = []
  function grid(columns: number, rows: number,
    sample: (across: number, along: number) => [Point, number, number, number]) {
    for (let row = 0; row <= rows; row++) {
      for (let column = 0; column <= columns; column++) {
        const [position, horizontal, vertical, shade] = sample(column / columns, row / rows)
        const index = vertices.length / 3
        vertices.push(...position)
        uvs.push(horizontal, vertical)
        colors.push(shade, shade, shade)
        if (row === rows || column === columns) continue
        const next = index + columns + 1
        indices.push(index, next, index + 1, next, next + 1, index + 1)
      }
    }
  }
  function geometry() {
    const result = new BufferGeometry()
    result.setAttribute('position', new Float32BufferAttribute(vertices, 3))
    result.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
    result.setAttribute('color', new Float32BufferAttribute(colors, 3))
    result.setIndex(indices)
    result.computeVertexNormals()
    return result
  }
  return { grid, geometry }
}

function conifer(variant: number, detailed: boolean) {
  const random = seeded(7843 + variant * 61)
  const wood = treePart()
  const needles = treePart()
  const lean = (random() - .5) * .052
  const start = .091 + variant * .055
  const radius = .177 + .013 * variant
  const pivot = (height: number): Point => [height * height * lean, height, Math.sin(height * 8) * .003]
  wood.grid(detailed ? 14 : 7, 9, (around, height) => {
    const girth = (.001 + .014 * (1 - height) ** 1.28) * (1 + .26 * Math.exp(-height * 45))
    const [east, level, depth] = pivot(height)
    const turn = around * Math.PI * 2
    return [[east + Math.cos(turn) * girth, level, depth + Math.sin(turn) * girth], around, height * 4.2, .9]
  })
  function spray(origin: Point, yaw: number, span: number, slope: number, roll: number, light: number) {
    const atlasRow = Math.floor(random() * 3)
    const sweep = random() * .42 - .21
    const breadth = span * (.59 + random() * .27)
    needles.grid(detailed ? 2 : 1, detailed ? 4 : 3, (across, along) => {
      const angle = yaw + sweep * along
      const run = along * span
      const edge = (across - .5) * breadth
      const side = edge * Math.cos(roll)
      const sag = span * (.09 * Math.sin(along * Math.PI) - .068 * along ** 3)
      const rise = run * slope - sag + edge * Math.sin(roll) - Math.abs(edge) * .38
      const point: Point = [origin[0] + Math.cos(angle) * run - Math.sin(angle) * side, origin[1] + rise,
        origin[2] + Math.sin(angle) * run + Math.cos(angle) * side]
      return [point, along, (atlasRow + .008 + across * .984) / 3, light * (.62 + .64 * along)]
    })
  }
  const tiers = detailed ? 32 : 22
  for (let tier = 0; tier < tiers; tier++) {
    const fraction = tier / tiers
    const bearing = random() * 6.283
    const limbs = (detailed ? 6 : 4) + Math.floor(random() * 3)
    const spread = radius * (1 - fraction ** (1.45 - .2 * variant)) * (.85 + random() * .28)
    for (let limb = 0; limb < limbs; limb++) {
      if (fraction < .45 && random() < .18) continue
      const height = start + fraction * (.981 - start) + random() * (detailed ? .018 : .037)
      const root = pivot(height)
      const yaw = bearing + limb * 6.283 / limbs + random() * .47
      const span = spread * (.64 + random() * .54)
      const pitch = -.36 + .51 * fraction ** 2 + .074 * variant + random() * .236
      const shade = (.56 + .51 * fraction) * (.73 + .46 * random())
      const tilt = (random() - .5) * .91
      function axis(along: number): Point {
        const bend = -.10 * Math.sin(along * Math.PI) + .13 * along ** 4
        return [root[0] + Math.cos(yaw) * span * along, root[1] + span * (pitch * along + bend),
          root[2] + Math.sin(yaw) * span * along]
      }
      if (!detailed) {
        spray(root, yaw, span * 1.13, pitch, tilt, shade)
        for (const side of [-1, 1]) {
          const offset = .17 + random() * .44
          spray(axis(offset), yaw + side * .83, span * (.9 - .59 * offset), pitch - .46,
            side * (1.04 + tilt), shade * .89)
        }
        if (limb % 2) spray(axis(.08), yaw, span * .99, pitch + .1, tilt + 1.26, shade * .92)
        continue
      }
      wood.grid(5, 5, (around, along) => {
        const center = axis(along)
        const width = span * .024 * (1.02 - along)
        const sideways = width * Math.cos(around * 6.283)
        const up = width * Math.sin(around * 6.283)
        return [[center[0] - Math.sin(yaw) * sideways, center[1] + up, center[2] + Math.cos(yaw) * sideways],
          around * .29, along, .8]
      })
      spray(axis(.03), yaw, span * 1.05, pitch, tilt, shade * .88)
      const pairs = 3 + Math.floor((1 - fraction) * 4 + random() * 2)
      for (const side of [-1, 1]) {
        for (let pair = 0; pair < pairs; pair++) {
          const distance = .12 + .82 * (pair + random() * .6) / pairs
          const length = span * (.42 - distance * .26) * (.75 + random() * .64)
          const angle = yaw + side * (1.27 - .64 * distance + random() * .33)
          const drop = pitch - .46 + .47 * random() + .14 * distance
          spray(axis(distance), angle, length, drop, side * (.46 + random() * .94), shade * (.76 + .4 * distance))
        }
      }
      spray(axis(.72), yaw, span * .46, pitch + .18, tilt + 1.24, shade * 1.21)
    }
  }
  for (let tip = 0; tip < 9; tip++) {
    spray(pivot(.958 + tip * .003), tip * 2.4, .0135, 2.08, tip * 1.74, 1.25)
  }
  return { trunk: wood.geometry(), crown: needles.geometry() }
}

export function conifers(scene: Scene, maps: SurfaceMaps, breeze: Breeze, compact: boolean) {
  const bark = scanned(maps, 'bark')
  bark.vertexColors = true
  const twig = foliage(scanned(maps, 'sprig'), breeze)
  twig.vertexColors = true
  twig.normalScale.set(.72, .72)
  const templates = Array.from({ length: compact ? 3 : 6 }, (_, index) => {
    const { trunk, crown } = conifer(index % 3, index > 2)
    return { trunk: batch(scene, trunk, bark, true, 12), crown: batch(scene, crown, twig, true, 12) }
  })
  const random = seeded(864)
  function plant(east: number, height: number, depth: number, size: number, detailed: boolean) {
    const variant = Math.floor(random() * 3)
    const tree = templates[variant + (detailed && !compact ? 3 : 0)]!
    const position: Point = [east, height - .135, depth]
    const width = size * (.79 + random() * .37)
    const scale: Point = [width, size, width]
    const rotation: Point = [(random() - .5) * .073, random() * Math.PI * 2, (random() - .5) * .064]
    const shade = variant === 1 ? '#a1b0b9' : random() < .37 ? '#b5ae8e' : '#819da2'
    tree.trunk.add(position, scale, '#d6b8a3', rotation)
    tree.crown.add(position, scale, shade, rotation)
  }
  function finish() {
    for (const tree of templates) {
      tree.trunk.finish()
      tree.crown.finish()
    }
  }
  return { plant, finish }
}
