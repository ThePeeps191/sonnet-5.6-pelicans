// Two pelicans, one recipe. All proportions and plumage live here.
import * as THREE from 'three';
import { clamp, fbm3, noise3, smoothstep } from '../util/math.js';

const C = (hex) => new THREE.Color(hex);
const mix = (out, color, k) => out.lerp(color, clamp(k));
/** soft 0→1→0 window on [a, b] */
const win = (x, a, b, soft = 0.25) => smoothstep(a - soft, a + soft, x) * (1 - smoothstep(b - soft, b + soft, x));

const _out = new THREE.Color();
const _result = { color: _out, skin: false };

function segmentDistance(p, a, b) {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const apx = p.x - a[0], apy = p.y - a[1], apz = Math.abs(p.z) - a[2];
  const t = clamp((apx * abx + apy * aby + apz * abz) / (abx * abx + aby * aby + abz * abz));
  return Math.hypot(apx - abx * t, apy - aby * t, apz - abz * t);
}

// ===================================================== American white pelican
const W = {
  white: C('#f4f0e6'),
  cream: C('#f1e6c4'),
  straw: C('#ead491'),
  grey: C('#d9d6cd'),
  skin: C('#f2a23c'),
  skinPink: C('#e98a68'),
};

export const whitePelican = {
  name: 'American white pelican',
  keys: [
    [-1.78, 0.10, 0.015, 0.012, 0.012],
    [-1.55, 0.09, 0.15, 0.065, 0.075],
    [-1.22, 0.05, 0.29, 0.17, 0.21],
    [-0.78, 0.00, 0.47, 0.33, 0.40],
    [-0.22, -0.02, 0.58, 0.43, 0.52, 2.15],
    [0.36, 0.01, 0.56, 0.43, 0.50, 2.15],
    [0.84, 0.10, 0.44, 0.35, 0.40],
    [1.20, 0.27, 0.275, 0.245, 0.28],
    [1.53, 0.43, 0.178, 0.172, 0.198],
    [1.76, 0.63, 0.136, 0.136, 0.15],
    [1.82, 0.87, 0.116, 0.116, 0.126],
    [1.775, 1.08, 0.115, 0.116, 0.12],
    [1.835, 1.255, 0.14, 0.14, 0.132],
    [2.005, 1.338, 0.176, 0.166, 0.146],
    [2.18, 1.325, 0.148, 0.126, 0.126],
    [2.33, 1.288, 0.096, 0.078, 0.086],
    [2.40, 1.262, 0.015, 0.012, 0.012],
  ],
  pivots: { tail: 2.2, neck1: 6.9, neck2: 8.8, neck3: 10.4, head: 11.9 },
  featherRange: [1.15, 14.75],
  downRepeat: [8, 18],
  eye: { ki: 13.5, phi: 0.5 },

  paint(u, phi, p, ctx) {
    const ki = ctx.keyAt(u);
    const s = Math.sin(phi);
    _out.copy(W.white);
    // breeding plumage: straw-yellow wash on the breast and nape
    mix(_out, W.straw, win(ki, 6.6, 8.2, 0.5) * smoothstep(0.1, 0.85, -s) * 0.85);
    mix(_out, W.cream, win(ki, 11.3, 13.2, 0.5) * smoothstep(0.45, 0.95, s) * 0.9);
    mix(_out, W.grey, smoothstep(0.1, 0.95, -s) * win(ki, 1.5, 5.4, 0.6) * 0.5);
    _out.multiplyScalar(1 + fbm3(p.x * 3.4, p.y * 3.4, p.z * 3.4, 3) * 0.07);
    // bare facial skin running from the eye to the gape, and under the chin
    let skin = false;
    if (ki > 12.9) {
      const dFace = Math.min(
        segmentDistance(p, [2.12, 1.375, 0.14], [2.33, 1.31, 0.085]),
        segmentDistance(p, [2.12, 1.375, 0.14], [2.25, 1.262, 0.11]),
      );
      const chin = ki > 13.7 ? smoothstep(0.3, 0.75, -s) * smoothstep(13.7, 14.3, ki) : 0;
      const k = Math.max(1 - smoothstep(0.052, 0.082, dFace), chin, smoothstep(14.65, 14.95, ki));
      if (k > 0) {
        mix(_out, W.skin, k);
        mix(_out, W.skinPink, k * (1 - smoothstep(0.03, 0.09, segmentDistance(p, [2.13, 1.38, 0.14], [2.14, 1.38, 0.14]))) * 0.8);
        skin = k > 0.45;
      }
    }
    _result.skin = skin;
    return _result;
  },

  featherSize(ki) {
    if (ki > 12.4) return { len: 0.085, wid: 0.036, lift: 0.006, flutter: 0.0016 };
    if (ki > 7.8) return { len: 0.135, wid: 0.052, lift: 0.011, flutter: 0.004 };
    if (ki > 6.2) return { len: 0.21, wid: 0.082, lift: 0.018, flutter: 0.006 };
    if (ki > 2.6) return { len: 0.3, wid: 0.12, lift: 0.021, flutter: 0.0065 };
    return { len: 0.34, wid: 0.105, lift: 0.024, flutter: 0.009 };
  },

  bill: {
    base: [2.268, 1.303], angle: -0.345, length: 1.52, scale: 1, hook: 0.088, arch: 0.012,
    hingeBack: 0.13, throatWidth: 0.1, pouchStart: -0.17,
    width: [[0, 0.108], [0.1, 0.083], [0.34, 0.061], [0.68, 0.054], [0.87, 0.063], [0.95, 0.049], [1, 0.006]],
    top: [[0, 0.098], [0.11, 0.064], [0.34, 0.040], [0.7, 0.033], [0.89, 0.043], [0.96, 0.035], [1, 0.005]],
    bottom: [[0, 0.046], [0.3, 0.019], [0.9, 0.016], [1, 0.003]],
    depth: [[-0.17, 0.03], [-0.07, 0.15], [0.07, 0.225], [0.3, 0.255], [0.55, 0.178], [0.8, 0.074], [0.965, 0.006]],
    jawColor: '#e8742a', jawTip: '#df4a1b', nostrilColor: '#7a3410', horn: true, hornColor: '#f0a650',
    billGlow: 0x000000, pouchGlow: 0xd9620f, pouchSheen: '#ffc27a',
    textures: {
      bill: {
        culmen: [[0, '#f0bd70'], [0.34, '#f8dc98'], [0.72, '#f6bd5c'], [1, '#ee9234']],
        side: [[0, '#f19b3a'], [0.5, '#f4892b'], [1, '#e9641f']],
        edge: '#d34e18', tip: '#dc3f16', base: '#eea45c', speckle: 0.07,
      },
      pouch: {
        stops: [[0, '#ee9c48'], [0.28, '#f8b13e'], [0.7, '#f6992c'], [1, '#e8661e']],
        rim: '#e45a1e', vein: '#cf4a2a',
      },
    },
  },

  eyeSpec: { radius: 0.052, lid: '#cf8a46', ring: '#e97f3c', iris: { inner: '#e9c477', outer: '#a96a22', ring: '#4a2c10' } },
  feet: { color: '#ee7f2b', claw: '#d9b48a' },
};

