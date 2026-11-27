// The pair: builds mount, rider and tack, then performs them — flap-and-glide
// flight, wave skimming, and a rider who looks around, waves and squawks.
import * as THREE from 'three';
import { clamp, damp, lerp, noise3, rng, smoothstep, TAU } from '../util/math.js';
import { createPelican } from '../pelican/pelican.js';
import { brownPelican, brownWing, whitePelican, whiteWing } from '../pelican/species.js';
import { dressRider } from '../rider/gear.js';
import { createScarfTail } from '../rider/scarf.js';
import { createTack } from '../rider/tack.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const RIDER_SCALE = 0.635;
export const CRUISE_ALTITUDE = 3.15;

// arm poses for the rider's wings, written for the right wing: [direction, feather trail]
const ARM_HOLD = [
  [[-0.1, -0.7, 0.7], [-0.96, 0.02, -0.12]],
  [[0.93, -0.16, 0.1], [-0.28, -0.95, 0.12]],
  [[0.86, 0.2, -0.47], [-0.34, -0.92, 0.06]],
];
const ARM_WAVE_A = [
  [[0.06, 0.2, 0.98], [-1, 0, 0.04]],
  [[0.02, 0.88, 0.47], [-0.98, -0.1, 0.14]],
  [[0.04, 0.86, 0.5], [-0.99, 0.05, 0.0]],
];
const ARM_WAVE_B = [
  [[0.06, 0.34, 0.94], [-1, 0, 0.04]],
  [[0.02, 0.99, 0.12], [-0.98, -0.02, 0.18]],
  [[0.04, 0.93, -0.36], [-0.99, 0.05, 0.0]],
];

