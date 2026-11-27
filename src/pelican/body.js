// Body, neck and head: one lofted skin on a bone chain, dressed in thousands of
// individually placed contour feathers.
import * as THREE from 'three';
import { clamp, rng, smoothstep, TAU } from '../util/math.js';
import { loftProfile, MeshBuilder, Profile } from '../util/geometry.js';

const V = () => new THREE.Vector3();

export function createBody(species, { featherMat, skinMat, seed = 3 }) {
  const profile = new Profile(species.keys);
  const uk = (ki) => profile.uOfKey(ki);
  /** Fractional key index for an arc-length u (inverse of uk). */
  const kiTable = [];
  for (let i = 0; i < species.keys.length; i++) kiTable.push(uk(i));
  const keyAt = (u) => {
    let i = 0;
    while (i < kiTable.length - 2 && u > kiTable[i + 1]) i++;
    return i + clamp((u - kiTable[i]) / (kiTable[i + 1] - kiTable[i]));
  };

  // ---------------------------------------------------------------- skeleton
  const spineAt = (ki) => {
    const s = profile.sample(uk(ki), {});
    return new THREE.Vector3(s.x, s.y, 0);
  };
  const pv = species.pivots;
  const world = {
    root: new THREE.Vector3(),
    tail: spineAt(pv.tail),
    neck1: spineAt(pv.neck1),
    neck2: spineAt(pv.neck2),
    neck3: spineAt(pv.neck3),
    head: spineAt(pv.head),
  };
  const parents = { tail: 'root', neck1: 'root', neck2: 'neck1', neck3: 'neck2', head: 'neck3' };
  const order = ['root', 'tail', 'neck1', 'neck2', 'neck3', 'head'];
  const bones = {};
  for (const name of order) {
    const b = new THREE.Bone();
    b.name = name;
    bones[name] = b;
    if (parents[name]) {
      b.position.copy(world[name]).sub(world[parents[name]]);
      bones[parents[name]].add(b);
    }
  }

  const chain = [1, 0, 2, 3, 4, 5]; // tail, body, neck…, head in order of u
  const bounds = [uk(pv.tail), uk(pv.neck1), uk(pv.neck2), uk(pv.neck3), uk(pv.head)];
  const halves = [0.045, 0.06, 0.04, 0.04, 0.032];
  const skin = (u) => {
    for (let k = 0; k < bounds.length; k++) {
      if (u < bounds[k] - halves[k]) return [chain[k], 1, 0, 0];
      if (u < bounds[k] + halves[k]) {
        const t = smoothstep(bounds[k] - halves[k], bounds[k] + halves[k], u);
        return [chain[k], 1 - t, chain[k + 1], t];
      }
    }
    return [5, 1, 0, 0];
  };

  const ctx = { profile, uk, keyAt };

  // ---------------------------------------------------------- under-skin loft
  const loftColor = new THREE.Color();
  const skinGeo = loftProfile(profile, {
    nu: 230, nv: 72, uvScale: [species.downRepeat?.[0] ?? 7, species.downRepeat?.[1] ?? 15],
    skin,
    offset: -0.004,
    paint: (u, phi, p) => {
      const r = species.paint(u, phi, p, ctx);
      return loftColor.copy(r.color).multiplyScalar(r.skin ? 1 : 0.94);
    },
  });

  // --------------------------------------------------------- contour feathers
  const R = rng(seed);
  const mb = new MeshBuilder({ skin: true, extra: [{ name: 'aFlutter', size: 1 }] });
  const p = V(), n = V(), tint = new THREE.Color();
  const across = [-1, 0, 1];
  let u = uk(species.featherRange[1]);
  const uEnd = uk(species.featherRange[0]);
  let row = 0, total = 0;
  while (u > uEnd) {
    const ki = keyAt(u);
    const size = species.featherSize(ki);
    const s = profile.sample(u, {});
    const a = s.w, b = (s.ht + s.hb) / 2;
    const circumference = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
    const count = Math.max(8, Math.round(circumference / (size.wid * 0.54)));
    for (let j = 0; j < count; j++) {
      const phi = ((j + (row % 2) * 0.5 + R.range(-0.22, 0.22)) / count) * TAU;
      const u0 = clamp(u + (R.range(-0.2, 0.2) * size.len) / profile.length);
      const probe = species.paint(u0, phi, profile.point(u0, phi, 0, p), ctx);
      if (probe.skin || species.bare?.(u0, phi, p, ctx)) continue;
      const len = size.len * R.range(0.82, 1.22);
      const wid = size.wid * R.range(0.86, 1.16);
      const lift = size.lift * R.range(0.6, 1.35);
      const swirl = R.range(-0.09, 0.09);
      const bright = 1 + R.range(-0.055, 0.045);
      const streak = species.streak ? species.streak(u0, phi, R, ctx) : null;
      const segs = size.len > 0.16 ? 4 : 3;
      const start = mb.count;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const ut = clamp(u0 - (t * len) / profile.length, 0.001, 0.999);
        const radius = Math.max(0.045, profile.radius(ut));
        for (const side of across) {
          const half = (wid * 0.5 * (1 - 0.2 * t * t)) / radius;
          const ph = phi + side * half + swirl * t;
          const rise = 0.003 + lift * t + (side === 0 ? wid * 0.07 : 0) + (row % 3) * 0.0007;
          profile.point(ut, ph, rise, p);
          profile.normal(ut, phi + side * half * 0.6 + swirl * t, n);
          const paint = species.paint(u0 - (t * len * 0.5) / profile.length, ph, p, ctx);
          tint.copy(paint.color).multiplyScalar(bright * (0.97 + 0.06 * t));
          if (streak) {
            const k = (side === 0 ? 1 : 0.25) * streak.amount * smoothstep(0, 0.5, t);
            tint.lerp(streak.color, k);
          }
          mb.vertex({
            p, n,
            uv: [0.5 + side * 0.5, t],
            c: tint,
            skin: skin(ut),
            aFlutter: size.flutter * t * t * R.range(0.4, 1.4),
          });
        }
      }
      mb.grid(start, segs + 1, 3, true);
      total++;
    }
    u -= (size.len * 0.3) / profile.length;
    row++;
  }
  const featherGeo = mb.build();

  // ---------------------------------------------------------------- assemble
  const group = new THREE.Group();
  group.add(bones.root);
  group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(order.map((o) => bones[o]));
  const meshes = [new THREE.SkinnedMesh(skinGeo, skinMat), new THREE.SkinnedMesh(featherGeo, featherMat)];
  for (const m of meshes) {
    group.add(m);
    m.updateMatrixWorld(true);
    m.bind(skeleton);
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
  }

  /**
   * A group parented to a bone but addressed in body-space coordinates, so
   * accessories can be modelled directly against the rest pose.
   */
  const anchor = (name) => {
    const g = new THREE.Group();
    g.position.copy(world[name]).negate();
    bones[name].add(g);
    return g;
  };

  return { group, bones, anchor, profile, uk, keyAt, skin, ctx, pivotWorld: world, featherCount: total };
}
