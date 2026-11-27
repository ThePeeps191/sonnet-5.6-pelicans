// A Gerstner-wave sea that scrolls beneath the birds. Reflections come from the
// baked sky (so clouds line up exactly) plus a planar mirror pass for the birds
// and rocks. Foam trails are stored in "water space", so they drift astern.
import * as THREE from 'three';
import { waterNormalTexture } from '../util/textures.js';
import { atmo, auroraGLSL, hazeGLSL } from './atmosphere.js';

const GRAVITY = 30; // scene units are roughly a third of a metre

// [heading°, wavelength, amplitude, steepness]
const SPECTRUM = [
  [14, 58, 0.36, 0.55],
  [-38, 35, 0.23, 0.6],
  [52, 22, 0.14, 0.65],
  [-12, 13.5, 0.088, 0.7],
  [74, 8.7, 0.056, 0.72],
  [-64, 5.8, 0.036, 0.72],
  [29, 3.9, 0.022, 0.65],
];
const N = SPECTRUM.length;
const MAX_SPLASH = 56;

const WAVES = SPECTRUM.map(([deg, length, amp, steep]) => {
  const a = (deg * Math.PI) / 180;
  const k = (Math.PI * 2) / length;
  return { dx: Math.cos(a), dz: Math.sin(a), k, amp, steep, omega: Math.sqrt(GRAVITY * k), length };
});

