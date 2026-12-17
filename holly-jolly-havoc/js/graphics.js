// Extra rendering polish: image-based lighting, colour grading, snow glitter,
// an animated aurora and (on Ultra) ambient occlusion.
import * as THREE from 'three';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { TX } from './textures.js';

// ------------------------------------------------------------------ environment light
// A tiny scene that stands in for the village at night: the sky panorama, moonlit
// snow below, and warm glows from lamps and the tree around the horizon. Prefiltered
// into an environment map, it gives metal, gold, ice and glass something to reflect
// and adds soft fill light from every direction.
export function buildEnvironment(renderer) {
  const env = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), new THREE.MeshBasicMaterial({ map: TX.sky, side: THREE.BackSide }));
  env.add(sky);
  // snowy ground: a pale blue disc a little below the horizon
  const ground = new THREE.Mesh(new THREE.CircleGeometry(49, 48), new THREE.MeshBasicMaterial({ color: 0x8fa6cc }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -6;
  env.add(ground);
  // warm windows / lamps / tree around the horizon
  const warm = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb060).multiplyScalar(4) });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.3;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(4 + (i % 3) * 2, 2.5), warm);
    m.position.set(Math.cos(a) * 40, -1 + (i % 2) * 2, Math.sin(a) * 40);
    m.lookAt(0, 0, 0);
    env.add(m);
  }
  // the moon
  const moon = new THREE.Mesh(new THREE.CircleGeometry(4, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xdde8ff).multiplyScalar(6) }));
  moon.position.copy(new THREE.Vector3(-0.45, 0.62, -0.64).normalize().multiplyScalar(45));
  moon.lookAt(0, 0, 0);
  env.add(moon);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(env, 0.035);
  pm.dispose();
  env.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); if (o.material !== warm) o.material.dispose(); } });
  warm.dispose();
  return rt.texture;
}

// ------------------------------------------------------------------ colour grade
// Runs after tone mapping, in display space.
export const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    res: { value: new THREE.Vector2(1, 1) },
    vignette: { value: 0.32 },
    grain: { value: 0.025 },
    hurt: { value: 0 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float time, vignette, grain, hurt; uniform vec2 res;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      // gentle S-curve for a bit more punch
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      // split tone: cold blue shadows, warm candle-lit highlights
      c += (1.0 - l) * (1.0 - l) * vec3(-0.018, 0.0, 0.04) + l * l * vec3(0.035, 0.014, -0.025);
      c = mix(vec3(l), c, 1.1);
      // vignette (a touch of red when badly hurt)
      vec2 d = vUv - 0.5; d.x *= res.x / res.y;
      float v = smoothstep(0.98, 0.3, length(d));
      c *= mix(1.0 - vignette, 1.0, v);
      c = mix(c, c * vec3(1.0, 0.55, 0.55), (1.0 - v) * hurt);
      // fine film grain, stronger in the shadows
      float n = fract(sin(dot(floor(vUv * res) + fract(time * 7.13) * 91.7, vec2(12.9898, 78.233))) * 43758.5453);
      c += (n - 0.5) * grain * (1.2 - l);
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

// The last pass: tone mapping and sRGB output (what OutputPass did) and the colour
// grade above, in one full-screen draw instead of two.
export class GradeOutputPass extends Pass {
  constructor() {
    super();
    this.uniforms = THREE.UniformsUtils.clone(GradeShader.uniforms);
    this.uniforms.toneMappingExposure = { value: 1 };
    // raw: three's own prefix would add these chunks a second time
    const frag = 'precision highp float;\n' + GradeShader.fragmentShader
      .replace('varying vec2 vUv;', `varying vec2 vUv;
    #include <tonemapping_pars_fragment>
    #include <colorspace_pars_fragment>`)
      .replace('vec3 c = texture2D(tDiffuse, vUv).rgb;', `vec4 src = texture2D(tDiffuse, vUv);
      #ifdef ACES_FILMIC_TONE_MAPPING
        src.rgb = ACESFilmicToneMapping(src.rgb);
      #endif
      #ifdef SRGB_TRANSFER
        src = sRGBTransferOETF(src);
      #endif
      vec3 c = src.rgb;`);
    const vert = `precision highp float;
    uniform mat4 modelViewMatrix, projectionMatrix;
    attribute vec3 position; attribute vec2 uv;
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
    this.material = new THREE.RawShaderMaterial({ uniforms: this.uniforms, vertexShader: vert, fragmentShader: frag, depthTest: false, depthWrite: false });
    this.fsQuad = new FullScreenQuad(this.material);
    this._tm = null;
  }
  render(renderer, writeBuffer, readBuffer) {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    this.uniforms.toneMappingExposure.value = renderer.toneMappingExposure;
    if (this._tm !== renderer.toneMapping) {
      this._tm = renderer.toneMapping;
      this.material.defines = { SRGB_TRANSFER: '' };
      if (this._tm === THREE.ACESFilmicToneMapping) this.material.defines.ACES_FILMIC_TONE_MAPPING = '';
      this.material.needsUpdate = true;
    }
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.fsQuad.render(renderer);
  }
  dispose() { this.material.dispose(); this.fsQuad.dispose(); }
}

// ------------------------------------------------------------------ snow glitter
// Patches a snow material so tiny facets catch the moon and lamps and twinkle as
// you move. Only the ground uses it.
export function addSnowGlitter(material, lightDir) {
  material.onBeforeCompile = (sh) => {
    sh.uniforms.glintDir = { value: lightDir.clone().normalize() };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGlintPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvGlintPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGlintPos;\nuniform vec3 glintDir;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
      {
        vec2 sp = vGlintPos.xz * 11.0;
        vec2 cell = floor(sp);
        float h = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
        float h2 = fract(h * 47.13 + 0.31);
        float h3 = fract(h * 91.7 + h2 * 13.1);
        vec3 fn = normalize(vec3((h - 0.5) * 2.2, 0.25 + h3, (h2 - 0.5) * 2.2));
        vec3 V = normalize(cameraPosition - vGlintPos);
        float g1 = pow(max(dot(fn, normalize(V + glintDir)), 0.0), 260.0);
        float g2 = pow(max(dot(fn, V), 0.0), 600.0) * 0.5;
        vec2 f = fract(sp) - vec2(h, h2) * 0.6 - 0.2;
        float pt = smoothstep(0.16, 0.0, length(f));
        float dist = length(cameraPosition - vGlintPos);
        float fade = smoothstep(26.0, 4.0, dist);
        gl_FragColor.rgb += vec3(0.85, 0.93, 1.0) * (g1 + g2) * pt * fade * step(0.3, h) * 5.0;
      }`);
  };
  material.customProgramCacheKey = () => 'snowGlitter';
  material.needsUpdate = true;
}

