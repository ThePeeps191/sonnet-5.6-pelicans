// The Long Glide — a pelican riding a pelican. Everything on screen is generated
// at load time from code: geometry, textures, sky, sea and lighting.
import * as THREE from 'three';
import { PRESETS } from './presets.js';
import { contourFeatherTexture, downTexture, noiseTexture2D, setAnisotropy, wingFeatherAtlas } from './util/textures.js';
import { lighting } from './pelican/materials.js';
import { atmo } from './env/atmosphere.js';
import { createSky } from './env/sky.js';
import { createOcean } from './env/ocean.js';
import { createLandscape } from './env/landscape.js';
import { createSpray } from './env/spray.js';
import { createWildlife } from './env/wildlife.js';
import { createRig } from './anim/rig.js';
import { createDirector, SHOTS } from './camera/director.js';
import { createPipeline } from './post/pipeline.js';
import { createHud } from './ui/hud.js';

const FLIGHT_SPEED = 10.5;
const params = new URLSearchParams(location.search);
const capture = params.has('capture');

if (new URLSearchParams(location.search).has('capture')) document.getElementById('loading').style.transition = 'none';
const loading = {
  el: document.getElementById('loading'),
  label: document.getElementById('loading-label'),
  bar: document.getElementById('loading-bar'),
};
const breathe = () => new Promise((resolve) => {
  if (capture) setTimeout(resolve, 0);
  else requestAnimationFrame(() => setTimeout(resolve, 0));
});
async function stage(text, progress, work) {
  loading.label.textContent = text;
  loading.bar.style.transform = `scaleX(${progress})`;
  await breathe();
  return work();
}

