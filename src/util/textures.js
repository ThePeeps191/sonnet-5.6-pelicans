// Every texture in the scene is painted here, in code.
import * as THREE from 'three';
import { clamp, curve1, fbm3, hash3, lerp, noise3, rng, smoothstep, TAU } from './math.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

let maxAniso = 8;
export const setAnisotropy = (a) => { maxAniso = Math.min(8, a); };

function canvasTexture(canvas, { srgb = true, repeat = false } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = maxAniso;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/**
 * Upload a cut-out canvas without the dark fringe that premultiplied canvases
 * produce: transparent texels are re-filled with a neutral feather tone.
 */
function cutoutTexture(canvas, fill = 205) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const src = ctx.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      const d = ((h - 1 - y) * w + x) * 4;
      const a = src[s + 3];
      const k = a / 255;
      for (let c = 0; c < 3; c++) out[d + c] = Math.round(src[s + c] * k + fill * (1 - k));
      out[d + 3] = a;
    }
  }
  const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = maxAniso;
  t.needsUpdate = true;
  return t;
}

// -------------------------------------------------------------- feathers
/**
 * Paint one feather into a box. v runs from the quill (bottom) to the tip (top).
 * halfWidth(v) returns the vane half-width on each side as a fraction of w.
 */
function paintFeather(ctx, ox, w, h, {
  shaft = 0.5, halfL, halfR, base = 214, edge = 186, barbStep = 3.2, angle = 0.09,
  splits = 3, shaftTone = 246, shaftAlpha = 0.92, seed = 1, softness = 1,
}) {
  const R = rng(seed);
  const [buf, b] = makeCanvas(w, h);
  const sx = shaft * w;
  const Y = (v) => h - v * h;

  // solid core
  const steps = 60;
  b.beginPath();
  for (let i = 0; i <= steps; i++) {
    const v = i / steps;
    const x = sx - halfL(v) * w * 0.86;
    i === 0 ? b.moveTo(x, Y(v)) : b.lineTo(x, Y(v));
  }
  for (let i = steps; i >= 0; i--) {
    const v = i / steps;
    b.lineTo(sx + halfR(v) * w * 0.86, Y(v));
  }
  b.closePath();
  const grad = b.createLinearGradient(sx - w / 2, 0, sx + w / 2, 0);
  const rgb = (g, a = 1) => `rgba(${g},${g},${g},${a})`;
  grad.addColorStop(0, rgb(edge));
  grad.addColorStop(0.35, rgb(base));
  grad.addColorStop(0.5, rgb(base + 12));
  grad.addColorStop(0.65, rgb(base));
  grad.addColorStop(1, rgb(edge));
  b.fillStyle = grad;
  b.fill();

  // barbs sweep from the shaft toward the tip
  b.lineCap = 'round';
  for (let py = 0; py < h * 1.02; py += barbStep) {
    const v = py / h;
    for (const side of [-1, 1]) {
      const half = side < 0 ? halfL : halfR;
      const vEnd = clamp(v + angle + R.range(-0.012, 0.012));
      const reach = half(vEnd) * w * R.range(0.9, 1.04);
      if (reach < 1) continue;
      const tone = Math.round(clamp((base + R.range(-26, 30)) / 255) * 255);
      b.strokeStyle = rgb(tone, R.range(0.35, 0.85) * softness);
      b.lineWidth = barbStep * R.range(0.4, 0.85);
      b.beginPath();
      b.moveTo(sx, Y(v));
      b.quadraticCurveTo(sx + side * reach * 0.55, Y(v + (vEnd - v) * 0.38), sx + side * reach, Y(vEnd));
      b.stroke();
    }
  }

  // darker rim so overlapping feathers read individually
  b.globalCompositeOperation = 'source-atop';
  const rim = b.createLinearGradient(0, 0, 0, h);
  rim.addColorStop(0, 'rgba(255,255,255,0.20)');
  rim.addColorStop(0.18, 'rgba(255,255,255,0.0)');
  rim.addColorStop(0.62, 'rgba(0,0,0,0.0)');
  rim.addColorStop(0.86, 'rgba(0,0,0,0.06)');
  rim.addColorStop(1, 'rgba(0,0,0,0.24)');
  b.fillStyle = rim;
  b.fillRect(0, 0, w, h);

  // natural splits in the vane
  b.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < splits; i++) {
    const side = R.sign();
    const half = side < 0 ? halfL : halfR;
    const v = R.range(0.3, 0.86);
    const outer = sx + side * half(v + angle) * w * 1.1;
    b.beginPath();
    b.moveTo(sx + side * half(v) * w * R.range(0.35, 0.6), Y(v + angle * 0.5));
    b.lineTo(outer, Y(v + angle + 0.008));
    b.lineTo(outer, Y(v + angle - R.range(0.006, 0.016)));
    b.closePath();
    b.fill();
  }

  // shaft
  b.globalCompositeOperation = 'source-over';
  for (const [dx, tone, alpha, width] of [[2.0, 90, 0.3, 1.0], [0, shaftTone, shaftAlpha, 1.0]]) {
    for (let i = 0; i < 40; i++) {
      const v0 = (i / 40) * 0.9, v1 = ((i + 1) / 40) * 0.9;
      b.strokeStyle = rgb(tone, alpha);
      b.lineWidth = Math.max(0.8, w * 0.028 * (1 - v0 * 0.85)) * width;
      b.beginPath();
      b.moveTo(sx + dx, Y(v0));
      b.lineTo(sx + dx, Y(v1));
      b.stroke();
    }
  }
  ctx.drawImage(buf, ox, 0);
}

