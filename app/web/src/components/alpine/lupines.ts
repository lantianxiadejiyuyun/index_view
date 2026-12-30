import { BufferGeometry, Color, Float32BufferAttribute, MeshStandardMaterial, type Scene } from 'three'
import { batch, seeded } from './geometry.ts'
import { foliage, type Breeze } from './foliage.ts'

export function lupines(scene: Scene, breeze: Breeze) {
  const random = seeded(1928)
  const vertices: number[] = []
  const colors: number[] = []
  const faces: number[] = []
  const stem = new Color('#719449')
  const leaf = new Color('#a7ce69')
  function vertex(angle: number, radius: number, width: number, height: number, color: Color) {
    const across = Math.cos(angle) * radius - Math.sin(angle) * width + height * height * .13
    const depth = Math.sin(angle) * radius + Math.cos(angle) * width
    vertices.push(across, height, depth)
    colors.push(...color.toArray())
  }
  for (let level = 0; level <= 6; level++) {
    for (let side = 0; side < 6; side++) {
      vertex(side * Math.PI / 3, .0039 - level * .00039, 0, level * .103, stem)
      if (level === 6) continue
      const start = level * 6 + side
      const next = level * 6 + (side + 1) % 6
      faces.push(start, start + 6, next, next, start + 6, next + 6)
    }
  }
  for (let cluster = 0; cluster < 5; cluster++) {
    const angle = cluster * 2.4
    const low = .042 + cluster * .041
    for (let blade = -3; blade <= 3; blade++) {
      const start = vertices.length / 3
      const length = .094 + random() * .063
      const direction = angle + blade * .29
      vertex(direction, 0, 0, low, stem)
      vertex(direction, length * .61, -.011, low + .058, leaf)
      vertex(direction, length * .71, 0, low + .05, stem)
      vertex(direction, length * .61, .011, low + .058, leaf)
      vertex(direction, length, 0, low + .025 + random() * .051, leaf)
      for (const index of [0,1,2,0,2,3,1,4,2,2,4,3]) faces.push(start + index)
    }
  }
  for (let floret = 0; floret < 82; floret++) {
    const start = vertices.length / 3
    const amount = floret / 82
    const angle = floret * 2.4 + random() * .3
    const level = .329 + amount * .291
    const reach = .036 * (1 - .83 * amount ** 1.6)
    const width = reach * .42
    const purple = new Color('#864ddd').lerp(new Color('#f2c9ff'), amount * .96)
    const pale = purple.clone().lerp(new Color('#fff2c9'), .64)
    vertex(angle, 0, 0, level, purple)
    vertex(angle, reach * .73, -width, level - .004, purple)
    vertex(angle, reach, 0, level + .002, pale)
    vertex(angle, reach * .73, width, level - .004, purple)
    vertex(angle, reach * .61, 0, level + .012, purple)
    vertex(angle, reach * .41, -width, level + .019, purple)
    vertex(angle, reach * .54, 0, level + .023, pale)
    vertex(angle, reach * .41, width, level + .019, purple)
    for (const index of [0,1,2,0,2,3,1,4,2,2,4,3,0,5,4,5,6,4,6,7,4,4,7,0]) faces.push(start + index)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.setIndex(faces)
  geometry.computeVertexNormals()
  return batch(scene, geometry, foliage(new MeshStandardMaterial({ vertexColors: true, roughness: .83 }), breeze))
}