async function boot() {
  const maxRatio = Math.min(window.devicePixelRatio || 1, 1.75);
  let ratio = Math.min(maxRatio, 1.5);

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
  renderer.setPixelRatio(ratio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;
  document.body.prepend(renderer.domElement);
  setAnisotropy(renderer.capabilities.getMaxAnisotropy());

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(33, window.innerWidth / window.innerHeight, 0.12, 12000);

  const sky = await stage('Raising the sky…', 0.08, () => {
    atmo.uNoise2D.value = noiseTexture2D(256);
    return createSky(renderer);
  });
  const ocean = await stage('Filling the ocean…', 0.24, () => createOcean(renderer));
  const landscape = await stage('Carving sea stacks…', 0.34, () => createLandscape(ocean));
  const shared = await stage('Painting feathers, barb by barb…', 0.46, () => ({
    contour: contourFeatherTexture(),
    wingAtlas: wingFeatherAtlas(),
    down: downTexture(),
  }));
  const rig = await stage('Hatching two pelicans…', 0.6, () => createRig(shared));
  const spray = createSpray();
  const wildlife = await stage('Inviting the neighbours…', 0.84, () => createWildlife(ocean, spray, shared.contour));
  scene.add(sky.dome, ocean.mesh, landscape.group, rig.group, rig.loose, wildlife.group, spray.points);

  // ---------------------------------------------------------------- lights
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -6.8, right: 6.8, top: 6.8, bottom: -6.8, near: 6, far: 40 });
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.028;
  sun.shadow.radius = 2.4;
  const fill = new THREE.DirectionalLight(0xffffff, 1);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x333333, 0.5);
  scene.add(sun, sun.target, fill, fill.target, hemi);

  const post = createPipeline(renderer, scene, camera);
  let director = null;
  let hud = null;
  let presetName = PRESETS[params.get('preset')] ? params.get('preset') : 'golden';

  function applyPreset(name) {
    const preset = PRESETS[name];
    presetName = name;
    scene.environment = sky.apply(preset);
    scene.environmentIntensity = preset.envIntensity;
    sun.color.set(preset.sunColor);
    sun.intensity = preset.sunIntensity;
    fill.color.set(preset.fill.color);
    fill.intensity = preset.fill.intensity;
    hemi.color.set(preset.hemi.sky);
    hemi.groundColor.set(preset.hemi.ground);
    hemi.intensity = preset.hemi.intensity;
    lighting.uRimColor.value.set(preset.rim).multiplyScalar(1.35);
    lighting.uSkyRim.value.set(preset.skyRim);
    lighting.uRimPower.value = preset.rimPower;
    lighting.uRimFloor.value = preset.rimFloor ?? 0.006;
    ocean.apply(preset);
    landscape.apply(preset);
    spray.apply(preset);
    rig.tack.apply(preset);
    post.apply(preset);
    hud?.setPreset(name);
  }

  await stage('Waiting for golden hour…', 0.92, () => applyPreset(presetName));

  director = createDirector(camera, renderer.domElement, rig, ocean, (s) => hud?.setShot(s));

  // ------------------------------------------------------------ simulation
  let time = 0;
  let scroll = 0;
  let paused = false;
  const ctx = { camera, ocean, spray, scroll: 0, flightSpeed: FLIGHT_SPEED, fish: wildlife.fish };
  const tailPoint = new THREE.Vector3();

  function simulate(dt) {
    time += dt;
    scroll += FLIGHT_SPEED * dt;
    ctx.scroll = scroll;
    ocean.update(time, scroll);
    rig.update(time, dt, ctx);
    wildlife.squadron.update(time);
    wildlife.fish.update(time, dt, scroll, FLIGHT_SPEED);
    wildlife.drift.update(dt, rig.group.localToWorld(tailPoint.set(-1.9, 0.05, 0)));
    spray.update(dt, FLIGHT_SPEED);
  }

  const toCamera = new THREE.Vector3();
  const hidden = [sky.dome, spray.points, landscape.beams, landscape.halo, landscape.headlands, ...landscape.rings];
  let frames = 0;

  function draw(dt) {
    lighting.uTime.value = time;
    atmo.uSkyTime.value = time;
    director.update(dt, time);
    landscape.update(time, scroll, camera);

    const sunDir = sky.sunDirection;
    sun.target.position.copy(rig.group.position).add(toCamera.set(0.3, 0.3, 0));
    sun.position.copy(sun.target.position).addScaledVector(sunDir, 22);
    // a soft key from the viewer's side, like light bouncing off the water
    toCamera.copy(camera.position).sub(rig.group.position).normalize();
    fill.position.copy(rig.group.position).addScaledVector(toCamera, 10);
    fill.position.y += 3.5;
    fill.position.x -= toCamera.z * 4;
    fill.position.z += toCamera.x * 4;
    fill.target.position.copy(rig.group.position);
    lighting.uSunDirView.value.copy(sunDir).transformDirection(camera.matrixWorldInverse);
    spray.uniforms.uPixels.value = renderer.domElement.height;

    renderer.info.reset();
    if (frames > 0) ocean.renderReflection(scene, camera, hidden);
    post.render(dt, time);
    frames++;
  }

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h);
    post.setSize(w, h, ratio);
    ocean.setSize(w * ratio, h * ratio);
    director.resize(w / h);
  }
  window.addEventListener('resize', resize);
  resize();

  // ------------------------------------------------------------- interface
  let fading = false;
  async function changePreset(name) {
    if (fading || name === presetName || !PRESETS[name]) return;
    fading = true;
    const ramp = (a, b, ms) => new Promise((resolve) => {
      const t0 = performance.now();
      const tick = () => {
        const k = Math.min(1, (performance.now() - t0) / ms);
        post.fade = a + (b - a) * k;
        k < 1 ? requestAnimationFrame(tick) : resolve();
      };
      tick();
    });
    await ramp(1, 0, 260);
    applyPreset(name);
    await ramp(0, 1, 520);
    fading = false;
  }

  hud = createHud({
    shots: SHOTS,
    presets: PRESETS,
    onShot: (name) => director.go(name),
    onTour: () => director.setTour(director.mode !== 'tour'),
    onPreset: changePreset,
    onWave: () => rig.triggerWave(),
    onFish: () => {
      for (let i = 0; i < 3; i++) wildlife.fish.launch(time, scroll, FLIGHT_SPEED, i * 0.16, 7 + i * 2.2, 5.5 + i * 0.9);
    },
    onPause: () => (paused = !paused),
    pickRider: (x, y) => {
      // a tap near the little aviator earns you a wave
      const p = rig.riderHead.clone().project(camera);
      const dx = (p.x * 0.5 + 0.5) * window.innerWidth - x;
      const dy = (-p.y * 0.5 + 0.5) * window.innerHeight - y;
      return p.z < 1 && Math.hypot(dx, dy) < window.innerHeight * 0.1;
    },
    canvas: renderer.domElement,
  });
  hud.setPreset(presetName);

  // ------------------------------------------------------------ first frame
  await stage('Taking off…', 0.97, () => {
    for (let i = 0; i < 150; i++) {
      simulate(1 / 60);
      director.update(1 / 60, time);
    }
    director.settle();
    const first = SHOTS[params.get('shot')] ? params.get('shot') : null;
    director.go(first ?? 'hero', { instant: !!first || capture, tour: !first });
    draw(1 / 60);
    draw(1 / 60);
  });
  if (params.get('ui') === '0') hud.hide();
  loading.el.classList.add('done');

  // ------------------------------------------------------------------- loop
  const timer = new THREE.Timer();
  timer.connect(document);
  let slow = 0, fast = 0, smooth = 1 / 60;
  function loop(now) {
    timer.update(now);
    const raw = timer.getDelta();
    const dt = Math.min(raw, 1 / 24);
    if (!paused) simulate(dt);
    draw(Math.max(dt, 1 / 240));
    // trade resolution for smoothness on slower machines
    smooth += (raw - smooth) * 0.05;
    if (smooth > 1 / 46) { slow += raw; fast = 0; } else if (smooth < 1 / 57) { fast += raw; slow = 0; } else { slow = 0; fast = 0; }
    if (slow > 2 && ratio > 0.8) { ratio = Math.max(0.8, ratio - 0.2); slow = 0; resize(); }
    if (fast > 8 && ratio < maxRatio) { ratio = Math.min(maxRatio, ratio + 0.15); fast = 0; resize(); }
  }
  if (!capture) renderer.setAnimationLoop(loop);

  // hooks for screenshots and tinkering from the console
  window.__debug = {
    scene, camera, renderer, rig, ocean, director, post, draw,
    shot(name) { director.go(name, { instant: true }); draw(1 / 60); draw(1 / 60); return name; },
    preset(name) { applyPreset(name); draw(1 / 60); draw(1 / 60); return name; },
    advance(seconds) {
      const n = Math.round(seconds * 60);
      for (let i = 0; i < n; i++) {
        simulate(1 / 60);
        director.update(1 / 60, time);
      }
      draw(1 / 60);
      draw(1 / 60);
      return +time.toFixed(2);
    },
    view(pos, target, fov = 33) {
      director.go(director.shot, { instant: true });
      director.free();
      const a = rig.group.position;
      camera.position.set(pos[0] + a.x, pos[1] + a.y, pos[2] + a.z);
      director.controls.target.set(target[0] + a.x, target[1] + a.y, target[2] + a.z);
      camera.fov = fov;
      camera.updateProjectionMatrix();
      draw(1 / 600);
      draw(1 / 600);
    },
    wave() { rig.triggerWave(); },
    info() {
      const gl = renderer.getContext();
      const t0 = performance.now();
      for (let i = 0; i < 30; i++) { simulate(1 / 60); draw(1 / 60); }
      const px = new Uint8Array(4);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return {
        msPerFrame: +((performance.now() - t0) / 30).toFixed(2),
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        textures: renderer.info.memory.textures,
        geometries: renderer.info.memory.geometries,
        feathers: rig.featherCount,
        size: [renderer.domElement.width, renderer.domElement.height],
      };
    },
  };
  window.__ready = true;
}

boot().catch((error) => {
  console.error(error);
  loading.label.textContent = `Something went wrong: ${error.message}`;
  loading.el.classList.add('failed');
});