// ============================================================== brown pelican
const B = {
  white: C('#f5f0e1'),
  cream: C('#efe3bd'),
  gold: C('#f0c445'),
  chestnut: C('#5a2512'),
  chestnutDeep: C('#33160c'),
  silver: C('#b7ae9e'),
  taupe: C('#877b6b'),
  belly: C('#4a392d'),
  breast: C('#6b5443'),
  tail: C('#6b645a'),
  skin: C('#7d6670'),
  skinDark: C('#51434a'),
  streakPale: C('#d6d0c0'),
  streakDark: C('#3d342c'),
};

export const brownPelican = {
  name: 'brown pelican',
  keys: [
    [-1.10, 0.16, 0.015, 0.012, 0.012],
    [-0.90, 0.17, 0.14, 0.065, 0.075],
    [-0.62, 0.25, 0.28, 0.18, 0.20],
    [-0.31, 0.40, 0.41, 0.32, 0.35],
    [-0.02, 0.585, 0.46, 0.40, 0.43, 2.15],
    [0.19, 0.845, 0.41, 0.35, 0.39],
    [0.31, 1.085, 0.265, 0.235, 0.275],
    [0.41, 1.285, 0.176, 0.17, 0.188],
    [0.47, 1.49, 0.138, 0.138, 0.148],
    [0.43, 1.69, 0.128, 0.128, 0.134],
    [0.37, 1.87, 0.137, 0.137, 0.137],
    [0.41, 2.045, 0.175, 0.172, 0.158],
    [0.575, 2.14, 0.218, 0.202, 0.18],
    [0.755, 2.128, 0.178, 0.157, 0.157],
    [0.905, 2.085, 0.11, 0.09, 0.102],
    [0.975, 2.065, 0.015, 0.012, 0.012],
  ],
  pivots: { tail: 2.0, neck1: 5.6, neck2: 7.5, neck3: 9.2, head: 10.8 },
  featherRange: [1.1, 13.75],
  downRepeat: [8, 15],
  eye: { ki: 12.42, phi: 0.44 },

  paint(u, phi, p, ctx) {
    const ki = ctx.keyAt(u);
    const s = Math.sin(phi);
    const wob = noise3(p.x * 9, p.y * 9, p.z * 9);
    // body: silvery grey-brown back, dark chocolate belly
    _out.copy(B.silver);
    mix(_out, B.taupe, smoothstep(-0.2, 0.6, fbm3(p.x * 5, p.y * 5, p.z * 5, 3)));
    mix(_out, B.belly, smoothstep(-0.2, 0.42, -s + wob * 0.12));
    mix(_out, B.breast, win(ki, 4.6, 6.8, 0.4) * smoothstep(0.0, 0.7, -s));
    mix(_out, B.tail, 1 - smoothstep(1.4, 2.4, ki));
    // neck: chestnut hindneck, white border stripe, pale foreneck
    const neck = smoothstep(5.9, 6.7, ki + wob * 0.2);
    if (neck > 0) {
      const dorsal = smoothstep(-0.02, 0.2, s + wob * 0.06);
      const target = B.chestnut.clone().lerp(B.chestnutDeep, smoothstep(0.55, 1, s));
      mix(_out, target, neck * dorsal);
      const stripe = win(s + wob * 0.04, -0.4, 0.02, 0.07);
      mix(_out, B.white, neck * stripe);
      const fore = smoothstep(0.36, 0.55, -s);
      const foreColor = ki > 8.4 ? B.white : B.chestnut;
      mix(_out, foreColor, neck * fore);
      mix(_out, B.gold, win(ki, 6.4, 7.3, 0.3) * smoothstep(0.55, 0.9, -s) * 0.9);
    }
    // head: white with a golden crown
    const head = smoothstep(10.35, 10.9, ki + wob * 0.12);
    if (head > 0) {
      mix(_out, B.white, head);
      mix(_out, B.gold, head * smoothstep(0.52, 0.86, s + wob * 0.07) * smoothstep(11.3, 11.9, ki));
      mix(_out, B.chestnut, (1 - smoothstep(11.0, 11.7, ki)) * smoothstep(0.55, 0.85, s) * head * 0.85);
    }
    _out.multiplyScalar(1 + fbm3(p.x * 6, p.y * 6, p.z * 6, 2) * 0.08);
    let skin = false;
    if (ki > 11.9) {
      const dFace = Math.min(
        segmentDistance(p, [0.70, 2.185, 0.17], [0.91, 2.095, 0.10]),
        segmentDistance(p, [0.70, 2.185, 0.17], [0.85, 2.045, 0.12]),
      );
      const chin = smoothstep(0.35, 0.8, -s) * smoothstep(12.8, 13.4, ki);
      const k = Math.max(1 - smoothstep(0.055, 0.086, dFace), chin, smoothstep(13.65, 13.95, ki));
      if (k > 0) {
        mix(_out, B.skin, k);
        mix(_out, B.skinDark, k * smoothstep(0.2, 0.8, -s));
        skin = k > 0.45;
      }
    }
    _result.skin = skin;
    return _result;
  },

  /** Pale shaft streaks give the back its frosted, scaly look. */
  streak(u, phi, R, ctx) {
    const ki = ctx.keyAt(u);
    if (ki > 6.0 || ki < 2.4 || Math.sin(phi) < -0.05) return null;
    const r = R();
    if (r < 0.48) return { color: B.streakPale, amount: R.range(0.35, 0.85) };
    if (r < 0.7) return { color: B.streakDark, amount: R.range(0.4, 0.8) };
    return null;
  },

  featherSize(ki) {
    if (ki > 11.0) return { len: 0.1, wid: 0.04, lift: 0.009, flutter: 0.003 };
    if (ki > 6.4) return { len: 0.13, wid: 0.048, lift: 0.01, flutter: 0.004 };
    if (ki > 5.2) return { len: 0.19, wid: 0.072, lift: 0.017, flutter: 0.006 };
    if (ki > 2.4) return { len: 0.265, wid: 0.096, lift: 0.022, flutter: 0.007 };
    return { len: 0.28, wid: 0.09, lift: 0.022, flutter: 0.009 };
  },

  bill: {
    base: [0.865, 2.094], angle: -0.43, length: 1.2, scale: 0.98, hook: 0.088, arch: 0.012,
    hingeBack: 0.12, throatWidth: 0.115, pouchStart: -0.17,
    width: [[0, 0.123], [0.11, 0.092], [0.34, 0.067], [0.68, 0.058], [0.87, 0.07], [0.95, 0.054], [1, 0.007]],
    top: [[0, 0.112], [0.12, 0.075], [0.34, 0.048], [0.7, 0.04], [0.89, 0.052], [0.96, 0.042], [1, 0.006]],
    bottom: [[0, 0.05], [0.3, 0.021], [0.9, 0.018], [1, 0.003]],
    depth: [[-0.17, 0.03], [-0.07, 0.15], [0.07, 0.208], [0.3, 0.215], [0.55, 0.144], [0.8, 0.062], [0.965, 0.006]],
    jawColor: '#9a6a4c', jawTip: '#d4602a', nostrilColor: '#3c2a22', horn: false,
    billGlow: 0x000000, pouchGlow: 0x8a2410, pouchSheen: '#e08066',
    textures: {
      bill: {
        culmen: [[0, '#d2c2a0'], [0.4, '#eadbb2'], [0.72, '#d4b78c'], [1, '#d3a678']],
        side: [[0, '#93897a'], [0.5, '#b89c7c'], [1, '#bd7647']],
        edge: '#6d3826', tip: '#e0622a', base: '#ab978c', speckle: 0.16,
      },
      pouch: {
        stops: [[0, '#8e342a'], [0.24, '#a03e2e'], [0.54, '#584240'], [1, '#403638']],
        rim: '#ac603e', vein: '#c4503c',
      },
    },
  },

  eyeSpec: { radius: 0.072, lid: '#8d7078', ring: '#d0604e', iris: { inner: '#d6f0f6', outer: '#6fa9c2', ring: '#2b4958' } },
  feet: { color: '#6b625c', claw: '#2d2724' },
};

