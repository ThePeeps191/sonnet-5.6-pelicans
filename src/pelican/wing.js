// A fully feathered, skinned wing. It is modelled spread flat (span along ±Z,
// leading edge toward +X) and then posed purely with bones.
import * as THREE from 'three';
import { clamp, curve1, lerp, rng, smoothstep, TAU } from '../util/math.js';
import { MeshBuilder } from '../util/geometry.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const DEG = Math.PI / 180;

/**
 * Append one flight/covert feather card.
 *  base: quill position, dir: unit vector toward the tip, lead: unit vector
 *  toward the narrow leading vane, normal: upper surface direction.
 */
export function addFeather(mb, {
  base, dir, lead, normal, length, width, color, tipColor = null, atlas = 0,
  slot = 0, camber = 0.035, roll = 0.11, segments = 9, skin = null, height = null,
  under = false, flutter = 0, ridge = 0.005, ao = 0.2,
}) {
  const cols = [-1, -0.5, 0, 0.5, 1];
  const start = mb.count;
  const p = V(), c = new THREE.Color();
  const facing = under ? normal.clone().negate() : normal;
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    let w = width * (0.55 + 0.45 * smoothstep(0, 0.14, u));
    if (slot > 0) w *= 1 - slot * smoothstep(0.42, 0.66, u);
    // flight feathers taper in the geometry; coverts stay broad so their ends read round
    if (atlas === 0) {
      if (u > 0.76) w *= Math.max(0.24, Math.sqrt(1 - ((u - 0.76) / 0.245) ** 2));
    } else if (u > 0.9) {
      w *= Math.max(0.62, Math.sqrt(1 - ((u - 0.9) / 0.13) ** 2));
    }
    for (const a of cols) {
      const aw = a * w * (a > 0 ? 0.42 : 0.58);
      p.copy(base).addScaledVector(dir, length * u).addScaledVector(lead, aw);
      let lift = -camber * length * u * u + roll * aw - 0.01 * a * a;
      if (a === 0) lift += ridge * (1 - u);
      if (height) lift += height(p, u);
      p.addScaledVector(normal, lift);
      c.copy(color);
      if (tipColor) c.lerp(tipColor, smoothstep(0.35, 0.92, u));
      // baked occlusion: each row shades the quills of the row beneath it,
      // and the free tip catches a little extra light
      c.multiplyScalar(1 - ao * (1 - smoothstep(0.12, 0.74, u)) - ao * 0.14 * Math.abs(a) * (a < 0 ? 1 : 0.4));
      mb.vertex({
        p,
        n: facing,
        uv: [atlas * 0.5 + (0.5 + a * 0.485) * 0.5, u],
        c,
        skin: skin ? skin(p, u) : undefined,
        aFlutter: flutter * u * u,
      });
    }
  }
  // front faces point along +normal (or -normal for under-wing feathers)
  const side = V().crossVectors(lead, dir).dot(normal);
  const flip = under ? side > 0 : side < 0;
  mb.grid(start, segments + 1, cols.length, !flip);
}

function polyline(points) {
  const lens = [0];
  for (let i = 1; i < points.length; i++) lens.push(lens[i - 1] + points[i].distanceTo(points[i - 1]));
  const total = lens[lens.length - 1];
  return (f, out = V()) => {
    const d = f * total;
    let i = 0;
    while (i < points.length - 2 && d > lens[i + 1]) i++;
    const k = (d - lens[i]) / Math.max(1e-6, lens[i + 1] - lens[i]);
    return out.copy(points[i]).lerp(points[i + 1], k);
  };
}

const pick = (spec, f) => (Array.isArray(spec) ? lerp(spec[0], spec[1], f) : spec);

/**
 * @param layout  proportions and feather rows (see species.js)
 * @param side    +1 right wing (+Z), -1 left wing
 */