function radialGrid() {
  const rings = [];
  for (let i = 0; i < 236; i++) rings.push(4.6 * (Math.exp(0.0275 * i) - 1));
  rings.push(4200, 7000);
  const spokes = 440;
  const pos = new Float32Array(rings.length * (spokes + 1) * 3);
  let k = 0;
  for (const r of rings) {
    for (let j = 0; j <= spokes; j++) {
      const a = (j / spokes) * Math.PI * 2;
      pos[k++] = Math.cos(a) * r;
      pos[k++] = 0;
      pos[k++] = Math.sin(a) * r;
    }
  }
  const idx = [];
  const w = spokes + 1;
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < spokes; j++) {
      const a = i * w + j, b = a + 1, c = a + w, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

const waveCommon = /* glsl */ `
#define WAVES ${N}
uniform vec4 uWaveA[WAVES]; // dir.x, dir.z, k, amplitude
uniform vec2 uWaveB[WAVES]; // steepness, omega
uniform float uTime;
uniform float uScroll;
`;

const vertexShader = /* glsl */ `
${waveCommon}
varying vec3 vWorld;
varying vec2 vQ;

void main() {
  vec2 q = position.xz + vec2(uScroll, 0.0);
  float dist = length(position.xz);
  vec3 offset = vec3(0.0);
  for (int i = 0; i < WAVES; i++) {
    vec2 d = uWaveA[i].xy;
    float k = uWaveA[i].z;
    float lambda = 6.2831853 / k;
    float A = uWaveA[i].w * (1.0 - smoothstep(lambda * 13.0, lambda * 30.0, dist));
    float f = k * dot(d, q) - uWaveB[i].y * uTime;
    offset.xz += d * uWaveB[i].x * A * cos(f);
    offset.y += A * sin(f);
  }
  vec3 world = vec3(position.x, 0.0, position.z) + offset;
  vWorld = world;
  vQ = q;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const fragmentShader = /* glsl */ `
${waveCommon}
uniform sampler2D uNormalMap;
uniform sampler2D uReflection;
uniform mat4 uReflectionMatrix;
uniform vec3 uSunDir;
uniform vec3 uSunRadiance;
uniform vec3 uDeep, uScatter, uFoamColor, uFoamLight;
uniform float uGlitter;
uniform vec4 uSplash[${MAX_SPLASH}]; // water-space x, z, birth time, strength
varying vec3 vWorld;
varying vec2 vQ;
${hazeGLSL}
${auroraGLSL}

float splashFoam(vec2 q, float lace) {
  float sum = 0.0;
  for (int i = 0; i < ${MAX_SPLASH}; i++) {
    vec4 s = uSplash[i];
    if (s.w <= 0.0) continue;
    float age = uTime - s.z;
    if (age < 0.0 || age > 5.0) continue;
    float radius = 0.13 + age * 0.3 + s.w * 0.11;
    vec2 d = q - s.xy;
    d.x *= 0.62;
    float r2 = dot(d, d) / (radius * radius);
    if (r2 > 2.6) continue;
    float body = exp(-r2 * 1.7);
    float edge = (sqrt(r2) - 1.05) * 4.0;
    float ring = exp(-edge * edge) * 0.55;
    sum += (body + ring) * s.w * exp(-age * 0.85);
  }
  return clamp(sum * lace, 0.0, 1.0);
}

void main() {
  vec3 toEye = cameraPosition - vWorld;
  float dist = length(toEye);
  vec3 V = toEye / dist;

  // ---- analytic swell normals, faded out where a pixel can't resolve them
  vec2 fw = fwidth(vQ);
  float footprint = max(length(fw) * 0.72, 1e-4);
  vec3 n = vec3(0.0, 1.0, 0.0);
  float lost = 0.0;
  for (int i = 0; i < WAVES; i++) {
    vec2 d = uWaveA[i].xy;
    float k = uWaveA[i].z;
    float A = uWaveA[i].w;
    float lambda = 6.2831853 / k;
    float keep = 1.0 - smoothstep(0.09, 0.42, footprint / lambda);
    float f = k * dot(d, vQ) - uWaveB[i].y * uTime;
    float wa = k * A * keep;
    float c = cos(f);
    n.x -= d.x * wa * c;
    n.z -= d.y * wa * c;
    n.y -= uWaveB[i].x * wa * sin(f);
    lost += (1.0 - keep) * k * k * A * A * 0.5;
  }
  vec2 swell = n.xz / max(n.y, 0.3);

  // ---- wind ripples at three scales, drifting against each other
  vec2 q = vQ;
  vec3 r1 = texture(uNormalMap, q * 0.139 + uTime * vec2(0.031, 0.017)).xyz * 2.0 - 1.0;
  vec3 r2 = texture(uNormalMap, vec2(q.y, -q.x) * 0.047 + uTime * vec2(-0.012, 0.019)).xyz * 2.0 - 1.0;
  vec4 r3s = texture(uNormalMap, q * 0.41 + uTime * vec2(-0.052, 0.061));
  vec3 r3 = r3s.xyz * 2.0 - 1.0;
  float gust = texture(uNoise2D, q * 0.0042 + uTime * 0.004).r;
  float breeze = 0.62 + 0.85 * smoothstep(0.35, 0.68, gust);
  vec2 ripple = (r1.xy * 0.19 + r2.xy * 0.2 + r3.xy * 0.085) * breeze;
  ripple *= 1.0 / (1.0 + dist * 0.0065);
  vec3 N = normalize(vec3(swell.x - ripple.x, 1.0, swell.y - ripple.y));
  float nv = dot(N, V);
  if (nv < 0.04) {
    N = normalize(N + V * (0.04 - nv));
    nv = dot(N, V);
  }
  nv = clamp(nv, 0.0, 1.0);

  float rough = clamp(0.065 + sqrt(lost) * 0.55 + dist * 0.00016 + (breeze - 0.9) * 0.035, 0.05, 0.42);

  // ---- reflection of the sky
  float fresnel = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
  fresnel *= 1.0 - rough * 0.72;
  fresnel += 0.018;
  vec3 R = reflect(-V, N);
  R.y = abs(R.y) + rough * 0.14;
  R = normalize(R);
  vec3 reflected = textureLod(uSkyCube, R, rough * 8.5).rgb + auroraLight(R) * 0.8;

  // ---- light scattered back out of the water, brightest in back-lit crests
  vec3 flatSun = normalize(vec3(uSunDir.x, 0.0001, uSunDir.z));
  float facingSun = pow(max(dot(-V, flatSun) * 0.5 + 0.5, 0.0), 4.0);
  float crest = clamp(vWorld.y * 0.78 + 0.4, 0.0, 1.0);
  float steep = clamp(length(swell + ripple * 0.5) * 3.2, 0.0, 1.0);
  // wave faces tipped toward the light are brighter; broad patches of colour
  float slopeLight = clamp(0.5 + dot(N.xz, normalize(uSunDir.xz + 1e-4)) * 1.6 + (r3.y + r1.x) * 0.09, 0.0, 1.0);
  float patches = texture(uNoise2D, vQ * 0.0075).g;
  vec3 body = uDeep * (0.62 + 0.5 * nv) * (0.76 + 0.48 * slopeLight) * (0.75 + 0.5 * patches);
  body += uScatter * slopeLight * slopeLight * 0.09 * nv;
  body += uScatter * (crest * crest * (0.08 + 0.95 * facingSun) * (0.35 + steep) * (1.0 - nv * 0.55));
  body += uScatter * 0.045 * nv;

  vec3 color = mix(body, reflected, clamp(fresnel, 0.0, 1.0));

  // ---- sun glitter (GGX) plus a scatter of pin-point sparkles
  vec3 H = normalize(V + uSunDir);
  float nh = max(dot(N, H), 0.0);
  float nl = max(dot(N, uSunDir), 0.0);
  float a = max(rough * rough * 1.35, 0.006);
  float a2 = a * a;
  float denom = nh * nh * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159 * denom * denom);
  float Fh = 0.02 + 0.98 * pow(1.0 - clamp(dot(V, H), 0.0, 1.0), 5.0);
  float spec = D * Fh / (4.0 * max(nv, 0.12));
  color += uSunRadiance * min(spec * nl, 7.0) * uGlitter;
  float facet = max(dot(normalize(vec3(swell.x - ripple.x * 2.1 - r3.x * 0.12, 1.0, swell.y - ripple.y * 2.1 - r3.y * 0.12)), H), 0.0);
  float spark = pow(facet, 900.0) * smoothstep(0.55, 0.85, r3s.a) * exp(-dist * 0.006);
  color += uSunRadiance * spark * 2.4 * uGlitter;

  // ---- mirror image of the birds and rocks
  vec4 rc = uReflectionMatrix * vec4(vWorld.x, 0.0, vWorld.z, 1.0);
  vec2 wobble = vec2(N.x * 0.035, N.z * 0.075) / (1.0 + dist * 0.006);
  wobble.y += (r1.y + r3.y * 0.6) * 0.011;
  vec2 ruv = rc.xy / rc.w + wobble;
  // smear vertically, the way a ruffled sea drags reflections into streaks
  float smear = 0.004 + rough * 0.03;
  vec4 mirror = textureLod(uReflection, ruv, 0.0) * 0.46
              + textureLod(uReflection, ruv + vec2(0.0, smear), 0.0) * 0.27
              + textureLod(uReflection, ruv - vec2(0.0, smear), 0.0) * 0.27;
  float mirrorAmount = clamp(mirror.a, 0.0, 1.0) * clamp(0.14 + fresnel * 2.2, 0.0, 0.74);
  mirrorAmount *= 1.0 - 0.7 * smoothstep(90.0, 420.0, dist);
  color = mix(color, mirror.rgb / max(mirror.a, 1e-3), mirrorAmount);

  // ---- foam: breaking crests, and the wake of wingtips and fish
  float laceA = texture(uNoise2D, q * 0.23 + uTime * 0.006).g;
  float laceB = texture(uNoise2D, q * 0.71 - uTime * 0.011).b;
  float lace = smoothstep(0.42, 0.72, laceA * 0.55 + laceB * 0.55);
  float filigree = smoothstep(0.44, 0.7, texture(uNoise2D, q * 1.9 + uTime * 0.02).r * 0.6 + laceB * 0.48);
  float breaking = smoothstep(0.42, 0.95, vWorld.y + (gust - 0.5) * 0.7 + (laceA - 0.5) * 0.5) * lace * filigree;
  breaking *= smoothstep(0.55, 0.72, texture(uNoise2D, q * 0.021).a) * (1.0 - smoothstep(50.0, 220.0, dist));
  float foam = breaking * 0.72;
  // thin wind streaks give the surface scale and a sense of speed
  vec2 along = vec2(dot(q, vec2(0.94, 0.34)), dot(q, vec2(-0.34, 0.94)));
  float streak = smoothstep(0.69, 0.86, texture(uNoise2D, along * vec2(0.011, 0.083)).r) * smoothstep(0.42, 0.74, laceB);
  foam = max(foam, streak * lace * filigree * 0.24 * (1.0 - smoothstep(40.0, 160.0, dist)));
  if (dist < 130.0) {
    float froth = texture(uNoise2D, q * 3.3).a * 0.55 + texture(uNoise2D, q * 1.15 + 0.37).g * 0.6;
    float churn = 0.12 + 2.1 * smoothstep(0.46, 0.72, froth);
    foam = max(foam, splashFoam(vQ, churn));
  }
  vec3 foamLit = uFoamColor * uFoamLight * (0.75 + 0.35 * nl);
  color = mix(color, foamLit, clamp(foam, 0.0, 0.92));

  color = mix(color, hazeColor(-V), hazeAmount(dist));
  gl_FragColor = vec4(color, 1.0);
}
`;

export function createOcean(renderer) {
  const reflectionRT = new THREE.WebGLRenderTarget(512, 512, {
    type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
  const splash = Array.from({ length: MAX_SPLASH }, () => new THREE.Vector4(0, 0, -100, 0));
  let splashHead = 0;

  const uniforms = {
    uWaveA: { value: WAVES.map((w) => new THREE.Vector4(w.dx, w.dz, w.k, w.amp)) },
    uWaveB: { value: WAVES.map((w) => new THREE.Vector2(w.steep, w.omega)) },
    uTime: { value: 0 },
    uScroll: { value: 0 },
    uNormalMap: { value: waterNormalTexture(512) },
    uNoise2D: atmo.uNoise2D,
    uReflection: { value: reflectionRT.texture },
    uReflectionMatrix: { value: new THREE.Matrix4() },
    uSkyCube: atmo.uSkyCube,
    uHazeDensity: atmo.uHazeDensity,
    uSunDir: atmo.uSunDir,
    uSunRadiance: { value: new THREE.Color() },
    uDeep: { value: new THREE.Color() },
    uScatter: { value: new THREE.Color() },
    uFoamColor: { value: new THREE.Color() },
    uFoamLight: { value: new THREE.Color() },
    uGlitter: { value: 1 },
    uSplash: { value: splash },
    uAurora: atmo.uAurora,
    uSkyTime: atmo.uSkyTime,
  };
  const mesh = new THREE.Mesh(radialGrid(), new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader }));
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;

  // ------------------------------------------------------------ CPU surface
  const displace = (qx, qz, t, out) => {
    let x = 0, y = 0, z = 0;
    for (const w of WAVES) {
      const f = w.k * (w.dx * qx + w.dz * qz) - w.omega * t;
      const c = Math.cos(f);
      x += w.dx * w.steep * w.amp * c;
      z += w.dz * w.steep * w.amp * c;
      y += w.amp * Math.sin(f);
    }
    out.x = x; out.y = y; out.z = z;
    return out;
  };
  const tmp = { x: 0, y: 0, z: 0 };
  function heightAt(x, z, time, scroll) {
    let qx = x + scroll, qz = z;
    for (let i = 0; i < 3; i++) {
      displace(qx, qz, time, tmp);
      qx = x + scroll - tmp.x;
      qz = z - tmp.z;
    }
    return displace(qx, qz, time, tmp).y;
  }

  // ---------------------------------------------------------- mirror camera
  const mirrorCam = new THREE.PerspectiveCamera();
  const plane = new THREE.Plane();
  const normal = new THREE.Vector3(0, 1, 0);
  const camPos = new THREE.Vector3(), look = new THREE.Vector3(), rot = new THREE.Matrix4();
  const clip = new THREE.Vector4(), qv = new THREE.Vector4();
  const clearColor = new THREE.Color();

  function renderReflection(scene, camera, hidden) {
    camPos.setFromMatrixPosition(camera.matrixWorld);
    if (camPos.y <= 0.05) return;
    rot.extractRotation(camera.matrixWorld);
    look.set(0, 0, -1).applyMatrix4(rot).add(camPos);
    mirrorCam.position.set(camPos.x, -camPos.y, camPos.z);
    mirrorCam.up.set(0, 1, 0).applyMatrix4(rot).reflect(normal);
    look.y = -look.y;
    mirrorCam.lookAt(look);
    mirrorCam.far = camera.far;
    mirrorCam.updateMatrixWorld();
    mirrorCam.projectionMatrix.copy(camera.projectionMatrix);

    uniforms.uReflectionMatrix.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(mirrorCam.projectionMatrix)
      .multiply(mirrorCam.matrixWorldInverse);

    // oblique near plane so nothing below the surface leaks into the mirror
    plane.setFromNormalAndCoplanarPoint(normal, new THREE.Vector3(0, -0.02, 0)).applyMatrix4(mirrorCam.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const p = mirrorCam.projectionMatrix.elements;
    qv.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    clip.multiplyScalar(2 / clip.dot(qv));
    p[2] = clip.x; p[6] = clip.y; p[10] = clip.z + 1 - 0.003; p[14] = clip.w;

    const previous = renderer.getRenderTarget();
    renderer.getClearColor(clearColor);
    const clearAlpha = renderer.getClearAlpha();
    const shadows = renderer.shadowMap.autoUpdate;
    const background = scene.background;
    const wasVisible = hidden.map((o) => o.visible);
    hidden.forEach((o) => { o.visible = false; });
    mesh.visible = false;
    scene.background = null;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(reflectionRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, mirrorCam);
    renderer.setRenderTarget(previous);
    renderer.setClearColor(clearColor, clearAlpha);
    renderer.shadowMap.autoUpdate = shadows;
    scene.background = background;
    mesh.visible = true;
    hidden.forEach((o, i) => { o.visible = wasVisible[i]; });
  }

  return {
    mesh,
    uniforms,
    heightAt,
    renderReflection,
    setSize(w, h) {
      reflectionRT.setSize(Math.max(2, Math.floor(w * 0.5)), Math.max(2, Math.floor(h * 0.5)));
    },
    /** Leave a patch of foam at world (x, z) that then drifts with the sea. */
    addSplash(x, z, time, scroll, strength = 1) {
      splash[splashHead].set(x + scroll, z, time, strength);
      splashHead = (splashHead + 1) % MAX_SPLASH;
    },
    update(time, scroll) {
      uniforms.uTime.value = time;
      uniforms.uScroll.value = scroll;
    },
    apply(preset) {
      uniforms.uDeep.value.set(preset.sea.deep);
      uniforms.uScatter.value.set(preset.sea.scatter);
      uniforms.uFoamColor.value.set(preset.sea.foam);
      uniforms.uGlitter.value = preset.sea.glitter;
      const sun = new THREE.Color(preset.sunColor);
      uniforms.uSunRadiance.value.copy(sun).multiplyScalar(preset.sunIntensity * 0.9);
      uniforms.uFoamLight.value.copy(sun).multiplyScalar(preset.sunIntensity * 0.14)
        .add(new THREE.Color(preset.hemi.sky).multiplyScalar(preset.hemi.intensity * 0.55));
    },
  };
}