// ===================================================================== wings
const wingColors = (table) => (tag, f, R) => {
  const entry = table[tag];
  if (!entry) return null;
  const out = new THREE.Color();
  entry(out, f, R);
  return out.multiplyScalar(1 + (R() - 0.5) * 0.07);
};

const WW = {
  white: C('#f2eee3'),
  cream: C('#e9e3d2'),
  shade: C('#d5d1c6'),
  black: C('#18171c'),
  blackSoft: C('#2a282e'),
  ink: C('#0e0d11'),
};
const paintWhite = (a, b = a) => (o, f) => o.copy(a).lerp(b, f);

export const whiteWingColor = wingColors({
  primary: paintWhite(WW.blackSoft, WW.black),
  primaryTip: paintWhite(WW.ink),
  secondary: (o, f) => o.copy(WW.cream).lerp(WW.blackSoft, smoothstep(0.36, 0.41, f)),
  secondaryTip: (o, f) => o.copy(WW.shade).lerp(WW.ink, smoothstep(0.36, 0.41, f)),
  tertial: paintWhite(WW.white, WW.cream),
  tertialTip: paintWhite(WW.cream),
  greater: paintWhite(WW.white),
  greaterTip: paintWhite(WW.cream),
  primaryCovert: paintWhite(WW.blackSoft, WW.black),
  primaryCovertTip: paintWhite(WW.black),
  median: paintWhite(WW.white),
  lesser: paintWhite(WW.white),
  marginal: paintWhite(WW.white),
  alula: paintWhite(WW.white),
  under: (o, f) => o.copy(WW.white).lerp(WW.shade, f * 0.4),
  underOuter: paintWhite(WW.white),
  arm: paintWhite(WW.white),
  armUnder: paintWhite(WW.cream),
});