// ------------------------------------------------------------------ aurora
// Slowly rippling curtains of light high in the sky.
export function buildAurora() {
  const mat = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    transparent: true, depthWrite: false, fog: false, side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform float time; varying vec2 vUv;
      void main() {
        float x = vUv.x * 6.2831853;
        float t = time;
        float wave = sin(x * 2.0 + t * 0.05) * 0.09 + sin(x * 4.7 - t * 0.08) * 0.05 + sin(x * 11.0 + t * 0.17) * 0.02;
        float d = vUv.y - (0.28 + wave);
        float curtain = smoothstep(-0.015, 0.01, d) * exp(-max(d, 0.0) * 5.5);
        float rays = 0.55 + 0.45 * sin(x * 90.0 + sin(x * 9.0 + t * 0.25) * 4.0 + t * 0.35);
        rays *= 0.65 + 0.35 * sin(x * 31.0 - t * 0.21);
        float patches = smoothstep(0.15, 0.85, 0.5 + 0.5 * sin(x * 1.0 + t * 0.03) * sin(x * 1.7 - t * 0.045 + 1.3));
        float shimmer = 0.75 + 0.25 * sin(t * 1.3 + x * 5.0);
        vec3 col = mix(vec3(0.1, 1.0, 0.5), vec3(0.55, 0.25, 1.0), smoothstep(0.02, 0.3, d));
        float a = curtain * rays * patches * shimmer;
        a *= smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.75, vUv.y);
        gl_FragColor = vec4(col * a * 0.5, 1.0);
      }`,
  });
  const m = new THREE.Mesh(new THREE.CylinderGeometry(420, 420, 260, 96, 1, true), mat);
  m.position.y = 170;
  m.renderOrder = -10;
  m.frustumCulled = false;
  return m;
}

// ------------------------------------------------------------------ fire
// One tongue of flame on a plane (base at the bottom of its UVs): noise scrolls
// upwards through a tapering shape, white-yellow at the core, orange to red at the
// edges, drawn additively. Share `time` between materials; `seed` varies each tongue.
const flameTime = { value: 0 };
export function flameMaterial(seed = 0, intensity = 1.6) {
  return new THREE.ShaderMaterial({
    uniforms: { time: flameTime, seed: { value: seed }, intensity: { value: intensity } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, toneMapped: false,
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform float time, seed, intensity; varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
      void main() {
        vec2 uv = vUv;
        float t = time + seed * 17.0;
        float n = fbm(vec2(uv.x * 3.0 + seed * 7.0, uv.y * 2.4 - t * 2.2));
        float n2 = fbm(vec2(uv.x * 6.0 - seed * 3.0, uv.y * 5.0 - t * 3.4));
        float x = (uv.x - 0.5) * 2.0 + (n - 0.5) * 0.9 * uv.y;
        float h = uv.y + (n2 - 0.5) * 0.45;
        float width = mix(0.9, 0.04, clamp(pow(h, 0.75), 0.0, 1.0));
        float shape = (1.0 - smoothstep(width * 0.45, width, abs(x))) * (1.0 - smoothstep(0.45, 0.95, h)) * smoothstep(0.0, 0.1, uv.y);
        float core = shape * (1.0 - smoothstep(0.05, 0.55, h)) * (1.0 - smoothstep(0.0, 0.5, abs(x)));
        vec3 col = mix(vec3(0.85, 0.16, 0.02), vec3(1.0, 0.5, 0.08), shape);
        col = mix(col, vec3(1.0, 0.88, 0.55), core);
        gl_FragColor = vec4(col * shape * (0.55 + 0.45 * n2) * intensity, 1.0);
      }`,
  });
}
export function updateFlames(time) { flameTime.value = time; }

// ------------------------------------------------------------------ ambient occlusion (Ultra)
// GTAO, skipping sprites, particles and see-through things that would leave dark halos.
export class GameAOPass extends GTAOPass {
  overrideVisibility() {
    const cache = this._visibilityCache;
    this.scene.traverse((o) => {
      cache.set(o, o.visible);
      if (o.isPoints || o.isLine || o.isSprite || (o.material && (o.material.transparent || o.material.blending === THREE.AdditiveBlending))) o.visible = false;
    });
  }
}
