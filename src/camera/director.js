// Cinematography: a set of composed shots, smooth orbiting moves between them,
// an automatic tour, and free orbit the moment the viewer grabs the scene.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { clamp, damp, lerp, noise3 } from '../util/math.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// pos/target are relative to the flying pair; `ride` pins the target to the rider
export const SHOTS = {
  hero: { label: 'Hero', pos: [8.9, 3.75, 7.4], target: [0.58, 1.86, 0], fov: 37, orbit: 0.09, duration: 14 },
  rider: { label: 'Rider', pos: [3.35, 1.78, 3.05], target: [0.82, 1.2, 0.05], fov: 33, orbit: 0.2, duration: 10, tight: true },
  profile: { label: 'Profile', pos: [1.2, 0.95, 13.2], target: [0.5, 0.72, 0], fov: 31, orbit: 0.07, duration: 8 },
  skim: { label: 'Wave-top', pos: [7.2, -1.25, 7.0], target: [0.35, 0.75, 0], fov: 39, orbit: 0.12, duration: 9, floor: 0.55 },
  chase: { label: 'Chase', pos: [-8.4, 3.0, 2.7], target: [2.1, 0.72, -0.35], fov: 40, orbit: 0.1, duration: 9 },
  front: { label: 'Head-on', pos: [10.4, 1.35, 2.25], target: [1.0, 0.82, 0], fov: 33, orbit: 0.1, duration: 8 },
  wide: { label: 'Wide', pos: [15.5, 3.3, 27.0], target: [-3.0, 1.9, -5.0], fov: 35, orbit: 0.05, duration: 9 },
  aloft: { label: 'Aloft', pos: [-2.6, 11.5, 6.2], target: [0.7, 0.0, -0.4], fov: 38, orbit: 0.16, duration: 8 },
};
const TOUR = ['hero', 'rider', 'profile', 'skim', 'chase', 'front', 'aloft', 'wide'];

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function createDirector(camera, domElement, rig, ocean, onChange) {
  const controls = new OrbitControls(camera, domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.minDistance = 1.6;
  controls.maxDistance = 70;
  controls.maxPolarAngle = Math.PI * 0.62;
  controls.enablePan = false;
  controls.rotateSpeed = 0.75;
  controls.zoomSpeed = 0.8;

  const anchor = V(0, 3.15, 0);
  const lastAnchor = anchor.clone();
  let current = 'hero';
  let mode = 'tour'; // 'tour' | 'shot' | 'free'
  let clock = 0;
  let blend = 1;
  let blendDuration = 2.8;
  const from = { pos: V(), target: V(), fov: 33 };
  const live = { pos: V(), target: V(), fov: 33 };
  let aspectBoost = 1;

  function evaluate(name, t, out) {
    const s = SHOTS[name];
    const pos = V(...s.pos), target = V(...s.target);
    // gentle orbital drift keeps even a held shot alive
    const swing = Math.sin(t * 0.21 + (s.fov % 7)) * s.orbit;
    pos.sub(target).applyAxisAngle(V(0, 1, 0), swing);
    pos.multiplyScalar((1 - Math.sin(t * 0.13) * 0.035) * (s.tight ? Math.sqrt(aspectBoost) : aspectBoost));
    pos.add(target);
    out.pos.copy(pos).add(anchor);
    out.target.copy(target).add(anchor);
    if (s.floor !== undefined) out.pos.y = Math.max(out.pos.y, s.floor + 0.35 + Math.sin(t * 0.5) * 0.12);
    out.fov = s.fov;
    return out;
  }

  // interpolate in cylindrical coordinates so moves sweep around the birds
  const tmpA = V(), tmpB = V();
  function arc(a, b, k, centre, out) {
    tmpA.copy(a).sub(centre);
    tmpB.copy(b).sub(centre);
    const ra = Math.hypot(tmpA.x, tmpA.z), rb = Math.hypot(tmpB.x, tmpB.z);
    const aa = Math.atan2(tmpA.z, tmpA.x);
    let d = Math.atan2(tmpB.z, tmpB.x) - aa;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const r = lerp(ra, rb, k), ang = aa + d * k;
    return out.set(Math.cos(ang) * r, lerp(tmpA.y, tmpB.y, k), Math.sin(ang) * r).add(centre);
  }

  function go(name, { instant = false, tour = false } = {}) {
    if (!SHOTS[name]) return;
    from.pos.copy(camera.position);
    from.target.copy(controls.target);
    from.fov = camera.fov;
    current = name;
    mode = tour ? 'tour' : 'shot';
    clock = 0;
    blend = instant ? 1 : 0;
    const far = from.pos.distanceTo(anchor);
    blendDuration = clamp(2.2 + far * 0.03, 2.2, 3.6);
    onChange?.({ shot: current, mode });
  }

  function setTour(on) {
    if (on) go(current, { tour: true });
    else {
      mode = 'shot';
      onChange?.({ shot: current, mode });
    }
  }

  const grab = () => {
    if (mode !== 'free') {
      mode = 'free';
      blend = 1;
      onChange?.({ shot: null, mode });
    }
  };
  // only a real drag or scroll takes over; a plain tap (say, on the rider) doesn't
  let touching = false;
  controls.addEventListener('start', () => { touching = true; });
  controls.addEventListener('end', () => { touching = false; });
  controls.addEventListener('change', () => { if (touching) grab(); });

  camera.position.set(8.7, 5.5, 10.4);
  controls.target.set(0.55, 3.77, 0);

  return {
    controls,
    get shot() { return current; },
    get mode() { return mode; },
    go,
    setTour,
    free: grab,
    resize(aspect) {
      // pull back on narrow screens so the wings stay in frame
      aspectBoost = aspect < 1.55 ? Math.min(2.5, Math.pow(1.55 / aspect, 0.82)) : 1;
    },
    /** snap the follow-anchor onto the birds (after a time jump) */
    settle() {
      anchor.set(0, rig.group.position.y, 0);
      lastAnchor.copy(anchor);
    },
    update(dt, time) {
      // follow the birds loosely so wingbeats read as motion within the frame
      anchor.y = damp(anchor.y, rig.group.position.y, 1.5, dt);
      anchor.z = damp(anchor.z, rig.group.position.z, 1.2, dt);

      if (mode === 'free') {
        const delta = tmpA.copy(anchor).sub(lastAnchor);
        camera.position.add(delta);
        controls.target.add(delta);
        controls.update(dt);
      } else {
        clock += dt;
        if (mode === 'tour' && clock > SHOTS[current].duration) {
          go(TOUR[(TOUR.indexOf(current) + 1) % TOUR.length], { tour: true });
        }
        evaluate(current, time, live);
        if (blend < 1) {
          blend = Math.min(1, blend + dt / blendDuration);
          const k = ease(blend);
          // carry the start point along with the anchor's vertical motion
          const delta = anchor.y - lastAnchor.y;
          from.pos.y += delta;
          from.target.y += delta;
          arc(from.pos, live.pos, k, tmpB.set(0.6, 0, 0).clone(), live.pos);
          live.target.lerpVectors(from.target, live.target.clone(), k);
          live.fov = lerp(from.fov, live.fov, k);
        }
        // a little hand-held breathing
        live.pos.x += noise3(time * 0.35, 1.7, 0) * 0.05;
        live.pos.y += noise3(time * 0.41, 5.2, 0) * 0.05;
        live.target.y += noise3(time * 0.5, 9.1, 0) * 0.025;
        camera.position.copy(live.pos);
        controls.target.copy(live.target);
        if (Math.abs(camera.fov - live.fov) > 0.001) {
          camera.fov = live.fov;
          camera.updateProjectionMatrix();
        }
        camera.lookAt(controls.target);
      }
      lastAnchor.copy(anchor);
      // never let the lens go under water
      const floor = ocean.heightAt(camera.position.x, camera.position.z, time, ocean.uniforms.uScroll.value) + 0.42;
      if (camera.position.y < floor) {
        camera.position.y = floor;
        camera.lookAt(controls.target);
      }
      camera.updateMatrixWorld();
    },
  };
}
