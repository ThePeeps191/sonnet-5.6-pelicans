// HDR pipeline: MSAA scene → bloom → one grading pass that adds sun shafts,
// filmic tone mapping, colour grade, vignette, a touch of lens fringe and grain.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { atmo } from '../env/atmosphere.js';

const quadVertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const raysFragment = /* glsl */ `
uniform sampler2D tScene;
uniform vec2 uSun;
uniform vec4 uHorizon; // screen-space line: dot(uv, xy) + z > 0 is sky
uniform float uAspect, uStrength;
varying vec2 vUv;
void main() {
  vec2 delta = (uSun - vUv) / 56.0 * 0.92;
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec2 uv = vUv + delta * jitter;
  vec3 sum = vec3(0.0);
  float decay = 1.0;
  for (int i = 0; i < 56; i++) {
    vec3 c = texture2D(tScene, clamp(uv, 0.001, 0.999)).rgb;
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    vec2 d = (uv - uSun) * vec2(uAspect, 1.0);
    float near = exp(-dot(d, d) * 11.0);
    near *= smoothstep(0.0, 0.016, dot(uv, uHorizon.xy) + uHorizon.z);
    sum += min(c, vec3(9.0)) * smoothstep(1.7, 4.5, lum) * near * decay;
    decay *= 0.965;
    uv += delta;
  }
  gl_FragColor = vec4(sum / 22.0 * uStrength, 1.0);
}
`;

const gradeFragment = /* glsl */ `
uniform sampler2D tScene, tRays;
uniform vec2 uResolution;
uniform float uExposure, uTime, uSaturation, uContrast, uFade;
uniform vec3 uShadowTint, uHighlightTint;
varying vec2 vUv;

vec3 rrtOdt(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}
vec3 filmic(vec3 color) {
  const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  color = inM * (color / 0.62);
  return clamp(outM * rrtOdt(color), 0.0, 1.0);
}
vec3 toSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

void main() {
  vec2 centred = vUv - 0.5;
  float edge = dot(centred, centred);
  vec2 fringe = centred * edge * 0.0042;
  vec3 hdr;
  hdr.r = texture2D(tScene, vUv - fringe).r;
  hdr.g = texture2D(tScene, vUv).g;
  hdr.b = texture2D(tScene, vUv + fringe).b;
  hdr += texture2D(tRays, vUv).rgb;
  hdr = max(hdr, 0.0) * uExposure;

  vec3 col = toSRGB(filmic(hdr));

  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  // split-tone: lift the shadows toward one hue, warm the highlights toward another
  col += uShadowTint * pow(clamp(1.0 - lum, 0.0, 1.0), 3.0) * 0.28;
  col *= mix(vec3(1.0), uHighlightTint, smoothstep(0.35, 1.0, lum));
  col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, uSaturation);
  col = clamp((col - 0.5) * uContrast + 0.5, 0.0, 1.0);

  float vignette = 1.0 - smoothstep(0.16, 0.82, edge * 1.45);
  col *= mix(0.74, 1.0, vignette);
  col += (hash(gl_FragCoord.xy + fract(uTime * 7.13) * 913.0) - 0.5) * (2.2 / 255.0);
  gl_FragColor = vec4(col * uFade, 1.0);
}
`;

