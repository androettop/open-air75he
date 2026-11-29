import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  DataTexture,
  DoubleSide,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  ShaderMaterial,
  Vector4,
  type WebGLProgramParametersWithUniforms,
} from 'three'
import { KEYBOARD_ROWS, KEYBOARD_WIDTH_U } from '@open-air75he/protocol'
import { WELL } from './meshes'
import { BAR, BAR_LEDS, CAP_H, CAP_TOP, FRAME_TOP, LED_TEX, PLATE_Y, type CapKind } from './model'

/** Uniforms shared by every material that reacts to the LEDs. */
export interface Shared {
  /** 128 × 1: LED colours (sRGB, after brightness). */
  uLed: { value: DataTexture }
  /** 128 × 1: per-key accent colour, strength in alpha. */
  uAccent: { value: DataTexture }
  /** Light under the keys (layout space, see light.ts). */
  uLight: { value: DataTexture }
  /** Legends (layout space, see legends.ts). */
  uLegend: { value: CanvasTexture }
  /** Light texture placement: x0, z0, 1/width, 1/depth (local units). */
  uLightRect: { value: Vector4 }
  uLedGain: { value: number }
}

const f = (v: number) => v.toFixed(4)

const HASH = /* glsl */ `
// Hash without sine (stable precision on every GPU), after Dave Hoskins' hash12.
float kbHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
`

const UNDER = /* glsl */ `
vec3 kbUnder(vec2 xz) { return texture2D(uLight, clamp((xz - uLightRect.xy) * uLightRect.zw, 0.0, 1.0)).rgb; }
`

const KEYCAP_VERTEX_HEAD = /* glsl */ `
attribute vec4 aKey; // layout centre x, row centre, width (u), key index
attribute float aTop;
varying float vInner;
varying float vSocket;
varying vec3 vCap;
varying vec3 vKb;
varying vec2 vLayout;
varying float vTop;
varying float vIndex;
varying float vWidth;
`

const KEYCAP_VERTEX = /* glsl */ `
#include <begin_vertex>
// Wider keys: each half moves sideways (not the stem socket, aTop = 2).
transformed.x += sign(transformed.x) * (aKey.z - 1.0) * 0.5 * step(aTop, 1.5);
vCap = transformed;
vKb = (instanceMatrix * vec4(transformed, 1.0)).xyz;
vLayout = vec2(aKey.x + transformed.x, aKey.y + transformed.z);
vTop = aTop > 1.5 ? 0.0 : max(aTop, 0.0);
vInner = step(aTop, -0.5);
vSocket = step(1.5, aTop);
vIndex = aKey.w;
vWidth = aKey.z;
`

const KEYCAP_FRAGMENT_HEAD = /* glsl */ `
uniform sampler2D uLed;
uniform sampler2D uAccent;
uniform sampler2D uLight;
uniform sampler2D uLegend;
uniform vec4 uLightRect;
uniform float uLedGain;
varying float vInner;
varying float vSocket;
varying vec3 vCap;
varying vec3 vKb;
varying vec2 vLayout;
varying float vTop;
varying float vIndex;
varying float vWidth;
${HASH}
${UNDER}
`

const KEYCAP_DIFFUSE = /* glsl */ `
#include <map_fragment>
ivec2 keyTexel = ivec2(int(vIndex + 0.5), 0);
vec4 accent = texelFetch(uAccent, keyTexel, 0);
vec4 legend = texture2D(uLegend, vLayout / vec2(${f(KEYBOARD_WIDTH_U)}, ${f(KEYBOARD_ROWS)})) * step(0.5, vTop);
float capH = clamp(vCap.y / ${f(CAP_H)}, 0.0, 1.0);
// Distance to the edge of the top face: a rim there marks selection and live outlines.
float edge = min((vWidth - 1.0) * 0.5 + ${f(CAP_TOP.half)} - abs(vCap.x), min(vCap.z - (${f(CAP_TOP.back)}), ${f(CAP_TOP.front)} - vCap.z));
float rim = accent.a * mix(1.0 - smoothstep(0.012, 0.05, edge), 1.0, 1.0 - vTop);
#ifndef CLEAR_CAP
// PBT: fine grain, and the skirt darkens towards the plate (ambient occlusion between caps).
diffuseColor.rgb *= 0.965 + 0.07 * kbHash(floor(vLayout * 240.0));
diffuseColor.rgb *= mix(mix(0.1, 1.0, smoothstep(0.0, 0.55, capH)), 1.0, vTop);
#endif
diffuseColor.rgb = mix(diffuseColor.rgb, accent.rgb, accent.a * 0.3);
diffuseColor.rgb = mix(diffuseColor.rgb, legend.rgb, legend.a);
`

