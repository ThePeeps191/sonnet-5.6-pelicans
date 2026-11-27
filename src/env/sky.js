// The sky is raymarched once per time of day into an HDR cubemap: gradient,
// sun glow, volumetric cumulus and wispy cirrus. That single bake then drives
// the backdrop, the sea reflections, the haze and (via PMREM) the image-based
// lighting on the birds. The sun/moon disc, stars and aurora are drawn live.
import * as THREE from 'three';
import { cloudNoiseTexture } from '../util/textures.js';
import { atmo, auroraGLSL } from './atmosphere.js';

const dirFrom = (elevationDeg, azimuthDeg) => {
  const e = THREE.MathUtils.degToRad(elevationDeg), a = THREE.MathUtils.degToRad(azimuthDeg);
  return new THREE.Vector3(Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a));
};

const bakeVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const bakeFragment = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uCloudNoise;
uniform vec3 uSun;
uniform vec3 uZenith, uMid, uHorizonSun, uHorizonAnti, uGlow;
uniform vec3 uCloudLit, uCloudShade, uCloudTop, uCirrus, uSeaBounce, uOffset;
uniform float uGlowStrength, uCloudGain, uCoverage, uCirrusAmount;
varying vec3 vDir;

const float PLANET = 90.0;
const float BASE = 1.15;
const float TOP = 2.45;

vec3 skyGradient(vec3 rd) {
  float h = max(rd.y, 0.0);
  vec2 flatRay = normalize(rd.xz + vec2(1e-5));
  vec2 flatSun = normalize(uSun.xz);
  float toward = clamp(dot(flatRay, flatSun) * 0.5 + 0.5, 0.0, 1.0);
  float warm = pow(toward, 3.2);
  vec3 horizon = mix(uHorizonAnti, uHorizonSun, warm);
  vec3 col = mix(horizon, uMid, smoothstep(0.0, 0.3, pow(h, 0.82)));
  col = mix(col, uZenith, smoothstep(0.12, 0.78, h));
  float mu = max(dot(rd, uSun), 0.0);
  float low = exp(-h * 5.5);
  col += uGlow * uGlowStrength * (pow(mu, 5.0) * 0.22 * (0.4 + low) + pow(mu, 40.0) * 0.5 + pow(mu, 380.0) * 1.7);
  col += uHorizonSun * low * pow(toward, 8.0) * 0.22 * uGlowStrength;
  return col;
}

float shellDistance(vec3 rd, float h) {
  float b = PLANET * rd.y;
  float c = PLANET * PLANET - (PLANET + h) * (PLANET + h);
  return -b + sqrt(b * b - c);
}

float cloudDensity(vec3 p, bool cheap) {
  float h = (length(p + vec3(0.0, PLANET, 0.0)) - PLANET - BASE) / (TOP - BASE);
  if (h < 0.0 || h > 1.0) return 0.0;
  vec3 w = p + uOffset;
  float weather = texture(uCloudNoise, vec3(w.xz * 0.052, 0.31)).r;
  float cover = clamp(uCoverage + (weather - 0.55) * 0.85, 0.0, 1.0);
  float shape = texture(uCloudNoise, w * vec3(0.19, 0.23, 0.19)).r;
  float lumps = texture(uCloudNoise, w * 0.47 + 0.21).r;
  shape = shape * 0.74 + lumps * 0.26;
  float profile = smoothstep(0.0, 0.1, h) * (1.0 - smoothstep(0.18 + weather * 0.5, 1.0, h));
  float d = clamp((shape * profile - (1.0 - cover)) / max(cover, 1e-3), 0.0, 1.0);
  if (cheap || d <= 0.0) return d;
  vec4 fine = texture(uCloudNoise, w * 0.93);
  vec4 finer = texture(uCloudNoise, w * 2.3);
  float wisp = texture(uCloudNoise, w * 5.1 + fine.rgb * 0.12).b;
  float erosion = fine.g * 0.45 + fine.b * 0.27 + finer.a * 0.14 + wisp * 0.14;
  float bite = clamp((1.0 - erosion) * 0.52, 0.0, 0.9);
  d = clamp((d - bite) / (1.0 - bite), 0.0, 1.0);
  return d;
}

