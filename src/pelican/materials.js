// Shared lighting uniforms plus the shader patches that make feathers, bills
// and pouches glow when the sun is behind them.
import * as THREE from 'three';

export const lighting = {
  uTime: { value: 0 },
  uSunDirView: { value: new THREE.Vector3(0, 0, 1) },
  uRimColor: { value: new THREE.Color(1.0, 0.62, 0.3) },
  uSkyRim: { value: new THREE.Color(0.3, 0.45, 0.7) },
  uRimPower: { value: 1.0 },
  // minimum edge light on black plumage, so wingtips still read at night
  uRimFloor: { value: 0.006 },
};

const _flat = THREE.ShaderChunk.normal_fragment_begin.replace(
  'float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;',
  'float faceDirection = 1.0;',
);

/**
 * Add rim light / translucency (and optionally wind flutter or pouch jiggle)
 * to a MeshStandardMaterial.
 */
export function patchMaterial(material, {
  rim = 1.0, translucency = 0.0, glow = null, flutter = false, noFlip = false, jiggle = null,
  matteDarks = false,
} = {}) {
  const local = {
    uRimStrength: { value: rim },
    uTranslucency: { value: translucency },
    uGlowColor: { value: new THREE.Color(glow ?? 0x000000) },
  };
  material.userData.uniforms = local;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, lighting, local, jiggle ?? {});
    if (flutter) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aFlutter;\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          {
            float gust = sin(uTime * 23.0 + position.x * 13.0 + position.z * 9.0)
                       * sin(uTime * 8.7 + position.y * 11.0 + position.x * 4.0);
            float swell = 0.65 + 0.35 * sin(uTime * 2.1 + position.x * 2.0);
            transformed += objectNormal * gust * swell * aFlutter;
          }`);
    }
    if (jiggle) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aSag;\nuniform float uTime;\nuniform float uJiggle;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          transformed.y += sin(uTime * 12.0 - position.x * 5.5) * aSag * uJiggle;
          transformed.z += sin(uTime * 8.3 - position.x * 4.2 + position.y * 3.0) * aSag * uJiggle * 0.7;`);
    }
    let fs = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uSunDirView;
        uniform vec3 uRimColor;
        uniform vec3 uSkyRim;
        uniform vec3 uGlowColor;
        uniform float uRimPower;
        uniform float uRimFloor;
        uniform float uRimStrength;
        uniform float uTranslucency;`)
      .replace('#include <opaque_fragment>', `
        {
          vec3 V = normalize(vViewPosition);
          float NoV = saturate(abs(dot(normal, V)));
          float edge = pow(1.0 - NoV, 3.0);
          float back = pow(saturate(dot(-V, uSunDirView)), 2.0);
          float sunSide = saturate(dot(normal, uSunDirView) * 0.7 + 0.55);
          vec3 albedo = diffuseColor.rgb;
          outgoingLight += uRimColor * edge * (0.22 + back * 1.5) * sunSide * uRimStrength * uRimPower * (albedo * 0.96 + uRimFloor);
          outgoingLight += uSkyRim * edge * (1.0 - sunSide) * uRimStrength * 0.35 * (albedo * 0.9 + uRimFloor * 2.0);
          outgoingLight += uRimColor * albedo * back * uTranslucency * uRimPower;
          outgoingLight += uGlowColor * uRimColor * (0.12 + back * (0.9 + edge)) * uRimPower * 0.55;
        }
        #include <opaque_fragment>`);
    if (noFlip) fs = fs.replace('#include <normal_fragment_begin>', _flat);
    if (material.alphaTest > 0 && material.map) {
      fs = fs.replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec2 texel = vMapUv * vec2(textureSize(map, 0));
          vec2 tx = dFdx(texel), ty = dFdy(texel);
          float lod = max(0.0, 0.5 * log2(max(min(dot(tx, tx), dot(ty, ty) * 4.0), 1e-6)));
          diffuseColor.a *= 1.0 + min(lod * 0.22, 0.6);
        }`);
    }
    if (matteDarks) {
      // melanin-rich feathers swallow glare; without this, black wingtips turn bronze when back-lit
      fs = fs.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        {
          float keep = mix(0.12, 1.0, smoothstep(0.015, 0.32, dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))));
          material.specularF90 *= keep;
          material.specularColor *= keep;
          material.specularColorBlended *= keep;
        }`);
    }
    shader.fragmentShader = fs;
  };
  material.customProgramCacheKey = () => `plm-${flutter}-${noFlip}-${!!jiggle}-${matteDarks}`;
  return material;
}

/** Alpha-cut feather cards. Coverage AA keeps the edges soft under MSAA. */
export function featherMaterial(map, {
  roughness = 0.68, noFlip = false, flutter = true, rim = 1.0, translucency = 0.04,
  alphaTest = 0.42, envMapIntensity = 1.0,
} = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    map, vertexColors: true, roughness, metalness: 0, side: THREE.DoubleSide,
    alphaTest, alphaToCoverage: true, envMapIntensity,
    specularIntensity: 0.3,
  });
  return patchMaterial(m, { rim, translucency, flutter, noFlip, matteDarks: true });
}

export function standard(params, patch) {
  const m = new THREE.MeshStandardMaterial(params);
  return patch ? patchMaterial(m, patch) : m;
}