/** Wing atlas: left half = flight feather, right half = covert feather. */
export function wingFeatherAtlas() {
  const [c, ctx] = makeCanvas(512, 1024);
  // flight feather: long, asymmetric, with a narrow leading vane
  const tip = (v, s) => (v < 0.7 ? s : s * Math.pow(Math.max(0, 1 - ((v - 0.7) / 0.3) ** 2), 0.62));
  paintFeather(ctx, 0, 256, 1024, {
    shaft: 0.535,
    halfL: (v) => tip(v, 0.455 * smoothstep(0, 0.1, v)),
    halfR: (v) => tip(v, 0.37 * smoothstep(0, 0.1, v)),
    base: 216, edge: 188, barbStep: 4, angle: 0.075, splits: 3, seed: 11,
  });
  // covert: rounded and soft
  const round = (v) => {
    const k = (v - 0.46) / 0.54;
    return 0.435 * Math.pow(Math.max(0, 1 - k * k), v > 0.46 ? 0.42 : 0.6) * (0.35 + 0.65 * smoothstep(0, 0.2, v));
  };
  paintFeather(ctx, 256, 256, 1024, {
    halfL: round, halfR: round, base: 229, edge: 192, barbStep: 7, angle: 0.11, splits: 2, shaftTone: 244, shaftAlpha: 0.7, seed: 5,
  });
  return cutoutTexture(c);
}

/** Small contour feather used all over the body. */
export function contourFeatherTexture() {
  const [c, ctx] = makeCanvas(256, 512);
  const shape = curve1([[0, 0.12], [0.18, 0.4], [0.45, 0.49], [0.68, 0.40], [0.84, 0.25], [0.95, 0.1], [1, 0]]);
  paintFeather(ctx, 0, 256, 512, {
    halfL: shape, halfR: shape, base: 229, edge: 197, barbStep: 5.5, angle: 0.13,
    splits: 2, shaftTone: 232, shaftAlpha: 0.55, seed: 23,
  });
  return cutoutTexture(c, 215);
}

/** Dense downy under-layer for the lofted skin beneath the feather cards. */
export function downTexture() {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = '#dcdcdc';
  ctx.fillRect(0, 0, S, S);
  const R = rng(77);
  ctx.lineCap = 'round';
  for (let i = 0; i < 5200; i++) {
    const x = R() * S, y = R() * S, len = R.range(10, 30), tone = Math.round(R.range(180, 250));
    ctx.strokeStyle = `rgba(${tone},${tone},${tone},${R.range(0.25, 0.6)})`;
    ctx.lineWidth = R.range(1.2, 3.4);
    const drift = R.range(-4, 4);
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.lineTo(x + ox + drift, y + oy - len);
        ctx.stroke();
      }
    }
  }
  return canvasTexture(c, { repeat: true });
}

