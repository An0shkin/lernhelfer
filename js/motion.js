// Живой фон: мягкие размытые пятна плывут медленно, ускоряются от нажатий, прокрутки,
// смены экрана и встряхивания телефона. Режимы: full (полный), eco (экономный), off (выключен).
const FULL = { cols: ['#8168F0', '#CDB0FF', '#A9BEFF', '#7B66EE', '#E5CCFF', '#B3A2FF', '#95B0FF'],
  defs: [[18, 8, 75, 18, 8, .9, .7, 0], [86, 24, 65, 14, 10, .6, 1.0, 1.7], [14, 50, 70, 16, 10, .7, .9, 3.1],
    [84, 66, 70, 16, 10, 1.0, .6, 2.4], [48, 86, 75, 20, 8, .5, .8, 4.0], [52, 36, 60, 22, 12, .8, .5, .9], [30, 74, 55, 18, 10, .6, .8, 5.0]] };
let bg, blobs = [], mode = 'full', t = 0, boost = 0, last = 0, raf = 0, running = false;
let sensors = false, tiltX = 0, tiltY = 0, tx = 0, ty = 0, pm = null, lastKick = 0;
const reduceMq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

export const kick = (n) => { if (mode === 'off') return; boost = Math.min(boost + n, 14); start(); };

function build() {
  bg.innerHTML = blobs.length ? '' : '';
  blobs = [];
  const n = mode === 'eco' ? 4 : FULL.defs.length;
  for (let i = 0; i < n; i++) {
    const e = document.createElement('div');
    e.className = 'blob'; e.style.background = FULL.cols[i]; e.style.opacity = .8;
    bg.appendChild(e); blobs.push(e);
  }
}
function paint() {
  const W = bg.clientWidth || innerWidth, H = bg.clientHeight || innerHeight;
  blobs.forEach((e, i) => {
    const [x, y, s, ax, ay, fx, fy, ph] = FULL.defs[i];
    const size = s / 100 * W * 1.25;
    const cx = (x + Math.sin(t * fx + ph) * ax) / 100 * W + tx * (i % 2 ? 1 : -1) * W * .05;
    const cy = (y + Math.cos(t * fy + ph * 1.3) * ay) / 100 * H + ty * H * .04;
    e.style.width = e.style.height = size + 'px';
    e.style.transform = `translate(${cx - size / 2}px,${cy - size / 2}px) scale(${1 + Math.sin(t * .7 + ph) * .08})`;
  });
}
let acc = 0;
function frame(now) {
  raf = 0;
  if (!running || document.hidden || mode === 'off') { running = false; return; }
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  if (mode === 'eco') { acc += dt; if (acc < 1 / 24) { raf = requestAnimationFrame(frame); return; } acc = 0; }
  t += dt * (mode === 'eco' ? .1 : .16) * (1 + boost); boost *= Math.exp(-dt * .9);
  tx += (tiltX - tx) * .08; ty += (tiltY - ty) * .08;
  paint();
  raf = requestAnimationFrame(frame);
}
function start() {
  if (running || mode === 'off' || document.hidden) return;
  running = true; last = performance.now(); raf = requestAnimationFrame(frame);
}
function stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }

// ---- датчики: встряхивание ускоряет фон, наклон слегка двигает пятна ----
function onMotion(e) {
  const a = e.accelerationIncludingGravity; if (!a || a.x == null) return;
  const now = performance.now();
  if (pm && now - lastKick > 120) {
    const dx = Math.abs(a.x - pm.x), dy = Math.abs(a.y - pm.y), dz = Math.abs(a.z - pm.z);
    const jerk = Math.hypot(dx * 1.4, dy, dz);
    if (jerk > 14) { kick(Math.min(10, jerk / 2.2)); lastKick = now; }
  }
  pm = { x: a.x, y: a.y, z: a.z };
}
function onOrient(e) {
  if (e.gamma == null) return;
  tiltX = Math.max(-1, Math.min(1, e.gamma / 35)); tiltY = Math.max(-1, Math.min(1, ((e.beta || 0) - 40) / 35));
}
function attachSensors() {
  if (sensors || mode !== 'full' || !window.DeviceMotionEvent) return;
  if (typeof DeviceMotionEvent.requestPermission === 'function' && !attachSensors.granted) return; // iOS: нужна кнопка
  addEventListener('devicemotion', onMotion); addEventListener('deviceorientation', onOrient); sensors = true;
}
function detachSensors() {
  if (!sensors) return;
  removeEventListener('devicemotion', onMotion); removeEventListener('deviceorientation', onOrient);
  sensors = false; pm = null; tiltX = tiltY = 0;
}
export function sensorStatus() {
  if (!window.DeviceMotionEvent) return 'unsupported';
  if (sensors) return 'on';
  if (typeof DeviceMotionEvent.requestPermission === 'function' && !attachSensors.granted) return 'needs-permission';
  return mode === 'full' ? 'on' : 'off';
}
export async function askPermission() {
  try {
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      const r = await DeviceMotionEvent.requestPermission();
      attachSensors.granted = r === 'granted';
    } else attachSensors.granted = true;
  } catch (e) { attachSensors.granted = false; }
  attachSensors(); return sensorStatus();
}

export function setMode(m) {
  if (m !== 'full' && m !== 'eco' && m !== 'off') m = reduceMq.matches ? 'off' : 'full';
  if (m === mode && blobs.length) return;
  mode = m;
  document.documentElement.dataset.motion = mode;
  stop(); detachSensors();
  if (mode === 'off') { build(); blobs.length = Math.min(blobs.length, 4); t = 1.2; paint(); return; }
  build(); paint(); attachSensors(); start();
}
export function init(m) {
  bg = document.getElementById('bg'); if (!bg) return;
  setMode(m);
  addEventListener('pointerdown', () => kick(4), { passive: true });
  let st = 0;
  addEventListener('scroll', () => { const n = performance.now(); if (n - st > 150) { st = n; kick(1.5); } }, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else start(); });
  addEventListener('resize', () => paint());
}
