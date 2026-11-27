// The unmistakable parts: a long hooked bill, a sagging gular pouch, a lower
// jaw that opens, and glossy blinking eyes.
import * as THREE from 'three';
import { clamp, curve1, lerp, smoothstep, TAU } from '../util/math.js';
import { MeshBuilder, taperTube } from '../util/geometry.js';
import { patchMaterial } from './materials.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const spow = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);
const Z = V(0, 0, 1);

export function createBill(spec, tex, { footMat } = {}) {
  const dir = V(Math.cos(spec.angle), Math.sin(spec.angle), 0);
  const up = V(-dir.y, dir.x, 0);
  const base = V(spec.base[0], spec.base[1], 0);
  const L = spec.length;
  const width = curve1(spec.width), top = curve1(spec.top), bottom = curve1(spec.bottom), depth = curve1(spec.depth);

  /** Centre line of the mouth: straight, a touch arched, hooked at the tip. */
  const mouth = (t, out = V()) => {
    const hook = -spec.hook * Math.pow(smoothstep(0.88, 1.0, t), 1.6);
    const arch = spec.arch * Math.sin(Math.PI * clamp(t));
    return out.copy(base).addScaledVector(dir, L * (t - 0.012 * smoothstep(0.96, 1, t))).addScaledVector(up, hook + arch);
  };

  // ------------------------------------------------------------ upper bill
  const upper = new MeshBuilder();
  const NU = 90, NV = 40;
  const c = V(), p = V();
  const section = (t, phi, out) => {
    const cs = Math.cos(phi), sn = Math.sin(phi);
    const ridge = 0.24 * Math.exp(-(((phi - Math.PI / 2) / 0.2) ** 2));
    const grooveAt = Math.min(Math.abs(phi - 0.66), Math.abs(phi - (Math.PI - 0.66)));
    const groove = 0.16 * Math.exp(-((grooveAt / 0.1) ** 2)) * smoothstep(0.06, 0.16, t) * (1 - smoothstep(0.72, 0.86, t));
    const h = sn >= 0 ? top(t) * (1 + ridge - groove) : bottom(t);
    const e = sn >= 0 ? 0.86 : 0.7;
    return out.addScaledVector(Z, width(t) * spow(cs, 0.9) * (1 - groove * 0.35)).addScaledVector(up, h * spow(sn, e));
  };
  for (let i = 0; i <= NU; i++) {
    const s = i / NU;
    const t = 1 - Math.pow(1 - s, 1.25);
    mouth(t, c);
    for (let j = 0; j <= NV; j++) {
      section(t, (j / NV) * TAU, p.copy(c));
      upper.vertex({ p, uv: [t, j / NV] });
    }
  }
  upper.grid(0, NU + 1, NV + 1, false);
  const upperGeo = upper.build({ computeNormals: true });
  // weld the shading seam
  const nrm = upperGeo.attributes.normal;
  for (let i = 0; i <= NU; i++) {
    const a = i * (NV + 1), b = a + NV;
    const x = nrm.getX(a) + nrm.getX(b), y = nrm.getY(a) + nrm.getY(b), z = nrm.getZ(a) + nrm.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    nrm.setXYZ(a, x / l, y / l, z / l);
    nrm.setXYZ(b, x / l, y / l, z / l);
  }
  const upperMat = patchMaterial(new THREE.MeshPhysicalMaterial({
    map: tex.bill.map, bumpMap: tex.bill.bump, bumpScale: 1.1,
    roughness: 0.42, clearcoat: 0.45, clearcoatRoughness: 0.35,
  }), { rim: 0.55, glow: spec.billGlow ?? 0x000000 });
  const upperMesh = new THREE.Mesh(upperGeo, upperMat);

  // ------------------------------------------------------------- lower jaw
  const hinge = base.clone().addScaledVector(dir, -spec.hingeBack).addScaledVector(up, -0.045 * spec.scale);
  const jaw = new THREE.Group();
  jaw.position.copy(hinge);
  const jawInner = new THREE.Group();
  jawInner.position.copy(hinge).negate();
  jaw.add(jawInner);

  const edgeColor = new THREE.Color(spec.jawColor);
  const tipColor = new THREE.Color(spec.jawTip);
  const ramus = new MeshBuilder();
  for (const s of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= 26; i++) {
      const t = lerp(-0.06, 0.975, i / 26);
      const q = mouth(t).addScaledVector(Z, s * width(clamp(t)) * 0.86).addScaledVector(up, -bottom(clamp(t)) * 0.8 - 0.008 * spec.scale);
      pts.push(q);
    }
    taperTube(pts, (t) => [lerp(0.024, 0.008, t) * spec.scale, lerp(0.028, 0.009, t) * spec.scale], {
      segments: 52, radial: 10, builder: ramus,
      color: (t) => edgeColor.clone().lerp(tipColor, smoothstep(0.8, 0.95, t)),
    });
  }
  const ramusMat = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 }), { rim: 0.5 });
  jawInner.add(new THREE.Mesh(ramus.build(), ramusMat));

  // ---------------------------------------------------------------- pouch
  const pouch = new MeshBuilder({ extra: [{ name: 'aSag', size: 1 }] });
  const PU = 80, PA = 44;
  const t0 = spec.pouchStart, t1 = 0.965;
  for (let i = 0; i <= PU; i++) {
    const s = i / PU;
    const t = lerp(t0, t1, s);
    const tc = clamp(t);
    mouth(t, c).addScaledVector(up, -bottom(tc) * 0.75 - 0.012 * spec.scale);
    const halfW = t < 0 ? lerp(spec.throatWidth, width(0) * 0.86, smoothstep(t0, 0, t)) : width(t) * 0.86;
    const D = depth(t);
    for (let j = 0; j <= PA; j++) {
      const a = (j / PA) * Math.PI;
      const sa = Math.sin(a), ca = Math.cos(a);
      const belly = 1 + 0.34 * Math.pow(sa, 1.0) * (1 - sa) * 2.2;
      const drop = D * Math.pow(Math.max(sa, 0), 0.92);
      const fold = Math.sin(a * 22 + Math.sin(s * 9) * 1.3) * 0.0042 * spec.scale * Math.pow(sa, 0.5) * smoothstep(0, 0.12, s) * (1 - s);
      p.copy(c)
        .addScaledVector(Z, ca * (halfW * belly + fold))
        .addScaledVector(up, -drop - fold * sa)
        .addScaledVector(dir, -D * 0.2 * sa);
      pouch.vertex({ p, uv: [s, j / PA], aSag: Math.pow(Math.max(sa, 0), 1.6) * Math.min(D, 0.3) });
    }
  }
  pouch.grid(0, PU + 1, PA + 1, true);
  const jiggle = { uJiggle: { value: 0.03 } };
  const pouchMat = patchMaterial(new THREE.MeshPhysicalMaterial({
    map: tex.pouch.map, bumpMap: tex.pouch.bump, bumpScale: 2.2,
    roughness: 0.55, side: THREE.DoubleSide, sheen: 0.4, sheenRoughness: 0.5,
    sheenColor: new THREE.Color(spec.pouchSheen),
  }), { rim: 0.65, glow: spec.pouchGlow, jiggle });
  const pouchMesh = new THREE.Mesh(pouch.build({ computeNormals: true }), pouchMat);
  jawInner.add(pouchMesh);

  // ------------------------------------------------------- details on top
  const details = new THREE.Group();
  const nostrilMat = new THREE.MeshStandardMaterial({ color: spec.nostrilColor, roughness: 0.8 });
  for (const s of [-1, 1]) {
    const t = 0.13;
    const nostril = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), nostrilMat);
    section(t, s > 0 ? 0.68 : Math.PI - 0.68, nostril.position.copy(mouth(t)));
    nostril.scale.set(0.045, 0.0055, 0.0055).multiplyScalar(spec.scale);
    nostril.rotation.z = spec.angle;
    details.add(nostril);
  }
  if (spec.horn) {
    // the fibrous breeding "horn" of the American white pelican
    const shape = new THREE.Shape();
    shape.moveTo(-0.13, 0);
    shape.bezierCurveTo(-0.07, 0.015, -0.05, 0.1, 0.012, 0.105);
    shape.bezierCurveTo(0.055, 0.108, 0.06, 0.04, 0.12, 0);
    shape.lineTo(-0.13, 0);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: true, bevelSize: 0.007, bevelThickness: 0.007, bevelSegments: 3, curveSegments: 18 });
    g.translate(0, 0, -0.004);
    const horn = new THREE.Mesh(g, patchMaterial(new THREE.MeshStandardMaterial({ color: spec.hornColor, roughness: 0.6 }), { rim: 0.8, glow: 0x6a2a08 }));
    const t = 0.57;
    horn.position.copy(mouth(t)).addScaledVector(up, top(t) * 1.15);
    horn.rotation.z = spec.angle;
    details.add(horn);
  }

  const group = new THREE.Group();
  group.add(upperMesh, jaw, details);
  group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

  return {
    group, jaw, jiggle, mouth, width, top, dir, up, base, length: L,
    /** open: 0 = closed, 1 = a wide happy squawk */
    setOpen(open) { jaw.rotation.z = -open * 0.36; },
    /** Point on the upper bill surface (body space), used for the bridle. */
    surface(t, phi, offset = 0) {
      const out = mouth(t);
      section(t, phi, out);
      return out.addScaledVector(V(0, Math.sin(phi), Math.cos(phi)), offset);
    },
  };
}

