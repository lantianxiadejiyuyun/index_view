import {
  BoxGeometry, Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial,
  PointLight, Scene,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { batch, cord, scanned, seeded, terrain, timber, type Point, type SurfaceMaps } from './geometry.ts'
import { buildDock } from './dock.ts'

const lodge = { east: 4.62, depth: -4.7, rotation: .17 }

export function underDeck(east: number, depth: number) {
  const across = east - lodge.east
  const along = depth - lodge.depth
  const localX = across * Math.cos(lodge.rotation) - along * Math.sin(lodge.rotation)
  const localZ = across * Math.sin(lodge.rotation) + along * Math.cos(lodge.rotation)
  return Math.abs(localX) < 3.37 && localZ > -2.68 && localZ < 4.25
}

export function buildShore(scene: Scene, maps: SurfaceMaps) {
  const cabin = new Group()
  const wood = timber(cabin, maps)
  const { box, beam, iron, bulb, finish } = wood
  const pane = new MeshStandardMaterial({
    transparent: true, opacity: .22, color: '#6c8999', metalness: .82,
    envMapIntensity: 2.8, roughness: .07, depthWrite: false, side: DoubleSide,
  })
  const glass = batch(cabin, new BoxGeometry(), pane, false)
  const frame = '#53342b'
  const trim = '#e6ac70'
  const roof = '#283944'
  const random = seeded(251)

  box([0, 1.37, -2.36], [5.4, 2.74, .16], '#9d5831')
  box([0, 2.67, 0], [5.45, .18, 4.8], '#945b39')
  for (let row = 0; row < 19; row++) {
    const level = .075 + row * .142
    for (const side of [-1, 1]) {
      if (row < 5 || row > 15) box([side * 1.6, level, 2.36], [2.2, .14, .12], '#b0693e')
      else {
        box([side * 2.48, level, 2.36], [.45, .14, .12], '#b0693e')
        box([side * .65, level, 2.36], [.34, .14, .12], '#b0693e')
      }
      if (row < 7 || row > 14) box([side * 2.71, level, 0], [.12, .14, 4.72], '#a75c36')
      else {
        for (const depth of [-2.12, -.705, .705, 2.12]) {
          box([side * 2.71, level, depth], [.12, .14, .56], '#a75c36')
        }
      }
    }
  }
  box([0, 2.46, 2.36], [1.18, .53, .15], frame)
  for (let col = -15; col <= 15; col++) {
    const height = 2.63 - Math.abs(col) * .168 * .96
    box([col * .168, 2.7 + height / 2, -2.34], [.167, height, .14], '#bc7646')
  }
  iron([0, 5.555, 0], [.26, .126, 6.05], '#454848')
  box([0, 5.21, 0], [.24, .22, 5.91], frame)
  for (const side of [-1, 1]) {
    const pitch = Math.atan(.96) * -side
    box([side * 1.21, 4.033, 2.386], [3.36, .365, .166], '#a46237', [0, 0, pitch])
    box([side * 2.27, 2.897, 2.38], [.45, .27, .16], frame)
    box([side * 1.58, 3.92, 0], [4.4, .16, 5.82], frame, [0, 0, pitch])
    for (let index = 0; index < 16; index++) {
      const depth = -2.7 + index * .36
      iron([side * 1.59, 4.033, depth], [4.48, .078, .36],
        new Color(roof).multiplyScalar(.86 + random() * .25), [0, 0, pitch])
    }
    for (let index = 0; index <= 16; index++) {
      const depth = -2.88 + index * .36
      iron([side * 1.59, 4.098, depth], [4.49, .072, .032], '#526067', [0, 0, pitch])
      if (index % 2 === 0) box([side * 2.89, 2.52, depth], [.58, .12, .098], frame, [0, 0, pitch])
    }
    iron([side * 3.17, 2.415, 0], [.13, .11, 5.88], '#324447')
    iron([side * 3.07, 1.22, -2.33], [.078, 2.4, .078], '#415258')
    for (const depth of [-1.74, -.6, .6, 1.74]) {
      beam([side * 2.73, 2.16, depth], [side * 3.06, 2.48, depth], .1, frame)
    }
    for (const depth of [-2.92, 2.92]) {
      box([side * 1.58, 3.92, depth], [4.51, .27, .14], trim, [0, 0, pitch])
      box([side * 1.58, 4.045, depth], [4.56, .065, .18], frame, [0, 0, pitch])
    }
    for (const depth of [-2.4, 2.4]) box([side * 2.68, 1.33, depth], [.19, 2.7, .19], frame)
    box([side * 2.73, 2.54, 0], [.16, .21, 5.7], frame)
    for (const depth of [-1.41, 0, 1.41]) {
      for (const offset of [-.49, .49]) box([side * 2.792, 1.56, depth + offset], [.12, 1.48, .12], frame)
      for (const level of [.89, 2.21]) box([side * 2.792, level, depth], [.12, .14, 1.08], frame)
      glass.add([side * 2.805, 1.56, depth], [.04, 1.24, .87], '#fff6e4')
      box([side * 2.84, 1.56, depth], [.06, 1.38, .056], frame)
      box([side * 2.84, 1.68, depth], [.06, .055, 1.1], frame)
      box([side * 2.86, .83, depth], [.22, .085, 1.22], trim)
    }
    const center = side * 1.52
    for (const offset of [-.8, .8]) box([center + offset, 1.54, 2.43], [.11, 1.72, .15], frame)
    for (const level of [.76, 2.31]) box([center, level, 2.43], [1.7, .15, .15], frame)
    glass.add([center, 1.53, 2.505], [1.51, 1.46, .04], '#fffbf1')
    for (const offset of [-.26, .26]) {
      box([center + offset, 1.53, 2.558], [.05, 1.53, .069], frame)
    }
    box([center, 1.8, 2.55], [1.63, .063, .065], frame)
    box([center, .69, 2.54], [1.85, .09, .34], trim)
    const loft = terrain(1, 1, (across, along) => [
      side * (.06 + 2.02 * across), 2.91 + 2.08 * (1 - across) * along, 2.42,
    ])
    const loftWindow = new Mesh(loft, pane)
    cabin.add(loftWindow)
    beam([side * .07, 4.99, 2.51], [side * 2.25, 2.88, 2.51], .14, frame)
    for (const offset of [.67, 1.23, 1.8]) {
      const height = 2.12 - offset * .98
      box([side * offset, 2.89 + height / 2, 2.5], [.073, height, .12], frame)
    }
  }
  box([0, 3.51, 2.52], [3.31, .085, .12], frame)
  box([0, 3.93, 2.53], [.22, 2.7, .24], frame)
  box([0, 2.78, 2.55], [5.7, .22, .22], frame)
  for (const side of [-1, 1]) {
    box([side * .453, 1.11, 2.44], [.19, 2.22, .15], '#462823')
    box([side * .191, .49, 2.53], [.3, .69, .06], '#824321')
  }
  box([0, .49, 2.44], [.75, .99, .15], '#462823')
  box([0, 2.12, 2.44], [.76, .16, .15], '#462823')
  glass.add([0, 1.51, 2.53], [.72, 1.06, .055], '#ffcd9a')
  box([0, 1.51, 2.58], [.058, 1.12, .06], frame)
  box([0, 1.45, 2.58], [.76, .055, .06], frame)
  iron([.4, 1, 2.59], [.075, .12, .1], '#e2ad60')
  const chimney = batch(cabin, new RoundedBoxGeometry(1, 1, 1, 2, .055), new MeshStandardMaterial({
    map: maps.stone, bumpMap: maps.stone, bumpScale: .015, roughness: .95,
  }))
  for (let row = 0; row < 13; row++) {
    for (const side of [-1, 1]) {
      const offset = row % 2 ? .146 : 0
      chimney.add([1.62 + offset * side, 4 + row * .159, -.7 + (.146 - offset) * side],
        [offset ? .288 : .59, .158, offset ? .59 : .288], new Color('#9d8371').multiplyScalar(.6 + random() * .7))
    }
  }
  chimney.finish()
  iron([1.62, 4.1, -.7], [.73, .46, .8], roof, [0, 0, -.76])
  iron([1.62, 6.055, -.7], [.69, .11, .68], roof)
  for (const across of [-.223, .223]) for (const depth of [-.223, .223]) {
    iron([1.62 + across, 6.2, -.7 + depth], [.045, .23, .045], '#374854')
  }
  iron([1.62, 6.35, -.7], [.72, .075, .73], roof)

  for (let row = 0; row < 34; row++) box([0, -.07, -2.5 + row * .2], [6.55, .14, .192], '#a86b41')
  box([0, -.22, 4.09], [6.63, .26, .17], frame)
  iron([0, 2.49, 3.28], [6.44, .14, 2.04], roof, [.19, 0, 0])
  box([0, 2.22, 4.26], [6.49, .16, .14], '#bb804c')
  for (const side of [-1, 1]) {
    for (const offset of [.76, 2.94]) {
      box([side * offset, 1.11, 3.97], [.17, 2.32, .17], frame)
      beam([side * offset, 1.76, 3.97], [side * (offset + (offset > 2 ? -.43 : .43)), 2.2, 3.97], .11, trim)
    }
    box([side * 1.86, .88, 4], [2.28, .105, .16], trim)
    box([side * 1.86, .25, 4], [2.28, .085, .12], frame)
    for (let bar = 0; bar < 12; bar++) box([side * (.92 + bar * .168), .56, 4], [.059, .61, .064], frame)
    for (const depth of [-1.9, .8, 2.52, 3.95]) {
      beam([side * 3, -1.55, depth], [side * 3, -.08, depth], .31, frame, true)
    }
  }
  for (const across of [-.59, .59]) {
    beam([across, -.19, 4.04], [across, -.95, 5.57], .16, frame)
    beam([across, -1.64, 4.03], [across, -.27, 4.03], .2, frame, true)
  }
  for (let step = 0; step < 5; step++) {
    const level = -.16 - step * .156
    box([0, level, 4.26 + step * .29], [1.58, .14, .34], '#ac714a')
    box([0, level + .038, 4.42 + step * .29], [1.61, .055, .06], '#daa06b')
  }
  const wire: Point[] = []
  for (let index = 0; index <= 24; index++) {
    const across = (index - 12) * .245
    const level = 2.14 - Math.abs(Math.sin(index * Math.PI / 8)) * .21
    wire.push([across, level, 4.22])
    iron([across, level - .034, 4.22], [.04, .066, .04], '#291e18')
    bulb([across, level - .09, 4.22], .054, .08, .42)
  }
  cord(cabin, wire, .009, new MeshStandardMaterial({ color: '#332721' }))
  furnish(cabin, wood, maps)
  for (let edge = -8; edge <= 8; edge++) {
    iron([edge * .386, 2.57, 3.28], [.024, .072, 2.09], '#76828a', [.19, 0, 0])
  }
  glass.finish()
  finish()
  cabin.rotation.y = lodge.rotation
  cabin.position.set(lodge.east, 1.14, lodge.depth)
  scene.add(cabin)

  buildDock(scene, maps)
}

function furnish(cabin: Group, wood: ReturnType<typeof timber>, maps: SurfaceMaps) {
  const { box, iron, beam, bulb } = wood
  const random = seeded(551)
  const fabric = batch(cabin, new RoundedBoxGeometry(1, 1, 1, 3, .13),
    new MeshStandardMaterial({ roughness: .94 }))
  const leaf = terrain(8, 12, (across, along) => [
    across - .5, .38 * Math.sin(along * 3.4) + Math.abs(across - .5) * .31, along,
  ])
  const uv = leaf.getAttribute('uv')
  for (let index = 0; index < uv.count; index++) {
    const width = uv.getX(index) - .5
    const length = 1 - uv.getY(index)
    uv.setXY(index, (299 + length * 86 - width * 9) / 1024, .5 + (45 + length * 17 + width * 46) / 1024)
  }
  const wax = scanned(maps, 'understory')
  wax.side = DoubleSide
  wax.roughness = .72
  wax.normalScale.set(.7, -.7)
  wax.alphaTest = .3
  wax.alphaToCoverage = true
  const leaves = batch(cabin, leaf, wax)
  const terracotta = batch(cabin, new CylinderGeometry(.5, .36, 1, 24),
    new MeshStandardMaterial({ roughness: .86 }))

  function plant(across: number, level: number, depth: number, size: number) {
    terracotta.add([across, level + size * .19, depth], [size * .45, size * .38, size * .45], '#b65c36')
    terracotta.add([across, level + size * .37, depth], [size * .49, size * .065, size * .49], '#d28459')
    terracotta.add([across, level + size * .402, depth], [size * .43, size * .011, size * .43], '#35261a')
    for (let index = 0; index < 27; index++) {
      const angle = index * 2.4
      const reach = size * (.075 + .28 * random())
      const top: Point = [across + Math.sin(angle) * reach, level + size * (.57 + random() * .45), depth + Math.cos(angle) * reach]
      beam([across, level + size * .37, depth], top, .014, '#425425', true)
      leaves.add(top, [size * .19, size * .18, size * .37], random() > .4 ? '#b6cf97' : '#f3ea95',
        [.14 - random() * 1.36, angle, .17 * Math.sin(angle)])
      if (index % 2 === 0) {
        leaves.add(top, [size * .125, size * .12, size * .24], '#cee485', [-.21, angle + 1.86, -.32])
      }
    }
  }
  plant(-2.15, 0, 1.52, 1.57)
  plant(2.46, 0, 3.61, .93)
  plant(-2.44, 0, 3.64, .61)
  plant(.75, 2.78, 1.17, .67)

  const colors = ['#294350', '#885345', '#b8915e', '#bb7333', '#537364']
  for (const across of [-1.12, 0, 1.12, 2.24]) box([across, 1.27, -1.82], [.08, 2.5, .5], '#693d27')
  for (let row = 0; row < 6; row++) {
    const level = .1 + row * .39
    box([.56, level, -1.82], [3.45, .06, .5], '#aa7043')
    for (let book = 0; book < 34; book++) {
      if (book % 11 === 0 || random() < .14) continue
      const height = .17 + random() * .16
      fabric.add([-1.12 + book * .1, level + height / 2 + .03, -1.78], [.089, height, .35], colors[book % colors.length]!)
    }
  }
  fabric.add([1.43, .44, .23], [2.31, .39, .97], '#768475')
  fabric.add([1.43, .89, -.15], [2.35, .78, .29], '#657169')
  for (const side of [-1, 1]) {
    fabric.add([1.43 + side * 1.01, .58, .21], [.29, .68, 1.06], '#68776d')
    fabric.add([1.43 + side * .59, .91, .15], [.54, .57, .23], side < 0 ? '#efd8a2' : '#bc5033', [-.34, 0, side * .25])
    box([side * 1.61, .79, 3.34], [.78, .83, .09], '#854825', [-.11, 0, 0])
    for (const offset of [-.31, .31]) {
      for (const depth of [3.39, 3.82]) box([side * 1.61 + offset, .34, depth], [.065, .68, .07], '#a85d33')
      box([side * 1.61 + offset, .68, 3.58], [.095, .054, .66], '#dc9b56')
    }
    fabric.add([side * 1.61, .483, 3.62], [.66, .084, .49], '#edd09a')
    fabric.add([side * 1.61, .819, 3.47], [.55, .58, .14], side < 0 ? '#325663' : '#c76f43', [-.24, 0, .03])
  }
  box([-.33, 2.9, .42], [2.17, .29, 2.18], '#6b452d')
  fabric.add([-.33, 3.1, .42], [2.11, .22, 2.09], '#d5bf90')
  fabric.add([-.33, 3.21, .93], [2.14, .11, 1.11], '#445d63')
  for (const across of [-.79, .19]) fabric.add([across, 3.33, -.16], [.85, .24, .56], '#ffecc9')

  const shade = batch(cabin, new CylinderGeometry(.32, .5, 1, 32, 1, true),
    new MeshStandardMaterial({ emissive: '#ff9940', emissiveIntensity: .76, side: DoubleSide }))
  for (const [across, height, depth, ceiling] of [[-.94, 1.78, 1.08, 2.64], [1.62, 1.85, 1.32, 2.64], [-.23, 4.05, 1.08, 5.19]] as const) {
    iron([across, (height + ceiling) / 2, depth], [.023, ceiling - height, .023], '#654021')
    shade.add([across, height, depth], [.54, .27, .54], '#faab63')
    bulb([across, height - .123, depth], .132, .16, .93)
    const light = new PointLight('#ffab50', 11, height > 3 ? 2.5 : 4)
    light.position.set(across, height - .165, depth)
    cabin.add(light)
  }
  fabric.finish()
  shade.finish()
  terracotta.finish()
  leaves.finish()
}
