// A quiet heads-up display: camera shots, time of day, a few treats and keys.

export function createHud({ shots, presets, onShot, onTour, onPreset, onWave, onFish, onPause, pickRider, canvas }) {
  const root = document.getElementById('hud');
  const shotBar = document.getElementById('shots');
  const timeBar = document.getElementById('times');
  const tourButton = document.getElementById('tour');
  const pauseButton = document.getElementById('pause');

  const make = (parent, label, handler, key) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    if (key) b.title = `Key ${key}`;
    b.addEventListener('click', () => { handler(); b.blur(); });
    parent.appendChild(b);
    return b;
  };

  const shotNames = Object.keys(shots);
  const shotButtons = Object.fromEntries(shotNames.map((name, i) => [name, make(shotBar, shots[name].label, () => onShot(name), i + 1)]));
  const presetNames = Object.keys(presets);
  const timeButtons = Object.fromEntries(presetNames.map((name) => [name, make(timeBar, presets[name].label, () => onPreset(name), 'N')]));
  let preset = presetNames[0];

  const togglePause = () => {
    const paused = onPause();
    pauseButton.textContent = paused ? 'Play' : 'Pause';
    pauseButton.classList.toggle('active', paused);
  };
  tourButton.addEventListener('click', () => { onTour(); tourButton.blur(); });
  pauseButton.addEventListener('click', () => { togglePause(); pauseButton.blur(); });
  document.getElementById('wave').addEventListener('click', (e) => { onWave(); e.currentTarget.blur(); });
  document.getElementById('fish').addEventListener('click', (e) => { onFish(); e.currentTarget.blur(); });

  let hidden = false;
  let idle = null;
  const wake = () => {
    root.classList.remove('idle');
    clearTimeout(idle);
    idle = setTimeout(() => root.classList.add('idle'), 4200);
  };
  window.addEventListener('pointermove', wake);
  window.addEventListener('pointerdown', wake);
  wake();

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    const n = Number(k);
    if (n >= 1 && n <= shotNames.length) onShot(shotNames[n - 1]);
    else if (k === 't') onTour();
    else if (k === 'n') onPreset(presetNames[(presetNames.indexOf(preset) + 1) % presetNames.length]);
    else if (k === 'w') onWave();
    else if (k === 'f') onFish();
    else if (k === ' ') { e.preventDefault(); togglePause(); }
    else if (k === 'h') {
      hidden = !hidden;
      root.classList.toggle('hidden', hidden);
    } else return;
    wake();
  });

  // distinguish a tap from an orbit drag
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener('pointerup', (e) => {
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6 && performance.now() - down.t < 400 && pickRider(e.clientX, e.clientY)) onWave();
    down = null;
  });

  return {
    setShot({ shot, mode }) {
      for (const [name, b] of Object.entries(shotButtons)) b.classList.toggle('active', name === shot);
      tourButton.classList.toggle('active', mode === 'tour');
    },
    setPreset(name) {
      preset = name;
      for (const [key, b] of Object.entries(timeButtons)) b.classList.toggle('active', key === name);
    },
    hide() {
      hidden = true;
      root.classList.add('hidden');
    },
  };
}
