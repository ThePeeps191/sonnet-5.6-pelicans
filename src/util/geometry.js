// Geometry builders: swept profiles (lofts), tapered tubes and a tiny
// incremental mesh builder used to merge thousands of feathers.
import * as THREE from 'three';
import { clamp, curve1, smoothstep, TAU } from './math.js';

const V = () => new THREE.Vector3();

/** Accumulates vertices/indices and emits a BufferGeometry. */
export class MeshBuilder {
  constructor({ skin = false, extra = [] } = {}) {
    this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = [];
    this.skin = skin;
    this.si = []; this.sw = [];
    this.extra = Object.fromEntries(extra.map((e) => [e.name, { size: e.size, data: [] }]));
    this.count = 0;
  }

  /** v: {p, n, uv:[u,v], c:Color, skin:[i0,w0,i1,w1], <extraName>: number|array} */
  vertex(v) {
    this.pos.push(v.p.x, v.p.y, v.p.z);
    const n = v.n ?? { x: 0, y: 1, z: 0 };
    this.nor.push(n.x, n.y, n.z);
    this.uv.push(v.uv ? v.uv[0] : 0, v.uv ? v.uv[1] : 0);
    const c = v.c;
    this.col.push(c ? c.r : 1, c ? c.g : 1, c ? c.b : 1);
    if (this.skin) {
      const s = v.skin ?? [0, 1, 0, 0];
      this.si.push(s[0], s[2] ?? 0, 0, 0);
      this.sw.push(s[1], s[3] ?? 0, 0, 0);
    }
    for (const [name, e] of Object.entries(this.extra)) {
      const val = v[name] ?? 0;
      if (e.size === 1) e.data.push(val);
      else for (let k = 0; k < e.size; k++) e.data.push(val[k] ?? 0);
    }
    return this.count++;
  }

  tri(a, b, c) { this.idx.push(a, b, c); }

  /** Stitch a (rows × cols) grid whose first vertex index is `base`. */
  grid(base, rows, cols, flip = false) {
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = base + r * cols + c, b = a + 1, d = a + cols, e = d + 1;
        if (flip) { this.tri(a, b, d); this.tri(b, e, d); }
        else { this.tri(a, d, b); this.tri(b, d, e); }
      }
    }
  }

  /** Append any BufferGeometry, optionally transformed and flat-coloured. */
  append(geometry, matrix, color, skin, extras = {}) {
    const g = geometry;
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, col = g.attributes.color;
    const nm = new THREE.Matrix3().getNormalMatrix(matrix ?? new THREE.Matrix4());
    const base = this.count;
    const tp = V(), tn = V(), tc = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      tp.fromBufferAttribute(p, i);
      tn.fromBufferAttribute(n, i);
      if (matrix) { tp.applyMatrix4(matrix); tn.applyMatrix3(nm).normalize(); }
      if (color) tc.copy(color);
      else if (col) tc.setRGB(col.getX(i), col.getY(i), col.getZ(i));
      else tc.setRGB(1, 1, 1);
      this.vertex({ p: tp, n: tn, uv: uv ? [uv.getX(i), uv.getY(i)] : [0, 0], c: tc, skin, ...extras });
    }
    const flip = matrix && matrix.determinant() < 0;
    const index = g.index ? g.index.array : [...Array(p.count).keys()];
    for (let i = 0; i < index.length; i += 3) {
      if (flip) this.tri(base + index[i], base + index[i + 2], base + index[i + 1]);
      else this.tri(base + index[i], base + index[i + 1], base + index[i + 2]);
    }
    return this;
  }

  build({ computeNormals = false } = {}) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.skin) {
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    }
    for (const [name, e] of Object.entries(this.extra)) {
      g.setAttribute(name, new THREE.Float32BufferAttribute(e.data, e.size));
    }
    g.setIndex(this.idx);
    if (computeNormals) g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

const spow = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);