const BW = {
  flight: C('#2c231d'),
  flightTip: C('#171210'),
  secondary: C('#776d61'),
  secondaryTip: C('#463c33'),
  greater: C('#aca395'),
  greaterTip: C('#cfc7b6'),
  median: C('#bab1a0'),
  medianTip: C('#e0d8c6'),
  lesser: C('#988c7c'),
  lesserTip: C('#c2b9a7'),
  edge: C('#685a4c'),
  under: C('#6a5b4e'),
};

export const brownWingColor = wingColors({
  primary: paintWhite(BW.flight),
  primaryTip: paintWhite(BW.flightTip),
  secondary: paintWhite(BW.secondary, BW.flight),
  secondaryTip: paintWhite(BW.secondaryTip),
  tertial: paintWhite(BW.greater, BW.secondary),
  tertialTip: paintWhite(BW.greaterTip, BW.greater),
  greater: paintWhite(BW.greater),
  greaterTip: paintWhite(BW.greaterTip),
  primaryCovert: paintWhite(BW.secondary),
  primaryCovertTip: paintWhite(BW.flight),
  median: (o, f, R) => o.copy(BW.median).lerp(BW.edge, R() * 0.45),
  medianTip: paintWhite(BW.medianTip),
  lesser: (o, f, R) => o.copy(BW.lesser).lerp(BW.edge, R() * 0.6),
  lesserTip: paintWhite(BW.lesserTip),
  marginal: paintWhite(BW.edge),
  alula: paintWhite(BW.flight),
  under: paintWhite(BW.under, BW.flight),
  underOuter: paintWhite(BW.under),
  arm: paintWhite(BW.lesser, BW.edge),
  armUnder: paintWhite(BW.under),
});