// ------------------------------------------------------------- bill, skin
function ramp(stops) {
  const cols = stops.map(([t, hex]) => [t, new THREE.Color().setStyle(hex, THREE.NoColorSpace)]);
  return (t, out) => {
    let i = 0;
    while (i < cols.length - 2 && t > cols[i + 1][0]) i++;
    const [t0, a] = cols[i], [t1, b] = cols[i + 1];
    return out.copy(a).lerp(b, clamp((t - t0) / (t1 - t0)));
  };
}

function pixelCanvas(w, h, fn) {
  const [c, ctx] = makeCanvas(w, h);
  const img = ctx.createImageData(w, h);
  const col = new THREE.Color();
  for (let y = 0; y < h; y++) {
    const v = 1 - (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      fn(u, v, col);
      const i = (y * w + x) * 4;
      img.data[i] = clamp(col.r) * 255;
      img.data[i + 1] = clamp(col.g) * 255;
      img.data[i + 2] = clamp(col.b) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * Upper mandible. u = base → tip, v = around (0.25 is the top ridge).
 * Returns colour + bump maps.
 */
export function billTextures({ culmen, side, edge, tip, base, speckle = 0.08 }) {
  const W = 1024, H = 256;
  const rCul = ramp(culmen), rSide = ramp(side);
  const cEdge = new THREE.Color().setStyle(edge, THREE.NoColorSpace);
  const cTip = new THREE.Color().setStyle(tip, THREE.NoColorSpace);
  const cBase = new THREE.Color().setStyle(base, THREE.NoColorSpace);
  const a = new THREE.Color(), b = new THREE.Color();
  const color = pixelCanvas(W, H, (u, v, out) => {
    const dTop = Math.abs(v - 0.25); // 0 on the ridge, 0.25 at the cutting edge
    rCul(u, a);
    rSide(u, b);
    out.copy(a).lerp(b, smoothstep(0.045, 0.11, dTop));
    out.lerp(cEdge, smoothstep(0.19, 0.245, dTop) * (1 - smoothstep(0.3, 0.34, dTop)));
    out.lerp(cBase, 1 - smoothstep(0.02, 0.2, u));
    out.lerp(cTip, smoothstep(0.86, 0.93, u + noise3(v * 40, u * 12, 3) * 0.015));
    // horny growth streaks and freckles
    const streak = fbm3(u * 9, v * 90, 1.7, 3);
    const freckle = smoothstep(0.42, 0.75, noise3(u * 210, v * 62, 8.2));
    const k = 1 + streak * 0.16 - freckle * speckle;
    out.multiplyScalar(k);
    const ridge = Math.exp(-((dTop / 0.016) ** 2));
    out.r += ridge * 0.08; out.g += ridge * 0.07; out.b += ridge * 0.05;
  });
  const bump = pixelCanvas(W, H, (u, v, out) => {
    const dTop = Math.abs(v - 0.25);
    let h = 0.5 + fbm3(u * 14, v * 130, 4.1, 3) * 0.22;
    h += Math.exp(-((dTop / 0.02) ** 2)) * 0.2;
    h -= Math.exp(-(((dTop - 0.13) / 0.008) ** 2)) * 0.3; // nostril groove
    h += noise3(u * 160, v * 70, 2.2) * 0.07;
    out.setRGB(h, h, h);
  });
  return { map: canvasTexture(color), bump: canvasTexture(bump, { srgb: false }) };
}

/** Gular pouch. u = base → tip, v = right rim → belly → left rim. */
export function pouchTextures({ stops, rim, vein }) {
  const W = 512, H = 512;
  const r = ramp(stops);
  const cRim = new THREE.Color().setStyle(rim, THREE.NoColorSpace);
  const cVein = new THREE.Color().setStyle(vein, THREE.NoColorSpace);
  const fold = (u, v) => {
    const warp = fbm3(u * 4, v * 5, 0.5, 3) * 0.05;
    return Math.pow(Math.abs(Math.sin((v + warp) * Math.PI * 15)), 0.35);
  };
  const color = pixelCanvas(W, H, (u, v, out) => {
    r(u, out);
    const edge = Math.min(v, 1 - v);
    out.lerp(cRim, 1 - smoothstep(0.02, 0.12, edge));
    const veins = 1 - Math.abs(fbm3(u * 7 + fbm3(u * 3, v * 3, 9) * 1.4, v * 16, 6.3, 4)) * 3.2;
    out.lerp(cVein, clamp(veins) * 0.28 * smoothstep(0.05, 0.3, edge));
    out.multiplyScalar(0.9 + fold(u, v) * 0.1 + noise3(u * 90, v * 90, 1) * 0.045);
  });
  const bump = pixelCanvas(W, H, (u, v, out) => {
    const h = 0.25 + fold(u, v) * 0.45 + noise3(u * 120, v * 120, 5) * 0.14 + fbm3(u * 26, v * 40, 2) * 0.2;
    out.setRGB(h, h, h);
  });
  return { map: canvasTexture(color), bump: canvasTexture(bump, { srgb: false }) };
}

/** Pebbly scale pattern for legs and webbed feet. */
export function scaleTextures(hex) {
  const S = 256;
  const base = new THREE.Color().setStyle(hex, THREE.NoColorSpace);
  const cell = (u, v) => {
    const N = 22;
    const x = u * N, y = v * N;
    let best = 9, second = 9;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const cx = Math.floor(x) + i, cy = Math.floor(y) + j;
        const wx = ((cx % N) + N) % N, wy = ((cy % N) + N) % N;
        const px = cx + 0.5 + noise3(wx * 7.31, wy * 3.17, 0.5) * 0.7;
        const py = cy + 0.5 + noise3(wx * 2.91, wy * 5.83, 7.5) * 0.7;
        const d = Math.hypot(x - px, y - py);
        if (d < best) { second = best; best = d; } else if (d < second) second = d;
      }
    }
    return smoothstep(0.0, 0.22, second - best);
  };
  const map = pixelCanvas(S, S, (u, v, out) => {
    out.copy(base).multiplyScalar(0.8 + 0.22 * cell(u, v) + noise3(u * 40, v * 40, 1) * 0.07);
  });
  const bump = pixelCanvas(S, S, (u, v, out) => {
    const h = cell(u, v) * 0.7 + 0.15;
    out.setRGB(h, h, h);
  });
  return { map: canvasTexture(map, { repeat: true }), bump: canvasTexture(bump, { srgb: false, repeat: true }) };
}

/** Iris with radial fibres, painted for a planar-projected eye cap. */
export function irisTexture({ inner, outer, ring }) {
  const S = 256;
  const cIn = new THREE.Color().setStyle(inner, THREE.NoColorSpace);
  const cOut = new THREE.Color().setStyle(outer, THREE.NoColorSpace);
  const cRing = new THREE.Color().setStyle(ring, THREE.NoColorSpace);
  const sclera = new THREE.Color().setStyle('#1b120d', THREE.NoColorSpace);
  const c = pixelCanvas(S, S, (u, v, out) => {
    const x = u * 2 - 1, y = v * 2 - 1;
    const d = Math.hypot(x, y), a = Math.atan2(y, x);
    const fibre = noise3(Math.cos(a) * 17, Math.sin(a) * 17, d * 5);
    out.copy(cIn).lerp(cOut, smoothstep(0.34, 0.68, d));
    out.multiplyScalar(1 + fibre * 0.28);
    out.lerp(cRing, smoothstep(0.64, 0.74, d));
    out.lerp(sclera, smoothstep(0.76, 0.82, d));
    const pupil = 1 - smoothstep(0.33, 0.37, d);
    out.multiplyScalar(1 - pupil);
    out.r += pupil * 0.012; out.g += pupil * 0.008; out.b += pupil * 0.006;
  });
  return canvasTexture(c);
}

// ------------------------------------------------------------ tack fabrics
export function leatherTextures(hex, { stitches = false, seed = 3 } = {}) {
  const S = 512;
  const base = new THREE.Color().setStyle(hex, THREE.NoColorSpace);
  const grain = (u, v) => fbm3(u * 46, v * 46, seed, 4);
  const colorC = pixelCanvas(S, S, (u, v, out) => {
    const worn = smoothstep(-0.05, 0.45, fbm3(u * 5, v * 5, seed + 4, 4));
    out.copy(base).multiplyScalar(0.82 + worn * 0.34 + grain(u, v) * 0.22);
  });
  const ctx = colorC.getContext('2d');
  const bumpC = pixelCanvas(S, S, (u, v, out) => {
    const h = 0.5 + grain(u, v) * 0.55;
    out.setRGB(h, h, h);
  });
  if (stitches) {
    for (const [context, groove, thread] of [[ctx, 'rgba(30,14,6,0.65)', '#e2c48c'], [bumpC.getContext('2d'), '#303030', '#f0f0f0']]) {
      for (const inset of [22, 40]) {
        context.setLineDash([]);
        context.strokeStyle = groove;
        context.lineWidth = 6;
        context.strokeRect(inset, inset, S - inset * 2, S - inset * 2);
      }
      context.setLineDash([11, 8]);
      context.strokeStyle = thread;
      context.lineWidth = 3.2;
      context.strokeRect(31, 31, S - 62, S - 62);
    }
  }
  return { map: canvasTexture(colorC), bump: canvasTexture(bumpC, { srgb: false }) };
}

/** Hand-woven saddle blanket: bands, stepped diamonds and zig-zags. */
export function blanketTexture() {
  const W = 512, H = 512;
  const [c, ctx] = makeCanvas(W, H);
  const cream = '#e9dcbc', teal = '#1f6f73', navy = '#17304a', rust = '#b4442a', gold = '#dc9a2e';
  ctx.fillStyle = rust;
  ctx.fillRect(0, 0, W, H);
  const band = (y, h, color) => { ctx.fillStyle = color; ctx.fillRect(0, y, W, h); };
  const zig = (y, amp, period, color, width) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (let x = -period; x <= W + period; x += period) {
      ctx.lineTo(x, y);
      ctx.lineTo(x + period / 2, y + amp);
    }
    ctx.stroke();
  };
  const diamonds = (cy, r, color, inner) => {
    for (let x = 32; x < W; x += 64) {
      for (const [k, col] of [[1, color], [0.62, inner], [0.28, color]]) {
        ctx.fillStyle = col;
        const steps = 4;
        for (let s = -steps; s <= steps; s++) {
          const hw = r * k * (1 - Math.abs(s) / (steps + 1));
          ctx.fillRect(x - hw, cy + (s * r * k) / steps - (r * k) / steps / 2, hw * 2, (r * k) / steps + 1);
        }
      }
    }
  };
  // mirrored layout so both flanks of the blanket match
  for (const mirror of [false, true]) {
    ctx.save();
    if (mirror) { ctx.translate(0, H); ctx.scale(1, -1); }
    band(0, 26, navy);
    band(26, 10, cream);
    band(36, 44, teal);
    zig(46, 22, 32, cream, 7);
    band(80, 8, gold);
    band(88, 6, navy);
    diamonds(134, 38, cream, navy);
    band(176, 8, gold);
    band(190, 30, navy);
    zig(198, 14, 24, gold, 5);
    band(226, 6, cream);
    ctx.restore();
  }
  diamonds(256, 22, teal, cream);
  // weave
  const R = rng(9);
  for (let y = 0; y < H; y += 3) {
    ctx.fillStyle = `rgba(0,0,0,${R.range(0.06, 0.2)})`;
    ctx.fillRect(0, y, W, 1);
  }
  for (let x = 0; x < W; x += 4) {
    ctx.fillStyle = `rgba(255,240,210,${R.range(0.02, 0.11)})`;
    ctx.fillRect(x, 0, 1.4, H);
  }
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = R() < 0.5 ? 'rgba(255,245,225,0.09)' : 'rgba(20,10,5,0.12)';
    ctx.fillRect(R() * W, R() * H, R.range(1, 6), 1.6);
  }
  return canvasTexture(c, { repeat: true });
}

