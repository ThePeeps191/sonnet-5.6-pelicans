// Assemble a complete, rigged pelican from a species description.
import * as THREE from 'three';
import { curve1, lerp, rng, TAU } from '../util/math.js';
import { MeshBuilder } from '../util/geometry.js';
import { billTextures, irisTexture, pouchTextures, scaleTextures } from '../util/textures.js';
import { featherMaterial, standard } from './materials.js';
import { createBody } from './body.js';
import { createBill, createEye } from './head.js';
import { addFeather, createWing } from './wing.js';
import { createFoot, createLimb, skinOf } from './legs.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export function createPelican(species, wingLayout, shared, { seed = 3, glowWings = 0.1 } = {}) {
  const bodyFeathers = featherMaterial(shared.contour, { noFlip: true, rim: 0.95, roughness: 0.7, translucency: 0.02 });
  const underSkin = standard({ map: shared.down, vertexColors: true, roughness: 0.82 }, { rim: 0.7 });
  const wingFeathers = featherMaterial(shared.wingAtlas, { rim: 0.8, roughness: 0.6, translucency: glowWings, alphaTest: 0.4 });
  const armSkin = standard({ map: shared.down, vertexColors: true, roughness: 0.8 }, { rim: 0.7 });

  const body = createBody(species, { featherMat: bodyFeathers, skinMat: underSkin, seed });
  const head = body.anchor('head');
  const rootAnchor = body.anchor('root');
  const tailAnchor = body.anchor('tail');

  // ------------------------------------------------------------ bill & eyes
  const textures = {
    bill: billTextures(species.bill.textures.bill),
    pouch: pouchTextures(species.bill.textures.pouch),
  };
  const bill = createBill(species.bill, textures);
  head.add(bill.group);

  const eyeMap = irisTexture(species.eyeSpec.iris);
  const uEye = body.uk(species.eye.ki);
  const eyes = [1, -1].map((side) => {
    const eye = createEye({ ...species.eyeSpec, map: eyeMap }, body.profile, uEye, species.eye.phi, side);
    head.add(eye.group);
    return eye;
  });

  // ------------------------------------------------------------------ crest
  const R = rng(seed * 7 + 5);
  const crestMB = new MeshBuilder({ extra: [{ name: 'aFlutter', size: 1 }] });
  const kHead = species.eye.ki;
  const [crestNear, crestFar] = species.crestRange ?? [0.75, 1.55];
  for (let i = 0; i < 46; i++) {
    const ki = kHead - R.range(crestNear, crestFar);
    const u = body.uk(ki);
    const phi = Math.PI / 2 + R.range(-0.55, 0.55);
    const base = body.profile.point(u, phi, 0.002, V());
    const n = body.profile.normal(u, phi, V());
    const s = body.profile.sample(u, {});
    const back = V(-s.tx, -s.ty, 0);
    const dir = back.clone().multiplyScalar(1).addScaledVector(n, R.range(0.2, 0.75)).add(V(0, 0, R.range(-0.18, 0.18))).normalize();
    const lead = V().crossVectors(dir, n).normalize();
    const color = species.paint(u, phi, base, body.ctx).color.clone().multiplyScalar(R.range(0.95, 1.1));
    addFeather(crestMB, {
      base, dir, lead, normal: n, length: R.range(0.1, species.name === 'brown pelican' ? 0.24 : 0.3),
      width: R.range(0.02, 0.036), color, atlas: 1, camber: R.range(-0.1, 0.25), segments: 7,
      flutter: 0.022, ridge: 0.002,
    });
  }
  const crest = new THREE.Mesh(crestMB.build(), wingFeathers);
  crest.castShadow = true;
  head.add(crest);

  // ------------------------------------------------------------------- tail
  const tailMB = new MeshBuilder({ extra: [{ name: 'aFlutter', size: 1 }] });
  const tailRoot = body.profile.sample(body.uk(1.45), {});
  const tailColorAt = (phi) => species.paint(body.uk(1.3), phi, V(tailRoot.x, tailRoot.y, 0), body.ctx).color.clone();
  const upperTail = tailColorAt(Math.PI / 2);
  const tailLen = (species.name === 'brown pelican' ? 0.7 : 0.74);
  for (let layer = 0; layer < 3; layer++) {
    const count = [17, 13, 11][layer];
    for (let i = 0; i < count; i++) {
      const a = lerp(-1, 1, i / (count - 1));
      const ang = a * [0.62, 0.55, 0.5][layer];
      const dir = V(-Math.cos(ang), -0.05 + layer * 0.03, Math.sin(ang)).normalize();
      const lead = V(Math.sin(ang), 0, Math.cos(ang));
      const base = V(tailRoot.x + 0.14 + layer * 0.07, tailRoot.y - 0.02 + layer * 0.035, a * 0.15);
      addFeather(tailMB, {
        base, dir, lead, normal: V(0, 1, 0),
        length: tailLen * [1, 0.72, 0.5][layer] * (1 - 0.14 * Math.abs(a)) * R.range(0.96, 1.04),
        width: [0.14, 0.13, 0.12][layer],
        color: upperTail.clone().multiplyScalar(R.range(0.9, 1.04) - (layer === 0 ? 0.06 : 0)),
        atlas: layer === 0 ? 0 : 1, camber: 0.03, roll: a * 0.06, flutter: 0.008,
        height: () => -Math.abs(a) * 0.035 - i * 0.0006,
      });
    }
  }
  const tail = new THREE.Mesh(tailMB.build(), wingFeathers);
  tail.castShadow = true;
  tail.receiveShadow = true;
  tailAnchor.add(tail);

  // ------------------------------------------------------------------ wings
  const wingMats = { featherMat: wingFeathers, armMat: armSkin };
  const right = createWing(wingLayout, 1, { ...wingMats, seed: seed + 1 });
  const left = createWing(wingLayout, -1, { ...wingMats, seed: seed + 2 });
  rootAnchor.add(right.group, left.group);

  /** Feathered thighs that spill down over the knee, so the legs read as bird. */
  function trousers({ hip, knee, ankle }, tone, side) {
    const path = new THREE.CatmullRomCurve3([
      hip, hip.clone().lerp(knee, 0.55).add(V(0, 0.04, 0.03 * side)), knee,
      knee.clone().lerp(ankle, 0.22).add(V(0.012, 0, 0.008 * side)),
    ]);
    const radiusAt = curve1([[0, 0.21], [0.4, 0.15], [0.76, 0.095], [1, 0.075]]);
    const mb = new MeshBuilder({ extra: [{ name: 'aFlutter', size: 1 }] });
    const Rl = rng(seed * 17 + (side > 0 ? 1 : 2));
    const rows = 13, around = 13;
    for (let i = 0; i < rows; i++) {
      const t = (i / (rows - 1)) * 0.9;
      const centre = path.getPointAt(t);
      const tangent = path.getTangentAt(t);
      const a1 = V(0, 0, 1).addScaledVector(tangent, -tangent.z).normalize();
      const a2 = V().crossVectors(tangent, a1).normalize();
      for (let j = 0; j < around; j++) {
        const a = ((j + (i % 2) * 0.5 + Rl.range(-0.2, 0.2)) / around) * TAU;
        const radial = a1.clone().multiplyScalar(Math.cos(a)).addScaledVector(a2, Math.sin(a));
        const base = centre.clone().addScaledVector(radial, radiusAt(t) * 0.97);
        const dir = tangent.clone().addScaledVector(radial, 0.1).normalize();
        addFeather(mb, {
          base, dir, lead: V().crossVectors(radial, dir).normalize(), normal: radial,
          length: Rl.range(0.15, 0.22), width: Rl.range(0.065, 0.09),
          color: tone.clone().multiplyScalar(Rl.range(0.8, 1.35)), atlas: 1, camber: 0.14,
          segments: 4, flutter: 0.007, ridge: 0.003,
        });
      }
    }
    const mesh = new THREE.Mesh(mb.build(), wingFeathers);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  const legTex = scaleTextures(species.feet.color);
  const legMat = skinOf(legTex, { repeat: [4, 5] });

  return {
    species, body, bill, eyes, crest, tail,
    group: body.group,
    bones: body.bones,
    head, rootAnchor, tailAnchor,
    wings: { right, left },
    materials: { bodyFeathers, underSkin, wingFeathers, armSkin, legMat },

    /** Legs trailing under the tail, as pelicans carry them in flight. */
    addTuckedLegs() {
      for (const side of [1, -1]) {
        const ankle = V(-1.3, -0.285, 0.19 * side);
        const limb = createLimb(
          [V(-0.62, -0.27, 0.22 * side), V(-0.9, -0.39, 0.23 * side), V(-1.12, -0.335, 0.205 * side), ankle],
          [0.13, 0.09, 0.052, 0.042], legMat,
        );
        const foot = createFoot(legMat, species.feet.claw, { scale: 0.95, inner: -side, spreadK: 0.55, curl: 0.06 });
        foot.position.copy(ankle);
        foot.rotation.set(side * 0.14, Math.PI - side * 0.07, 0.06);
        rootAnchor.add(limb, foot);
      }
    },

    /**
     * Legs astride a mount. `pose(side)` returns {hip, knee, ankle, footEuler}
     * in this bird's body space.
     */
    addRidingLegs(pose, footScale = 1) {
      const thighMat = standard({ map: shared.down, roughness: 0.85 }, { rim: 0.8 });
      thighMat.color.copy(species.paint(body.uk(3.6), 4.4, V(0, 0.2, 0), body.ctx).color);
      return [1, -1].map((side) => {
        const p = pose(side);
        const thigh = createLimb([p.hip, p.hip.clone().lerp(p.knee, 0.55).add(V(0, 0.04, 0.03 * side)), p.knee], [0.21, 0.15, 0.085], thighMat);
        const shin = createLimb([p.knee, p.knee.clone().lerp(p.ankle, 0.5).add(V(0.03, 0, 0.015 * side)), p.ankle], [0.082, 0.062, 0.056], legMat);
        const foot = createFoot(legMat, species.feet.claw, { scale: footScale, inner: -side, spreadK: 0.95, curl: 0.12 });
        foot.position.copy(p.ankle);
        foot.rotation.copy(p.footEuler);
        const knee = new THREE.Mesh(new THREE.SphereGeometry(0.083, 20, 14), legMat);
        knee.position.copy(p.knee);
        knee.castShadow = true;
        rootAnchor.add(thigh, shin, knee, foot);
        rootAnchor.add(trousers(p, thighMat.color, side));
        return { foot, ankle: p.ankle };
      });
    },
  };
}
