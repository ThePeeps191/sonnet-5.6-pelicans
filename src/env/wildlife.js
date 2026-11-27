// Company along the way: a distant squadron of pelicans in formation, fish that
// leap clear of the sea, and a few loose feathers streaming astern.
import * as THREE from 'three';
import { clamp, curve1, lerp, rng, smoothstep, TAU } from '../util/math.js';
import { MeshBuilder, taperTube } from '../util/geometry.js';
import { applyHaze } from './atmosphere.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// --------------------------------------------------------- distant squadron
function farPelicanGeometry() {
  const mb = new MeshBuilder({ extra: [{ name: 'aSpan', size: 1 }] });
  const white = new THREE.Color('#efe9da'), black = new THREE.Color('#17151a'), orange = new THREE.Color('#e8872c');
  const body = new THREE.SphereGeometry(1, 20, 14).scale(1.35, 0.46, 0.5);
  mb.append(body, null, white, undefined, { aSpan: 0 });
  taperTube([V(0.9, 0.08, 0), V(1.5, 0.3, 0), V(1.62, 0.62, 0), V(1.82, 0.7, 0)], (t) => lerp(0.26, 0.13, Math.min(1, t * 1.6)), { segments: 14, radial: 8, color: white, builder: mb, caps: false });
  mb.append(new THREE.SphereGeometry(0.19, 12, 10), new THREE.Matrix4().makeTranslation(1.86, 0.71, 0), white, undefined, { aSpan: 0 });
  taperTube([V(1.92, 0.69, 0), V(2.55, 0.46, 0), V(3.2, 0.22, 0)], (t) => [lerp(0.09, 0.03, t), lerp(0.13, 0.025, t)], { segments: 12, radial: 8, color: orange, builder: mb });
  taperTube([V(-1.1, 0.02, 0), V(-1.75, 0.03, 0)], (t) => [lerp(0.2, 0.34, t), 0.03], { segments: 4, radial: 8, color: white, builder: mb });

  const lead = curve1([[0, 0.6], [0.4, 0.42], [0.66, 0.62], [0.86, 0.46], [1, 0.12]]);
  const trail = curve1([[0, -0.72], [0.4, -0.66], [0.66, -0.46], [0.86, -0.28], [1, -0.1]]);
  const SPAN = 4.3;
  for (const side of [1, -1]) {
    const NU = 30, NC = 6;
    const start = mb.count;
    for (let i = 0; i <= NU; i++) {
      const u = i / NU;
      for (let j = 0; j <= NC; j++) {
        const c = j / NC;
        let x = lerp(lead(u), trail(u), c);
        if (c === 1) x += (i % 2) * 0.07; // ragged feather tips
        const y = 0.12 + Math.sin(c * Math.PI) * 0.07 * (1 - u);
        const dark = u > 0.7 || (u > 0.36 && c > 0.5) ;
        mb.vertex({ p: V(x, y, side * (0.3 + u * SPAN)), n: V(0, 1, 0), c: dark ? black : white, aSpan: u });
      }
    }
    mb.grid(start, NU + 1, NC + 1, side > 0);
    // splayed primaries
    for (let f = 0; f < 6; f++) {
      const base = V(lerp(0.4, -0.15, f / 5), 0.13, side * (0.3 + SPAN * lerp(0.93, 0.8, f / 5)));
      const ang = lerp(1.38, 0.62, f / 5);
      const dir = V(-Math.cos(ang), 0, Math.sin(ang) * side);
      const len = lerp(0.95, 0.75, f / 5);
      const across = V(Math.sin(ang), 0, Math.cos(ang) * side).multiplyScalar(0.085);
      const a = mb.vertex({ p: base.clone().add(across), c: black, aSpan: 0.9 });
      const b = mb.vertex({ p: base.clone().sub(across), c: black, aSpan: 0.9 });
      const tip = mb.vertex({ p: base.clone().addScaledVector(dir, len), c: black, aSpan: 1.12 });
      mb.tri(a, b, tip);
    }
  }
  return mb.build();
}

