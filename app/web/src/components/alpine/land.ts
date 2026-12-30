import {
  Color, DoubleSide, Float32BufferAttribute, IcosahedronGeometry,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Scene,
} from 'three'
import { batch, scanned, seeded, terrain, type SurfaceMaps } from './geometry.ts'
import { addNature, type loadNature } from './nature.ts'
import { underDeck } from './lodge.ts'
import { foliage, type Breeze } from './foliage.ts'
import { conifers } from './conifers.ts'

function mountainRange(scene: Scene, maps: SurfaceMaps, compact: boolean) {
  const image = maps.ridge.image as ImageBitmap
  const canvas = document.createElement('canvas')
  const columns = compact ? 512 : 830
  const rows = columns / 2
  canvas.width = columns + 1
  canvas.height = rows + 1
  const context = canvas.getContext('2d')!
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
  let index = 0
  const mountain = terrain(columns, rows, (across, along) => {
    const elevation = pixels[index++ * 4]! / 255 * 51
    return [across * 290 - 145, elevation - .6, along * 145 - 174]
  })
  const stone = new MeshBasicMaterial({ map: maps.granite, fog: false })
  stone.onBeforeCompile = shader => {
    shader.uniforms.rock = { value: maps.stone }
    shader.vertexShader = 'varying vec3 peak;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n peak = position;')
    shader.fragmentShader = 'uniform sampler2D rock; varying vec3 peak;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      vec3 grain = texture2D(rock, peak.xy * .096 + peak.z * .013).rgb;
      diffuseColor.rgb *= .81 + grain * .42;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.375,.451,.494), .59*exp(-max(peak.y,0.)*.128));
    `)
  }
  scene.add(new Mesh(mountain, stone))
}

function relief(across: number, depth: number) {
  const ripple = Math.sin(across * 1.9 + depth * .48) * .128
    + Math.sin(across * 1.34 - depth * 2.1) * .065 + Math.cos(across * 4.43 + depth * 2.92) * .048
  const undulation = Math.sin(across * .48 + depth * .32) * .48 + .34 * Math.sin(across * .9 - depth * .71)
  const peninsula = Math.hypot((across - 8.4) * .84, depth + 6.8)
  const lodge = Math.min(.76, (7.9 - peninsula) * .6)
  const west = -across - 16 - Math.sin(depth * .34) * 3.6 + 4.2 * Math.exp(-((depth - 9) ** 2) / 12)
  const east = across - 14 + Math.cos(depth * .4) * 2.5
  const far = -depth - 32 - Math.sin(across * .23) * 3.5
  const slope = 8.2 * Math.tanh(Math.max(east * .33, west * .39, far * .124) / 8.2)
  const point = Math.min(.56, (3.45 - Math.hypot(across + 8.4, depth - 11.7)) * .52)
  const ground = Math.max(lodge, slope + undulation * .7, point)
  return ground + ripple + Math.max(0, ground - .9) * (.3 * undulation + .13 * Math.sin(depth * .55))
}

function shore(scene: Scene, maps: SurfaceMaps) {
  const mesh = terrain(360, 360, (across, along) => {
    const horizontal = (across - .5) * 92
    const depth = along * 94 - 72
    return [horizontal, Math.max(-4, relief(horizontal, depth)), depth]
  })
  const random = seeded(12)
  const positions = mesh.getAttribute('position')
  const tint = []
  for (let index = 0; index < positions.count; index++) {
    const height = positions.getY(index)
    const color = new Color(height > .34 ? '#aeba78' : '#c1b99e')
    if (height > 1.2) color.lerp(new Color('#243e34'), Math.min((height - 1.2) * .32, 1))
    color.multiplyScalar(.58 + random() * .6)
    tint.push(...color.toArray())
    mesh.getAttribute('uv').setXY(index, positions.getX(index) * .24, positions.getZ(index) * .24)
  }
  mesh.setAttribute('color', new Float32BufferAttribute(tint, 3))
  const forestFloor = scanned(maps, 'ground')
  forestFloor.vertexColors = true
  const ground = new Mesh(mesh, forestFloor)
  ground.castShadow = true
  ground.receiveShadow = true
  scene.add(ground)
}

function shorelineDetails(scene: Scene, maps: SurfaceMaps, breeze: Breeze) {
  const random = seeded(43)
  const boulder = new IcosahedronGeometry(1, 1)
  const vertices = boulder.getAttribute('position')
  for (let index = 0; index < vertices.count; index++) {
    const across = vertices.getX(index)
    const height = vertices.getY(index)
    const depth = vertices.getZ(index)
    const noise = Math.sin(across * 18 + height * 15 - depth * 23)
    vertices.setXYZ(index, across + .12 * noise, Math.min(.7, height + .12 * noise), depth - .08 * noise)
  }
  boulder.computeVertexNormals()
  const rocks = batch(scene, boulder, new MeshStandardMaterial({
    map: maps.stone, bumpMap: maps.stone, bumpScale: .078, roughnessMap: maps.stone,
  }))
  const blades = terrain(2, 5, (across, along) => [
    (across - .5) * .027 * (1.01 - along ** 1.7) + along ** 2 * .19,
    along - along ** 3 * .21, Math.abs(across - .5) * .007 + along ** 2 * .08,
  ])
  const grass = batch(scene, blades, foliage(new MeshStandardMaterial({ roughness: .81 }), breeze), false, 12)
  for (let index = 0; index < 9000; index++) {
    const across = random() * 40 - 20
    const depth = random() * 32 - 18
    const level = relief(across, depth)
    if (level < -.36 || level > 2.8 || (across > 4.18 && across < 7 && depth > -2.2)) continue
    if (level < .38 || random() < .05) {
      const size = .046 + Math.pow(random(), 4) * (Math.abs(across) < 13 && depth > -4 ? .089 : .38)
      const color = new Color('#9c998d').multiplyScalar(.45 + random() * .75)
      rocks.add([across, level - .05, depth], [1.35 * size, .85 * size, size], color, [random(), random() * 6, random()])
    } else if (depth > -10 && !underDeck(across, depth)) {
      const shade = new Color(random() < .18 ? '#cd9f56' : '#84984f').multiplyScalar(.43 + random() * .68)
      const height = random() * .28 + .08
      for (let stalk = 0; stalk < 12; stalk++) {
        grass.add([across, level - .04, depth], [.4 + random(), height * (.7 + random() * .5), 1], shade, [random() * .53, stalk * 2.4, random() * .46])
      }
    }
  }
  rocks.finish()
  grass.finish()
}

function timberline(scene: Scene, maps: SurfaceMaps, compact: boolean, breeze: Breeze) {
  const random = seeded(914)
  const pineMaterial = new MeshBasicMaterial({ map: maps.pine, alphaTest: .24, alphaToCoverage: true, side: DoubleSide })
  const pines = Array.from({ length: 6 }, (_, index) => {
    const tree = new PlaneGeometry(1, 1, 4, 3).translate(0, .5, 0)
    const uvs = tree.getAttribute('uv')
    const positions = tree.getAttribute('position')
    for (let vertex = 0; vertex < uvs.count; vertex++) {
      uvs.setX(vertex, (index + uvs.getX(vertex)) / 6)
      const height = positions.getY(vertex)
      positions.setZ(vertex, Math.cos(positions.getX(vertex) * 4.1) * Math.sin(height * 3.14) * .078)
    }
    return batch(scene, tree, pineMaterial, true, 24)
  })

  const forest = conifers(scene, maps, breeze, compact)
  for (const [across, depth, height] of [[.76,-9.6,4],[2.8,-8.2,6.3],[5,-11,8.6],
    [8.4,-9.3,8.2],[10.75,-3,9.5],[10.46,-.76,5.4],[9.56,-.1,3.4],
    [-14.5,7,8.8],[-12.9,8.6,12],[-15.8,-2,9],[-17.3,-5.4,6.1],[-9.7,9.6,5.9]] as const) {
    forest.plant(across, relief(across, depth), depth, height, true)
  }
  const count = compact ? 7400 : 12400
  for (let index = 0; index < count; index++) {
    const across = (random() - .5) * 94
    const depth = random() * 78 - 70
    const level = relief(across, depth)
    if (level < .28 || (depth > -12 && across > -12 && across < 12)) continue
    const clearing = Math.sin(across * .61 + depth * .15) * Math.cos(depth * .47 - across * .14)
    if (clearing < -.52 && random() < .8) continue
    const height = (.74 + random() ** 1.22 * 3.37) * (depth < -29 ? .84 : 1.56) * (1 + .24 * clearing)
    if (depth > -14 && Math.abs(across) < 23) {
      if (index % 2 === 0 || depth < -9) forest.plant(across, level, depth, height, false)
      continue
    }
    const color = new Color('#8fa8b7').lerp(new Color('#f6d8a9'), random() ** 4).multiplyScalar(.61 + random() * .62)
    const variant = pines[index % pines.length]!
    const yaw = random() * 1.36 - .68
    const width = height * (.36 + .18 * random())
    variant.add([across, level - .21, depth], [width, height, width], color, [0, yaw, 0])
    if (depth > -32) variant.add([across, level - .21, depth], [width, height, width], color, [0, yaw + 1.57, 0])
  }
  for (let index = 0; index < 620; index++) {
    const across = (index % 2 ? 1 : -1) * (14.3 + random() * 30)
    const depth = 7.6 + random() * 13
    const level = relief(across, depth)
    if (level < .34) continue
    const height = 1.8 + random() * 5.2
    if (Math.abs(across) < 24) {
      if (index % 4 < 2) forest.plant(across, level, depth, height, index % 47 < 2)
    } else {
      const shade = new Color('#96b1ac').multiplyScalar(.48 + random() * .7)
      const yaw = Math.atan2(-across, 19 - depth) + random() * .67 - .335
      pines[index % pines.length]!.add([across, level - .32, depth], [height * .51, height, 1], shade, [0, yaw, 0])
    }
  }
  forest.finish()
  for (const tree of pines) tree.finish()
}

export function buildLand(scene: Scene, maps: SurfaceMaps, compact: boolean,
  nature: Awaited<ReturnType<typeof loadNature>>, breeze: Breeze) {
  mountainRange(scene, maps, compact)
  shore(scene, maps)
  shorelineDetails(scene, maps, breeze)
  timberline(scene, maps, compact, breeze)
  addNature(scene, maps, nature, relief, compact, breeze)
}
