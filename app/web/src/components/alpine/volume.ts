import {
  Data3DTexture, LinearFilter, Mesh, PlaneGeometry, RedFormat, RepeatWrapping,
  Scene, ShaderMaterial, Vector2, WebGLRenderTarget, type DirectionalLight,
  type OrthographicCamera, type PerspectiveCamera, type Texture, type WebGLRenderer,
} from 'three'
import { seeded } from './geometry.ts'

const integrate = `
  varying vec2 sampleUv;
  varying vec3 ray;
  uniform vec3 eye;
  uniform vec2 clip;
  uniform sampler2D depths;
  uniform sampler2D mirrorDepths;
  uniform sampler2DShadow sunDepth;
  uniform mat4 toLight;
  uniform sampler3D field;
  uniform float seconds;
  uniform float density;

  float viewDepth(float sampleDepth) {
    return clip.x * clip.y / (clip.y + (clip.x - clip.y) * sampleDepth);
  }

  float mist(vec3 place) {
    vec3 wind = vec3(seconds * .068, 0., seconds * .017);
    vec3 coord = (place - wind) * vec3(.086, .26, .135);
    float bank = textureLod(field, coord / 64., 0.).r;
    float wisp = textureLod(field, (coord.zxy * 3.17 + wind * .22) / 64., 0.).r;
    float billow = smoothstep(.24, .8, bank * .7 + wisp * .3);
    float height = max(0., place.y);
    float valley = smoothstep(-7., 27., -place.z);
    float ground = exp(-height * 1.65) * (.009 + .067 * billow);
    float suspended = exp(-height * .215) * (.007 + .012 * billow);
    return density * (.00048 + (.078 + .922 * valley) * (ground + suspended));
  }

  float incident(vec3 place) {
    vec3 projected = (toLight * vec4(place, 1.)).xyz;
    vec3 margin = min(projected, 1. - projected);
    float coverage = smoothstep(0., .055, min(min(margin.x,margin.y), margin.z));
    float lit = texture(sunDepth, projected - vec3(0., 0., .00023));
    vec3 cloudPlane = vec3(projected.xy * vec2(.67,.33), .43);
    cloudPlane.x -= seconds * .00047;
    float breaks = textureLod(field, cloudPlane, 0.).r;
    float gaps = textureLod(field, cloudPlane * vec3(3.8, 2.8, 1.3), 0.).r;
    float transmission = .05 + .95 * smoothstep(.445, .61, mix(breaks, gaps, .21));
    return transmission * mix(.68, lit, coverage);
  }

  void main() {
    if (density <= .0) {
      gl_FragColor = vec4(0.);
      return;
    }
    float opaque = viewDepth(texture2D(depths, sampleUv).x);
    float surface = -eye.y / min(-.0001, ray.y);
    bool onWater = surface < opaque && surface < 100.;
    float reflected = viewDepth(texture2D(mirrorDepths, vec2(sampleUv.x, 1. - sampleUv.y)).x);
    float crossing = (onWater ? surface : opaque) * length(ray);
    float endPoint = onWater ? max(crossing, reflected * length(ray)) : crossing;
    float span = min(85., endPoint) / float(MARCH_STEPS);
    vec3 direction = normalize(ray);
    float dither = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711,.00584))));
    vec4 integrated = vec4(0.);
    for (int index = 0; index < MARCH_STEPS; ++index) {
      float distance = (float(index) + dither) * span;
      vec3 position = eye + direction * distance;
      position.y = abs(position.y);
      float opacity = 1. - exp(-span * mist(position));
      vec2 radiance = vec2(1., incident(position)) * opacity;
      if (distance < crossing) integrated.xy += radiance * (1. - integrated.x);
      else integrated.zw += radiance * (1. - integrated.z);
    }
    gl_FragColor = integrated;
  }
`

export const scatter = `
  uniform sampler2D volume;
  uniform float shafts;

  vec4 volumeAt(float depth) {
    vec2 resolution = vec2(textureSize(volume, 0));
    vec2 pixel = sampleUv * resolution - .5;
    vec2 base = (floor(pixel) + .5) / resolution;
    vec2 fraction = fract(pixel);
    vec4 sampleSum = vec4(0.);
    float total = .0;
    for (int index = 0; index < 4; ++index) {
      vec2 offset = vec2(index % 2, index / 2);
      vec2 coord = base + offset / resolution;
      float error = (distanceAt(coord) - depth) * 12. / max(depth, 1.);
      vec2 weight = mix(1. - fraction, fraction, offset);
      float combined = weight.x * weight.y / (1. + error * error);
      sampleSum += texture2D(volume, coord) * combined;
      total += combined;
    }
    return sampleSum / max(.000001, total);
  }

  vec3 throughMist(vec3 color, vec3 direction, vec2 integrated) {
    float cosine = dot(direction, sun);
    const float forward = .77;
    float phase = (1. - forward * forward) / pow(1. + forward * forward - 2. * forward * cosine, 1.5);
    vec3 diffuse = mix(vec3(.16,.246,.32), vec3(.34,.404,.45), max(0., cosine));
    vec3 beams = vec3(1., .654, .303) * (.19 + .22 * phase) * shafts;
    return mix(color, diffuse, integrated.x) + beams * integrated.y;
  }
`

function makeField() {
  const random = seeded(98142)
  const values = new Uint8Array(64 ** 3)
  for (let index = 0; index < values.length; index++) values[index] = Math.floor(random() * 256)
  const field = new Data3DTexture(values, 64, 64, 64)
  field.format = RedFormat
  field.wrapS = field.wrapT = field.wrapR = RepeatWrapping
  field.minFilter = field.magFilter = LinearFilter
  field.needsUpdate = true
  return field
}

export function createVolume(renderer: WebGLRenderer, camera: PerspectiveCamera, screen: OrthographicCamera,
  light: DirectionalLight, shore: WebGLRenderTarget, mirror: WebGLRenderTarget, vertexShader: string, compact: boolean) {
  const target = new WebGLRenderTarget(1, 1, { type: shore.texture.type, depthBuffer: false })
  const scene = new Scene()
  const field = makeField()
  const sunDepth = { value: null as Texture | null }
  const seconds = { value: -1 }
  const density = { value: 1 }
  const pass = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    defines: { MARCH_STEPS: compact ? 32 : 88 },
    vertexShader, fragmentShader: integrate, depthWrite: false, depthTest: false,
    uniforms: {
      eye: { value: camera.position }, toWorld: { value: camera.matrixWorld }, toView: { value: camera.projectionMatrixInverse },
      clip: { value: new Vector2(camera.near, camera.far) }, toLight: { value: light.shadow.matrix },
      depths: { value: shore.depthTexture }, mirrorDepths: { value: mirror.depthTexture },
      field: { value: field }, seconds, density, sunDepth,
    },
  }))
  scene.add(pass)
  function resize(width: number, height: number) {
    const factor = compact ? .32 : .5
    target.setSize(Math.ceil(width * factor), Math.ceil(height * factor))
  }
  function draw(time: number, moved: boolean, amount: number) {
    if (!moved && density.value === amount && (amount === 0 || time - seconds.value < (compact ? .25 : .125))) return
    seconds.value = time
    density.value = amount
    sunDepth.value = light.shadow.map!.depthTexture
    renderer.setRenderTarget(target)
    renderer.render(scene, screen)
    renderer.setRenderTarget(null)
  }
  function dispose() {
    field.dispose()
    target.dispose()
    pass.material.dispose()
    pass.geometry.dispose()
  }
  return { texture: target.texture, resize, draw, dispose, prepare: () => renderer.compileAsync(scene, screen) }
}