const KEYCAP_EMISSIVE = /* glsl */ `
#include <emissivemap_fragment>
vec3 led = texelFetch(uLed, keyTexel, 0).rgb;
vec3 under = kbUnder(vKb.xz);
#ifdef CLEAR_CAP
// Thick clear cap: walls seen edge-on (fresnel), the wall band around the top and the engraving
// are denser and scatter the switch LED; the centre stays see-through.
float fres = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 3.0);
float wall = vTop * (1.0 - smoothstep(0.025, 0.045, edge));
float body = max(1.0 - vTop, wall);
float lip = (1.0 - vTop) * (1.0 - smoothstep(0.0, 0.25, capH));
// Longer light paths through the plastic (lip, walls seen edge-on): deeper violet.
diffuseColor.rgb *= mix(1.0, 0.5, max(lip, fres * 0.7));
// The inside of the shell stays faint: the outer surface alone draws the cap's outline.
float outer = 1.0 - vInner;
// The solid stem socket: thick plastic, a slightly deeper violet.
diffuseColor.rgb *= mix(1.0, 0.85, vSocket);
diffuseColor.a = clamp(diffuseColor.a * mix(1.0, 0.45, vInner) + (fres * 0.3 + lip * 0.3) * outer + body * 0.1 * outer + vTop * 0.18 + legend.a + vSocket * 0.03, 0.0, 1.0);
totalEmissiveRadiance += led * uLedGain * (0.06 + 0.3 * body * mix(1.0, 0.5, capH) + 0.25 * legend.a) + under * 0.15;
#else
// Opaque cap: light from below catches the bottom of the skirt.
totalEmissiveRadiance += under * (1.0 - smoothstep(0.0, 0.5, capH)) * (1.0 - vTop) * 1.1;
#endif
totalEmissiveRadiance += accent.rgb * rim * 0.85 + legend.rgb * legend.a * 0.06;
`

/** Reflections stay visible on the clear caps: specular (and clear coat) light adds opacity. */
const CLEAR_SPECULAR_ALPHA = /* glsl */ `
#ifdef CLEAR_CAP
vec3 kbSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
#ifdef USE_CLEARCOAT
kbSpecular += clearcoatSpecularDirect + clearcoatSpecularIndirect;
#endif
diffuseColor.a = clamp(diffuseColor.a + dot(kbSpecular, vec3(0.5)) * (1.0 - 0.7 * vInner), 0.0, 1.0);
#endif
#include <opaque_fragment>
`