float henyey(float mu, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (4.0 * 3.14159 * pow(1.0 + g2 - 2.0 * g * mu, 1.5));
}

void main() {
  vec3 rd = normalize(vDir);
  vec3 sky = skyGradient(rd);
  float transmittance = 1.0;
  vec3 col = sky;

  if (rd.y > -0.004) {
    vec3 up = vec3(rd.x, max(rd.y, 0.004), rd.z);
    up = normalize(up);
    float mu = dot(up, uSun);

    // ---- high cirrus, stretched along the wind
    vec2 cp = up.xz / (up.y + 0.11);
    vec2 s = vec2(cp.x * 0.86 + cp.y * 0.5, cp.y * 0.86 - cp.x * 0.5);
    float warp = texture(uCloudNoise, vec3(s * 0.09 + uOffset.xz * 0.05, 0.66)).r;
    float streak = texture(uCloudNoise, vec3(s.x * 0.05 + warp * 0.3, s.y * 0.34 + warp * 0.22, 0.12)).r;
    float strand = texture(uCloudNoise, vec3(s.x * 0.17 + warp * 0.5, s.y * 1.35 + warp * 0.6, 0.83)).r;
    float veil = smoothstep(0.46, 0.92, streak * 0.72 + strand * 0.34);
    veil *= smoothstep(0.02, 0.24, up.y) * uCirrusAmount;
    vec3 cirrusCol = mix(uCirrus * 0.75, uCirrus * 1.5, pow(max(mu, 0.0), 3.0)) + uGlow * pow(max(mu, 0.0), 12.0) * 0.5;
    sky = mix(sky, cirrusCol, veil * 0.62);

    // ---- volumetric cumulus
    float t0 = shellDistance(up, BASE);
    float t1 = shellDistance(up, TOP);
    const int STEPS = 96;
    float span = min(t1 - t0, 9.0);
    float stepLen = span / float(STEPS);
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float t = t0 + stepLen * jitter;
    float T = 1.0;
    vec3 acc = vec3(0.0);
    float phase = mix(henyey(mu, 0.62), henyey(mu, -0.2), 0.3) * 4.0 * 3.14159;
    for (int i = 0; i < STEPS; i++) {
      vec3 p = up * t;
      float d = cloudDensity(p, false);
      if (d > 0.002) {
        float tau = 0.0;
        float ls = 0.07;
        vec3 lp = p;
        for (int j = 0; j < 6; j++) {
          lp += uSun * ls;
          tau += cloudDensity(lp, j > 2) * ls;
          ls *= 1.5;
        }
        float h = clamp((length(p + vec3(0.0, PLANET, 0.0)) - PLANET - BASE) / (TOP - BASE), 0.0, 1.0);
        float beer = max(exp(-tau * 7.5), exp(-tau * 1.7) * 0.42);
        float powder = 1.0 - exp(-d * 9.0) * 0.45;
        vec3 ambient = mix(uCloudShade, uCloudTop, h);
        vec3 light = uCloudLit * uCloudGain * beer * powder * (0.46 + 0.34 * phase);
        vec3 S = ambient * 0.68 + light;
        float stepT = exp(-d * stepLen * 17.0);
        acc += T * (1.0 - stepT) * S;
        T *= stepT;
        if (T < 0.012) break;
      }
      t += stepLen;
    }
    float fade = exp(-max(t0 - 2.5, 0.0) * 0.085);
    vec3 clouded = sky * T + acc;
    col = mix(sky, clouded, fade);
    transmittance = mix(1.0, T, fade) * (1.0 - veil * 0.35);
  }

  // below the horizon: a soft sea-coloured bounce for image-based lighting
  float under = 1.0 - smoothstep(-0.16, 0.0, rd.y);
  col = mix(col, uSeaBounce, under);
  gl_FragColor = vec4(col, transmittance);
}
`;

const domeVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = clip.xyww;
}
`;

