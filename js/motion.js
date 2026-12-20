// Живой фон: мягкие размытые пятна плывут медленно, ускоряются от нажатий, прокрутки,
// смены экрана и встряхивания телефона. Режимы: full (полный), eco (экономный), off (выключен).
const FULL = { cols: ['#8168F0', '#CDB0FF', '#A9BEFF', '#7B66EE', '#E5CCFF', '#B3A2FF', '#95B0FF'],
  defs: [[18, 8, 75, 18, 8, .9, .7, 0], [86, 24, 65, 14, 10, .6, 1.0, 1.7], [14, 50, 70, 16, 10, .7, .9, 3.1],
    [84, 66, 70, 16, 10, 1.0, .6, 2.4], [48, 86, 75, 20, 8, .5, .8, 4.0], [52, 36, 60, 22, 12, .8, .5, .9], [30, 74, 55, 18, 10, .6, .8, 5.0]] };
let bg, blobs = [], mode = 'full', t = 0, boost = 0, last = 0, raf = 0, running = false;
let ax = 0, ay = 0, axT = 0, ayT = 0, lastAcc = 0, ps = [];
let sensors = false, tiltX = 0, tiltY = 0, tx = 0, ty = 0, pm = null, lastKick = 0;
const reduceMq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

export const kick = (n) => { if (mode === 'off') return; boost = Math.min(boost + n, 14); start(); };

function build() {
  bg.innerHTML = blobs.length ? '' : '';
  blobs = []; ps = [];
  const n = mode === 'eco' ? 4 : FULL.defs.length;
  for (let i = 0; i < n; i++) {
    const e = document.createElement('div');
    e.className = 'blob'; e.style.background = FULL.cols[i]; e.style.opacity = .8;
    bg.appendChild(e); blobs.push(e);
    // у каждого пятна своя «масса» и вязкость: поэтому они движутся вразнобой и перемешиваются
    ps[i] = { x: 0, y: 0, vx: 0, vy: 0, g: .7 + (i * 37 % 10) / 14, k: 5 + (i * 13 % 7), c: 1.6 + (i * 7 % 5) * .25, sw: ((i % 2) ? 1 : -1) * (.5 + (i % 3) * .3) };
  }
}
function paint() {
  const W = bg.clientWidth || innerWidth, H = bg.clientHeight || innerHeight;
  blobs.forEach((e, i) => {
    const [x, y, s, ax_, ay_, fx, fy, ph] = FULL.defs[i];
    const size = s / 100 * W * 1.25;
    const q = ps[i] || { x: 0, y: 0 };
    const cx = (x + Math.sin(t * fx + ph) * ax_) / 100 * W + tx * (i % 2 ? 1 : -1) * W * .05 + q.x;
    const cy = (y + Math.cos(t * fy + ph * 1.3) * ay_) / 100 * H + ty * H * .04 + q.y;
    e.style.width = e.style.height = size + 'px';
    e.style.transform = `translate(${cx - size / 2}px,${cy - size / 2}px) scale(${1 + Math.sin(t * .7 + ph) * .08})`;
  });
}
// жидкость: пятна — вязкие массы на пружинках; рывок телефона толкает их в противоположную сторону,
// затем они колышутся, закручиваются друг относительно друга и медленно успокаиваются
function slosh(dt) {
  if (performance.now() - lastAcc > 120) { axT = 0; ayT = 0; }
  ax += (axT - ax) * Math.min(1, dt * 14); ay += (ayT - ay) * Math.min(1, dt * 14); // сглаживание датчика
  const W = bg.clientWidth || innerWidth, G = 155 * W / 400, lim = W * .38;
  for (const q of ps) {
    if (!q) continue;
    q.vx += (-ax * G * q.g - q.k * q.x - q.c * q.vx + q.sw * q.vy * 1.2) * dt;
    q.vy += (ay * G * q.g - q.k * q.y - q.c * q.vy - q.sw * q.vx * 1.2) * dt;
    q.x += q.vx * dt; q.y += q.vy * dt;
    if (q.x > lim) { q.x = lim; q.vx *= -.3; } else if (q.x < -lim) { q.x = -lim; q.vx *= -.3; }
    if (q.y > lim) { q.y = lim; q.vy *= -.3; } else if (q.y < -lim) { q.y = -lim; q.vy *= -.3; }
  }
}
export function push(x, y) { axT = x; ayT = y; lastAcc = performance.now(); start(); } // x,y — ускорение в м/с² (для проверки и для датчика)
let acc = 0;
function frame(now) {
  raf = 0;
  if (!running || document.hidden || mode === 'off') { running = false; return; }
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  if (mode === 'eco') { acc += dt; if (acc < 1 / 24) { raf = requestAnimationFrame(frame); return; } acc = 0; }
  t += dt * (mode === 'eco' ? .1 : .16) * (1 + boost); boost *= Math.exp(-dt * .9);
  tx += (tiltX - tx) * .08; ty += (tiltY - ty) * .08;
  slosh(dt);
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
  const now = performance.now();
  let x, y, z;
  const ac = e.acceleration;
  if (ac && ac.x != null) { x = ac.x; y = ac.y; z = ac.z || 0; }
  else { // без «чистого» ускорения: убираем гравитацию фильтром (знак осей может отличаться на разных телефонах)
    const g = e.accelerationIncludingGravity; if (!g || g.x == null) return;
    pm = pm || { x: g.x, y: g.y, z: g.z, lx: 0, ly: 0 };
    pm.x += (g.x - pm.x) * .08; pm.y += (g.y - pm.y) * .08; pm.z += (g.z - pm.z) * .08;
    x = g.x - pm.x; y = g.y - pm.y; z = g.z - pm.z;
  }
  push(Math.max(-40, Math.min(40, x)), Math.max(-40, Math.min(40, y)));
  const mag = Math.hypot(x, y, z);
  if (mag > 9 && now - lastKick > 120) { kick(Math.min(10, mag / 2.2)); lastKick = now; }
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
  sensors = false; pm = null; tiltX = tiltY = 0; axT = ayT = 0;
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
