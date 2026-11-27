// A streaming silk scarf tail: Verlet cloth with aerodynamic drag, a travelling
// flutter and sphere collisions against both birds.
import * as THREE from 'three';
import { noise3 } from '../util/math.js';

const SUB = 1 / 180;

export function createScarfTail({ material, length = 1.9, width = 0.19, segments = 30, across = 6, phase = 0 }) {
  const rows = segments + 1, cols = across + 1;
  const n = rows * cols;
  const pos = new Float32Array(n * 3);
  const prev = new Float32Array(n * 3);
  const rest = length / segments;
  const widthAt = (i) => width * (0.55 + 0.45 * Math.min(1, i / 7));
  const links = [];
  const id = (i, j) => i * cols + j;
  const link = (a, b, d, k) => links.push([a, b, d, k]);
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const w = widthAt(i) / across;
      if (i < rows - 1) {
        link(id(i, j), id(i + 1, j), rest, 1);
        if (j < cols - 1) {
          const d = Math.hypot(rest, (widthAt(i) + widthAt(i + 1)) / 2 / across);
          link(id(i, j), id(i + 1, j + 1), d, 0.5);
          link(id(i, j + 1), id(i + 1, j), d, 0.5);
        }
      }
      if (j < cols - 1) link(id(i, j), id(i, j + 1), w, 1);
      if (j < cols - 2) link(id(i, j), id(i, j + 2), w * 2, 0.35);
      if (i < rows - 2) link(id(i, j), id(i + 2, j), rest * 2, 0.22);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  const uv = new Float32Array(n * 2);
  const idx = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      uv[id(i, j) * 2] = i / segments;
      uv[id(i, j) * 2 + 1] = j / across;
      if (i < segments && j < across) {
        const a = id(i, j), b = a + 1, c = a + cols, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(idx);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const anchor = new THREE.Vector3(), side = new THREE.Vector3();
  const lastAnchor = new THREE.Vector3();
  let started = false, clock = 0, accumulator = 0;

  const initialise = (a, s) => {
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const k = id(i, j) * 3;
        const w = (j / across - 0.5) * widthAt(i);
        pos[k] = a.x - i * rest;
        pos[k + 1] = a.y - i * rest * 0.08 + w * 0.8;
        pos[k + 2] = a.z + w * s.z + i * rest * 0.12;
        prev[k] = pos[k]; prev[k + 1] = pos[k + 1]; prev[k + 2] = pos[k + 2];
      }
    }
  };

  function step(windX, colliders, t) {
    const h = SUB, h2 = h * h;
    // integrate with per-vertex aerodynamics
    for (let i = 1; i < rows; i++) {
      const along = i / segments;
      for (let j = 0; j < cols; j++) {
        const k = id(i, j) * 3;
        const a = id(i - 1, j) * 3;
        const b = id(i, j === across ? j - 1 : j + 1) * 3;
        const flip = j === across ? -1 : 1;
        // surface normal from the two cloth tangents
        const ux = pos[k] - pos[a], uy = pos[k + 1] - pos[a + 1], uz = pos[k + 2] - pos[a + 2];
        const vx = (pos[b] - pos[k]) * flip, vy = (pos[b + 1] - pos[k + 1]) * flip, vz = (pos[b + 2] - pos[k + 2]) * flip;
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
        const px = pos[k], py = pos[k + 1], pz = pos[k + 2];
        const velX = (px - prev[k]) / h, velY = (py - prev[k + 1]) / h, velZ = (pz - prev[k + 2]) / h;
        const gx = noise3(px * 1.7 + t * 6.5, py * 1.7, pz * 1.7);
        const gy = noise3(px * 1.5 + t * 7.3, py * 1.5 + 9, pz * 1.5);
        const gz = noise3(px * 1.5 + t * 6.9, py * 1.5, pz * 1.5 + 4);
        const rx = windX * (1 + gx * 0.25) - velX;
        const ry = gy * 3.2 - velY;
        const rz = gz * 3.0 - velZ;
        const push = (rx * nx + ry * ny + rz * nz) * 6.5;
        // a flutter wave that grows toward the free end
        const wave = Math.sin(t * 17 - i * 0.58 + phase + j * 0.16) * 21 * along;
        const ax = nx * push + rx * 1.7;
        const ay = ny * push + ry * 1.7 - 7.5 + wave * 0.85;
        const az = nz * push + rz * 1.7 + wave * 0.45 * Math.cos(t * 3.1 + phase) + 1.4 * along;
        const damp = 0.992;
        pos[k] = px + (px - prev[k]) * damp + ax * h2;
        pos[k + 1] = py + (py - prev[k + 1]) * damp + ay * h2;
        pos[k + 2] = pz + (pz - prev[k + 2]) * damp + az * h2;
        prev[k] = px; prev[k + 1] = py; prev[k + 2] = pz;
      }
    }
    for (let it = 0; it < 5; it++) {
      // pin the knot end
      for (let j = 0; j < cols; j++) {
        const k = id(0, j) * 3;
        const w = (j / across - 0.5) * widthAt(0);
        pos[k] = anchor.x + side.x * w;
        pos[k + 1] = anchor.y + side.y * w;
        pos[k + 2] = anchor.z + side.z * w;
      }
      for (let li = 0; li < links.length; li++) {
        const l = links[li];
        const a = l[0] * 3, b = l[1] * 3;
        const dx = pos[b] - pos[a], dy = pos[b + 1] - pos[a + 1], dz = pos[b + 2] - pos[a + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const pa = l[0] < cols ? 0 : 1, pb = l[1] < cols ? 0 : 1;
        if (pa + pb === 0) continue;
        const f = ((d - l[2]) / d) * l[3] / (pa + pb);
        pos[a] += dx * f * pa; pos[a + 1] += dy * f * pa; pos[a + 2] += dz * f * pa;
        pos[b] -= dx * f * pb; pos[b + 1] -= dy * f * pb; pos[b + 2] -= dz * f * pb;
      }
    }
    for (let p = cols * 2; p < n; p++) {
      const k = p * 3;
      for (const c of colliders) {
        const dx = pos[k] - c.p.x, dy = pos[k + 1] - c.p.y, dz = pos[k + 2] - c.p.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < c.r * c.r) {
          const f = c.r / (Math.sqrt(d2) || 1e-6);
          pos[k] = c.p.x + dx * f;
          pos[k + 1] = c.p.y + dy * f;
          pos[k + 2] = c.p.z + dz * f;
        }
      }
    }
  }

  return {
    mesh,
    /** pin: Object3D the tail hangs from; colliders: [{p: Vector3, r}] in world space */
    update(dt, pin, colliders, windX) {
      pin.getWorldPosition(anchor);
      side.set(0.15, 1, 0.35).normalize();
      if (!started || lastAnchor.distanceTo(anchor) > 1.5) {
        started = true;
        initialise(anchor, side);
        lastAnchor.copy(anchor);
        for (let i = 0; i < 90; i++) { clock += SUB; step(windX, colliders, clock); }
      }
      lastAnchor.copy(anchor);
      accumulator = Math.min(accumulator + dt, SUB * 8);
      while (accumulator >= SUB) {
        clock += SUB;
        accumulator -= SUB;
        step(windX, colliders, clock);
      }
      geometry.attributes.position.needsUpdate = true;
      geometry.computeVertexNormals();
    },
    reset() { started = false; },
  };
}