export function createWing(layout, side, { featherMat, armMat, seed = 1 }) {
  const R = rng(seed * 131 + (side > 0 ? 1 : 2));
  const k = layout.scale ?? 1;
  const mir = (a) => V(a[0] * k, a[1] * k, a[2] * k * side);
  const J = {};
  for (const [name, a] of Object.entries(layout.joints)) J[name] = mir(a);

  // ---- aerofoil description of the muscular part of the wing
  const prof = layout.arm;
  const zKeys = (i) => curve1(prof.map((q) => [q[0] * k, q[i] * k]));
  const leadAt = zKeys(1), chordAt = zKeys(2), thickAt = zKeys(3);
  const boneNodes = [
    V(J.S.x, J.S.y, -0.3 * k * side), J.S, J.E, J.W, J.H,
    V(J.H.x, J.H.y, J.H.z + 0.2 * k * side),
  ];
  const boneAt = (az) => {
    let i = 0;
    while (i < boneNodes.length - 2 && az > Math.abs(boneNodes[i + 1].z)) i++;
    const a = boneNodes[i], b = boneNodes[i + 1];
    const za = i === 0 ? -0.3 * k : Math.abs(a.z), zb = Math.abs(b.z);
    const t = clamp((az - za) / Math.max(1e-6, zb - za));
    return [lerp(a.x, b.x, t), lerp(a.y, b.y, t)];
  };
  /** Height of the aerofoil above (sign=1) or below (sign=-1) the bone. */
  const surface = (x, z, sign) => {
    const az = Math.abs(z);
    if (az > prof[prof.length - 1][0] * k) return 0;
    const [bx] = boneAt(az);
    const chord = chordAt(az);
    const c = (leadAt(az) - (x - bx)) / chord;
    if (c > 1.15) return 0;
    const cc = clamp(c, 0.03, 1);
    const cos = 1 - 2 * cc;
    const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
    return sign * (thickAt(az) / 2) * sin * (1 + 0.35 * cos) * (1 - smoothstep(0.9, 1.15, c));
  };

  // ---- bones
  const bone = (name, world, parent, parentWorld) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.copy(world).sub(parentWorld);
    parent?.add(b);
    return b;
  };
  const root = bone('root', J.S, null, V());
  const humerus = bone('humerus', J.S, root, J.S);
  const forearm = bone('forearm', J.E, humerus, J.S);
  const hand = bone('hand', J.W, forearm, J.E);
  const bones = [root, humerus, forearm, hand];

  const zE = Math.abs(J.E.z), zW = Math.abs(J.W.z), blend = 0.2 * k;
  /** Arm-bone weights as a function of span position. */
  const armSkin = (z) => {
    const az = Math.abs(z);
    if (az < zE - blend) return [1, 1, 0, 0];
    if (az < zE + blend) { const t = smoothstep(zE - blend, zE + blend, az); return [1, 1 - t, 2, t]; }
    if (az < zW - blend) return [2, 1, 0, 0];
    if (az < zW + blend) { const t = smoothstep(zW - blend, zW + blend, az); return [2, 1 - t, 3, t]; }
    return [3, 1, 0, 0];
  };

  const featherDir = (deg) => V(-Math.cos(deg * DEG), 0, Math.sin(deg * DEG) * side);
  const featherLead = (deg) => V(Math.sin(deg * DEG), 0, Math.cos(deg * DEG) * side);

  const mb = new MeshBuilder({ skin: true, extra: [{ name: 'aFlutter', size: 1 }] });
  const colorFn = layout.color;
  let layer = 0;

  // ---- primaries, each with its own two-bone chain so tips can bend and splay
  const P = layout.primaries;
  const primaryPath = polyline(P.path.map((n) => J[n]));
  const primaries = [];
  const nP = P.angle.length;
  for (let i = 0; i < nP; i++) {
    const f = i / (nP - 1);
    const base = primaryPath(f).add(mir(P.offset));
    const dir = featherDir(P.angle[i]);
    const length = P.length[i] * k;
    const mid = base.clone().addScaledVector(dir, length * 0.5);
    const b0 = bone(`p${i}`, base, hand, J.W);
    const b1 = bone(`p${i}t`, mid, b0, base);
    const i0 = bones.push(b0) - 1;
    const i1 = bones.push(b1) - 1;
    primaries.push({ base: b0, tip: b1, dir, axis: V().crossVectors(dir, UP).normalize(), f });
    addFeather(mb, {
      base, dir, lead: featherLead(P.angle[i]), normal: UP,
      length, width: P.width[i] * k, slot: P.slot[i], segments: 14, camber: 0.02,
      color: colorFn('primary', f, R), tipColor: colorFn('primaryTip', f, R),
      atlas: 0, roll: P.slot[i] > 0.3 ? 0.03 : 0.1,
      skin: (_, u) => {
        const t = smoothstep(0.3, 0.72, u);
        return [i0, 1 - t, i1, t];
      },
      height: () => -0.004 * k - i * 0.0016 * k,
      flutter: 0.006 * k,
    });
  }

  // ---- secondaries, tertials, coverts
  const addRow = (row, rowIndex, under) => {
    const path = polyline(row.path.map((n) => J[n]));
    for (let i = 0; i < row.count; i++) {
      const f = row.count === 1 ? 0 : i / (row.count - 1);
      const fj = clamp(f + R.range(-0.34, 0.34) / row.count);
      const base = path(pick(row.span ?? [0, 1], fj)).add(mir(row.offset));
      base.x += R.range(-0.016, 0.016) * k;
      const angle = pick(row.angle, f) + R.range(-3.4, 3.4);
      const jitter = row.jitter ?? 0.13;
      // a soft ripple plus noise: neighbouring tips never form a straight edge
      const length = pick(row.length, f) * k * (1 + Math.sin(i * 2.4 + rowIndex) * jitter * 0.35 + R.range(-jitter, jitter) * 0.75);
      const dir = featherDir(angle);
      const global = (row.order ?? 0) + f;
      const skin = row.bone !== undefined
        ? () => [row.bone, 1, 0, 0]
        : (() => { const s = armSkin(base.z); return () => s; })();
      const sign = under ? -1 : 1;
      const layerY = (row.layer - (row.layerSlope ?? 0.004) * global) * k;
      addFeather(mb, {
        base, dir, lead: featherLead(angle), normal: UP, length, width: row.width * k,
        color: colorFn(row.tag, f, R), tipColor: colorFn(`${row.tag}Tip`, f, R),
        atlas: row.atlas ?? 1, segments: row.segments ?? 6, camber: row.camber ?? 0.03,
        under, skin, flutter: (row.flutter ?? 0.004) * k, ao: row.ao ?? 0.24,
        height: (p) => surface(p.x, p.z, sign) + layerY + (R.range(-0.0006, 0.0006) * k),
      });
      layer++;
    }
  };
  layout.rows.forEach((row, i) => addRow(row, i, false));
  layout.under.forEach((row, i) => addRow(row, i, true));

  // blend true surface normals with the card's facing for soft, readable shading
  const bias = mb.nor.slice();
  const feathers = mb.build({ computeNormals: true });
  const na = feathers.attributes.normal;
  for (let i = 0; i < na.count; i++) {
    const nx = na.getX(i) + bias[i * 3] * 1.3, ny = na.getY(i) + bias[i * 3 + 1] * 1.3, nz = na.getZ(i) + bias[i * 3 + 2] * 1.3;
    const l = Math.hypot(nx, ny, nz) || 1;
    na.setXYZ(i, nx / l, ny / l, nz / l);
  }

  // ---- arm: a lofted aerofoil under the coverts
  const arm = new MeshBuilder({ skin: true, extra: [{ name: 'aFlutter', size: 1 }] });
  const NU = 60, NV = 28;
  const zEnd = prof[prof.length - 1][0] * k, zStart = prof[0][0] * k;
  const p = V(), c = new THREE.Color();
  for (let i = 0; i <= NU; i++) {
    const az = lerp(zStart, zEnd, i / NU);
    const [bx, by] = boneAt(az);
    const cap = i === NU || i === 0 ? 0.15 : 1;
    for (let j = 0; j <= NV; j++) {
      const a = (j / NV) * TAU;
      const cos = Math.cos(a), sin = Math.sin(a);
      const chord = chordAt(az) * cap;
      const x = bx + leadAt(az) - chord * (1 - cos) / 2;
      const y = by + (thickAt(az) / 2) * sin * (1 + 0.35 * cos) * cap * 0.96;
      p.set(x, y, az * side);
      c.copy(colorFn(sin >= 0 ? 'arm' : 'armUnder', az / zEnd, R, (1 - cos) / 2));
      arm.vertex({ p, uv: [(az / k) * 2.2, (j / NV) * 3], c, skin: armSkin(az), aFlutter: 0 });
    }
  }
  arm.grid(0, NU + 1, NV + 1, side < 0);
  const armGeo = arm.build({ computeNormals: true });

  const group = new THREE.Group();
  group.add(root);
  group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const meshes = [new THREE.SkinnedMesh(feathers, featherMat), new THREE.SkinnedMesh(armGeo, armMat)];
  for (const m of meshes) {
    group.add(m);
    m.updateMatrixWorld(true);
    m.bind(skeleton);
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
  }
  // geometry is authored relative to the shoulder joint; place it on the body
  if (layout.mount) group.position.set(layout.mount[0], layout.mount[1], layout.mount[2] * side);

  // ---- posing
  const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), spreadQ = new THREE.Quaternion();

  /**
   * Procedural flight pose. Angles in radians; positive elev raises the wing,
   * positive sweep swings it forward.
   */
  function flight({ shoulder, elbow, wrist, bend = 0, spread = 0, flex = 0 }) {
    humerus.rotation.set(-shoulder.elev * side, shoulder.sweep * side, shoulder.pitch);
    forearm.rotation.set(-elbow.elev * side, elbow.sweep * side, elbow.pitch);
    hand.rotation.set(-wrist.elev * side, wrist.sweep * side, wrist.pitch);
    for (const pr of primaries) {
      const w = 0.22 + 0.78 * pr.f;
      const wobble = Math.sin(flex + pr.f * 3.1) * 0.016 * w;
      spreadQ.setFromAxisAngle(UP, spread * (pr.f - 0.45) * side);
      q.setFromAxisAngle(pr.axis, bend * w * 0.42 + wobble);
      pr.base.quaternion.copy(spreadQ).multiply(q);
      q2.setFromAxisAngle(pr.axis, bend * w * 0.62 + wobble * 1.4);
      pr.tip.quaternion.copy(q2);
    }
  }

  // Frame for a limb segment from (direction, feather-trailing direction).
  const frame = (dir, back) => {
    const d = dir.clone().normalize();
    const b = back.clone().addScaledVector(d, -back.dot(d)).normalize();
    const n = V().crossVectors(b, d).multiplyScalar(side);
    return new THREE.Matrix4().makeBasis(d, b, n);
  };
  const restDirs = [J.E.clone().sub(J.S), J.W.clone().sub(J.E), J.H.clone().sub(J.W)];
  const restFrames = restDirs.map((d) => frame(d, V(-1, 0, 0)));

  /**
   * Compile an aimed pose. Each entry is [dir, back] given for the RIGHT wing;
   * it is mirrored automatically. Returns three local quaternions.
   */
  function compile(pose) {
    const parent = new THREE.Quaternion();
    return pose.map(([d, b], i) => {
      const target = frame(V(d[0], d[1], d[2] * side), V(b[0], b[1], b[2] * side));
      const m = target.multiply(restFrames[i].clone().transpose());
      const world = new THREE.Quaternion().setFromRotationMatrix(m);
      const localQ = parent.clone().invert().multiply(world);
      parent.copy(world);
      return localQ;
    });
  }
  const joints = [humerus, forearm, hand];
  function applyPose(a, b = null, t = 0) {
    joints.forEach((j, i) => {
      j.quaternion.copy(a[i]);
      if (b) j.quaternion.slerp(b[i], t);
    });
  }
  function setPrimaries(spread, bend) {
    for (const pr of primaries) {
      spreadQ.setFromAxisAngle(UP, spread * (pr.f - 0.5) * side);
      q.setFromAxisAngle(pr.axis, bend * (0.3 + 0.7 * pr.f));
      pr.base.quaternion.copy(spreadQ).multiply(q);
      pr.tip.quaternion.copy(q);
    }
  }

  // world-space probes
  const tipLocal = primaries[7].dir.clone().multiplyScalar(P.length[7] * k * 0.5);
  const tipWorld = (out = V()) => primaries[7].tip.localToWorld(out.copy(tipLocal));
  const gripLocal = primaries[8].dir.clone().multiplyScalar(P.length[8] * k * 0.12);
  const gripWorld = (out = V()) => primaries[8].base.localToWorld(out.copy(gripLocal));

  return { group, root, humerus, forearm, hand, primaries, flight, compile, applyPose, setPrimaries, tipWorld, gripWorld, side };
}
