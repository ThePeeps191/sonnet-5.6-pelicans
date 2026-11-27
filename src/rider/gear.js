// The aviator's outfit: leather flying cap with sheepskin trim, brass goggles,
// and the knotted part of a silk scarf. All fitted to the bird's own head.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { curve1, lerp, noise3, TAU } from '../util/math.js';
import { MeshBuilder, taperTube } from '../util/geometry.js';
import { leatherTextures, scarfTexture } from '../util/textures.js';
import { patchMaterial } from '../pelican/materials.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export function brassMaterial() {
  return new THREE.MeshStandardMaterial({ color: '#d2a453', metalness: 1, roughness: 0.26, envMapIntensity: 1.5 });
}

export function leatherMaterial(hex, opts = {}) {
  const t = leatherTextures(hex, opts);
  return patchMaterial(new THREE.MeshStandardMaterial({
    map: t.map, bumpMap: t.bump, bumpScale: 1.6, roughness: 0.58, side: THREE.DoubleSide,
  }), { rim: 0.6 });
}

const mesh = (geo, mat, parent) => {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  parent?.add(m);
  return m;
};

export function dressRider(rider) {
  const { body } = rider;
  const { profile, uk } = body;
  const head = body.anchor('head');
  const brass = brassMaterial();
  const capLeather = leatherMaterial('#6e3d1f', { stitches: true, seed: 8 });
  const strapLeather = leatherMaterial('#3f2312', { seed: 12 });
  const eyeKi = rider.species.eye.ki;

  const onHead = (ki, phi, off) => profile.point(uk(ki), phi, off, V());
  const tube = (pts, r, mat, parent = head, segments = 60) =>
    mesh(taperTube(pts, r, { segments, radial: 10, caps: false }), mat, parent);

  // ------------------------------------------------------------ flying cap
  const REAR = 10.72, FRONT = 12.3;
  // lower edge of the cap as an angle: deep ear flaps, arched over the eyes
  const edge = curve1([[10.72, 0.15], [11.05, -0.42], [11.45, -0.92], [11.8, -0.72], [11.98, 0.1], [12.12, 0.86], [12.3, 1.12]]);
  const capOffset = (ki, phi) => 0.026 + 0.006 * Math.exp(-(((phi - Math.PI / 2) / 0.12) ** 2)) + noise3(ki * 5, phi * 4, 1) * 0.002;
  const cap = new MeshBuilder();
  const NU = 60, NV = 48;
  for (let i = 0; i <= NU; i++) {
    const t = i / NU;
    const ki = lerp(REAR, FRONT, t);
    const a = edge(ki), b = Math.PI - edge(ki);
    for (let j = 0; j <= NV; j++) {
      const s = j / NV;
      const phi = lerp(a, b, s);
      cap.vertex({ p: onHead(ki, phi, capOffset(ki, phi)), uv: [s, t] });
    }
  }
  cap.grid(0, NU + 1, NV + 1, false);
  mesh(cap.build({ computeNormals: true }), capLeather, head);

  // raised seams
  const seam = (phiOf, kiA, kiB) => {
    const pts = [];
    for (let i = 0; i <= 20; i++) {
      const ki = lerp(kiA, kiB, i / 20);
      pts.push(onHead(ki, phiOf(i / 20), 0.033));
    }
    tube(pts, () => 0.0055, strapLeather);
  };
  seam(() => Math.PI / 2, REAR, FRONT);
  seam((t) => Math.PI / 2 - 0.62 + t * 0.1, REAR + 0.15, 12.1);
  seam((t) => Math.PI / 2 + 0.62 - t * 0.1, REAR + 0.15, 12.1);

  // sheepskin lining that peeks out around the edge
  const fleece = new THREE.MeshStandardMaterial({ color: '#ecdcb6', roughness: 1, map: rider.materials.armSkin.map });
  patchMaterial(fleece, { rim: 1.3 });
  const rimPts = [];
  for (let i = 0; i <= 30; i++) { const ki = lerp(FRONT, REAR, i / 30); rimPts.push(onHead(ki, edge(ki), 0.026)); }
  for (let i = 1; i < 14; i++) rimPts.push(onHead(REAR, lerp(edge(REAR), Math.PI - edge(REAR), i / 14), 0.026));
  for (let i = 0; i <= 30; i++) { const ki = lerp(REAR, FRONT, i / 30); rimPts.push(onHead(ki, Math.PI - edge(ki), 0.026)); }
  for (let i = 1; i < 8; i++) rimPts.push(onHead(FRONT, lerp(Math.PI - edge(FRONT), edge(FRONT), i / 8), 0.03));
  rimPts.push(rimPts[0].clone());
  mesh(taperTube(rimPts, (t) => 0.019 * (1 + noise3(t * 150, 0.5, 2) * 0.55 + noise3(t * 380, 3, 1) * 0.3), { segments: 420, radial: 12, caps: false }), fleece, head);

  // chin strap and buckle
  const chin = [];
  for (let i = 0; i <= 28; i++) {
    const k = i / 28;
    const phi = lerp(-0.86, -Math.PI + 0.86, k);
    chin.push(onHead(11.45 + Math.sin(k * Math.PI) * 0.12, phi, 0.036));
  }
  tube(chin, () => [0.013, 0.013], strapLeather);
  const buckle = mesh(new THREE.TorusGeometry(0.028, 0.006, 8, 16), brass, head);
  buckle.position.copy(onHead(11.47, -0.9, 0.05));
  buckle.lookAt(buckle.position.clone().add(profile.normal(uk(11.47), -0.9, V())));

  // ---------------------------------------------------------------- goggles
  const glass = new THREE.MeshPhysicalMaterial({
    color: '#cdeff2', metalness: 0.15, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.02,
    transparent: true, opacity: 0.16, envMapIntensity: 3.2, depthWrite: false,
    specularIntensity: 1,
  });
  const goggleCentres = [];
  for (const eye of rider.eyes) {
    const r = eye.radius;
    const g = new THREE.Group();
    g.position.copy(eye.group.position).addScaledVector(eye.look, r * 0.9);
    g.quaternion.copy(eye.group.quaternion);
    head.add(g);
    const R = r * 1.38;
    const rim = mesh(new THREE.TorusGeometry(R, r * 0.17, 14, 48), brass, g);
    rim.position.z = r * 0.34;
    const gasket = mesh(new THREE.TorusGeometry(R * 1.04, r * 0.3, 14, 48), strapLeather, g);
    gasket.position.z = -r * 0.02;
    const lensR = R * 1.9;
    const cap2 = new THREE.SphereGeometry(lensR, 36, 12, 0, TAU, 0, Math.asin(R / lensR));
    cap2.rotateX(Math.PI / 2);
    cap2.translate(0, 0, r * 0.34 - lensR * Math.cos(Math.asin(R / lensR)));
    const lens = new THREE.Mesh(cap2, glass);
    lens.renderOrder = 3;
    g.add(lens);
    const rivets = Array.from({ length: 4 }, (_, i) => {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      return new THREE.SphereGeometry(r * 0.1, 10, 8).translate(Math.cos(a) * R, Math.sin(a) * R, r * 0.5);
    });
    mesh(mergeGeometries(rivets), brass, g).castShadow = false;
    goggleCentres.push(g);
  }
  // bridge over the forehead
  const bridge = [];
  for (let i = 0; i <= 18; i++) {
    const k = i / 18;
    const phi = lerp(1.0, Math.PI - 1.0, k);
    bridge.push(onHead(eyeKi + 0.12 + Math.sin(k * Math.PI) * 0.05, phi, 0.036 + 0.012 * Math.sin(k * Math.PI)));
  }
  tube(bridge, () => 0.011, brass);
  // elastic band round the back of the cap
  const band = [];
  for (let i = 0; i <= 14; i++) band.push(onHead(lerp(eyeKi - 0.28, 11.2, i / 14), lerp(0.52, 0.62, i / 14), 0.04));
  for (let i = 1; i < 14; i++) band.push(onHead(11.2 - Math.sin((i / 14) * Math.PI) * 0.1, lerp(0.62, Math.PI - 0.62, i / 14), 0.04));
  for (let i = 0; i <= 14; i++) band.push(onHead(lerp(11.2, eyeKi - 0.28, i / 14), Math.PI - lerp(0.62, 0.52, i / 14), 0.04));
  tube(band, () => [0.019, 0.019], leatherMaterial('#241309', { seed: 5 }), head, 120);

  // --------------------------------------------------------- scarf wrapping
  const silk = scarfTexture();
  const silkMat = patchMaterial(new THREE.MeshPhysicalMaterial({
    map: silk, roughness: 0.52, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: true,
    sheen: 0.7, sheenRoughness: 0.4, sheenColor: new THREE.Color('#ff8a6a'),
  }), { rim: 0.85, translucency: 0.16 });

  const neck = body.anchor('neck2');
  const KI = 7.82;
  for (const [dk, lean, radius, phase] of [[0.06, 0.15, 0.05, 0.3], [-0.2, -0.12, 0.056, 2.4]]) {
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * TAU;
      const ki = KI + dk + Math.sin(a + phase) * lean;
      pts.push(profile.point(uk(ki), a, 0.044 + noise3(a * 3, dk * 9, 1) * 0.012, V()));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true);
    const geo = new THREE.TubeGeometry(curve, 90, radius, 16, true);
    const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const fold = Math.sin(uv.getY(i) * TAU * 3 + uv.getX(i) * 17) * 0.008 + noise3(uv.getX(i) * 22, uv.getY(i) * 5, dk) * 0.008;
      p.setXYZ(i, p.getX(i) + n.getX(i) * fold, p.getY(i) + n.getY(i) * fold, p.getZ(i) + n.getZ(i) * fold);
      uv.setXY(i, uv.getX(i) * 0.7, uv.getY(i));
    }
    geo.computeVertexNormals();
    mesh(geo, silkMat, neck);
  }
  const knotPhi = Math.PI / 2 - 0.42;
  const knotPos = profile.point(uk(KI - 0.08), knotPhi, 0.095, V());
  const knot = mesh(new THREE.IcosahedronGeometry(0.075, 3), silkMat, neck);
  knot.position.copy(knotPos);
  knot.scale.set(0.85, 1.05, 1.2);

  // anchor points the simulated tails are pinned to
  const pins = [
    { offset: V(-0.03, 0.01, 0.035) },
    { offset: V(-0.035, -0.045, -0.03) },
  ].map(({ offset }) => {
    const o = new THREE.Object3D();
    o.position.copy(knotPos).add(offset);
    neck.add(o);
    return o;
  });

  return { silkMat, pins, goggles: goggleCentres, brass, strapLeather };
}