/** The print is matte (no gloss or clear coat where it covers the plastic). */
const PRINT_ROUGHNESS = /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.7, legend.a);
`
const PRINT_CLEARCOAT = /* glsl */ `
#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
material.clearcoat *= 1.0 - legend.a;
#endif
`

const CAP_COLORS: Record<CapKind, string> = { alpha: '#5f626c', dark: '#24252a', accent: '#5f67d0', clear: '#433fd0' }

export function keycapMaterial(kind: CapKind, shared: Shared): MeshStandardMaterial {
  const clear = kind === 'clear'
  const m = clear
    ? new MeshPhysicalMaterial({
        color: new Color(CAP_COLORS.clear),
        roughness: 0.06,
        metalness: 0,
        clearcoat: 1,
        clearcoatRoughness: 0.03,
        ior: 1.49,
        specularIntensity: 1,
        envMapIntensity: 2.2,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        side: DoubleSide,
      })
    : new MeshStandardMaterial({ color: new Color(CAP_COLORS[kind]), roughness: kind === 'dark' ? 0.84 : 0.86, metalness: 0, envMapIntensity: 0.55 })
  if (clear) m.defines = { CLEAR_CAP: '' }
  m.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, shared)
    shader.vertexShader = KEYCAP_VERTEX_HEAD + shader.vertexShader.replace('#include <begin_vertex>', KEYCAP_VERTEX)
    shader.fragmentShader =
      KEYCAP_FRAGMENT_HEAD +
      shader.fragmentShader.replace('#include <map_fragment>', KEYCAP_DIFFUSE).replace('#include <emissivemap_fragment>', KEYCAP_EMISSIVE).replace('#include <opaque_fragment>', CLEAR_SPECULAR_ALPHA).replace('#include <roughnessmap_fragment>', PRINT_ROUGHNESS).replace('#include <lights_physical_fragment>', PRINT_CLEARCOAT)
  }
  m.customProgramCacheKey = () => `keycap-${clear ? 'clear' : 'solid'}`
  return m
}

/**
 * Switch housings: vertex-coloured; the LED window is dark and only emits its key's LED.
 * `shade` darkens them under opaque caps (they sit in the caps' shadow; only the gaps show them).
 */
export function switchMaterial(shared: Shared, shade = 1): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ vertexColors: true, color: new Color(shade, shade, shade), roughness: 0.5, metalness: 0 })
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared)
    shader.vertexShader =
      'attribute vec4 aKey;\nattribute float aGlow;\nvarying float vIndex;\nvarying float vGlow;\nvarying vec3 vKb;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvIndex = aKey.w;\nvGlow = aGlow;\nvKb = (instanceMatrix * vec4(transformed, 1.0)).xyz;',
      )
    shader.fragmentShader =
      `uniform sampler2D uLed;\nuniform sampler2D uLight;\nuniform vec4 uLightRect;\nuniform float uLedGain;\nvarying float vIndex;\nvarying float vGlow;\nvarying vec3 vKb;\n${UNDER}` +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        vec3 led = texelFetch(uLed, ivec2(int(vIndex + 0.5), 0), 0).rgb;
        totalEmissiveRadiance += led * uLedGain * 1.6 * vGlow + kbUnder(vKb.xz) * 0.2 * (1.0 - vGlow);`,
      )
  }
  m.customProgramCacheKey = () => 'switch'
  return m
}

export function stemMaterial(): MeshStandardMaterial {
  return new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0, emissive: new Color('#ffffff'), emissiveIntensity: 0.12 })
}

/**
 * Plate: the same silver aluminium as the frame, shaded by the keycaps (baked AO as its map, a bit
 * darker overall); the LEDs' light texture is added on top as emission (not tone mapped, so
 * saturated colours stay saturated).
 */
export function plateMaterial(shared: Shared, ao: CanvasTexture): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: new Color('#b4b6bb'),
    map: ao,
    metalness: 0.85,
    roughness: 0.45,
    envMapIntensity: 0.8,
    emissive: new Color('#ffffff'),
    emissiveMap: shared.uLight.value,
    emissiveIntensity: 1.6,
    toneMapped: false,
  })
}