/**
 * Wing rows. `layer` is the height above the aerofoil surface (negative for
 * the underside); rows are drawn from the flight feathers up to the leading edge.
 */
function wingRows({ secondaryWidth = 0.215 } = {}) {
  return {
    rows: [
      { tag: 'secondary', jitter: 0.075, path: ['E', 'W'], count: 18, offset: [-0.17, 0, 0], angle: [-3, 7], length: [1.05, 0.95], width: secondaryWidth, atlas: 0, layer: 0.0, layerSlope: -0.006, order: 0, segments: 10, camber: 0.05, flutter: 0.006 },
      { tag: 'tertial', jitter: 0.1, path: ['S', 'E'], count: 12, offset: [-0.2, 0, 0], angle: [-13, -3], length: [0.66, 1.05], width: 0.235, atlas: 0, layer: 0.012, layerSlope: 0.008, order: 0, segments: 10, camber: 0.07, flutter: 0.006 },
      { tag: 'greater', jitter: 0.11, path: ['S', 'E', 'W'], count: 31, offset: [-0.095, 0, 0], angle: [-10, 8], length: [0.47, 0.5], width: 0.18, layer: 0.03, layerSlope: 0.006, order: 0, segments: 8 },
      { tag: 'primaryCovert', jitter: 0.08, path: ['W', 'H'], count: 12, offset: [-0.045, 0, 0], angle: [6, 68], length: [0.52, 0.4], width: 0.14, layer: 0.018, segments: 7 },
      { tag: 'median', jitter: 0.17, path: ['S', 'E', 'W'], count: 38, offset: [0.045, 0, 0], angle: [-9, 12], length: [0.31, 0.3], width: 0.15, layer: 0.036, layerSlope: 0.004, order: 0 },
      { tag: 'lesser', path: ['S', 'E', 'W', 'H'], count: 56, offset: [0.125, 0, 0], angle: [-5, 44], length: [0.24, 0.17], width: 0.105, layer: 0.032, segments: 5 },
      { tag: 'marginal', path: ['S', 'E', 'W', 'H'], count: 60, offset: [0.175, 0, 0], angle: [0, 52], length: [0.17, 0.12], width: 0.085, layer: 0.024, segments: 4 },
      // extra coverts that swing round with the primaries and close up the wrist
      { tag: 'lesser', path: ['W', 'H'], count: 18, offset: [0.065, 0, 0], angle: [10, 72], length: [0.3, 0.22], width: 0.115, layer: 0.033, segments: 5 },
      { tag: 'marginal', path: ['W', 'H'], count: 18, offset: [0.125, 0, 0], angle: [20, 76], length: [0.22, 0.15], width: 0.095, layer: 0.027, segments: 4 },
      { tag: 'alula', path: ['W', 'H'], span: [0.02, 0.12], count: 3, offset: [0.07, 0, 0], angle: [62, 72], length: [0.2, 0.3], width: 0.07, atlas: 0, layer: 0.03, layerSlope: 0.003, order: 0 },
    ],
    under: [
      { tag: 'under', path: ['S', 'E', 'W'], count: 32, offset: [-0.09, 0, 0], angle: [-9, 8], length: [0.52, 0.5], width: 0.17, layer: -0.02, segments: 7 },
      { tag: 'underOuter', path: ['W', 'H'], count: 12, offset: [-0.02, 0, 0], angle: [6, 62], length: [0.5, 0.36], width: 0.135, layer: -0.016, segments: 6 },
      { tag: 'under', path: ['S', 'E', 'W', 'H'], count: 48, offset: [0.07, 0, 0], angle: [-6, 46], length: [0.3, 0.19], width: 0.125, layer: -0.026, segments: 5 },
      { tag: 'underOuter', path: ['S', 'E', 'W', 'H'], count: 56, offset: [0.16, 0, 0], angle: [-2, 52], length: [0.2, 0.12], width: 0.095, layer: -0.014, segments: 4 },
    ],
  };
}

