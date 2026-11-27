// A small CPU particle pool for sea spray (wingtip skims and leaping fish).
import * as THREE from 'three';

const MAX = 2400;

export function createSpray() {
  const pos = new Float32Array(MAX * 3);
  const info = new Float32Array(MAX * 2); // size, alpha
  const vel = new Float32Array(MAX * 3);
  const age = new Float32Array(MAX).fill(99);
  const life = new Float32Array(MAX).fill(1);
  const size = new Float32Array(MAX);
  let head = 0;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aInfo', new THREE.BufferAttribute(info, 2).setUsage(THREE.DynamicDrawUsage));

  const uniforms = { uColor: { value: new THREE.Color(1, 1, 1) }, uPixels: { value: 800 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec2 aInfo;
      uniform float uPixels;
      varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float px = aInfo.x * uPixels * projectionMatrix[1][1] * 0.5 / max(-mv.z, 0.1);
        vAlpha = aInfo.y * min(1.0, px / 1.5) * smoothstep(0.6, 2.5, -mv.z);
        gl_PointSize = clamp(px, 1.5, 90.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(p, p);
        if (r2 > 1.0) discard;
        float bead = exp(-r2 * 3.4) + 0.25 * exp(-dot(p + 0.3, p + 0.3) * 14.0);
        gl_FragColor = vec4(uColor * (0.85 + 0.4 * (1.0 - r2)), clamp(bead * vAlpha, 0.0, 1.0));
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 5;

  return {
    points,
    uniforms,
    /** velocity and spread are in units/s; drag acts toward the water's frame. */
    emit(p, velocity, spread, count, particleSize, lifetime, R = Math.random) {
      for (let i = 0; i < count; i++) {
        const k = head;
        head = (head + 1) % MAX;
        pos[k * 3] = p.x + (R() - 0.5) * 0.18;
        pos[k * 3 + 1] = p.y + (R() - 0.5) * 0.1;
        pos[k * 3 + 2] = p.z + (R() - 0.5) * 0.18;
        vel[k * 3] = velocity.x + (R() - 0.5) * spread;
        vel[k * 3 + 1] = velocity.y * (0.4 + R() * 0.9) + (R() - 0.5) * spread * 0.4;
        vel[k * 3 + 2] = velocity.z + (R() - 0.5) * spread;
        age[k] = 0;
        life[k] = lifetime * (0.55 + R() * 0.8);
        size[k] = particleSize * (0.22 + R() * R() * R() * 2.2);
      }
    },
    update(dt, flightSpeed) {
      for (let k = 0; k < MAX; k++) {
        if (age[k] > life[k]) {
          info[k * 2 + 1] = 0;
          continue;
        }
        age[k] += dt;
        // air drag pulls the droplets toward the stationary sea (moving -x)
        vel[k * 3] += (-flightSpeed - vel[k * 3]) * Math.min(1, dt * 2.2);
        vel[k * 3 + 1] -= 11 * dt;
        vel[k * 3 + 2] *= 1 - dt * 1.1;
        pos[k * 3] += vel[k * 3] * dt;
        pos[k * 3 + 1] += vel[k * 3 + 1] * dt;
        pos[k * 3 + 2] += vel[k * 3 + 2] * dt;
        const t = age[k] / life[k];
        info[k * 2] = size[k] * (0.7 + t * 1.1);
        const fade = pos[k * 3 + 1] < -0.35 ? 0 : 1;
        info[k * 2 + 1] = Math.max(0, 1 - t) * Math.min(1, t * 14 + 0.3) * 0.85 * fade;
      }
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.aInfo.needsUpdate = true;
    },
    apply(preset) {
      const sun = new THREE.Color(preset.sunColor).multiplyScalar(preset.sunIntensity * 0.16);
      uniforms.uColor.value.set(preset.sea.foam).multiply(sun.add(new THREE.Color(preset.hemi.sky).multiplyScalar(0.55)));
    },
  };
}
