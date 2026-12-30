import {
  BackSide, DepthTexture, HalfFloatType, Mesh, OrthographicCamera, PerspectiveCamera, Plane,
  PlaneGeometry, Scene, ShaderMaterial, SphereGeometry, UnsignedByteType, Vector2, Vector3,
  WebGLRenderer, WebGLRenderTarget, type DirectionalLight, type Texture,
} from 'three'
import { createVolume, scatter } from './volume.ts'

const skyVertex = `
  varying vec3 direction;
  void main() {
    direction = position;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
    gl_Position.z = gl_Position.w;
  }
`

const skyColor = `
  varying vec3 direction;
  uniform sampler2D grain;
  uniform sampler2D evening;
  uniform vec3 sun;
  float cloud(vec2 place) {
    vec2 cell = floor(place);
    vec2 local = fract(place);
    local = local * local * (3. - 2. * local);
    return texture2D(grain, (cell + local + .5) / 512.).r;
  }
  void main() {
    vec3 ray = normalize(direction);
    float height = max(.0, ray.y);
    float angle = distance(sun, ray);
    vec3 color = mix(vec3(1., .855, .69), vec3(.32, .62, .78), 1. - exp(-height * 4.7));
    color = mix(color, vec3(.11, .34, .59), smoothstep(.24, .83, height));
    vec2 field = (ray.xz / max(.035, height) + 3.) * vec2(1.5, 2.8);
    float cloudiness = 0.;
    float amplitude = .5;
    for (int octave = 0; octave < 6; ++octave) {
      cloudiness += amplitude * cloud(field);
      field = mat2(1.73, 1.11, -1.11, 1.73) * field;
      amplitude *= .51;
    }
    vec3 cloudColor = mix(vec3(1., .898, .808), vec3(.815, .831, .889), smoothstep(.3,.93,cloudiness + height*.38));
    color = mix(color, cloudColor, smoothstep(.46, .75, cloudiness) * smoothstep(.035,.16,height));
    color += vec3(.52,.155,.016) * exp(-angle * 3.15);
    color += vec3(.25,.232,.16) * exp(-angle * 10.);
    color += vec3(.38,.25,.09) * exp(-angle * 16.);
    color += vec3(.34,.32,.64) * (1. - smoothstep(.011, .012, angle));
    vec2 horizon = vec2(fract(atan(ray.z, ray.x) / 6.283185 + .91), .5 + height * .18);
    vec3 atmosphere = texture2D(evening, horizon).rgb;
    vec3 sky = mix(sRGBTransferEOTF(vec4(color, 1.)).rgb, atmosphere, .34);
    sky += vec3(.48,.17,.04) * exp(-angle * 8.);
    gl_FragColor = vec4(sky, 1.);
    #include <colorspace_fragment>
  }
`

const lakeVertex = `
  varying vec2 sampleUv;
  varying vec3 ray;
  uniform mat4 toWorld;
  uniform mat4 toView;
  void main() {
    sampleUv = uv;
    ray = mat3(toWorld) * (toView * vec4(position.xy, 1., 1.)).xyz;
    gl_Position = vec4(position.xy, 0., 1.);
  }
`

const lakeColor = `
  uniform sampler2D shore;
  uniform sampler2D depths;
  uniform sampler2D reflection;
  uniform sampler2D grain;
  uniform vec3 eye;
  uniform vec3 sun;
  uniform vec2 clip;
  uniform vec2 slope;
  uniform float time;
  varying vec3 ray;
  varying vec2 sampleUv;

  float distanceAt(vec2 coord) {
    float depth = texture2D(depths, coord).r;
    return clip.x * clip.y / (clip.y + (clip.x - clip.y) * depth);
  }
  vec3 viewAt(vec2 coord, float distance) {
    return vec3((coord * 2. - 1.) * slope, -1.) * distance;
  }
  float occlusion(vec3 point, vec3 normal) {
    float angle = 6.283 * fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584))));
    vec2 offset = vec2(cos(angle), sin(angle));
    vec2 radius = .18 / (-point.z * slope);
    float blocked = 0.;
    for (int index = 0; index < 12; ++index) {
      vec2 coord = sampleUv + offset * radius * ((float(index) + .6) / 12.);
      vec3 delta = viewAt(coord, distanceAt(coord)) - point;
      float dist = max(length(delta), .001);
      float elevation = max((dot(normal, delta) - .004) / dist - .08, 0.);
      blocked += elevation * (1. - smoothstep(.04,.53,dist));
      offset = mat2(-.7374, .6755, -.6755, -.7374) * offset;
    }
    return 1. - min(.56, blocked * .102);
  }
  ${scatter}
  vec3 lake(vec3 place, float path, vec2 mist) {
    vec2 drift = vec2(time * .0012, time * .0006);
    vec2 waves = texture2D(grain, place.xz * vec2(.003,.012) + drift).rg;
    waves += texture2D(grain, place.xz * vec2(.008,.041) - drift * 1.5).gb * .58;
    waves += texture2D(grain, place.zx * vec2(.113,.014) + drift * 2.1).rb * .24;
    waves -= .91;
    vec3 toward = normalize(-ray);
    vec2 eddy = place.xz - vec2(2.64,6.9);
    float crest = length(eddy);
    waves += .12 * sin(14. * crest - time * 2.) * exp(-crest * 1.25) * eddy;
    float strength = .26 + .74 * smoothstep(.02, .43, toward.y);
    vec2 shift = waves * vec2(.009,.038) * strength;
    vec2 mirrorUv = vec2(sampleUv.x, 1. - sampleUv.y);
    vec3 reflected = texture2D(reflection, clamp(mirrorUv + shift, .001, .999)).rgb;
    reflected = throughMist(reflected, -toward * vec3(1., -1., 1.), mist);
    vec3 normal = normalize(vec3(waves.x * .067, 1., waves.y * .142));
    float rim = pow(1. - max(dot(normal, toward), .0), 3.3);
    float clear = exp(-path * 1.35);
    vec3 bed = texture2D(shore, sampleUv + shift * .48 * smoothstep(.0, .65, path)).rgb;
    vec3 water = mix(vec3(.004,.070,.088), vec3(.011,.162,.148), exp(-path * .39));
    water = mix(water * (.94 + waves.x*.13), bed * vec3(.56,.87,.86), clear);
    vec3 color = mix(water, reflected * vec3(.91,.97,1.), (.29 + .69 * rim) * (1. - .56 * clear));
    float glint = max(dot(reflect(-toward, normal), sun), 0.);
    color += vec3(1.,.69,.25) * (pow(glint, 860.) * 2.9 + pow(glint, 72.) * .16);
    return color;
  }
  void main() {
    float depth = distanceAt(sampleUv);
    vec3 point = viewAt(sampleUv, depth);
    vec3 normal = normalize(cross(dFdx(point), dFdy(point)));
    float surface = -eye.y / min(ray.y, -.0001);
    vec4 mist = volumeAt(depth);
    vec3 color = texture2D(shore, sampleUv).rgb;
    if (surface < depth && surface < 100.) {
      color = lake(eye + ray * surface, (depth - surface) * length(ray), mist.zw);
    } else if (depth < 48.) {
      color *= occlusion(point, normal);
    }
    color = throughMist(color, normalize(ray), mist.xy);
    vec2 edge = sampleUv - .5;
    color *= (1.085 - .42 * dot(edge, edge));
    color = max(vec3(0.), color - vec3(.003,.002,.001));
    vec3 highlight = max(color - .65, vec3(0.));
    color = min(color, vec3(.65)) + .35 * (1. - exp(-highlight / .35));
    gl_FragColor = vec4(color, 1.);
    #include <colorspace_fragment>
  }
`