export function createEye(spec, profile, uEye, phi, side) {
  const r = spec.radius;
  const surf = profile.point(uEye, side > 0 ? phi : Math.PI - phi, 0, V());
  const nrm = profile.normal(uEye, side > 0 ? phi : Math.PI - phi, V());
  const look = nrm.clone().add(V(0.42, -0.04, 0)).normalize();

  const group = new THREE.Group();
  group.position.copy(surf).addScaledVector(nrm, -r * 0.5);
  const m = new THREE.Matrix4();
  const x = V().crossVectors(V(0, 1, 0), look).normalize();
  const y = V().crossVectors(look, x).normalize();
  m.makeBasis(x, y, look);
  group.quaternion.setFromRotationMatrix(m);

  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(r * 0.96, 28, 20),
    new THREE.MeshStandardMaterial({ color: 0x140c08, roughness: 0.25 }),
  );
  group.add(ball);

  // iris + pupil on a glossy cornea cap
  const cap = new MeshBuilder();
  const rings = 14, segs = 40, maxA = 0.98;
  for (let i = 0; i <= rings; i++) {
    const th = (i / rings) * maxA;
    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * TAU;
      const n = V(Math.sin(th) * Math.cos(a), Math.sin(th) * Math.sin(a), Math.cos(th));
      cap.vertex({ p: n.clone().multiplyScalar(r), n, uv: [0.5 + (n.x / Math.sin(maxA)) * 0.5, 0.5 + (n.y / Math.sin(maxA)) * 0.5] });
    }
  }
  cap.grid(0, rings + 1, segs + 1, false);
  const iris = new THREE.Mesh(cap.build(), new THREE.MeshPhysicalMaterial({
    map: spec.map, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.4,
    emissiveMap: spec.map, emissive: new THREE.Color(0.14, 0.14, 0.14),
  }));
  group.add(iris);

  // painted catch-lights keep the eyes alive from any angle
  const glint = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.3, 2.15), toneMapped: true });
  for (const [dx, dy, s] of [[-0.2, 0.27, 0.12], [0.2, -0.18, 0.055]]) {
    const d = new THREE.Mesh(new THREE.SphereGeometry(r * s, 10, 8), glint);
    d.position.set(dx * r, dy * r, Math.sqrt(1 - dx * dx - dy * dy) * r * 1.005);
    d.scale.z = 0.3;
    d.lookAt(d.position.clone().multiplyScalar(2));
    group.add(d);
  }

  const lidMat = patchMaterial(new THREE.MeshStandardMaterial({ color: spec.lid, roughness: 0.6, side: THREE.DoubleSide }), { rim: 0.5 });
  const upperLid = new THREE.Mesh(new THREE.SphereGeometry(r * 1.07, 28, 12, 0, TAU, 0, Math.PI * 0.5), lidMat);
  const lowerLid = new THREE.Mesh(new THREE.SphereGeometry(r * 1.055, 28, 12, 0, TAU, Math.PI * 0.5, Math.PI * 0.5), lidMat);
  const lash = new THREE.Mesh(
    new THREE.TorusGeometry(r * 1.07, r * 0.065, 6, 36, Math.PI).rotateX(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x2a140c, roughness: 0.7 }),
  );
  upperLid.add(lash);
  group.add(upperLid, lowerLid);

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(r * 0.88, r * 0.13, 10, 40),
    patchMaterial(new THREE.MeshStandardMaterial({ color: spec.ring, roughness: 0.55 }), { rim: 0.6 }),
  );
  rim.position.z = r * 0.46;
  group.add(rim);

  let openAngle = spec.openAngle ?? 0.86;
  const set = (closed, squint = 0) => {
    const k = clamp(closed);
    upperLid.rotation.x = -lerp(openAngle - squint * 0.45, -0.34, k);
    lowerLid.rotation.x = lerp(0.9 - squint * 0.5, -0.34, k);
  };
  set(0);
  group.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return { group, set, position: surf, normal: nrm, look, radius: r };
}