/** Silk scarf. u runs along the length, v across. */
export function scarfTexture() {
  const W = 1024, H = 256;
  const [c, ctx] = makeCanvas(W, H);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#a3121c');
  g.addColorStop(0.5, '#d0242a');
  g.addColorStop(1, '#a3121c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#f2d58a';
  for (const [x, w] of [[800, 26], [838, 8], [900, 8], [920, 26]]) ctx.fillRect(x, 0, w, H);
  ctx.fillRect(0, 18, W, 5);
  ctx.fillRect(0, H - 23, W, 5);
  const R = rng(14);
  for (let x = 0; x < W; x += 3) {
    ctx.fillStyle = `rgba(255,255,255,${R.range(0, 0.07)})`;
    ctx.fillRect(x, 0, 1, H);
  }
  for (let y = 0; y < H; y += 3) {
    ctx.fillStyle = `rgba(60,0,0,${R.range(0.02, 0.12)})`;
    ctx.fillRect(0, y, W, 1);
  }
  // little polka dots woven into the silk
  ctx.fillStyle = 'rgba(255,226,160,0.55)';
  for (let y = 50, row = 0; y < H - 40; y += 40, row++) {
    for (let x = 40 + (row % 2) * 24; x < 770; x += 48) {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, TAU);
      ctx.fill();
    }
  }
  // fringe
  ctx.globalCompositeOperation = 'destination-out';
  for (let y = 0; y < H; y += 12) ctx.fillRect(W - 46, y, 46, 5);
  ctx.globalCompositeOperation = 'source-over';
  const t = canvasTexture(c);
  return t;
}