export function lakeSurface(world: Scene, renderer: WebGLRenderer, camera: PerspectiveCamera,
  sunlight: DirectionalLight, grain: Texture, evening: Texture, compact: boolean) {
  const sun = sunlight.position.clone().normalize()
  const sky = new Mesh(new SphereGeometry(1, 32, 20), new ShaderMaterial({
    vertexShader: skyVertex, fragmentShader: skyColor,
    uniforms: { grain: { value: grain }, sun: { value: sun }, evening: { value: evening } },
    side: BackSide, depthWrite: false,
  }))
  sky.frustumCulled = false
  sky.renderOrder = 100
  world.add(sky)

  const mirror = new PerspectiveCamera()
  const waterline = new Plane(new Vector3(0, 1, 0), camera.far)
  renderer.clippingPlanes = [waterline]
  const type = renderer.extensions.has('EXT_color_buffer_float') && !compact ? HalfFloatType : UnsignedByteType
  const reflection = new WebGLRenderTarget(1, 1, { type, depthTexture: new DepthTexture(1, 1) })
  const shore = new WebGLRenderTarget(1, 1, {
    type, depthTexture: new DepthTexture(1, 1), samples: compact ? 0 : Math.min(4, renderer.capabilities.maxSamples),
  })
  const time = { value: 0 }
  const slope = new Vector2()
  const output = new Scene()
  const screen = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const volume = createVolume(renderer, camera, screen, sunlight, shore, reflection, lakeVertex, compact)
  const shafts = { value: 1 }
  const composite = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    vertexShader: lakeVertex, fragmentShader: lakeColor, depthWrite: false, depthTest: false,
    uniforms: {
      reflection: { value: reflection.texture }, grain: { value: grain }, time, sun: { value: sun },
      volume: { value: volume.texture }, shafts,
      shore: { value: shore.texture }, depths: { value: shore.depthTexture }, eye: { value: camera.position },
      clip: { value: new Vector2(camera.near, camera.far) }, slope: { value: slope },
      toWorld: { value: camera.matrixWorld }, toView: { value: camera.projectionMatrixInverse },
    },
  }))
  output.add(composite)
  const direction = new Vector3()

  async function prepare() {
    renderer.setRenderTarget(shore)
    const ready = renderer.compileAsync(world, camera)
    renderer.setRenderTarget(null)
    await Promise.all([ready, volume.prepare(), renderer.compileAsync(output, screen)])
  }

  function resize(width: number, height: number) {
    reflection.setSize(width, height)
    shore.setSize(width, height)
    volume.resize(width, height)
    slope.set(1 / camera.projectionMatrix.elements[0]!, 1 / camera.projectionMatrix.elements[5]!)
  }

  function draw(seconds: number, moved: boolean, density: number, light: number) {
    if (moved) {
      renderer.setRenderTarget(shore)
      renderer.render(world, camera)
      mirror.projectionMatrix.copy(camera.projectionMatrix)
      mirror.position.copy(camera.position)
      mirror.position.y *= -1
      camera.getWorldDirection(direction)
      direction.y *= -1
      mirror.lookAt(direction.add(mirror.position))
      waterline.constant = .01
      renderer.setRenderTarget(reflection)
      renderer.render(world, mirror)
      renderer.setRenderTarget(null)
      waterline.constant = camera.far
    }
    volume.draw(seconds, moved, density)
    shafts.value = light
    time.value = seconds
    renderer.render(output, screen)
  }

  function dispose() {
    shore.dispose()
    reflection.dispose()
    volume.dispose()
    composite.geometry.dispose()
    composite.material.dispose()
  }
  return { prepare, resize, draw, dispose }
}