export function createRig(shared, world) {
  const group = new THREE.Group(); // the flying pair, centred on the mount
  const loose = new THREE.Group(); // simulated in world space (scarf, reins)

  const mount = createPelican(whitePelican, whiteWing, shared, { seed: 3, glowWings: 0.13 });
  mount.addTuckedLegs();
  group.add(mount.group);
  const tack = createTack(mount);

  // ----------------------------------------------------------------- rider
  // brown pelicans keep their crest tuft behind the flying cap
  const riderSpecies = { ...brownPelican, crestRange: [1.72, 2.12] };
  const rider = createPelican(riderSpecies, brownWing, shared, { seed: 11, glowWings: 0.07 });
  const seat = new THREE.Group();
  seat.scale.setScalar(RIDER_SCALE);
  const seatHome = V(tack.seatTop.x + 0.015, tack.seatTop.y - 0.115, 0);
  seat.position.copy(seatHome);
  seat.add(rider.group);
  mount.rootAnchor.add(seat);

  const toRider = (v) => v.clone().sub(seatHome).divideScalar(RIDER_SCALE);
  const feet = {};
  rider.addRidingLegs((side) => {
    const ankle = V(0.82, 0.235, 0.56 * side);
    feet[side] = ankle;
    return {
      hip: toRider(V(0.27, 0.63, 0.17 * side)),
      knee: toRider(V(0.69, 0.55, 0.5 * side)),
      ankle: toRider(ankle),
      footEuler: new THREE.Euler(side * 0.08, -side * 0.2, -0.36),
    };
  }, 0.96);
  tack.addStirrup(1, feet[1]);
  tack.addStirrup(-1, feet[-1]);

  const gear = dressRider(rider);

  const arms = {};
  for (const [key, wing] of Object.entries(rider.wings)) {
    arms[key] = {
      wing,
      hold: wing.compile(ARM_HOLD),
      waveA: wing.compile(ARM_WAVE_A),
      waveB: wing.compile(ARM_WAVE_B),
    };
  }

  const tails = [
    createScarfTail({ material: gear.silkMat, length: 2.05, width: 0.19, phase: 0 }),
    createScarfTail({ material: gear.silkMat, length: 1.5, width: 0.165, phase: 2.6 }),
  ];
  tails.forEach((t) => loose.add(t.mesh));

  const reins = [tack.createRope(0.015), tack.createRope(0.015)];
  reins.forEach((r) => loose.add(r.mesh));

  // collision spheres for the silk, in each bird's body space
  const colliderSpec = [
    [rider, 0.0, 0.6, 0, 0.48], [rider, -0.32, 0.43, 0, 0.41], [rider, 0.22, 0.95, 0, 0.39], [rider, -0.68, 0.3, 0, 0.24],
    [rider, 0.42, 1.35, 0, 0.19],
    [mount, 0.25, 0.0, 0, 0.56], [mount, -0.35, 0.0, 0, 0.58], [mount, -0.9, 0.0, 0, 0.42], [mount, -1.38, 0.05, 0, 0.22],
    [mount, -0.38, 0.5, 0, 0.18],
  ];
  const colliders = colliderSpec.map(([bird, x, y, z, r]) => ({
    bird, local: V(x, y, z), p: V(), r: bird === rider ? r * RIDER_SCALE : r,
  }));

  // ------------------------------------------------------------- state
  const R = rng(2024);
  const state = {
    phase: 0, flap: 0, skim: 0, altitude: CRUISE_ALTITUDE,
    wave: 0, waveClock: 99, nextWave: 4.2,
    look: { mode: 'ahead', until: 3.2, yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0 },
    bounce: 0, bounceV: 0, lastY: CRUISE_ALTITUDE, lastVy: 0,
    squawk: 0, mountCall: 14,
    blink: [{ next: 3.4, t: 1 }, { next: 4.9, t: 1 }],
    splashClock: 0,
  };

  const tmp = V(), tmp2 = V(), grip = [V(), V()], ringPos = [V(), V()], ctrl = V(), fishPos = V();
  const quat = new THREE.Quaternion();

  function triggerWave() {
    if (state.waveClock > 4.2) {
      state.waveClock = 0;
      state.look.mode = 'camera';
      state.look.until = 4.4;
    }
  }

  function blinkValue(b, dt) {
    b.next -= dt;
    if (b.next <= 0) {
      b.t = 0;
      b.next = R.range(2.2, 6.5);
      if (R() < 0.18) b.next = 0.32; // the occasional double blink
    }
    b.t += dt / 0.19;
    return b.t < 1 ? Math.sin(Math.PI * b.t) : 0;
  }

  function flyMount(time, dt, ctx) {
    // every cycle: a few strong beats, then a long glide
    const PERIOD = 10.4, BEAT = 1.18;
    const tc = (time + 7.1) % PERIOD;
    const burst = smoothstep(0, 0.55, tc) * (1 - smoothstep(BEAT * 3 - 0.45, BEAT * 3 + 0.45, tc));
    const phase = (tc / BEAT) * TAU;

    // periodically drop low and drag a wingtip through the sea
    const SKIM = 27;
    const ts = (time + 12) % SKIM;
    const skim = smoothstep(0.0, 1.9, ts) * (1 - smoothstep(4.4, 6.4, ts));
    const skimSide = Math.floor((time + 12) / SKIM) % 3 === 2 ? -1 : 1;
    const w = burst * (1 - smoothstep(0.05, 0.4, skim));
    state.flap = w;
    state.phase = phase;
    state.skim = skim;

    const s = Math.sin(phase), c = Math.cos(phase);
    const breathe = Math.sin(time * 0.83) * 0.5 + noise3(time * 0.45, 3.3, 0.7) * 0.8;
    const droop = skim;
    for (const wing of [mount.wings.right, mount.wings.left]) {
      const side = wing.side;
      const trim = noise3(time * 0.7, side * 5.1, 1.1) * 0.035;
      const near = side === skimSide ? 1 : 0.45;
      wing.flight({
        shoulder: {
          elev: lerp(0.1 + breathe * 0.03 + trim - droop * near * 0.31, 0.09 + 0.5 * s, w),
          sweep: lerp(0.03, 0.02 + 0.08 * c, w),
          pitch: lerp(0.015 + trim * 0.5, 0.13 * c, w),
        },
        elbow: {
          elev: lerp(0.055 - droop * near * 0.1, 0.045 + 0.2 * Math.sin(phase - 0.65), w),
          sweep: lerp(0.0, 0.14 * Math.max(0, Math.cos(phase - 0.15)), w),
          pitch: 0,
        },
        wrist: {
          elev: lerp(-0.085 + breathe * 0.02 - droop * near * 0.08, -0.07 + 0.3 * Math.sin(phase - 1.2), w),
          sweep: lerp(-0.015, -0.34 * Math.max(0, Math.cos(phase - 0.35)), w),
          pitch: lerp(0, 0.09 * Math.cos(phase - 0.9), w),
        },
        bend: lerp(0.17 + breathe * 0.025 - droop * near * 0.06, 0.12 - 0.34 * Math.cos(phase - 0.55), w),
        spread: lerp(0.05, 0.02 - 0.14 * Math.max(0, c), w),
        flex: time * 9.5,
      });
    }

    // body: heaves against the wingbeat, banks gently and into the skim
    const sea = ctx.ocean.heightAt(0.3, 0, time, ctx.scroll);
    const cruise = CRUISE_ALTITUDE + Math.sin(time * 0.31) * 0.24 + noise3(time * 0.17, 0.4, 9) * 0.3;
    let alt = lerp(cruise, 1.86, skim);
    alt = Math.max(alt, sea + 1.45);
    state.altitude = damp(state.altitude, alt, 2.4, dt);
    const heave = -0.15 * Math.sin(phase - 0.25) * w;
    group.position.set(0, state.altitude + heave, Math.sin(time * 0.19) * 0.25);
    group.rotation.set(
      Math.sin(time * 0.37) * 0.028 + noise3(time * 0.5, 7, 2) * 0.025 + skim * 0.17 * skimSide,
      Math.sin(time * 0.23) * 0.022,
      0.035 * Math.cos(phase - 0.2) * w + noise3(time * 0.33, 2, 5) * 0.03 + 0.012,
    );

    // neck keeps the head level while the body pitches and heaves
    const pitch = group.rotation.z;
    const nod = Math.sin(phase + 0.9) * w;
    const b = mount.bones;
    b.neck1.rotation.set(0, noise3(time * 0.2, 1, 1) * 0.035, -pitch * 0.5 + nod * 0.022);
    b.neck2.rotation.set(0, noise3(time * 0.23, 4, 1) * 0.045, nod * 0.02);
    b.neck3.rotation.set(0, noise3(time * 0.27, 8, 1) * 0.07, -nod * 0.03);
    b.head.rotation.set(-group.rotation.x * 0.6, noise3(time * 0.31, 12, 1) * 0.09, -pitch * 0.5 - nod * 0.025 - skim * 0.04);
    b.tail.rotation.set(-group.rotation.x * 0.5, 0, 0.05 * Math.sin(phase - 1.7) * w + Math.sin(time * 0.9) * 0.025 + skim * 0.07);
    mount.tail.scale.z = 1 + skim * 0.18;

    // an occasional contented gape
    state.mountCall -= dt;
    let gape = 0;
    if (state.mountCall < 0) {
      gape = Math.sin(clamp(-state.mountCall / 1.5) * Math.PI) * 0.3;
      if (state.mountCall < -1.5) state.mountCall = R.range(17, 30);
    }
    mount.bill.setOpen(gape);
    mount.bill.jiggle.uJiggle.value = 0.028 + w * 0.022;
    return { phase, w, skim, skimSide };
  }

  function performRider(time, dt, ctx, flight) {
    // bounce in the saddle, driven by the mount's vertical acceleration
    const y = group.position.y;
    const vy = dt > 0 ? (y - state.lastY) / dt : 0;
    const accel = dt > 0 ? clamp((vy - state.lastVy) / dt, -14, 14) : 0;
    state.lastY = y;
    state.lastVy = vy;
    state.bounceV += (-170 * state.bounce - 13 * state.bounceV - accel * 0.34) * dt;
    state.bounce = clamp(state.bounce + state.bounceV * dt, -0.05, 0.07);
    seat.position.set(seatHome.x, seatHome.y + Math.max(-0.012, state.bounce), seatHome.z);

    // ----- waving
    state.nextWave -= dt;
    if (state.nextWave <= 0) {
      triggerWave();
      state.nextWave = R.range(15, 24);
    }
    state.waveClock += dt;
    const wc = state.waveClock;
    state.wave = smoothstep(0, 0.65, wc) * (1 - smoothstep(3.0, 3.85, wc));
    const wag = 0.5 + 0.5 * Math.sin(wc * 10.5);

    const R_ = arms.right, L_ = arms.left;
    quat.identity();
    if (state.wave > 0.001) {
      const e = smoothstep(0, 1, state.wave);
      // blend hold -> (a<->b wag)
      const mixed = R_.waveA.map((q, i) => q.clone().slerp(R_.waveB[i], wag));
      R_.wing.applyPose(R_.hold, mixed, e);
      R_.wing.setPrimaries(lerp(-0.2, 0.34, e), lerp(-0.1, 0.04 + Math.sin(wc * 10.5 - 0.9) * 0.16, e));
    } else {
      R_.wing.applyPose(R_.hold);
      R_.wing.setPrimaries(-0.2, -0.1);
    }
    L_.wing.applyPose(L_.hold);
    L_.wing.setPrimaries(-0.2, -0.1);
    // small give in the elbows as the reins tug
    const tug = Math.sin(flight.phase - 1.1) * flight.w * 0.045 + Math.sin(time * 2.3) * 0.012;
    for (const a of [R_, L_]) a.wing.forearm.rotateY(tug * a.wing.side * (1 - (a === R_ ? state.wave : 0)));

    // ----- where is the rider looking?
    const look = state.look;
    look.until -= dt;
    if (look.until <= 0) {
      const roll = R();
      if (look.mode !== 'ahead' && roll < 0.55) { look.mode = 'ahead'; look.until = R.range(2.2, 4.5); }
      else if (roll < 0.6) { look.mode = 'camera'; look.until = R.range(2.4, 4.2); }
      else if (roll < 0.8) { look.mode = 'fish'; look.until = R.range(1.6, 3.0); }
      else { look.mode = 'around'; look.until = R.range(1.6, 3.2); look.targetYaw = R.range(-0.9, 0.9); look.targetPitch = R.range(-0.34, 0.14); }
    }
    let ty = 0, tp = 0;
    const gaze = (point) => {
      seat.getWorldPosition(tmp);
      tmp.y += 2.1 * RIDER_SCALE;
      tmp.x += 0.55 * RIDER_SCALE;
      tmp2.copy(point).sub(tmp).applyQuaternion(group.getWorldQuaternion(quat).invert());
      return [Math.atan2(-tmp2.z, tmp2.x), Math.atan2(tmp2.y, Math.hypot(tmp2.x, tmp2.z))];
    };
    if (look.mode === 'camera') {
      const [yaw, pitch] = gaze(ctx.camera.position);
      // behind the saddle there's nothing to crane for
      if (Math.abs(yaw) < 2.35) { ty = clamp(yaw, -1.2, 1.2); tp = clamp(pitch * 0.6, -0.22, 0.3); }
    } else if (look.mode === 'fish' && ctx.fish.watch(fishPos)) {
      const [yaw, pitch] = gaze(fishPos);
      ty = clamp(yaw, -1.2, 1.2);
      tp = clamp(pitch, -0.45, 0.2);
    } else if (look.mode === 'around') {
      ty = look.targetYaw;
      tp = look.targetPitch;
    }
    look.yaw = damp(look.yaw, ty, 4.2, dt);
    look.pitch = damp(look.pitch, tp, 4.2, dt);

    const b = rider.bones;
    const duck = flight.skim * 0.16;
    const rock = Math.cos(flight.phase - 0.7) * flight.w;
    b.root.rotation.z = rock * 0.016 - duck * 0.12;
    b.root.rotation.x = -group.rotation.x * 0.45; // rider leans against the bank
    b.neck1.rotation.set(0, look.yaw * 0.06, -duck * 0.55 + rock * 0.025 + state.bounce * 0.9);
    b.neck2.rotation.set(0, look.yaw * 0.2, look.pitch * 0.2 - duck * 0.2 + Math.sin(time * 1.7) * 0.015);
    b.neck3.rotation.set(0, look.yaw * 0.32, look.pitch * 0.3 + duck * 0.3 - state.bounce * 0.7);
    b.head.rotation.set(Math.sin(time * 0.9) * 0.03 + look.yaw * 0.06, look.yaw * 0.42, look.pitch * 0.5 + duck * 0.45 + noise3(time * 0.8, 5, 5) * 0.045);
    b.tail.rotation.set(0, Math.sin(time * 2.1) * 0.06, Math.sin(time * 3.3) * 0.04);

    // happy squawk while waving
    let open = 0;
    if (wc > 0.8 && wc < 2.9) open = Math.pow(Math.max(0, Math.sin((wc - 0.8) * Math.PI * 1.9)), 0.7) * 0.8;
    rider.bill.setOpen(open);
    rider.bill.jiggle.uJiggle.value = 0.03 + open * 0.025;
    state.squawk = open;
  }

  function updateLoose(time, dt, ctx) {
    group.updateMatrixWorld(true);
    for (const c of colliders) c.bird.bones.root.localToWorld(c.p.copy(c.local));
    tails.forEach((t, i) => t.update(dt, gear.pins[i], colliders, -ctx.flightSpeed));

    arms.right.wing.gripWorld(grip[0]);
    arms.left.wing.gripWorld(grip[1]);
    tack.reinRings.forEach((o, i) => o.getWorldPosition(ringPos[i]));
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      // while the right wing waves, its rein is looped over the saddle horn so
      // that it stays on its own side of the mount's neck
      const loosed = i === 0 ? smoothstep(0.02, 0.35, state.wave) : 0;
      const end = tmp.copy(grip[i]);
      if (loosed > 0) end.lerp(mount.rootAnchor.localToWorld(tmp2.copy(tack.hitch)), loosed);
      ctrl.copy(ringPos[i]).lerp(end, 0.52);
      ctrl.y += -0.46 + Math.sin(time * 5.3 + i) * 0.035 - state.bounce * 1.2;
      ctrl.z += side * (0.42 + loosed * 0.1);
      reins[i].set(ringPos[i], ctrl, end);
    }
  }

  function skimSpray(time, dt, ctx, flight) {
    state.splashClock -= dt;
    for (const wing of [mount.wings.right, mount.wings.left]) {
      wing.tipWorld(tmp);
      const sea = ctx.ocean.heightAt(tmp.x, tmp.z, time, ctx.scroll);
      if (tmp.y < sea + 0.34 && flight.skim > 0.2) {
        tmp.y = sea + 0.03;
        ctx.spray.emit(tmp, tmp2.set(-ctx.flightSpeed * 0.72, 2.3, wing.side * 0.6), 2.6, 16, 0.056, 0.66);
        if (state.splashClock <= 0) {
          ctx.ocean.addSplash(tmp.x, tmp.z, time, ctx.scroll, 0.62);
          state.splashClock = 0.055;
        }
      }
    }
  }

  const focus = V(), riderHead = V(), mountHead = V();

  return {
    group, loose, mount, rider, tack, gear, state,
    triggerWave,
    focus, riderHead, mountHead,
    featherCount: mount.body.featherCount + rider.body.featherCount,
    update(time, dt, ctx) {
      const flight = flyMount(time, dt, ctx);
      performRider(time, dt, ctx, flight);
      tack.update(time, group.rotation.z - 0.012 + state.bounce);
      const mb = blinkValue(state.blink[0], dt);
      mount.eyes.forEach((e) => e.set(mb));
      const rb = blinkValue(state.blink[1], dt);
      rider.eyes.forEach((e) => e.set(rb, state.squawk * 0.6 + flight.skim * 0.25));
      updateLoose(time, dt, ctx);
      skimSpray(time, dt, ctx, flight);
      group.localToWorld(focus.set(0.75, 0.62, 0));
      rider.bones.head.getWorldPosition(riderHead);
      mount.bones.head.getWorldPosition(mountHead);
    },
  };
}
