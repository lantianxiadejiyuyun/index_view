import {
  Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial,
  PointLight, Scene, TorusGeometry, type Material,
} from 'three'
import { batch, cord, scanned, seeded, terrain, timber, type Point, type SurfaceMaps } from './geometry.ts'

export function buildDock(scene: Scene, maps: SurfaceMaps) {
  const dock = timber(scene, maps)
  const random = seeded(672)
  const hemp = new MeshStandardMaterial({ color: '#c19a6c', bumpMap: maps.stone, bumpScale: .005, roughness: 1 })
  const coils = batch(scene, new TorusGeometry(.081, .013, 9, 32), hemp)
  const bolts = batch(scene, new CylinderGeometry(.013, .014, .007, 8),
    new MeshStandardMaterial({ color: '#485054', roughness: .56, metalness: .74 }))
  for (let row = 0; row < 38; row++) {
    const depth = .75 + row * .173
    dock.box([5.48, .32, depth], [1.96 + random() * .035, .105, .164], '#ac7b53')
    for (const across of [4.74, 6.22]) {
      for (const offset of [-.037, .037]) bolts.add([across, .373, depth + offset], [1, 1, 1], '#ddd2c1')
    }
  }
  for (const across of [4.63, 6.33]) {
    dock.box([across, .203, 3.91], [.13, .23, 6.57], '#593828')
    for (const depth of [1.14, 3.05, 4.96, 7.02]) {
      const end = depth === 7.02 ? .95 : .84 + random() * .16
      dock.beam([across, -.55, depth], [across, end, depth], .158, '#896249', true)
      for (let coil = 0; coil < 5; coil++) {
        coils.add([across, end - .08 - coil * .026, depth], [1, 1, 1], '#fff3e3', [1.56, 0, .018 * random()])
      }
    }
    const metal = '#31373a'
    dock.iron([across, .962, 7.02], [.26, .073, .26], metal)
    dock.iron([across, 1.269, 7.02], [.285, .045, .285], metal)
    for (let row = 0; row < 5; row++) {
      const width = .29 - row * .046
      dock.iron([across, 1.304 + row * .02, 7.02], [width, .026, width], '#4e4741')
    }
    for (const side of [-.098, .098]) for (const back of [-.098, .098]) {
      dock.iron([across + side, 1.12, 7.02 + back], [.021, .278, .021], metal)
    }
    dock.iron([across, 1.094, 7.02], [.224, .014, .224], '#a27445')
    dock.bulb([across, 1.125, 7.02], .139, .219, .95)
    const lantern = new PointLight('#ffae56', 1.75, 2.3)
    lantern.position.set(across, 1.122, 7.02)
    scene.add(lantern)
  }
  cord(scene, [[4.63,.823,7.02],[4.23,.565,7.07],[3.52,.357,7.1],[2.67,.475,6.86]], .019, hemp)
  cord(scene, [[6.33,.821,7.04],[6.4,.891,7.17],[6.33,.74,7.14]], .018, hemp)
  bolts.finish()
  coils.finish()
  dock.finish()
  lifeRing(scene, hemp)
  canoe(scene, maps)
}

function lifeRing(scene: Scene, hemp: Material) {
  const ring = new Mesh(new TorusGeometry(.225, .059, 24, 84),
    new MeshStandardMaterial({ color: '#d94214', roughness: .48 }))
  ring.castShadow = ring.receiveShadow = true
  const band = new TorusGeometry(.225, .061, 24, 16, .38)
  const white = new MeshStandardMaterial({ color: '#f1e6ce', roughness: .35 })
  const outline: Point[] = []
  for (let index = 0; index < 4; index++) {
    const strip = new Mesh(band, white)
    strip.rotation.z = index * Math.PI / 2 + .59
    ring.add(strip)
  }
  for (let index = 0; index <= 40; index++) {
    const angle = index * Math.PI / 20
    const radius = .283 + .049 * Math.cos(2 * angle) ** 2
    outline.push([radius * Math.cos(angle), radius * Math.sin(angle), 0])
  }
  cord(ring, outline, .009, hemp)
  ring.position.set(6.33, .649, 7.157)
  ring.rotation.set(-.13, -.18, .12)
  scene.add(ring)
}

function canoe(scene: Scene, maps: SurfaceMaps) {
  const boat = new Group()
  const ribs = timber(boat, maps)
  const point = (along: number, across: number, inset = 0): Point => {
    const width = Math.sin(Math.PI * along) ** .78
    const rise = (2 * along - 1) ** 4
    const curve = 1 - Math.cos(across * Math.PI / 2)
    return [
      (along - .5) * (3.72 + curve * .23 - inset),
      -.165 + .38 * rise + (.433 - .15 * rise) * curve + inset * .36,
      Math.sin(across * Math.PI / 2) * width * (.49 - inset),
    ]
  }
  const red = new MeshPhysicalMaterial({
    color: '#a62d18', clearcoat: .84, clearcoatRoughness: .17, roughness: .43, roughnessMap: maps.stone,
  })
  const lining = scanned(maps, 'timber')
  lining.color = new Color('#e7aa63').multiplyScalar(1.63)
  const hull = new Mesh(terrain(84, 32, (along, across) => point(along, 1 - 2 * across)), red)
  const inner = new Mesh(terrain(84, 32, (along, across) => point(along, 2 * across - 1, .026)), lining)
  hull.castShadow = hull.receiveShadow = inner.receiveShadow = true
  boat.add(hull, inner)
  const paint = new MeshStandardMaterial({ color: '#f9dfac', side: DoubleSide, roughness: .32 })
  for (const side of [-1, 1]) {
    const stripe = terrain(84, 2, (along, across) => point(along, side * (.826 + across * .062), -.003))
    boat.add(new Mesh(stripe, paint))
    for (let index = 0; index < 44; index++) {
      ribs.beam(point(index / 44, side), point((index + 1) / 44, side), .047, '#e9a85b')
    }
    for (let index = 2; index < 15; index++) {
      const across = index / 16
      for (let part = 0; part < 7; part++) {
        ribs.beam(point(across, part / 7 * side, .04), point(across, (part + 1) / 7 * side, .04), .022, '#b67c4e')
      }
    }
  }
  for (const seat of [-.91, .04, .91]) {
    const width = seat === .04 ? .929 : .73
    for (const offset of [-.074, .074]) ribs.box([seat + offset, .203, 0], [.141, .046, width], '#ce9054')
  }
  for (let plank = -2; plank <= 2; plank++) ribs.box([0, .04, plank * .11], [2.53, .04, .101], '#b07243')
  ribs.beam([-.82, .353, -.51], [.97, .31, .55], .043, '#dd924a', true)
  ribs.beam([-.92, .353, -.43], [-.79, .353, -.638], .051, '#cd8646', true)
  ribs.box([.89, .309, .51], [.59, .033, .178], '#edb668', [.22, -.531, 0])
  ribs.iron([-1.878,.474,0], [.073, .052, .073], '#9b774d')
  ribs.finish()
  boat.position.set(3.17, 0, 5)
  boat.rotation.y = 1.3
  scene.add(boat)
}
