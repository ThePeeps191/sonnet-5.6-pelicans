// Short, strong legs and big totipalmate feet (all four toes webbed).
import * as THREE from 'three';
import { lerp, smoothstep } from '../util/math.js';
import { MeshBuilder, taperTube } from '../util/geometry.js';
import { patchMaterial } from './materials.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export function skinOf(tex, { color = 0xffffff, roughness = 0.55, repeat = [3, 3] } = {}) {
  const map = tex.map.clone();
  const bump = tex.bump.clone();
  map.repeat.set(...repeat);
  bump.repeat.set(...repeat);
  return patchMaterial(new THREE.MeshStandardMaterial({
    color, map, bumpMap: bump, bumpScale: 1.4, roughness, side: THREE.DoubleSide,
  }), { rim: 0.55, translucency: 0.05 });
}

/**
 * Foot in local space: ankle at the origin, toes toward +X, sole facing -Y.
 * `inner` is the Z direction toward the bird's midline.
 */
export function createFoot(material, clawColor, { scale = 1, inner = -1, spreadK = 1, curl = 0 } = {}) {
  const group = new THREE.Group();
  const toes = [
    { angle: 1.35, len: 0.24 }, // hallux, turned inward
    { angle: 0.56, len: 0.37 },
    { angle: 0.06, len: 0.47 },
    { angle: -0.4, len: 0.41 },
  ].map((t) => ({ angle: t.angle * inner * spreadK, len: t.len * scale }));

  const toePoint = (toe, t, out = V()) => {
    const d = toe.len * t;
    return out.set(
      Math.cos(toe.angle) * d,
      (-0.05 * smoothstep(0, 0.35, t) + 0.012 * Math.sin(Math.PI * t)) * scale - curl * t * t * toe.len,
      Math.sin(toe.angle) * d,
    );
  };

  const mb = new MeshBuilder();
  const white = new THREE.Color(1, 1, 1);
  for (const toe of toes) {
    const pts = [];
    for (let i = 0; i <= 10; i++) pts.push(toePoint(toe, i / 10));
    taperTube(pts, (t) => (lerp(0.044, 0.019, t) + 0.006 * Math.pow(Math.sin(t * Math.PI * 3), 2)) * scale, {
      segments: 22, radial: 10, color: white, builder: mb,
    });
  }
  // membranes between neighbouring toes, with a scalloped free edge
  for (let k = 0; k < toes.length - 1; k++) {
    const a = toes[k], b = toes[k + 1];
    const NU = 14, NV = 14;
    const start = mb.count;
    const pa = V(), pb = V(), p = V();
    for (let i = 0; i <= NU; i++) {
      for (let j = 0; j <= NV; j++) {
        const s = j / NV;
        const reach = 0.93 - 0.2 * Math.sin(Math.PI * s);
        const t = (i / NU) * reach;
        toePoint(a, t, pa);
        toePoint(b, t, pb);
        p.copy(pa).lerp(pb, s);
        p.y -= Math.sin(Math.PI * s) * 0.012 * scale * (i / NU);
        mb.vertex({ p, uv: [s, i / NU], c: white });
      }
    }
    mb.grid(start, NU + 1, NV + 1, inner > 0);
  }
  const geo = mb.build({ computeNormals: true });
  group.add(new THREE.Mesh(geo, material));

  const clawMat = new THREE.MeshStandardMaterial({ color: clawColor, roughness: 0.35 });
  for (const toe of toes) {
    const end = toePoint(toe, 1);
    const ahead = end.clone().sub(toePoint(toe, 0.9)).normalize();
    const claw = new THREE.Mesh(new THREE.ConeGeometry(0.019 * scale, 0.085 * scale, 8), clawMat);
    claw.position.copy(end).addScaledVector(ahead, 0.03 * scale).add(V(0, -0.008 * scale, 0));
    claw.quaternion.setFromUnitVectors(V(0, 1, 0), ahead.add(V(0, -0.35, 0)).normalize());
    group.add(claw);
  }
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return group;
}

/** A tapered limb through the given points. */
export function createLimb(points, radii, material, color = new THREE.Color(1, 1, 1)) {
  const geo = taperTube(points, (t) => {
    const f = t * (radii.length - 1);
    const i = Math.min(radii.length - 2, Math.floor(f));
    return lerp(radii[i], radii[i + 1], f - i);
  }, { segments: 40, radial: 16, color, caps: false });
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