export function ropeTexture() {
  const [c, ctx] = makeCanvas(64, 64);
  ctx.fillStyle = '#b68b4f';
  ctx.fillRect(0, 0, 64, 64);
  ctx.lineWidth = 9;
  for (let i = -64; i < 128; i += 16) {
    ctx.strokeStyle = '#7c5628';
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 64, 64); ctx.stroke();
    ctx.strokeStyle = '#d9b57a';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(i + 7, 0); ctx.lineTo(i + 71, 64); ctx.stroke();
    ctx.lineWidth = 9;
  }
  return canvasTexture(c, { repeat: true });
}

// ----------------------------------------------------------- environment
/**
 * Tileable normal map of wind ripples: a sum of many randomly oriented waves
 * with whole-number frequencies. (Lattice noise creases along its grid and
 * reads as blocks when seen from above; a wave spectrum has no grid.)
 */
export function waterNormalTexture(S = 512) {
  const R = rng(515);
  const waves = [];
  const used = new Set();
  while (waves.length < 80) {
    const f = Math.exp(R.range(Math.log(3.5), Math.log(70)));
    const heading = R.range(-1.05, 1.05) + (R() < 0.28 ? R.range(-2.1, 2.1) : 0);
    const kx = Math.round(Math.cos(heading) * f), ky = Math.round(Math.sin(heading) * f);
    if ((!kx && !ky) || used.has(`${kx},${ky}`)) continue;
    used.add(`${kx},${ky}`);
    waves.push({ kx, ky, amp: Math.pow(Math.hypot(kx, ky), -1.6) * R.range(0.55, 1.45), phase: R() });
  }
  const LUT = 4096;
  const sine = new Float32Array(LUT);
  for (let i = 0; i < LUT; i++) sine[i] = Math.sin((i / LUT) * TAU);
  const H = new Float32Array(S * S), DX = new Float32Array(S * S), DY = new Float32Array(S * S);
  for (const w of waves) {
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const turn = (w.kx * x + w.ky * y) / S + w.phase;
        const i = Math.floor(turn * LUT) & (LUT - 1);
        const i2 = (i * 2) & (LUT - 1);
        const s = sine[i], c = sine[(i + LUT / 4) & (LUT - 1)];
        const s2 = sine[i2], c2 = sine[(i2 + LUT / 4) & (LUT - 1)];
        const k = y * S + x;
        // the second harmonic sharpens crests and flattens troughs
        H[k] += w.amp * (s - 0.22 * c2);
        const slope = w.amp * (c + 0.44 * s2);
        DX[k] += slope * w.kx;
        DY[k] += slope * w.ky;
      }
    }
  }
  let power = 0, peak = 1e-6;
  for (let k = 0; k < S * S; k++) {
    power += DX[k] * DX[k] + DY[k] * DY[k];
    peak = Math.max(peak, Math.abs(H[k]));
  }
  const strength = 0.46 / Math.sqrt(power / (S * S));
  const data = new Uint8Array(S * S * 4);
  for (let k = 0; k < S * S; k++) {
    const dx = DX[k] * strength, dy = DY[k] * strength;
    const l = Math.hypot(dx, dy, 1);
    data[k * 4] = (-dx / l) * 127.5 + 127.5;
    data[k * 4 + 1] = (-dy / l) * 127.5 + 127.5;
    data[k * 4 + 2] = (1 / l) * 127.5 + 127.5;
    data[k * 4 + 3] = clamp(0.5 + (H[k] / peak) * 0.75) * 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = maxAniso;
  t.needsUpdate = true;
  return t;
}