function createSquadron() {
  const count = 9;
  const geometry = farPelicanGeometry();
  const phases = new Float32Array(count);
  const R = rng(404);
  for (let i = 0; i < count; i++) phases[i] = i * 0.62 + R() * 0.4;
  geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  const uniforms = { uFlapTime: { value: 0 } };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide, emissive: '#000000' });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSpan;\nattribute float aPhase;\nuniform float uFlapTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          // flap a few strokes, then glide — the wave runs down the formation
          float cycle = uFlapTime * 0.62 - aPhase * 0.45;
          float burst = smoothstep(0.1, 0.55, sin(cycle));
          float beat = uFlapTime * 6.4 - aPhase * 1.1;
          float lift = mix(0.16, sin(beat) * 0.55, burst);
          float reach = max(abs(position.z) - 0.3, 0.0) * step(0.001, aSpan);
          transformed.y += reach * sin(lift) + sin(beat - 1.25) * aSpan * aSpan * 0.75 * burst + aSpan * aSpan * 0.16;
          transformed.z -= sign(position.z) * reach * (1.0 - cos(lift));
          transformed.y -= sin(beat) * 0.1 * burst;
        }`);
  };
  material.customProgramCacheKey = () => 'squadron';
  applyHaze(material);
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;
  const slots = [];
  for (let i = 0; i < count; i++) {
    const rank = Math.ceil(i / 2), side = i % 2 ? 1 : -1;
    slots.push(V(-rank * 5.4 + R.range(-0.8, 0.8), R.range(-0.5, 0.5) + rank * 0.12, i === 0 ? 0 : side * rank * 3.9 + R.range(-0.6, 0.6)));
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = V();
  const group = new THREE.Group();
  group.add(mesh);
  return {
    group,
    update(time) {
      uniforms.uFlapTime.value = time;
      for (let i = 0; i < count; i++) {
        const p = slots[i].clone();
        p.y += Math.sin(time * 0.7 + i * 1.7) * 0.35;
        p.x += Math.sin(time * 0.31 + i) * 0.5;
        q.setFromEuler(new THREE.Euler(Math.sin(time * 0.5 + i) * 0.07, 0, Math.sin(time * 0.43 + i * 2) * 0.04));
        s.setScalar(0.66 + (i % 3) * 0.05);
        mesh.setMatrixAt(i, m.compose(p, q, s));
      }
      mesh.instanceMatrix.needsUpdate = true;
      group.position.set(-58 + Math.sin(time * 0.07) * 9, 11.2 + Math.sin(time * 0.19) * 1.2, -77 + Math.sin(time * 0.05) * 6);
    },
  };
}

// --------------------------------------------------------------------- fish
function fishGeometry() {
  const mb = new MeshBuilder();
  const NU = 26, NV = 16;
  const rad = curve1([[0, 0.012], [0.12, 0.045], [0.4, 0.115], [0.68, 0.13], [0.86, 0.09], [1, 0.008]]);
  const back = new THREE.Color('#23506e'), flank = new THREE.Color('#b8ccd6'), belly = new THREE.Color('#eef2ee');
  const c = new THREE.Color();
  for (let i = 0; i <= NU; i++) {
    const t = i / NU;
    const r = rad(t);
    for (let j = 0; j <= NV; j++) {
      const a = (j / NV) * TAU;
      const sin = Math.sin(a);
      c.copy(flank).lerp(back, smoothstep(0.25, 0.8, sin)).lerp(belly, smoothstep(0.2, 0.8, -sin));
      if (Math.sin(t * 60) > 0.75 && sin > 0.2) c.multiplyScalar(0.7);
      mb.vertex({ p: V((t - 0.5) * 0.9, sin * r * 1.2, Math.cos(a) * r * 0.6), c });
    }
  }
  mb.grid(0, NU + 1, NV + 1, false);
  const fin = (pts, color) => {
    const ids = pts.map((p) => mb.vertex({ p: V(...p), c: color }));
    mb.tri(ids[0], ids[1], ids[2]);
  };
  const finColor = new THREE.Color('#c9a93e');
  fin([[-0.42, 0, 0], [-0.66, 0.17, 0], [-0.55, 0, 0]], finColor);
  fin([[-0.42, 0, 0], [-0.55, 0, 0], [-0.66, -0.17, 0]], finColor);
  fin([[0.12, 0.13, 0], [-0.1, 0.23, 0], [-0.18, 0.11, 0]], finColor);
  for (const s of [1, -1]) {
    fin([[0.12, -0.04, 0.06 * s], [-0.06, -0.14, 0.13 * s], [-0.04, -0.03, 0.065 * s]], finColor);
    const eye = new THREE.SphereGeometry(0.022, 8, 6);
    mb.append(eye, new THREE.Matrix4().makeTranslation(0.31, 0.03, 0.058 * s), new THREE.Color('#0b0b0d'));
  }
  return mb.build({ computeNormals: true });
}

function createFish(ocean, spray) {
  const geometry = fishGeometry();
  const material = applyHaze(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.28, side: THREE.DoubleSide, envMapIntensity: 1.5 }));
  const group = new THREE.Group();
  const pool = Array.from({ length: 8 }, () => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.visible = false;
    group.add(mesh);
    return { mesh, t: 0, duration: 1, x: 0, z: 0, vx: 0, vz: 0, h: 1, spin: 0, active: false };
  });
  const R = rng(909);
  let next = 2.2;
  let latest = null;

  const splash = (p, time, scroll, flightSpeed, strength) => {
    spray.emit(p, V(-flightSpeed, 3.4, 0), 2.4, Math.round(34 * strength), 0.085, 0.75);
    ocean.addSplash(p.x, p.z, time, scroll, 0.75 * strength);
  };

  function launch(time, scroll, flightSpeed, delay = 0, x, z) {
    const f = pool.find((q) => !q.active);
    if (!f) return;
    f.active = true;
    f.t = -delay;
    f.duration = R.range(0.85, 1.2);
    // aim to surface a little ahead, where it will sweep through the frame
    f.x = (x ?? R.range(9, 24)) + scroll;
    f.z = z ?? R.sign() * R.range(4.5, 13);
    f.vx = R.range(1.2, 3.6) * R.sign();
    f.vz = R.range(-1.2, 1.2);
    f.h = R.range(0.9, 2.1);
    f.spin = R.range(-0.5, 0.5);
    f.size = R.range(0.7, 1.15);
    f.entered = false;
    latest = f;
  }

  return {
    group,
    launch,
    /** world position of the most recent airborne fish, or null */
    watch(out) {
      if (!latest || !latest.active || latest.t < 0) return null;
      return out.copy(latest.mesh.position);
    },
    update(time, dt, scroll, flightSpeed) {
      next -= dt;
      if (next <= 0) {
        const x = R.range(10, 22), z = R.sign() * R.range(5, 12);
        launch(time, scroll, flightSpeed, 0, x, z);
        if (R() < 0.55) launch(time, scroll, flightSpeed, R.range(0.12, 0.35), x + R.range(-1.5, 1.5), z + R.range(-1.2, 1.2));
        if (R() < 0.25) launch(time, scroll, flightSpeed, R.range(0.3, 0.6), x + R.range(-2, 2), z + R.range(-1.5, 1.5));
        next = R.range(2.6, 6.5);
      }
      for (const f of pool) {
        if (!f.active) continue;
        f.t += dt;
        if (f.t < 0) continue;
        const s = f.t / f.duration;
        const wx = f.x - scroll + f.vx * f.t;
        const wz = f.z + f.vz * f.t;
        const sea = ocean.heightAt(wx, wz, time, scroll);
        const y = sea - 0.25 + f.h * 4 * s * (1 - s);
        f.mesh.visible = true;
        f.mesh.position.set(wx, y, wz);
        const vy = (f.h * 4 * (1 - 2 * s)) / f.duration;
        f.mesh.rotation.set(0, Math.atan2(-f.vz, f.vx), 0);
        f.mesh.rotateZ(Math.atan2(vy, Math.hypot(f.vx, f.vz)));
        f.mesh.rotateX(f.spin * s * 3);
        const wiggle = Math.sin(f.t * 28) * 0.12;
        f.mesh.scale.setScalar(f.size);
        f.mesh.rotateY(wiggle);
        if (!f.entered) {
          f.entered = true;
          splash(V(wx, sea, wz), time, scroll, flightSpeed, 1);
        }
        if (s >= 1) {
          splash(V(wx, sea, wz), time, scroll, flightSpeed, 1.25);
          f.active = false;
          f.mesh.visible = false;
        }
      }
    },
  };
}

// ------------------------------------------------------------ loose feathers
function createDrift(map) {
  const geometry = new THREE.PlaneGeometry(0.085, 0.46, 2, 8);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setZ(i, Math.pow(y * 2.4, 2) * 0.07 - Math.abs(p.getX(i)) * 0.25);
    p.setX(i, p.getX(i) + y * y * 0.35);
  }
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ map, color: '#fffaf0', roughness: 0.7, side: THREE.DoubleSide, alphaTest: 0.4, alphaToCoverage: true, emissive: '#4a3a2a' });
  const group = new THREE.Group();
  const R = rng(1212);
  const items = Array.from({ length: 4 }, (_, i) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.visible = false;
    group.add(mesh);
    return { mesh, alive: false, age: -i * 0.9 - R(), life: 1, v: V(), w: V() };
  });
  return {
    group,
    update(dt, origin) {
      for (const f of items) {
        f.age += dt;
        if (f.age < 0) continue;
        if (f.alive && f.age > f.life) {
          f.alive = false;
          f.mesh.visible = false;
          f.age = -R.range(0.6, 5);
          continue;
        }
        if (!f.alive) {
          f.alive = true;
          f.age = 0;
          f.life = R.range(2.2, 3.6);
          f.mesh.position.copy(origin).add(V(R.range(-0.3, 0.3), R.range(-0.15, 0.2), R.range(-0.9, 0.9)));
          f.v.set(R.range(-1.4, -0.4), R.range(-0.1, 0.6), R.range(-0.5, 0.5));
          f.w.set(R.range(-6, 6), R.range(-4, 4), R.range(-5, 5));
          f.mesh.scale.setScalar(R.range(0.3, 0.6));
        }
        f.v.x += (-6.5 - f.v.x) * dt * 0.9;
        f.v.y -= 0.55 * dt;
        f.mesh.position.addScaledVector(f.v, dt);
        f.mesh.position.y += Math.sin(f.age * 6 + f.w.x) * dt * 0.35;
        f.mesh.rotation.x += f.w.x * dt * 0.5;
        f.mesh.rotation.y += f.w.y * dt * 0.5;
        f.mesh.rotation.z += f.w.z * dt * 0.5;
        const k = clamp(Math.min(f.age * 5, (f.life - f.age) * 2));
        f.mesh.visible = k > 0.02;
      }
    },
  };
}

export function createWildlife(ocean, spray, featherMap) {
  const squadron = createSquadron();
  const fish = createFish(ocean, spray);
  const drift = createDrift(featherMap);
  const group = new THREE.Group();
  group.add(squadron.group, fish.group, drift.group);
  return { group, squadron, fish, drift };
}
