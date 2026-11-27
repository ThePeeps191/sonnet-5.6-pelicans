// Everything on the horizon: sea stacks, a lighthouse island, a tall ship and
// hazy headlands. Near objects scroll past to sell the sense of flight.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, curve1, fbm3, lerp, noise3, rng, smoothstep, TAU } from '../util/math.js';
import { MeshBuilder, taperTube } from '../util/geometry.js';
import { applyHaze, atmo, hazeGLSL } from './atmosphere.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const C = (hex) => new THREE.Color(hex);

// ------------------------------------------------------------------- rocks
function rockMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise2D = atmo.uNoise2D;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockPos;\nvarying vec3 vRockNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRockPos = position; vRockNrm = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uNoise2D;
        varying vec3 vRockPos;
        varying vec3 vRockNrm;
        float rockHeight(vec3 p, vec3 w) {
          vec3 q = p * vec3(0.13, 0.2, 0.13);
          float a = texture2D(uNoise2D, q.zy).r * w.x + texture2D(uNoise2D, q.xz).r * w.y + texture2D(uNoise2D, q.xy).r * w.z;
          float b = texture2D(uNoise2D, q.zy * 3.7).g * w.x + texture2D(uNoise2D, q.xz * 3.7).g * w.y + texture2D(uNoise2D, q.xy * 3.7).g * w.z;
          return a * 0.65 + b * 0.35;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 tri = pow(abs(normalize(vRockNrm)), vec3(4.0));
        tri /= tri.x + tri.y + tri.z;
        float rh = rockHeight(vRockPos, tri);
        diffuseColor.rgb *= 0.52 + rh * 1.0;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // screen-space bump from the same triplanar noise
          vec3 dpdx = dFdx(-vViewPosition), dpdy = dFdy(-vViewPosition);
          float hx = dFdx(rh), hy = dFdy(rh);
          vec3 r1 = cross(dpdy, normal), r2 = cross(normal, dpdx);
          float det = dot(dpdx, r1);
          vec3 grad = sign(det) * (hx * r1 + hy * r2);
          normal = normalize(abs(det) * normal - grad * 1.7);
        }`);
  };
  m.userData.hazeKey = 'rock';
  m.customProgramCacheKey = () => 'rock';
  return applyHaze(m);
}

function stackGeometry(R, H, seed, { shelf = false } = {}) {
  const rows = 54, cols = 100, capRows = 16;
  const Rn = rng(seed);
  const lean = [Rn.range(-0.12, 0.12) * H, Rn.range(-0.1, 0.1) * H];
  const sx = Rn.range(0.85, 1.35), sz = Rn.range(0.75, 1.1);
  const taper = shelf
    ? curve1([[0, 1.25], [0.1, 1.06], [0.4, 0.99], [0.85, 0.94], [1, 0.84]])
    : curve1([[0, 1.45], [0.08, 1.12], [0.28, 0.88], [0.56, 0.82], [0.8, 0.72], [0.93, 0.56], [1, 0.4]]);
  const s = seed * 0.173;
  const topAt = (a) => H * (1 + (shelf ? 0.1 : 0.26) * fbm3(Math.cos(a) * 1.8 + s, Math.sin(a) * 1.8, s, 3));
  const radiusAt = (a, t) => {
    const x = Math.cos(a), z = Math.sin(a);
    const big = fbm3(x * 1.5 + s, t * 2.1, z * 1.5, 3) * 0.62;
    const column = (0.5 - Math.abs(noise3(x * 4.4, t * 0.9 + s, z * 4.4))) * 0.2;
    const strata = noise3(s, t * H * 0.72, 0.3) * 0.09 + (Math.abs(noise3(x * 0.6, t * H * 1.9, z * 0.6 + s)) - 0.3) * 0.07;
    const fine = fbm3(x * 7.5 + s, t * H * 0.85, z * 7.5, 3) * 0.13;
    return R * taper(t) * (1 + big + column + strata + fine);
  };
  const mb = new MeshBuilder();
  const p = V();
  const total = rows + capRows;
  for (let i = 0; i <= total; i++) {
    for (let j = 0; j <= cols; j++) {
      const a = ((j % cols) / cols) * TAU;
      const top = topAt(a);
      let r, y, t;
      if (i <= rows) {
        t = i / rows;
        y = lerp(-1.6, top, t);
        r = radiusAt(a, t);
      } else {
        const k = (i - rows) / capRows;
        t = 1;
        r = radiusAt(a, 1) * (1 - k);
        const crown = Math.sin(k * Math.PI * 0.5) * R * (shelf ? 0.1 : 0.2);
        y = top + crown + fbm3(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, s, 3) * R * 0.22 * Math.min(1, k * 3);
      }
      p.set(Math.cos(a) * r * sx + lean[0] * t * t, y, Math.sin(a) * r * sz + lean[1] * t * t);
      mb.vertex({ p, uv: [j / cols, i / total] });
    }
  }
  mb.grid(0, total + 1, cols + 1, false);
  const g = mb.build({ computeNormals: true });
  const pos = g.attributes.position, nrm = g.attributes.normal, col = g.attributes.color;
  const wet = C('#1d1713'), rockA = C('#5b3f31'), rockB = C('#9a7457'), band = C('#bd9d7c'),
    moss = C('#3f4c1c'), dry = C('#8c7a34'), guano = C('#ded6c4');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), ny = nrm.getY(i);
    c.copy(rockA).lerp(rockB, smoothstep(-0.3, 0.35, fbm3(x * 0.22 + s, y * 0.5, z * 0.22, 4)));
    c.lerp(band, smoothstep(0.2, 0.55, noise3(s + 9, y * 1.15 + noise3(x * 0.1, y * 0.1, z * 0.1), 0.5)) * 0.65);
    const streak = noise3(x * 0.95, y * 0.12, z * 0.95) + noise3(x * 2.4, y * 0.3, z * 2.4) * 0.45;
    c.lerp(guano, smoothstep(0.34, 0.66, streak) * smoothstep(H * 0.34, H * 0.8, y) * 0.8);
    const green = smoothstep(0.5, 0.78, ny + noise3(x * 0.8, y, z * 0.8) * 0.18) * smoothstep(H * 0.5, H * 0.86, y);
    c.lerp(moss.clone().lerp(dry, smoothstep(-0.2, 0.4, noise3(x * 0.35, 3, z * 0.35))), green);
    c.lerp(wet, 1 - smoothstep(0.35, 1.5 + noise3(x * 0.5, 0, z * 0.5) * 0.6, y));
    col.setXYZ(i, c.r, c.g, c.b);
  }
  g.computeBoundingSphere();
  return { geometry: g, sx, sz, radius: R, base: radiusAt };
}

// ---------------------------------------------------------- surf at the base
function foamCollarMaterial(ocean) {
  const u = ocean.uniforms;
  return new THREE.ShaderMaterial({
    uniforms: {
      uWaveA: u.uWaveA, uWaveB: u.uWaveB, uTime: u.uTime, uScroll: u.uScroll,
      uNoise2D: atmo.uNoise2D, uSkyCube: atmo.uSkyCube, uHazeDensity: atmo.uHazeDensity,
      uFoamColor: u.uFoamColor, uFoamLight: u.uFoamLight,
    },
    vertexShader: /* glsl */ `
      #define WAVES 7
      uniform vec4 uWaveA[WAVES];
      uniform vec2 uWaveB[WAVES];
      uniform float uTime, uScroll;
      attribute float aRadial;
      varying float vRadial;
      varying vec3 vWorld;
      varying vec2 vQ;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vec2 q = w.xz + vec2(uScroll, 0.0);
        float dist = length(w.xz);
        float h = 0.0;
        for (int i = 0; i < WAVES; i++) {
          float k = uWaveA[i].z;
          float lambda = 6.2831853 / k;
          float A = uWaveA[i].w * (1.0 - smoothstep(lambda * 13.0, lambda * 30.0, dist));
          h += A * sin(k * dot(uWaveA[i].xy, q) - uWaveB[i].y * uTime);
        }
        w.y = h + 0.09;
        vRadial = aRadial;
        vWorld = w.xyz;
        vQ = q;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise2D;
      uniform vec3 uFoamColor, uFoamLight;
      uniform float uTime;
      varying float vRadial;
      varying vec3 vWorld;
      varying vec2 vQ;
      ${hazeGLSL}
      void main() {
        float a = texture2D(uNoise2D, vQ * 0.11 + uTime * 0.013).r;
        float b = texture2D(uNoise2D, vQ * 0.31 - uTime * 0.021).g;
        float surge = 0.5 + 0.5 * sin(vRadial * 17.0 - uTime * 1.7 + a * 9.0);
        float lace = smoothstep(0.4, 0.72, a * 0.5 + b * 0.62);
        float radial = clamp(vRadial, 0.0, 1.0); // MSAA can extrapolate past the edge
        float alpha = smoothstep(0.0, 0.2, radial) * pow(1.0 - radial, 1.5);
        alpha *= clamp(lace * 1.4 + surge * 0.55 * lace + 0.12, 0.0, 1.0);
        vec3 toPoint = vWorld - cameraPosition;
        float d = length(toPoint);
        vec3 col = mix(uFoamColor * uFoamLight, hazeColor(toPoint / d), hazeAmount(d));
        gl_FragColor = vec4(col, alpha);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function collarGeometry(rock) {
  const cols = 100, rows = 14;
  const pos = [], rad = [], idx = [];
  for (let i = 0; i <= rows; i++) {
    for (let j = 0; j <= cols; j++) {
      const a = ((j % cols) / cols) * TAU;
      const r0 = rock.base(a, 0.085) * 0.9;
      const r = r0 + (i / rows) * (rock.radius * 0.85 + 2.2);
      pos.push(Math.cos(a) * r * rock.sx, 0, Math.sin(a) * r * rock.sz);
      rad.push(i / rows);
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const a = i * (cols + 1) + j, b = a + 1, c = a + cols + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aRadial', new THREE.Float32BufferAttribute(rad, 1));
  g.setIndex(idx);
  return g;
}

// -------------------------------------------------------------- lighthouse
function glowTexture() {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return new THREE.CanvasTexture(c);
}

function buildLighthouse(lamps) {
  const group = new THREE.Group();
  const paint = (hex, rough = 0.75) => applyHaze(new THREE.MeshStandardMaterial({ color: hex, roughness: rough }));
  const white = paint('#e9e2d4'), red = paint('#a23527'), dark = paint('#24211f', 0.6), stone = paint('#8b7f70', 0.95);

  const H = 15;
  const radius = (y) => lerp(2.15, 1.38, y / H) + 0.55 * Math.pow(Math.max(0, 1 - y / 2.2), 2);
  const bands = 5;
  for (let b = 0; b < bands; b++) {
    const pts = [];
    for (let i = 0; i <= 8; i++) {
      const y = (H * (b + i / 8)) / bands;
      pts.push(new THREE.Vector2(radius(y), y));
    }
    group.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 36), b % 2 ? red : white));
  }
  const add = (geo, mat, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    group.add(m);
    return m;
  };
  add(new THREE.CylinderGeometry(2.8, 3.1, 1.2, 36), stone, 0, 0.1, 0);
  add(new THREE.CylinderGeometry(2.1, 1.7, 0.45, 36), dark, 0, H + 0.2, 0);
  const posts = [];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * TAU;
    posts.push(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 6).translate(Math.cos(a) * 1.98, H + 0.86, Math.sin(a) * 1.98));
  }
  add(mergeGeometries(posts), dark);
  add(new THREE.TorusGeometry(1.98, 0.07, 8, 48).rotateX(Math.PI / 2), dark, 0, H + 1.3, 0);

  const glass = new THREE.MeshBasicMaterial({ color: 0xffd58a });
  lamps.push({ material: glass, base: new THREE.Color('#ffd089'), floor: 0.35, gain: 3.2 });
  add(new THREE.CylinderGeometry(1.12, 1.12, 1.7, 16), glass, 0, H + 1.28, 0);
  const mullions = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    mullions.push(new THREE.BoxGeometry(0.1, 1.7, 0.1).translate(Math.cos(a) * 1.15, H + 1.28, Math.sin(a) * 1.15));
  }
  add(mergeGeometries(mullions), dark);
  add(new THREE.SphereGeometry(1.45, 24, 12, 0, TAU, 0, Math.PI / 2).scale(1, 0.72, 1), red, 0, H + 2.12, 0);
  add(new THREE.SphereGeometry(0.22, 12, 8), dark, 0, H + 3.35, 0);
  add(new THREE.CylinderGeometry(0.04, 0.04, 1.1, 6), dark, 0, H + 3.9, 0);

  const windowGlow = new THREE.MeshBasicMaterial({ color: 0xffb45c });
  lamps.push({ material: windowGlow, base: new THREE.Color('#ffb057'), floor: 0.12, gain: 1.6 });
  for (let i = 0; i < 4; i++) {
    const y = 3 + i * 3;
    const a = 1.2 + i * 0.55;
    const w = add(new THREE.BoxGeometry(0.45, 0.8, 0.16), windowGlow, Math.sin(a) * radius(y), y, Math.cos(a) * radius(y));
    w.rotation.y = a;
  }

  // keeper's cottage
  const cottage = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(6.4, 3, 4), white);
  body.position.y = 1.5;
  const roofShape = new THREE.Shape([new THREE.Vector2(-2.35, 0), new THREE.Vector2(0, 1.9), new THREE.Vector2(2.35, 0)]);
  const roof = new THREE.Mesh(new THREE.ExtrudeGeometry(roofShape, { depth: 6.9, bevelEnabled: false }), red);
  roof.rotation.y = Math.PI / 2;
  roof.position.set(-3.45, 2.95, 0);
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.8, 0.6), stone);
  chimney.position.set(1.9, 4.4, 0.5);
  cottage.add(body, roof, chimney);
  for (const x of [-2, 0, 2]) {
    for (const z of [2.03, -2.03]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.95, 0.08), windowGlow);
      w.position.set(x, 1.6, z);
      cottage.add(w);
    }
  }
  cottage.position.set(7.2, -0.15, 1.5);
  cottage.rotation.y = -0.25;
  group.add(cottage);

  // sweeping beams
  const beamU = { uIntensity: { value: 0.5 } };
  const beamMat = new THREE.ShaderMaterial({
    uniforms: beamU,
    vertexShader: /* glsl */ `
      varying float vAlong;
      varying vec3 vN, vView;
      void main() {
        vAlong = uv.y;
        vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vView = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uIntensity;
      varying float vAlong;
      varying vec3 vN, vView;
      void main() {
        float core = pow(abs(dot(normalize(vN), normalize(vView))), 2.2);
        float fall = pow(clamp(vAlong, 0.0, 1.0), 2.4);
        gl_FragColor = vec4(vec3(1.0, 0.86, 0.6) * core * fall * uIntensity * 0.5, 1.0);
      }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const beams = new THREE.Group();
  beams.position.y = H + 1.3;
  for (const s of [1, -1]) {
    const cone = new THREE.ConeGeometry(5.2, 90, 40, 1, true);
    cone.translate(0, -45, 0);
    cone.rotateZ((s * Math.PI) / 2);
    beams.add(new THREE.Mesh(cone, beamMat));
  }
  group.add(beams);

  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffcf88, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  halo.position.y = H + 1.3;
  group.add(halo);

  return { group, beams, beamU, halo };
}

// -------------------------------------------------------------- tall ship
function buildShip(lamps) {
  const group = new THREE.Group();
  const wood = applyHaze(new THREE.MeshStandardMaterial({ color: '#4a2c1c', roughness: 0.85, side: THREE.DoubleSide }));
  const sailMat = applyHaze(new THREE.MeshStandardMaterial({ color: '#efe3c8', roughness: 0.9, side: THREE.DoubleSide, emissive: '#2a1c10' }));
  // hull as stacked cross-sections
  const mb = new MeshBuilder();
  const NU = 40, NV = 20, L = 17;
  for (let i = 0; i <= NU; i++) {
    const t = i / NU;
    const x = (t - 0.5) * L;
    const half = 2.1 * Math.pow(Math.sin(Math.PI * clamp(t * 0.94 + 0.04)), 0.55);
    const sheer = 1.7 + 1.5 * Math.pow(Math.abs(t - 0.42) * 1.7, 2.4);
    for (let j = 0; j <= NV; j++) {
      const a = (j / NV) * Math.PI;
      mb.vertex({ p: V(x, sheer - Math.pow(Math.sin(a), 0.6) * (sheer + 0.7), Math.cos(a) * half * (1 - 0.12 * Math.sin(a))) });
    }
  }
  mb.grid(0, NU + 1, NV + 1, true);
  group.add(new THREE.Mesh(mb.build({ computeNormals: true }), wood));
  const deck = new THREE.Mesh(new THREE.BoxGeometry(L * 0.86, 0.2, 3.1), wood);
  deck.position.y = 1.45;
  group.add(deck);

  const sail = (w, h, belly) => {
    const g = new THREE.PlaneGeometry(w, h, 12, 10);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / w, v = p.getY(i) / h;
      p.setZ(i, belly * Math.cos(u * Math.PI) * Math.cos(v * Math.PI * 0.9));
      p.setX(i, p.getX(i) * (1 - (v + 0.5) * 0.14));
    }
    g.computeVertexNormals();
    return g;
  };
  for (const [x, height] of [[-5, 10.5], [0, 13.5], [5, 11.5]]) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.18, height, 8), wood);
    mast.position.set(x, 1.4 + height / 2, 0);
    group.add(mast);
    let y = 3.2;
    for (const [fw, fh] of [[5.2, 0.34], [4.3, 0.28], [3.1, 0.2]]) {
      const h = height * fh;
      const s = new THREE.Mesh(sail(fw, h, 0.85), sailMat);
      s.rotation.y = Math.PI / 2 - 0.35;
      s.position.set(x + 0.25, y + h / 2, 0);
      const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, fw * 1.05, 6).rotateX(Math.PI / 2), wood);
      yard.rotation.y = -0.35;
      yard.position.set(x + 0.2, y + h, 0);
      group.add(s, yard);
      y += h + 0.28;
    }
  }
  group.add(new THREE.Mesh(taperTube([V(8, 2.6, 0), V(12.6, 4.2, 0)], () => 0.1, { segments: 4, radial: 6 }), wood));
  const jib = new THREE.BufferGeometry().setFromPoints([V(12.4, 4.1, 0), V(5.4, 11.4, 0), V(6.2, 3.6, 0.7)]);
  jib.computeVertexNormals();
  jib.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 0], 2));
  group.add(new THREE.Mesh(jib, sailMat));

  const lantern = new THREE.MeshBasicMaterial({ color: 0xffc070 });
  lamps.push({ material: lantern, base: new THREE.Color('#ffb560'), floor: 0.1, gain: 2.6 });
  for (const p of [[-8, 4.1, 0], [8.2, 2.9, 0], [0, 15.2, 0]]) {
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), lantern);
    l.position.set(...p);
    group.add(l);
  }
  return group;
}

// --------------------------------------------------------------- headlands
function buildHeadlands() {
  const group = new THREE.Group();
  const ranges = [
    // centre azimuth°, half width°, distance, height, haze mix, seed
    [-105, 17, 1750, 74, 0.7, 1],
    [-90, 24, 2300, 130, 0.82, 2],
    [-38, 34, 1500, 95, 0.66, 3],
    [34, 30, 2100, 150, 0.8, 4],
    [97, 46, 1650, 108, 0.68, 5],
    [138, 20, 2400, 100, 0.84, 6],
  ];
  const color = new THREE.Color();
  const materials = [];
  for (const [az, half, dist, height, haze, seed] of ranges) {
    const mb = new MeshBuilder();
    const NU = 220, NV = 8;
    for (let i = 0; i <= NU; i++) {
      const t = i / NU;
      const a = THREE.MathUtils.degToRad(az + (t - 0.5) * 2 * half);
      const env = Math.pow(Math.sin(Math.PI * t), 0.75);
      const ridge = 0.55 + fbm3(t * 7 + seed * 5.1, seed, 0.5, 5) * 0.9 + (0.5 - Math.abs(noise3(t * 17, seed * 3, 1.5))) * 0.22;
      const top = Math.max(0, env * ridge) * height;
      for (let j = 0; j <= NV; j++) {
        const k = j / NV;
        const r = dist + k * 140 + noise3(t * 40, k * 5, seed) * 16 * (1 - k);
        const y = -4 + (top + 4) * Math.pow(k, 0.72);
        mb.vertex({ p: V(Math.cos(a) * r, y, Math.sin(a) * r), uv: [t * 30, k] });
      }
    }
    mb.grid(0, NU + 1, NV + 1, true);
    const u = { uColor: { value: color }, uMix: { value: haze }, uSkyCube: atmo.uSkyCube, uHazeDensity: atmo.uHazeDensity, uNoise2D: atmo.uNoise2D };
    const m = new THREE.ShaderMaterial({
      uniforms: u,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec3 vWorld; varying vec3 vN; varying vec2 vUv;
        void main() {
          vUv = uv; vN = normal;
          vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uMix; uniform sampler2D uNoise2D;
        varying vec3 vWorld; varying vec3 vN; varying vec2 vUv;
        ${hazeGLSL}
        void main() {
          float n = texture2D(uNoise2D, vUv * vec2(0.24, 0.9)).r;
          vec3 ray = normalize(vWorld - cameraPosition);
          vec3 land = uColor * (0.55 + n * 0.9);
          float low = 1.0 - smoothstep(0.0, 36.0, vWorld.y);
          gl_FragColor = vec4(mix(land, hazeColor(ray), clamp(uMix + low * 0.14, 0.0, 1.0)), 1.0);
        }`,
    });
    materials.push(m);
    const mesh = new THREE.Mesh(mb.build({ computeNormals: true }), m);
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return { group, color };
}

