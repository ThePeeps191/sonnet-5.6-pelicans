// Tack for the mount: woven saddle blanket with tassels, tooled saddle, girth,
// stirrups, bridle and rope reins, a bedroll, a fish satchel and a lantern.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lerp, noise3, smoothstep, TAU } from '../util/math.js';
import { MeshBuilder, taperTube } from '../util/geometry.js';
import { blanketTexture, ropeTexture } from '../util/textures.js';
import { patchMaterial } from '../pelican/materials.js';
import { brassMaterial, leatherMaterial } from './gear.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TOP = Math.PI / 2;

const mesh = (geo, mat, parent) => {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  parent?.add(m);
  return m;
};

export function createTack(mount) {
  const { profile, uk } = mount.body;
  const root = mount.rootAnchor;
  const brass = brassMaterial();
  const saddleLeather = leatherMaterial('#7a3b1a', { stitches: true, seed: 3 });
  const darkLeather = leatherMaterial('#3d2010', { seed: 21 });
  const blanketMap = blanketTexture();
  const wool = patchMaterial(new THREE.MeshStandardMaterial({ map: blanketMap, bumpMap: blanketMap, bumpScale: 1.2, roughness: 0.95, side: THREE.DoubleSide }), { rim: 1.0 });

  const uAt = (x) => profile.uAtX(x, uk(2), uk(7.2));
  const surf = (x, phi, off) => profile.point(uAt(x), phi, off, V());

  /** A thickened patch draped over the mount's back. */
  function drape({ x0, x1, span, offset, material, nu = 50, nv = 56, uv = [1, 1], trim = null, trimRadius = 0.014 }) {
    const mb = new MeshBuilder();
    for (let i = 0; i <= nu; i++) {
      const t = i / nu;
      const x = lerp(x0, x1, t);
      for (let j = 0; j <= nv; j++) {
        const s = j / nv;
        const phi = TOP + (s - 0.5) * 2 * span(t);
        mb.vertex({ p: surf(x, phi, offset(t, phi)), uv: [s * uv[0], t * uv[1]] });
      }
    }
    mb.grid(0, nu + 1, nv + 1, false);
    mesh(mb.build({ computeNormals: true }), material, root);
    if (trim) {
      const pts = [];
      const at = (t, s) => {
        const phi = TOP + (s - 0.5) * 2 * span(t);
        return surf(lerp(x0, x1, t), phi, offset(t, phi) - 0.006);
      };
      for (let i = 0; i < 30; i++) pts.push(at(i / 30, 0));
      for (let i = 0; i < 30; i++) pts.push(at(1, i / 30));
      for (let i = 0; i < 30; i++) pts.push(at(1 - i / 30, 1));
      for (let i = 0; i <= 30; i++) pts.push(at(0, 1 - i / 30));
      mesh(taperTube(pts, () => trimRadius, { segments: 240, radial: 8, caps: false }), trim, root);
    }
  }

  // ------------------------------------------------------- blanket + saddle
  const blanketSpan = (t) => 1.36 - 0.12 * Math.pow(Math.abs(t - 0.5) * 2, 6);
  const BX0 = -0.2, BX1 = 0.93;
  const blanketOffset = (t, phi) => 0.056 + noise3(t * 9, phi * 6, 2) * 0.006;
  drape({ x0: BX0, x1: BX1, span: blanketSpan, offset: blanketOffset, material: wool, uv: [1.7, 0.78], trim: darkLeather, trimRadius: 0.012 });

  const SX0 = -0.1, SX1 = 0.74;
  const saddleSpan = (t) => 0.62 + 0.36 * Math.sin(Math.PI * Math.min(1, t * 1.08)) - 0.18 * smoothstep(0.8, 1, t);
  const saddleOffset = (t, phi) => {
    const dp = phi - TOP;
    const cantle = 0.15 * Math.exp(-(((t - 0.07) / 0.1) ** 2)) * Math.exp(-((dp / 0.52) ** 2));
    const pommel = 0.12 * Math.exp(-(((t - 0.92) / 0.08) ** 2)) * Math.exp(-((dp / 0.3) ** 2));
    const dish = 0.02 * Math.exp(-(((t - 0.45) / 0.2) ** 2)) * Math.exp(-((dp / 0.35) ** 2));
    return 0.084 + cantle + pommel - dish;
  };
  drape({ x0: SX0, x1: SX1, span: saddleSpan, offset: saddleOffset, material: saddleLeather, trim: darkLeather, trimRadius: 0.019 });

  const seatTop = surf(0.2, TOP, saddleOffset((0.2 - SX0) / (SX1 - SX0), TOP));

  const hornBase = surf(SX0 + (SX1 - SX0) * 0.93, TOP, 0.2);
  const horn = mesh(new THREE.CylinderGeometry(0.028, 0.045, 0.12, 14), darkLeather, root);
  horn.position.copy(hornBase).add(V(0, 0.03, 0));
  horn.rotation.z = -0.3;
  const knob = mesh(new THREE.SphereGeometry(0.048, 18, 12), brass, root);
  knob.position.copy(hornBase).add(V(0.02, 0.1, 0));
  knob.scale.y = 0.7;

  // brass studs along the saddle skirt
  const studs = [];
  for (const s of [0.06, 0.94]) {
    for (let i = 1; i < 10; i++) {
      const t = i / 10;
      const phi = TOP + (s - 0.5) * 2 * saddleSpan(t);
      const at = surf(lerp(SX0, SX1, t), phi, saddleOffset(t, phi) + 0.006);
      studs.push(new THREE.SphereGeometry(0.014, 10, 8).translate(at.x, at.y, at.z));
    }
  }
  mesh(mergeGeometries(studs), brass, root).castShadow = false;

  /** A flat strap wrapping all the way round the body at station x. */
  function band(x, width, offset, material, lean = 0) {
    const mb = new MeshBuilder();
    const nv = 96;
    for (let i = 0; i <= 3; i++) {
      for (let j = 0; j <= nv; j++) {
        const phi = (j / nv) * TAU;
        const xx = x + (i / 3 - 0.5) * width + lean * Math.sin(phi);
        mb.vertex({ p: surf(xx, phi, offset + Math.sin((i / 3) * Math.PI) * 0.008), uv: [(j / nv) * 6, i / 3] });
      }
    }
    mb.grid(0, 4, nv + 1, false);
    mesh(mb.build({ computeNormals: true }), material, root);
  }
  band(0.56, 0.085, 0.066, darkLeather);
  // breast collar round the base of the neck
  const collar = [];
  for (let i = 0; i <= 48; i++) {
    const phi = (i / 48) * TAU;
    const x = 0.98 + 0.06 * Math.sin(phi);
    collar.push(surf(x, phi, 0.045));
  }
  mesh(taperTube(collar, () => 0.019, { segments: 96, radial: 8, caps: false }), darkLeather, root);
  const medallion = mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.022, 24), brass, root);
  const front = surf(0.98, 0.25, 0.062);
  medallion.position.copy(front);
  medallion.quaternion.setFromUnitVectors(V(0, 1, 0), profile.normal(uAt(0.98), 0.25, V()));

  // ------------------------------------------------------------- tassels
  const yarn = ['#c9442a', '#e6a52e', '#1f7a7d', '#efe2bd'].map((c) => new THREE.Color(c));
  const TASSELS = 11;
  const hangs = [];
  for (const s of [0, 1]) {
    for (let i = 0; i < TASSELS; i++) {
      const t = 0.04 + (i / (TASSELS - 1)) * 0.92;
      const phi = TOP + (s - 0.5) * 2 * blanketSpan(t);
      const p = surf(lerp(BX0, BX1, t), phi, 0.066);
      hangs.push({ p, phase: hangs.length * 1.37, side: Math.sign(p.z) || 1 });
    }
  }
  const skirtGeo = new THREE.ConeGeometry(0.034, 0.13, 12, 3, true).translate(0, -0.15, 0);
  const sp0 = skirtGeo.attributes.position;
  for (let k = 0; k < sp0.count; k++) {
    const f = 1 + noise3(k * 1.7, 2.5, 0.4) * 0.35;
    sp0.setX(k, sp0.getX(k) * f);
    sp0.setZ(k, sp0.getZ(k) * f);
  }
  skirtGeo.computeVertexNormals();
  const wools = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, side: THREE.DoubleSide });
  const instanced = (geo, mat, colorShift = null) => {
    const m = new THREE.InstancedMesh(geo, mat, hangs.length);
    m.frustumCulled = false;
    m.castShadow = true;
    m.receiveShadow = true;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (colorShift !== null) hangs.forEach((_, i) => m.setColorAt(i, yarn[(i + colorShift) % yarn.length]));
    root.add(m);
    return m;
  };
  const tasselParts = [
    instanced(new THREE.CylinderGeometry(0.006, 0.006, 0.07, 6).translate(0, -0.035, 0), wools, 1),
    instanced(new THREE.SphereGeometry(0.02, 10, 8).translate(0, -0.075, 0), brass),
    instanced(skirtGeo, wools, 0),
  ];
  const tm = new THREE.Matrix4(), tq = new THREE.Quaternion(), te = new THREE.Euler(), one = V(1, 1, 1);

  // ---------------------------------------------------------- bridle (head)
  const head = mount.body.anchor('head');
  const bill = mount.bill;
  const noseband = [];
  for (let i = 0; i <= 24; i++) noseband.push(bill.surface(0.215, -0.25 + (i / 24) * (Math.PI + 0.5), 0.008));
  mesh(taperTube(noseband, () => 0.015, { segments: 48, radial: 8, caps: false }), darkLeather, head);
  const rings = [1, -1].map((side) => {
    const p = bill.surface(0.215, side > 0 ? -0.12 : Math.PI + 0.12, 0.03);
    const ring = mesh(new THREE.TorusGeometry(0.043, 0.011, 10, 24), brass, head);
    ring.position.copy(p);
    // cheek strap back to the crown
    const pts = [
      p.clone(),
      bill.surface(0.06, side > 0 ? 0.05 : Math.PI - 0.05, 0.022),
      profile.point(uk(13.9), side > 0 ? 0.15 : Math.PI - 0.15, 0.024, V()),
      profile.point(uk(13.05), side > 0 ? 0.12 : Math.PI - 0.12, 0.024, V()),
      profile.point(uk(12.45), side > 0 ? 0.7 : Math.PI - 0.7, 0.024, V()),
      profile.point(uk(12.25), TOP, 0.026, V()),
    ];
    mesh(taperTube(pts, () => 0.0125, { segments: 48, radial: 8, caps: false }), darkLeather, head);
    const bead = new THREE.Object3D();
    bead.position.copy(p);
    head.add(bead);
    return bead;
  });

  // --------------------------------------------------------------- reins
  const ropeMap = ropeTexture();
  ropeMap.repeat.set(1, 1);
  const ropeMat = patchMaterial(new THREE.MeshStandardMaterial({ map: ropeMap, roughness: 0.9 }), { rim: 0.8 });
  function createRope(radius = 0.016, segments = 48, radial = 8) {
    const pos = new Float32Array((segments + 1) * (radial + 1) * 3);
    const nor = new Float32Array(pos.length);
    const uv = new Float32Array((segments + 1) * (radial + 1) * 2);
    const idx = [];
    for (let i = 0; i <= segments; i++) {
      for (let j = 0; j <= radial; j++) {
        const k = i * (radial + 1) + j;
        uv[k * 2] = j / radial;
        uv[k * 2 + 1] = (i / segments) * 22;
        if (i < segments && j < radial) {
          const a = k, b = k + 1, c = k + radial + 1, d = c + 1;
          idx.push(a, b, c, b, d, c);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    const m = mesh(g, ropeMat);
    m.frustumCulled = false;
    const p = V(), q = V(), t = V(), nx = V(), ny = V(), up = V(0, 1, 0);
    const at = (a, c, b, s, out) => {
      const i = 1 - s;
      return out.set(0, 0, 0).addScaledVector(a, i * i).addScaledVector(c, 2 * i * s).addScaledVector(b, s * s);
    };
    return {
      mesh: m,
      /** quadratic curve from a to b pulled toward control point c */
      set(a, c, b) {
        for (let i = 0; i <= segments; i++) {
          const s = i / segments;
          at(a, c, b, s, p);
          at(a, c, b, Math.min(1, s + 0.01), q);
          t.copy(q).sub(at(a, c, b, Math.max(0, s - 0.01), nx)).normalize();
          nx.crossVectors(t, up).normalize();
          ny.crossVectors(nx, t).normalize();
          for (let j = 0; j <= radial; j++) {
            const an = (j / radial) * TAU;
            const k = (i * (radial + 1) + j) * 3;
            const cx = Math.cos(an), sy = Math.sin(an);
            nor[k] = nx.x * cx + ny.x * sy;
            nor[k + 1] = nx.y * cx + ny.y * sy;
            nor[k + 2] = nx.z * cx + ny.z * sy;
            pos[k] = p.x + nor[k] * radius;
            pos[k + 1] = p.y + nor[k + 1] * radius;
            pos[k + 2] = p.z + nor[k + 2] * radius;
          }
        }
        g.attributes.position.needsUpdate = true;
        g.attributes.normal.needsUpdate = true;
      },
    };
  }

  // ------------------------------------------------------ bedroll & satchel
  const rollY = surf(-0.38, TOP, 0.05).y;
  const roll = new THREE.Group();
  roll.position.set(-0.38, rollY + 0.085, 0);
  const rollGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.58, 28, 1, false);
  rollGeo.rotateX(Math.PI / 2);
  const rollMat = patchMaterial(new THREE.MeshStandardMaterial({ map: blanketMap, roughness: 0.95, color: '#c9d8d4' }), { rim: 1 });
  mesh(rollGeo, rollMat, roll);
  for (const z of [-0.17, 0.17]) mesh(new THREE.TorusGeometry(0.11, 0.019, 8, 32), darkLeather, roll).position.z = z;
  for (const z of [-0.292, 0.292]) {
    const pts = [];
    for (let i = 0; i <= 60; i++) {
      const a = (i / 60) * TAU * 3;
      const r = 0.012 + (i / 60) * 0.082;
      pts.push(V(Math.cos(a) * r, Math.sin(a) * r, z + Math.sign(z) * 0.004));
    }
    mesh(taperTube(pts, () => 0.008, { segments: 90, radial: 6 }), darkLeather, roll);
  }
  root.add(roll);

  const satchel = new THREE.Group();
  const bag = mesh(new RoundedBoxGeometry(0.34, 0.25, 0.17, 5, 0.06), leatherMaterial('#9a6430', { seed: 31 }), satchel);
  bag.position.y = 0;
  const flap = mesh(new RoundedBoxGeometry(0.355, 0.12, 0.19, 5, 0.045), saddleLeather, satchel);
  flap.position.y = 0.09;
  for (const x of [-0.09, 0.09]) {
    const tongue = mesh(new THREE.BoxGeometry(0.035, 0.15, 0.012), darkLeather, satchel);
    tongue.position.set(x, 0.035, 0.1);
    const b = mesh(new THREE.TorusGeometry(0.024, 0.006, 8, 14), brass, satchel);
    b.position.set(x, -0.015, 0.11);
  }
  const silver = new THREE.MeshStandardMaterial({ color: '#8fb3c4', metalness: 0.7, roughness: 0.3, side: THREE.DoubleSide });
  const fishy = new THREE.Group();
  mesh(new THREE.SphereGeometry(0.055, 18, 14).scale(0.85, 2.0, 0.55), silver, fishy).position.y = 0.05;
  const tailShape = new THREE.Shape();
  tailShape.moveTo(0, 0);
  tailShape.quadraticCurveTo(-0.04, 0.07, -0.1, 0.12);
  tailShape.quadraticCurveTo(-0.02, 0.09, 0, 0.075);
  tailShape.quadraticCurveTo(0.02, 0.09, 0.1, 0.12);
  tailShape.quadraticCurveTo(0.04, 0.07, 0, 0);
  mesh(new THREE.ShapeGeometry(tailShape, 12), silver, fishy).position.y = 0.14;
  fishy.position.set(0.07, 0.11, 0);
  fishy.rotation.z = -0.34;
  satchel.add(fishy);
  const sp = surf(-0.5, TOP - 0.72, 0.1);
  satchel.position.copy(sp).add(V(0, 0.07, 0));
  satchel.rotation.set(0.55, -0.15, 0.12);
  root.add(satchel);

  // ------------------------------------------------------------- lantern
  const postBase = surf(-0.56, TOP + 0.5, 0.02);
  const postPts = [postBase, postBase.clone().add(V(-0.1, 0.34, -0.03)), postBase.clone().add(V(-0.28, 0.62, -0.05)), postBase.clone().add(V(-0.48, 0.65, -0.05)), postBase.clone().add(V(-0.56, 0.58, -0.05))];
  mesh(taperTube(postPts, (t) => lerp(0.024, 0.012, t), { segments: 48, radial: 10 }), darkLeather, root);
  const lantern = new THREE.Group();
  lantern.position.copy(postPts[4]);
  const hang = new THREE.Group();
  lantern.add(hang);
  mesh(new THREE.TorusGeometry(0.028, 0.006, 8, 18), brass, hang).position.y = -0.03;
  mesh(new THREE.ConeGeometry(0.098, 0.072, 6), brass, hang).position.y = -0.092;
  const flameMat = new THREE.MeshBasicMaterial({ color: '#ffb45a' });
  const glass = mesh(new THREE.CylinderGeometry(0.066, 0.056, 0.135, 6), flameMat, hang);
  glass.position.y = -0.19;
  glass.castShadow = false;
  const bars = Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * TAU;
    return new THREE.CylinderGeometry(0.0065, 0.0065, 0.15, 6).translate(Math.sin(a) * 0.067, -0.19, Math.cos(a) * 0.067);
  });
  mesh(mergeGeometries(bars), brass, hang);
  mesh(new THREE.CylinderGeometry(0.072, 0.06, 0.028, 6), brass, hang).position.y = -0.27;
  mesh(new THREE.SphereGeometry(0.017, 10, 8), brass, hang).position.y = -0.294;
  const light = new THREE.PointLight('#ffab52', 0, 4.5, 1.6);
  light.position.y = -0.19;
  hang.add(light);
  root.add(lantern);

  // --------------------------------------------------------------- stirrups
  /** footWorld is in mount space; the strap hangs from the saddle skirt. */
  function addStirrup(side, foot) {
    const c = foot.clone().add(V(0.085, -0.02, 0));
    const hoop = mesh(new THREE.TorusGeometry(0.088, 0.015, 10, 28, Math.PI * 1.04), brass, root);
    hoop.position.copy(c).add(V(0, -0.035, 0));
    hoop.rotation.y = Math.PI / 2;
    const tread = mesh(new RoundedBoxGeometry(0.065, 0.022, 0.2, 3, 0.01), brass, root);
    tread.position.copy(c).add(V(0, -0.045, 0));
    const t = (0.38 - SX0) / (SX1 - SX0);
    const phi = TOP - side * saddleSpan(t) * 0.88;
    const from = surf(0.38, phi, saddleOffset(t, phi) + 0.012);
    const to = c.clone().add(V(0, 0.056, 0));
    const mid = from.clone().lerp(to, 0.5).add(V(-0.02, 0.02, side * 0.09));
    mesh(taperTube([from, mid, to], () => [0.028, 0.008], { segments: 24, radial: 8, caps: false, up: V(0, 0, 1) }), darkLeather, root);
  }

  let lampLevel = 0;
  return {
    seatTop,
    /** where a spare rein is hitched: the near side of the saddle horn */
    hitch: hornBase.clone().add(V(0.01, 0.05, 0.12)),
    reinRings: rings,
    createRope,
    addStirrup,
    lantern,
    flameMat,
    light,
    apply(preset) {
      lampLevel = preset.lamp;
      flameMat.color.set('#ffae4e').multiplyScalar(0.55 + preset.lamp * 1.9);
    },
    update(time, swing) {
      const flicker = 1 + noise3(time * 9, 1.3, 0.2) * 0.16;
      light.intensity = lampLevel * 0.9 * flicker;
      hang.rotation.z = -0.38 + Math.sin(time * 3.1) * 0.09 + swing * 1.4;
      hang.rotation.x = Math.sin(time * 2.2 + 1) * 0.1;
      hangs.forEach((t, i) => {
        te.set(
          -t.side * (0.18 + Math.sin(time * 9.4 + t.phase * 2) * 0.1), 0,
          -0.78 + Math.sin(time * 12.5 + t.phase) * 0.13 + Math.sin(time * 2.3 + t.phase) * 0.08,
        );
        tm.compose(t.p, tq.setFromEuler(te), one);
        for (const part of tasselParts) part.setMatrixAt(i, tm);
      });
      for (const part of tasselParts) part.instanceMatrix.needsUpdate = true;
    },
  };
}