/** Periodic Worley distance (inverted) used to billow the clouds. */
function worley3D(S, cells, seed) {
  const R = rng(seed);
  const pts = new Float32Array(cells * cells * cells * 3);
  for (let i = 0; i < pts.length; i++) pts[i] = R();
  const out = new Float32Array(S * S * S);
  const cs = S / cells;
  let k = 0;
  for (let z = 0; z < S; z++) {
    const fz = z / cs, cz = Math.floor(fz);
    for (let y = 0; y < S; y++) {
      const fy = y / cs, cy = Math.floor(fy);
      for (let x = 0; x < S; x++) {
        const fx = x / cs, cx = Math.floor(fx);
        let best = 9;
        for (let dz = -1; dz <= 1; dz++) {
          const wz = (cz + dz + cells) % cells;
          for (let dy = -1; dy <= 1; dy++) {
            const wy = (cy + dy + cells) % cells;
            for (let dx = -1; dx <= 1; dx++) {
              const wx = (cx + dx + cells) % cells;
              const i = ((wz * cells + wy) * cells + wx) * 3;
              const ax = cx + dx + pts[i] - fx;
              const ay = cy + dy + pts[i + 1] - fy;
              const az = cz + dz + pts[i + 2] - fz;
              const d = ax * ax + ay * ay + az * az;
              if (d < best) best = d;
            }
          }
        }
        out[k++] = 1 - clamp(Math.sqrt(best));
      }
    }
  }
  return out;
}