/**
 * A side-view spine in the XY plane with a varying cross-section.
 * keys: [x, y, halfWidth, heightAbove, heightBelow, squareness?]
 * φ = 0 is the right flank (+Z), φ = π/2 the back (dorsal), 3π/2 the belly.
 */
export class Profile {
  constructor(keys, samples = 700) {
    this.keys = keys;
    const n = keys.length;
    const curve = new THREE.CatmullRomCurve3(keys.map((k) => new THREE.Vector3(k[0], k[1], 0)), false, 'centripetal');
    curve.arcLengthDivisions = 2000;
    const channel = (i, def) => curve1(keys.map((k, j) => [j, k[i] ?? def]));
    const fw = channel(2), ft = channel(3), fb = channel(4), fe = channel(5, 2.0);
    this.lengths = curve.getLengths(2000);
    this.length = this.lengths[this.lengths.length - 1];
    this.table = [];
    for (let i = 0; i <= samples; i++) {
      const u = i / samples;
      const t = curve.getUtoTmapping(u);
      const p = curve.getPoint(t);
      const ki = t * (n - 1);
      this.table.push({ x: p.x, y: p.y, w: fw(ki), ht: ft(ki), hb: fb(ki), n: fe(ki) });
    }
    for (let i = 0; i <= samples; i++) {
      const a = this.table[Math.max(0, i - 1)], b = this.table[Math.min(samples, i + 1)];
      const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
      this.table[i].tx = dx / l;
      this.table[i].ty = dy / l;
    }
    this.samples = samples;
    this._s = {};
  }

  /** Arc-length fraction of (fractional) key index `ki`. */
  uOfKey(ki) {
    const f = clamp(ki / (this.keys.length - 1)) * 2000;
    const i = Math.min(1999, Math.floor(f));
    return (this.lengths[i] + (this.lengths[i + 1] - this.lengths[i]) * (f - i)) / this.length;
  }

  sample(u, out = this._s) {
    const f = clamp(u) * this.samples;
    const i = Math.min(this.samples - 1, Math.floor(f)), k = f - i;
    const a = this.table[i], b = this.table[i + 1];
    for (const key of ['x', 'y', 'w', 'ht', 'hb', 'n', 'tx', 'ty']) out[key] = a[key] + (b[key] - a[key]) * k;
    const l = Math.hypot(out.tx, out.ty) || 1;
    out.tx /= l; out.ty /= l;
    return out;
  }

  /** u value whose spine x is closest to x within [lo, hi]. */
  uAtX(x, lo = 0, hi = 1) {
    let best = lo, bd = Infinity;
    for (let i = 0; i <= 400; i++) {
      const u = lo + ((hi - lo) * i) / 400;
      const d = Math.abs(this.sample(u).x - x);
      if (d < bd) { bd = d; best = u; }
    }
    return best;
  }

  point(u, phi, offset = 0, out = V()) {
    const s = this.sample(u, {});
    const c = Math.cos(phi), sn = Math.sin(phi);
    const e = 2 / s.n;
    const h = s.hb + (s.ht - s.hb) * smoothstep(-0.55, 0.55, sn);
    const side = (s.w + offset) * spow(c, e);
    const up = (h + offset) * spow(sn, e);
    // dorsal direction = tangent rotated +90° in the XY plane
    out.set(s.x - s.ty * up, s.y + s.tx * up, side);
    return out;
  }

  normal(u, phi, out = V()) {
    const du = 0.0025, dp = 0.03;
    const a = this.point(clamp(u + du), phi, 0, V()).sub(this.point(clamp(u - du), phi, 0, V()));
    const b = this.point(u, phi + dp, 0, V()).sub(this.point(u, phi - dp, 0, V()));
    out.crossVectors(b, a).normalize();
    const s = this.sample(u, {});
    const radial = this.point(u, phi, 0, V()).sub(V().set(s.x, s.y, 0));
    if (out.dot(radial) < 0) out.negate();
    if (out.lengthSq() < 0.5) out.copy(radial).normalize();
    return out;
  }