class FinishPass extends Pass {
  constructor() {
    super();
    this.needsSwap = false;
    this.raysTarget = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    this.rays = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uHorizon: { value: new THREE.Vector4(0, 1, -0.5, 0) },
        uAspect: { value: 1 }, uStrength: { value: 0 },
      },
      vertexShader: quadVertex, fragmentShader: raysFragment, depthTest: false, depthWrite: false,
    });
    this.grade = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null }, tRays: { value: this.raysTarget.texture }, uResolution: { value: new THREE.Vector2() },
        uExposure: { value: 1 }, uTime: { value: 0 }, uSaturation: { value: 1 }, uContrast: { value: 1 }, uFade: { value: 1 },
        uShadowTint: { value: new THREE.Color() }, uHighlightTint: { value: new THREE.Color(1, 1, 1) },
      },
      vertexShader: quadVertex, fragmentShader: gradeFragment, depthTest: false, depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.grade);
  }

  setSize(w, h) {
    this.raysTarget.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.grade.uniforms.uResolution.value.set(w, h);
    this.rays.uniforms.uAspect.value = w / h;
  }

  render(renderer, _write, read) {
    this.rays.uniforms.tScene.value = read.texture;
    this.quad.material = this.rays;
    renderer.setRenderTarget(this.raysTarget);
    this.quad.render(renderer);
    this.grade.uniforms.tScene.value = read.texture;
    this.quad.material = this.grade;
    renderer.setRenderTarget(this.renderToScreen ? null : _write);
    this.quad.render(renderer);
  }
}

export function createPipeline(renderer, scene, camera) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.3, 0.42, 2.1);
  composer.addPass(bloom);
  const finish = new FinishPass();
  composer.addPass(finish);

  const forward = new THREE.Vector3(), sunPoint = new THREE.Vector3();
  const flat = new THREE.Vector3(), across = new THREE.Vector3(), h0 = new THREE.Vector3(), h1 = new THREE.Vector3();
  let raysBase = 0.5;

  return {
    composer,
    bloom,
    finish,
    setSize(w, h, ratio) {
      composer.setPixelRatio(ratio);
      composer.setSize(w, h);
    },
    apply(preset) {
      bloom.strength = preset.bloom;
      const g = finish.grade.uniforms;
      g.uExposure.value = preset.exposure;
      g.uSaturation.value = preset.grade.saturation;
      g.uContrast.value = preset.grade.contrast;
      // tints are authored as display-space colours
      const shadow = new THREE.Color().setStyle(preset.grade.shadows, THREE.NoColorSpace);
      const high = new THREE.Color().setStyle(preset.grade.highlights, THREE.NoColorSpace);
      g.uShadowTint.value.setRGB(shadow.r - 0.07, shadow.g - 0.07, shadow.b - 0.07);
      g.uHighlightTint.value.copy(high);
      raysBase = preset.rays;
    },
    render(dt, time) {
      // project the sun to find where the light shafts emanate from
      camera.getWorldDirection(forward);
      const facing = forward.dot(atmo.uSunDir.value);
      let strength = 0;
      if (facing > 0.2) {
        sunPoint.copy(atmo.uSunDir.value).multiplyScalar(1000).add(camera.position).project(camera);
        const u = finish.rays.uniforms.uSun.value;
        u.set(sunPoint.x * 0.5 + 0.5, sunPoint.y * 0.5 + 0.5);
        const off = Math.max(0, Math.max(Math.abs(u.x - 0.5), Math.abs(u.y - 0.5)) - 0.5);
        strength = raysBase * Math.min(1, (facing - 0.2) * 2.4) * Math.max(0, 1 - off * 2.2);

        // two far points at sea level give the horizon line on screen
        flat.copy(atmo.uSunDir.value).setY(0).normalize();
        across.set(-flat.z, 0, flat.x);
        const far = (out, k) => out.copy(flat).addScaledVector(across, k).normalize().multiplyScalar(5000).add(camera.position).setY(0).project(camera);
        far(h0, -0.3);
        far(h1, 0.3);
        let nx = -(h1.y - h0.y), ny = h1.x - h0.x;
        const len = Math.hypot(nx, ny) || 1;
        nx /= len; ny /= len;
        if (ny < 0) { nx = -nx; ny = -ny; }
        // convert from clip space to uv space
        const px = h0.x * 0.5 + 0.5, py = h0.y * 0.5 + 0.5;
        finish.rays.uniforms.uHorizon.value.set(nx, ny, -(nx * px + ny * py), 0);
      }
      finish.rays.uniforms.uStrength.value = strength;
      finish.grade.uniforms.uTime.value = time;
      composer.render(dt);
    },
    set fade(v) { finish.grade.uniforms.uFade.value = v; },
  };
}