export const whiteWing = {
  scale: 1,
  mount: [0.26, 0.2, 0.36],
  joints: { S: [0, 0, 0], E: [-0.30, 0.02, 0.95], W: [0.17, 0.03, 2.2], H: [-0.02, 0.0, 2.98] },
  // [z, leading edge ahead of bone, chord, thickness]
  arm: [[-0.28, 0.16, 0.62, 0.14], [0.0, 0.22, 0.78, 0.28], [0.4, 0.22, 0.68, 0.225], [0.95, 0.25, 0.56, 0.16], [1.6, 0.17, 0.47, 0.12], [2.2, 0.15, 0.39, 0.105], [2.65, 0.12, 0.27, 0.07], [3.02, 0.05, 0.11, 0.022]],
  primaries: {
    path: ['W', 'H'], offset: [-0.075, 0, 0],
    angle: [7, 12, 18, 25, 33, 43, 53, 63, 73, 83],
    length: [1.0, 1.04, 1.12, 1.24, 1.40, 1.57, 1.70, 1.73, 1.62, 1.40],
    width: [0.21, 0.21, 0.21, 0.215, 0.225, 0.235, 0.24, 0.23, 0.215, 0.18],
    slot: [0, 0, 0, 0, 0.06, 0.36, 0.5, 0.54, 0.52, 0.42],
  },
  ...wingRows(),
  color: whiteWingColor,
};

/** The rider's wing doubles as an arm, so it is shorter with stubbier fingers. */
export const brownWing = {
  scale: 0.42,
  mount: [0.08, 0.93, 0.3],
  joints: { S: [0, 0, 0], E: [-0.22, 0.02, 1.15], W: [0.10, 0.03, 2.45], H: [-0.02, 0.0, 3.15] },
  arm: [[-0.28, 0.16, 0.66, 0.18], [0.0, 0.24, 0.86, 0.34], [0.5, 0.24, 0.76, 0.28], [1.15, 0.27, 0.62, 0.21], [1.8, 0.2, 0.52, 0.18], [2.45, 0.17, 0.43, 0.16], [2.85, 0.13, 0.30, 0.11], [3.2, 0.05, 0.12, 0.04]],
  primaries: {
    path: ['W', 'H'], offset: [-0.07, 0, 0],
    angle: [8, 14, 22, 31, 41, 51, 61, 70, 79, 87],
    length: [0.9, 0.93, 0.98, 1.05, 1.15, 1.24, 1.30, 1.30, 1.2, 1.02],
    width: [0.24, 0.24, 0.24, 0.24, 0.245, 0.25, 0.25, 0.24, 0.225, 0.19],
    slot: [0, 0, 0, 0, 0.06, 0.28, 0.4, 0.44, 0.42, 0.34],
  },
  ...wingRows({ secondaryWidth: 0.25 }),
  color: brownWingColor,
};