  /** Mean cross-section radius, used to convert widths to angles. */
  radius(u) {
    const s = this.sample(u, {});
    return (s.w * 2 + s.ht + s.hb) / 4;
  }
}

/**
 * Skin a patch of a profile surface.
 * paint(u, phi, p) -> Color ; skin(u) -> [i0,w0,i1,w1]
 */
export function loftProfile(profile, {
  nu = 120, nv = 56, u0 = 0, u1 = 1, phi0 = 0, phi1 = TAU, phiRange = null,
  offset = 0, paint = null, skin = null, uvScale = [1, 1], builder = null,
} = {}) {
  const mb = builder ?? new MeshBuilder({ skin: !!skin });
  const base = mb.count;
  const p = V(), n = V();
  const closed = !phiRange && Math.abs(phi1 - phi0 - TAU) < 1e-6;
  for (let i = 0; i <= nu; i++) {
    const t = i / nu;
    const u = u0 + (u1 - u0) * t;
    const [a, b] = phiRange ? phiRange(u, t) : [phi0, phi1];
    for (let j = 0; j <= nv; j++) {
      const s = j / nv;
      const phi = a + (b - a) * s;
      const off = typeof offset === 'function' ? offset(u, phi, t, s) : offset;
      profile.point(u, phi, off, p);
      profile.normal(u, phi, n);
      mb.vertex({
        p, n,
        uv: [closed ? s * uvScale[0] : s * uvScale[0], u * uvScale[1]],
        c: paint ? paint(u, phi, p) : null,
        skin: skin ? skin(u) : undefined,
      });
    }
  }
  // outward-facing winding: rows advance with u, columns with phi
  mb.grid(base, nu + 1, nv + 1, false);
  return builder ? mb : mb.build();
}

/**
 * Tube along a 3D curve with a radius function. radius(t) may return a number
 * or [rx, ry] for a flattened section.
 */
export function taperTube(points, radius, {
  segments = 32, radial = 10, color = null, caps = true, builder = null, up = null, skin = null,
} = {}) {
  const curve = points.isCurve ? points : new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const mb = builder ?? new MeshBuilder({ skin: !!skin });
  const base = mb.count;
  const frames = curve.computeFrenetFrames(segments, false);
  const p = V(), n = V(), nx = V(), ny = V(), tan = V();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const center = curve.getPointAt(t);
    if (up) {
      curve.getTangentAt(t, tan);
      nx.crossVectors(tan, up).normalize();
      ny.crossVectors(nx, tan).normalize();
    } else {
      nx.copy(frames.normals[i]);
      ny.copy(frames.binormals[i]);
    }
    let r = radius(t);
    let [rx, ry] = Array.isArray(r) ? r : [r, r];
    if (caps && (i === 0 || i === segments)) { rx *= 0.05; ry *= 0.05; }
    const c = typeof color === 'function' ? color(t) : color;
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * TAU;
      p.copy(center).addScaledVector(nx, Math.cos(a) * rx).addScaledVector(ny, Math.sin(a) * ry);
      n.set(0, 0, 0).addScaledVector(nx, Math.cos(a) / Math.max(rx, 1e-4)).addScaledVector(ny, Math.sin(a) / Math.max(ry, 1e-4)).normalize();
      mb.vertex({ p, n, uv: [j / radial, t], c, skin: skin ? skin(t) : undefined });
    }
  }
  // choose winding from the actual frame handedness
  const t0 = curve.getTangentAt(0.5);
  const i = Math.floor(segments / 2);
  let a = frames.normals[i], b = frames.binormals[i];
  if (up) { a = V().crossVectors(t0, up).normalize(); b = V().crossVectors(a, t0).normalize(); }
  const handed = V().crossVectors(a, b).dot(curve.getTangentAt(i / segments));
  mb.grid(base, segments + 1, radial + 1, handed > 0);
  return builder ? mb : mb.build();
}