const domeFragment = /* glsl */ `
uniform samplerCube uSkyCube;
uniform vec3 uSunDir;
uniform vec3 uDisc;
uniform float uDiscRadius, uMoon, uStars;
varying vec3 vDir;
${auroraGLSL}

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float starLayer(vec3 d, float scale, float cut) {
  vec3 p = d * scale;
  vec3 i = floor(p);
  vec3 f = fract(p) - 0.5;
  float h = hash13(i);
  if (h < cut) return 0.0;
  vec3 o = (vec3(hash13(i + 1.7), hash13(i + 4.3), hash13(i + 9.1)) - 0.5) * 0.6;
  float r = length(f - o);
  float px = length(fwidth(p));
  float star = exp(-r * r / max(px * px * 0.35, 0.0016));
  float twinkle = 0.72 + 0.28 * sin(uSkyTime * (1.5 + h * 3.0) + h * 640.0);
  return star * twinkle * pow((h - cut) / (1.0 - cut), 2.0) * min(1.0, 0.05 / max(px, 0.02));
}

void main() {
  vec3 d = normalize(vDir);
  vec4 sky = texture(uSkyCube, d);
  vec3 col = sky.rgb;
  float clear = sky.a * smoothstep(-0.003, 0.004, d.y);

  if (uStars > 0.0) {
    float s = starLayer(d, 190.0, 0.972) * 2.6 + starLayer(d, 420.0, 0.955) * 1.1;
    vec3 band = normalize(vec3(0.35, 0.55, 0.76));
    float across = dot(d, band) * 5.0;
    float milk = exp(-across * across);
    float grain = texture(uNoise2D, d.xz * 1.7 + d.y).r;
    s += starLayer(d, 640.0, 0.94) * milk * 1.4;
    col += (vec3(0.82, 0.9, 1.0) * s * 3.0 + vec3(0.05, 0.07, 0.13) * milk * grain * grain * 1.2)
         * uStars * clear * clear * smoothstep(0.0, 0.14, d.y);
  }
  col += auroraLight(d) * clear;

  float ang = acos(clamp(dot(d, uSunDir), -1.0, 1.0));
  float aa = fwidth(ang) * 1.2;
  float disc = 1.0 - smoothstep(uDiscRadius - aa, uDiscRadius + aa, ang);
  if (uMoon > 0.5) {
    vec3 right = normalize(cross(uSunDir, vec3(0.0, 1.0, 0.0)));
    vec3 upv = cross(right, uSunDir);
    vec2 m = vec2(dot(d, right), dot(d, upv)) / uDiscRadius;
    float mare = texture(uNoise2D, m * 0.23 + 0.31).r;
    float crater = texture(uNoise2D, m * 0.71 + 0.6).g;
    float albedo = 1.0 - smoothstep(0.4, 0.64, mare) * 0.5 - smoothstep(0.56, 0.78, crater) * 0.24;
    float limb = 0.72 + 0.28 * sqrt(max(0.0, 1.0 - dot(m, m)));
    col = mix(col, uDisc * albedo * limb, disc * smoothstep(0.1, 0.8, clear));
    col += uDisc * (exp(-ang * 44.0) * 0.12 + exp(-ang * 11.0) * 0.022) * (0.35 + 0.65 * sky.a) * (1.0 - disc);
  } else {
    float limb = 0.65 + 0.35 * sqrt(max(0.0, 1.0 - pow(ang / uDiscRadius, 2.0)));
    col += uDisc * disc * limb * clear * clear;
    col += uDisc * (exp(-ang * 70.0) * 0.028 + exp(-ang * 16.0) * 0.0045) * (0.25 + 0.75 * sky.a);
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

export function createSky(renderer) {
  const cubeRT = new THREE.WebGLCubeRenderTarget(1024, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
  });
  const cubeCamera = new THREE.CubeCamera(0.1, 100, cubeRT);
  atmo.uSkyCube.value = cubeRT.texture;

  const color = () => ({ value: new THREE.Color() });
  const bakeUniforms = {
    uCloudNoise: { value: cloudNoiseTexture(64) },
    uSun: atmo.uSunDir,
    uZenith: color(), uMid: color(), uHorizonSun: color(), uHorizonAnti: color(), uGlow: color(),
    uCloudLit: color(), uCloudShade: color(), uCloudTop: color(), uCirrus: color(), uSeaBounce: color(),
    uOffset: { value: new THREE.Vector3() },
    uGlowStrength: { value: 1 }, uCloudGain: { value: 1 }, uCoverage: { value: 0.5 }, uCirrusAmount: { value: 1 },
  };
  const bakeScene = new THREE.Scene();
  const bakeMesh = new THREE.Mesh(
    new THREE.SphereGeometry(10, 48, 24),
    new THREE.ShaderMaterial({ uniforms: bakeUniforms, vertexShader: bakeVertex, fragmentShader: bakeFragment, side: THREE.BackSide, depthWrite: false }),
  );
  bakeScene.add(bakeMesh);

  const domeUniforms = {
    uSkyCube: atmo.uSkyCube,
    uSunDir: atmo.uSunDir,
    uDisc: { value: new THREE.Vector3() },
    uDiscRadius: { value: 0.017 },
    uMoon: { value: 0 },
    uStars: { value: 0 },
    uNoise2D: atmo.uNoise2D,
    uAurora: atmo.uAurora,
    uSkyTime: atmo.uSkyTime,
  };
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1, 48, 32),
    new THREE.ShaderMaterial({ uniforms: domeUniforms, vertexShader: domeVertex, fragmentShader: domeFragment, side: THREE.BackSide, depthWrite: false }),
  );
  dome.scale.setScalar(100);
  dome.frustumCulled = false;
  dome.renderOrder = -100;
  dome.onBeforeRender = (_r, _s, camera) => {
    dome.position.copy(camera.position);
    dome.updateMatrixWorld();
  };

  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT = null;

  return {
    dome,
    cubeRT,
    sunDirection: atmo.uSunDir.value,
    /** Re-bake for a preset and return the pre-filtered environment map. */
    apply(preset) {
      atmo.uSunDir.value.copy(dirFrom(preset.sunElevation, preset.sunAzimuth));
      const s = preset.sky;
      const u = bakeUniforms;
      u.uZenith.value.set(s.zenith);
      u.uMid.value.set(s.mid);
      u.uHorizonSun.value.set(s.horizonSun);
      u.uHorizonAnti.value.set(s.horizonAnti);
      u.uGlow.value.set(s.glow);
      u.uGlowStrength.value = s.glowStrength;
      u.uCloudLit.value.set(s.cloudLit);
      u.uCloudGain.value = s.cloudLitGain;
      u.uCloudShade.value.set(s.cloudShade);
      u.uCloudTop.value.set(s.cloudTop);
      u.uCirrus.value.set(s.cirrus);
      u.uCirrusAmount.value = s.cirrusAmount;
      u.uCoverage.value = s.coverage;
      u.uSeaBounce.value.set(s.seaBounce);
      u.uOffset.value.fromArray(s.offset);
      domeUniforms.uDisc.value.fromArray(preset.sunDisk);
      domeUniforms.uDiscRadius.value = preset.discRadius;
      domeUniforms.uMoon.value = preset.moon;
      domeUniforms.uStars.value = preset.stars;
      atmo.uHazeDensity.value = preset.haze;
      atmo.uAurora.value = preset.aurora;
      cubeCamera.update(renderer, bakeScene);
      envRT = pmrem.fromCubemap(cubeRT.texture, envRT);
      return envRT.texture;
    },
  };
}