/** Bead-blasted aluminium: fine grain in colour and roughness; the walls of the key well are shaded and catch the under-key light. */
export function frameMaterial(shared: Shared): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: new Color('#d9dbe0'), metalness: 0.88, roughness: 0.42, envMapIntensity: 1.1 })
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared)
    shader.vertexShader = 'varying vec3 vFrame;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFrame = transformed;')
    shader.fragmentShader =
      `uniform sampler2D uLight;\nuniform vec4 uLightRect;\nvarying vec3 vFrame;\n${HASH}${UNDER}` +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          float grain = kbHash(floor(vFrame.xz * 420.0) + floor(vFrame.y * 420.0));
          float inWell = step(${f(WELL.x0 - 0.07)}, vFrame.x) * step(vFrame.x, ${f(WELL.x1 + 0.07)}) * step(${f(WELL.z0 - 0.07)}, vFrame.z) * step(vFrame.z, ${f(WELL.z1 + 0.07)});
          float wallDepth = inWell * (1.0 - smoothstep(${f(PLATE_Y)}, ${f(FRAME_TOP - 0.02)}, vFrame.y));
          diffuseColor.rgb *= (0.97 + 0.06 * grain) * mix(1.0, 0.3, wallDepth);`,
        )
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= 0.9 + 0.2 * grain;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += kbUnder(vFrame.xz) * wallDepth * 0.7;')
  }
  m.customProgramCacheKey = () => 'frame'
  return m
}

/** Light bar: a black diffuser when off; lit LEDs are the emission itself (a gradient through its 6 LEDs). */
export function barMaterial(start: number, shared: Shared): MeshStandardMaterial {
  // Not tone mapped (Neutral/ACES desaturate bright emission towards white: red would turn pink),
  // no specular or reflections: the LED colour is shown as it is.
  const m = new MeshStandardMaterial({ color: new Color('#050506'), roughness: 1, metalness: 0, envMapIntensity: 0, toneMapped: false })
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared)
    shader.vertexShader = 'varying float vBarT;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\nvBarT = clamp(position.z / ${f(BAR.length)} + 0.5, 0.0, 1.0);`)
    shader.fragmentShader =
      'uniform sampler2D uLed;\nvarying float vBarT;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // A lit diffuser: evenly filled across the slit, a touch brighter than the flat LED colour.
        vec3 led = texture2D(uLed, vec2((${start.toFixed(1)} + 0.5 + vBarT * ${(BAR_LEDS - 1).toFixed(1)}) / ${LED_TEX.toFixed(1)}, 0.5)).rgb;
        totalEmissiveRadiance += led * 1.1;`,
      )
  }
  m.customProgramCacheKey = () => `bar-${start}`
  return m
}

/**
 * A switch's LED window: like the light bars, the LED colour shown as it is (not tone mapped, no
 * reflections), near black when the LED is off. Reads its key's LED from the instance data. Drawn
 * after the clear caps (transparent, after them in render order) so the cap does not dim it.
 */
export function ledWindowMaterial(shared: Shared): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: new Color('#0c0c0e'), roughness: 1, metalness: 0, envMapIntensity: 0, toneMapped: false, transparent: true, depthWrite: false })
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared)
    shader.vertexShader = 'attribute vec4 aKey;\nvarying float vIndex;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvIndex = aKey.w;')
    shader.fragmentShader =
      'uniform sampler2D uLed;\nvarying float vIndex;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += texelFetch(uLed, ivec2(int(vIndex + 0.5), 0), 0).rgb * 2.5;`,
      )
  }
  m.customProgramCacheKey = () => 'led-window'
  return m
}

/** Additive glow around a light bar, on the frame. */
export function haloMaterial(start: number, shared: Shared): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uLed: shared.uLed },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uLed;
      varying vec2 vUv;
      void main() {
        float t = clamp((1.0 - vUv.y - 0.18) / 0.64, 0.0, 1.0);
        vec3 c = texture2D(uLed, vec2((${start.toFixed(1)} + 0.5 + t * ${(BAR_LEDS - 1).toFixed(1)}) / ${LED_TEX.toFixed(1)}, 0.5)).rgb;
        float dx = (vUv.x - 0.5) * 2.0;
        float dy = max(0.0, abs(vUv.y - 0.5) * 2.0 - 0.6) / 0.4;
        float a = exp(-dx * dx * 10.0) * (1.0 - dy * dy);
        gl_FragColor = vec4(c * a * 0.06, a * 0.1);
        #include <colorspace_fragment>
      }`,
  })
}