/** Tiling 3D noise: R = perlin-worley, G/B/A = worley at rising frequency. */
export function cloudNoiseTexture(S = 64) {
  const w4 = worley3D(S, 4, 101), w8 = worley3D(S, 8, 202), w16 = worley3D(S, 16, 303);
  const data = new Uint8Array(S * S * S * 4);
  let k = 0;
  for (let z = 0; z < S; z++) {
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++, k++) {
        let f = 0, amp = 0.5;
        for (let o = 0; o < 4; o++) {
          const p = 4 << o;
          f += noise3((x / S) * p, (y / S) * p, (z / S) * p, p) * amp;
          amp *= 0.55;
        }
        const perlin = clamp(f * 0.85 + 0.5);
        const w = w4[k] * 0.625 + w8[k] * 0.25 + w16[k] * 0.125;
        const pw = clamp((perlin - (1 - w) * 0.9) / Math.max(1e-3, 1 - (1 - w) * 0.9));
        data[k * 4] = pw * 255;
        data[k * 4 + 1] = w4[k] * 255;
        data[k * 4 + 2] = w8[k] * 255;
        data[k * 4 + 3] = w16[k] * 255;
      }
    }
  }
  const t = new THREE.Data3DTexture(data, S, S, S);
  t.format = THREE.RGBAFormat;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Periodic 2D gradient noise, roughly in [-1, 1]. */
function gradientNoise(x, y, period, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const corner = (ix, iy, dx, dy) => {
    const a = hash3(ix % period, iy % period, seed) * TAU;
    return Math.cos(a) * dx + Math.sin(a) * dy;
  };
  const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const u = ease(xf), v = ease(yf);
  return lerp(
    lerp(corner(xi, yi, xf, yf), corner(xi + 1, yi, xf - 1, yf), u),
    lerp(corner(xi, yi + 1, xf, yf - 1), corner(xi + 1, yi + 1, xf - 1, yf - 1), u),
    v,
  ) * 1.41;
}

/** Tiling 2D RGBA noise (four independent fbm channels). */
export function noiseTexture2D(S = 256) {
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      for (let c = 0; c < 4; c++) {
        let f = 0, amp = 0.5;
        for (let o = 0; o < 5; o++) {
          const p = (4 << o);
          // half-cell shift per octave keeps lattice lines from stacking up
          f += gradientNoise((x / S) * p + o * 0.37, (y / S) * p + o * 0.61, p, c * 13 + o * 3) * amp;
          amp *= 0.55;
        }
        data[i + c] = clamp(f + 0.5) * 255;
      }
    }
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = maxAniso;
  t.needsUpdate = true;
  return t;
}

