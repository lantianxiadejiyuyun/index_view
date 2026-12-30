import { DoubleSide, type MeshStandardMaterial } from 'three'

export type Breeze = { value: number }

export function foliage(material: MeshStandardMaterial, breeze: Breeze) {
  material.side = DoubleSide
  material.alphaTest = .18
  material.alphaToCoverage = true
  material.normalScale.set(.88, -.88)
  material.envMapIntensity = .7
  const prepare = material.onBeforeCompile
  material.onBeforeCompile = (shader, renderer) => {
    prepare.call(material, shader, renderer)
    shader.uniforms.breeze = breeze
    shader.vertexShader = 'uniform float breeze;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      #ifdef USE_INSTANCING
      mat3 axes = mat3(instanceMatrix);
      vec3 local = axes * position;
      vec3 place = instanceMatrix[3].xyz + local;
      float height = max(0., local.y);
      float gust = sin(dot(place.xz, vec2(.53,.31)) + breeze * 1.48 + place.y * .39);
      float flicker = sin(dot(place, vec3(3.1, 2.2, .83)) + breeze * 3.64);
      float bend = (.009 + .0017 * height) * smoothstep(.0, .32, height);
      vec3 motion = vec3(gust + .39 * flicker, flicker * .12, .34 * gust - flicker * .21);
      vec3 stretch = vec3(dot(axes[0], axes[0]), dot(axes[1], axes[1]), dot(axes[2], axes[2]));
      transformed += (motion * axes) * bend / max(stretch, vec3(.00001));
      #ifdef USE_INSTANCING_COLOR
      float openSky = smoothstep(.0, .26, height);
      vColor.rgb *= mix(vec3(.36,.43,.41), vec3(1.1,1.14,1.03), openSky);
      #endif
      #endif
    `)
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
      float againstSun = max(.0, dot(-geometryViewDir, directLight.direction));
      float thinLeaf = clamp(.54 - dot(normal, directLight.direction), .0, 1.);
      vec3 transmitted = diffuseColor.rgb * directLight.color * vec3(1.23, 1.03, .57);
      reflectedLight.directDiffuse += transmitted * thinLeaf * (.065 + .26 * pow(againstSun, 7.));
      #endif
    `)
  }
  material.customProgramCacheKey = () => material.normalMap ? 'scanned-foliage' : 'foliage'
  return material
}
