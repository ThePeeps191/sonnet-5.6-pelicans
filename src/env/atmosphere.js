// Shared atmosphere: uniforms every outdoor shader reads, the aerial
// perspective that dissolves distant things into the sky, and the night-sky
// extras (aurora) that both the sky dome and the sea reflection draw.
import * as THREE from 'three';

export const atmo = {
  uSkyCube: { value: null },
  uHazeDensity: { value: 0.0018 },
  uSunDir: { value: new THREE.Vector3(0, 0.2, -1).normalize() },
  uAurora: { value: 0 },
  uSkyTime: { value: 0 },
  uNoise2D: { value: null },
};

export const hazeGLSL = /* glsl */ `
uniform samplerCube uSkyCube;
uniform float uHazeDensity;

vec3 hazeColor(vec3 ray) {
  vec3 d = normalize(vec3(ray.x, max(ray.y, 0.0) * 0.3 + 0.016, ray.z));
  return textureLod(uSkyCube, d, 2.2).rgb;
}
float hazeAmount(float dist) {
  float x = max(dist - 22.0, 0.0) * uHazeDensity;
  return 1.0 - exp(-pow(x, 1.18));
}
`;

export const auroraGLSL = /* glsl */ `
uniform sampler2D uNoise2D;
uniform float uAurora;
uniform float uSkyTime;

vec3 auroraLight(vec3 d) {
  if (uAurora <= 0.001 || d.y <= 0.0) return vec3(0.0);
  float az = atan(d.z, d.x);
  float el = asin(clamp(d.y, -1.0, 1.0));
  float off = (az + 1.72) / 0.74;
  float window = exp(-off * off);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float t = uSkyTime * (0.006 + fi * 0.002);
    float sway = texture2D(uNoise2D, vec2(az * (0.19 + fi * 0.05) + t, 0.17 + fi * 0.31)).r;
    float fold = texture2D(uNoise2D, vec2(az * 0.62 - t * 2.0, 0.55 + fi * 0.21)).g;
    float foot = 0.10 + fi * 0.075 + (sway - 0.5) * 0.34 + (fold - 0.5) * 0.09;
    float rays = texture2D(uNoise2D, vec2(az * (2.3 + fi) + (sway + fold) * 0.4 + t * 3.0, 0.8 + fi * 0.07)).b;
    float curtain = smoothstep(foot - 0.075, foot + 0.022, el) * exp(-max(el - foot, 0.0) * (8.5 - fi * 1.5));
    curtain += exp(-abs(el - foot + 0.04) * 16.0) * 0.16;
    float shimmer = 0.4 + 1.35 * smoothstep(0.46, 0.76, rays);
    float height = smoothstep(0.0, 0.22, el - foot);
    vec3 col = mix(vec3(0.08, 0.95, 0.48), vec3(0.38, 0.16, 0.85), height);
    sum += col * curtain * shimmer * (0.27 - fi * 0.06) * smoothstep(0.55, 0.83, sway + fold * 0.3);
  }
  return sum * window * uAurora;
}
`;

/** Give a built-in material the same aerial perspective as the ocean. */
export function applyHaze(material, extra) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev?.call(material, shader, renderer);
    Object.assign(shader.uniforms, { uSkyCube: atmo.uSkyCube, uHazeDensity: atmo.uHazeDensity });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHazeWorld;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec4 hw = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            hw = instanceMatrix * hw;
          #endif
          vHazeWorld = (modelMatrix * hw).xyz;
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vHazeWorld;\n${hazeGLSL}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        {
          vec3 toPoint = vHazeWorld - cameraPosition;
          float hd = length(toPoint);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(toPoint / hd), hazeAmount(hd));
        }`);
    extra?.(shader);
  };
  const key = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `haze-${key ? key() : ''}-${material.userData.hazeKey ?? ''}`;
  return material;
}