// ------------------------------------------------------------------ public
export function createLandscape(ocean) {
  const group = new THREE.Group();
  const lamps = [];
  const rock = rockMaterial();
  const collar = foamCollarMaterial(ocean);
  const drifting = []; // { obj, x, z, k }
  const SPAN = 2400;

  const addStack = (parent, R, H, seed, x = 0, z = 0, opts) => {
    const s = stackGeometry(R, H, seed, opts);
    const mesh = new THREE.Mesh(s.geometry, rock);
    mesh.position.set(x, 0, z);
    const ring = new THREE.Mesh(collarGeometry(s), collar);
    ring.position.set(x, 0, z);
    ring.frustumCulled = false;
    ring.renderOrder = 2;
    parent.add(mesh, ring);
    return { mesh, ring };
  };
  const rings = [];
  const cluster = (x, z, parts, k = 1) => {
    const g = new THREE.Group();
    for (const [dx, dz, R, H, seed, opts] of parts) rings.push(addStack(g, R, H, seed, dx, dz, opts).ring);
    group.add(g);
    drifting.push({ obj: g, x, z, k });
    return g;
  };

  // composed for the opening shot
  const isle = cluster(-62, -160, [
    [0, 0, 17, 6.2, 31, { shelf: true }],
    [-24, 7, 4.2, 9.5, 8],
    [20, -9, 5.5, 4.2, 12],
    [-31, 15, 2.2, 4, 19],
  ]);
  const light = buildLighthouse(lamps);
  light.group.position.set(-3.5, 6.9, 0);
  isle.add(light.group);

  cluster(-262, -92, [[0, 0, 11, 34, 4], [19, 12, 6, 17, 5], [-17, -6, 4.5, 11, 6], [34, 20, 2.4, 5, 7]]);
  cluster(62, -96, [[0, 0, 6.5, 19, 14], [11, -6, 3.2, 7, 15], [-9, 5, 2.1, 3.4, 16]]);
  cluster(240, 120, [[0, 0, 9, 24, 21], [15, 9, 5, 11, 22]]);
  cluster(-130, 190, [[0, 0, 13, 29, 41], [-22, 8, 6, 12, 42], [18, -14, 3, 8, 43]]);
  cluster(470, -250, [[0, 0, 15, 40, 51], [27, 6, 7, 20, 52]]);
  cluster(-620, -120, [[0, 0, 8, 21, 61], [13, 14, 4, 9, 62]]);
  cluster(-840, 300, [[0, 0, 22, 12, 71, { shelf: true }], [31, -12, 7, 26, 72]]);
  cluster(760, 95, [[0, 0, 5, 15, 81], [8, 8, 3, 6, 82]]);
  cluster(1020, -420, [[0, 0, 20, 46, 91], [-33, 18, 9, 22, 92]]);

  const ship = buildShip(lamps);
  ship.rotation.y = 0.2;
  ship.scale.setScalar(1.35);
  group.add(ship);
  drifting.push({ obj: ship, x: -395, z: -262, k: 0.42, bob: true });

  const headlands = buildHeadlands();
  group.add(headlands.group);

  let beamStrength = 0;
  return {
    group,
    headlands: headlands.group,
    rings,
    beams: light.beams,
    halo: light.halo,
    update(time, scroll, camera) {
      for (const d of drifting) {
        let x = d.x - scroll * d.k;
        x = ((((x + SPAN / 2) % SPAN) + SPAN) % SPAN) - SPAN / 2;
        d.obj.position.set(x, 0, d.z);
        if (d.bob) {
          d.obj.position.y = ocean.heightAt(x, d.z, time, scroll) * 0.5 - 0.35;
          d.obj.rotation.z = Math.sin(time * 0.9) * 0.025;
          d.obj.rotation.x = Math.sin(time * 0.7 + 1) * 0.04;
        }
      }
      light.beams.rotation.y = time * 0.55;
      // the halo flares as a beam swings toward the viewer
      const lamp = light.halo.getWorldPosition(V());
      const toCam = camera.position.clone().sub(lamp).setY(0).normalize();
      const axis = V(1, 0, 0).applyAxisAngle(V(0, 1, 0), light.beams.rotation.y);
      const flare = Math.pow(Math.abs(axis.dot(toCam)), 24);
      const size = 4 + beamStrength * (5 + flare * 26);
      light.halo.scale.set(size, size, 1);
      light.halo.material.opacity = clamp(0.1 + beamStrength * (0.55 + flare * 0.45));
    },
    apply(preset) {
      headlands.color.set(preset.sea.deep).lerp(C(preset.hemi.ground), 0.55);
      beamStrength = preset.beam;
      light.beamU.uIntensity.value = preset.beam * 0.42;
      for (const l of lamps) l.material.color.copy(l.base).multiplyScalar(l.floor + l.gain * Math.min(1, preset.lamp / 2.2));
    },
  };
}
