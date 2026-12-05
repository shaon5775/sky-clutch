// Sky Clutch — a 60-second, one-input timing game for an esports booth.
// Orbs appear around the screen; a ring shrinks onto each one. Tap the orb as the ring touches it.
// Works with mouse, touch or a single arcade button (Space / Enter hits the oldest orb).
'use strict';

const ROUND_SECONDS = 60;
const MAX_SCORE = 20000;
const PERFECT_WINDOW = 0.10;   // seconds either side of the ring touching the orb
const GOOD_WINDOW = 0.25;
const BOARD_KEY = 'skyclutch.board.v1';
const SCORES_URL = '/api/scores';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const $ = (id) => document.getElementById(id);

let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = W * DPR; canvas.height = H * DPR;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- state
const state = {
  mode: 'title',          // title | play | over
  t: 0,                   // seconds since round start
  score: 0, combo: 1, bestCombo: 1,
  hits: 0, perfects: 0, misses: 0,
  orbs: [], pops: [], clouds: [],
  nextSpawn: 0,
};

let globalBoard = null;

for (let i = 0; i < 9; i++) {
  state.clouds.push({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random(), v: 0.004 + Math.random() * 0.01 });
}

// difficulty ramps over the round: orbs close faster and come more often
function closeTime(t) { return 1.6 - 0.8 * (t / ROUND_SECONDS); }          // 1.6 s -> 0.8 s
function spawnGap(t) { return 0.95 - 0.55 * (t / ROUND_SECONDS); }         // 0.95 s -> 0.40 s
function orbRadius() { return Math.max(26, Math.min(W, H) * 0.045); }

function spawnOrb() {
  const r = orbRadius();
  const margin = r * 3;
  let x, y, tries = 0;
  do {
    x = margin + Math.random() * (W - 2 * margin);
    y = margin + 60 + Math.random() * (H - 2 * margin - 60);
    tries++;
  } while (tries < 20 && state.orbs.some((o) => Math.hypot(o.x - x, o.y - y) < r * 4));
  const dur = closeTime(state.t);
  state.orbs.push({ x, y, r, born: state.t, hitAt: state.t + dur, dur });
}

// ---------------------------------------------------------------- input
function judge(orb) {
  const dt = Math.abs(state.t - orb.hitAt);
  if (dt <= PERFECT_WINDOW) return 'PERFECT';
  if (dt <= GOOD_WINDOW) return 'GOOD';
  return null;
}

function hit(orb, grade) {
  const base = grade === 'PERFECT' ? 100 : 50;
  const gained = Math.min(base * state.combo, MAX_SCORE - state.score);
  state.score += gained;
  state.hits++;
  if (grade === 'PERFECT') state.perfects++;
  state.combo = Math.min(8, state.combo + (grade === 'PERFECT' ? 1 : 0.5));
  state.bestCombo = Math.max(state.bestCombo, state.combo);
  state.pops.push({ x: orb.x, y: orb.y, text: gained ? `${grade} +${gained}` : 'MAX SCORE', color: grade === 'PERFECT' ? '#ffd166' : '#4fd1ff', t: 0 });
  beep(grade === 'PERFECT' ? 880 : 660, 0.06);
  state.orbs.splice(state.orbs.indexOf(orb), 1);
}

function miss(orb, why) {
  state.misses++;
  state.combo = 1;
  state.pops.push({ x: orb.x, y: orb.y, text: why, color: '#ff5d73', t: 0 });
  beep(180, 0.12);
  state.orbs.splice(state.orbs.indexOf(orb), 1);
}

function tapAt(px, py) {
  if (state.mode !== 'play') return;
  // nearest orb under the finger (generous hit area for touch screens)
  let best = null, bestD = Infinity;
  for (const o of state.orbs) {
    const d = Math.hypot(o.x - px, o.y - py);
    if (d < o.r * 1.8 && d < bestD) { best = o; bestD = d; }
  }
  if (!best) return;
  const g = judge(best);
  if (g) hit(best, g); else miss(best, 'TOO EARLY');
}

function tapOldest() {
  if (state.mode !== 'play' || state.orbs.length === 0) return;
  const o = state.orbs.reduce((a, b) => (a.hitAt < b.hitAt ? a : b));
  const g = judge(o);
  if (g) hit(o, g); else miss(o, 'TOO EARLY');
}

canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); tapAt(e.clientX, e.clientY); });
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'Enter') {
    if (state.mode === 'play') { e.preventDefault(); tapOldest(); }
    else if (state.mode === 'title' && document.activeElement !== $('tag')) { e.preventDefault(); start(); }
  }
});

// ---------------------------------------------------------------- sound (tiny synth, no files)
let audio = null;
function beep(freq, len) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq; o.type = 'triangle';
    g.gain.setValueAtTime(0.15, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + len);
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + len);
  } catch (_) { /* sound is optional */ }
}

// ---------------------------------------------------------------- round flow
let last = 0;
function start() {
  Object.assign(state, { mode: 'play', t: 0, score: 0, combo: 1, bestCombo: 1, hits: 0, perfects: 0, misses: 0,
    orbs: [], pops: [], nextSpawn: 0.4 });
  $('title').classList.add('hidden'); $('over').classList.add('hidden'); $('hud').classList.remove('hidden');
  beep(520, 0.1);
}

function finish() {
  state.mode = 'over';
  $('hud').classList.add('hidden');
  $('final').textContent = state.score.toLocaleString();
  const total = state.hits + state.misses;
  const acc = total ? Math.round((100 * state.hits) / total) : 0;
  $('stats').textContent = `${state.hits} hits · ${state.perfects} perfect · best combo x${Math.floor(state.bestCombo)} · ${acc}% accuracy`;
  $('rank').textContent = 'Enter a tag to submit your score to the global leaderboard.';
  $('name-entry').classList.remove('hidden');
  $('over').classList.remove('hidden');
  setTimeout(() => $('tag').focus(), 50);
}

function loadBoard() {
  try { return JSON.parse(localStorage.getItem(BOARD_KEY) || '[]'); } catch (_) { return []; }
}
function saveBoard(b) { try { localStorage.setItem(BOARD_KEY, JSON.stringify(b)); } catch (_) { /* private mode */ } }
function renderBoard() {
  const b = (globalBoard || loadBoard()).slice(0, 10);
  const list = $('board');
  list.replaceChildren();
  if (!b.length) {
    const item = document.createElement('li');
    item.textContent = 'Be the first!';
    list.append(item);
    return;
  }
  for (const entry of b) {
    const item = document.createElement('li');
    const tag = document.createElement('span');
    const score = document.createElement('span');
    tag.textContent = entry.tag;
    score.textContent = Number(entry.score).toLocaleString();
    item.append(tag, score);
    list.append(item);
  }
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    return await fetch(url, { ...options, signal: controller.signal, cache: 'no-store' });
  } finally {
    clearTimeout(timeout);
  }
}

async function refreshBoard() {
  try {
    const response = await fetchWithTimeout(SCORES_URL, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error('Leaderboard request failed');
    const data = await response.json();
    if (!data || !Array.isArray(data.scores)) throw new Error('Invalid leaderboard response');
    globalBoard = data.scores
      .filter((entry) => entry && /^[A-Z0-9]{3,6}$/.test(entry.tag)
        && Number.isInteger(entry.score) && entry.score >= 0 && entry.score <= 20000)
      .slice(0, 10);
  } catch (_) {
    globalBoard = null;
  }
  renderBoard();
}

async function submitScore(entry) {
  try {
    const response = await fetchWithTimeout(SCORES_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ tag: entry.tag, score: entry.score }),
    });
    if (!response.ok) throw new Error('Score submission failed');
    await refreshBoard();
  } catch (_) {
    globalBoard = null;
    renderBoard();
  }
}

$('play').addEventListener('click', start);
$('again').addEventListener('click', () => { $('over').classList.add('hidden'); $('title').classList.remove('hidden'); renderBoard(); });
$('save').addEventListener('click', () => {
  const tag = $('tag').value.trim().toUpperCase();
  if (!/^[A-Z0-9]{3,6}$/.test(tag)) {
    $('tag').setCustomValidity('Enter 3–6 letters or numbers.');
    $('tag').reportValidity();
    return;
  }
  $('tag').setCustomValidity('');
  const entry = { tag, score: state.score, at: Date.now() };
  const b = loadBoard();
  b.push(entry);
  b.sort((a, c) => c.score - a.score);
  saveBoard(b.slice(0, 10));
  $('save').disabled = true;
  $('tag').value = '';
  $('tag').blur();
  $('over').classList.add('hidden'); $('title').classList.remove('hidden');
  globalBoard = null;
  renderBoard();
  submitScore(entry).finally(() => { $('save').disabled = false; });
});
$('tag').addEventListener('input', () => $('tag').setCustomValidity(''));
$('tag').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('save').click(); });

// ---------------------------------------------------------------- loop
function update(dt) {
  for (const c of state.clouds) { c.x += c.v * dt * 6; if (c.x > 1.2) { c.x = -0.2; c.y = Math.random(); } }
  for (const p of state.pops) p.t += dt;
  state.pops = state.pops.filter((p) => p.t < 0.8);
  if (state.mode !== 'play') return;

  state.t += dt;
  if (state.t >= state.nextSpawn) { spawnOrb(); state.nextSpawn = state.t + spawnGap(state.t); }
  for (const o of [...state.orbs]) if (state.t > o.hitAt + GOOD_WINDOW) miss(o, 'MISS');
  if (state.t >= ROUND_SECONDS) finish();

  $('score').textContent = state.score.toLocaleString();
  $('combo').textContent = `x${Math.floor(state.combo)}`;
  $('time').textContent = Math.max(0, Math.ceil(ROUND_SECONDS - state.t));
}

function drawCloud(x, y, s) {
  ctx.beginPath();
  const r = 40 * s;
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.arc(x + r * 0.9, y + r * 0.1, r * 0.8, 0, Math.PI * 2);
  ctx.arc(x - r * 0.9, y + r * 0.15, r * 0.7, 0, Math.PI * 2);
  ctx.fill();
}

function draw() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0b1e3f'); g.addColorStop(1, '#12408f');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (const c of state.clouds) drawCloud(c.x * W, c.y * H, c.s);

  for (const o of state.orbs) {
    const k = Math.max(0, (o.hitAt - state.t) / o.dur);         // 1 -> 0 as the ring closes
    const ringR = o.r * (1 + 2.2 * k);
    const near = Math.abs(state.t - o.hitAt) <= PERFECT_WINDOW;
    ctx.lineWidth = 4;
    ctx.strokeStyle = near ? '#ffd166' : 'rgba(79,209,255,0.9)';
    ctx.beginPath(); ctx.arc(o.x, o.y, ringR, 0, Math.PI * 2); ctx.stroke();
    const og = ctx.createRadialGradient(o.x - o.r * 0.3, o.y - o.r * 0.3, o.r * 0.1, o.x, o.y, o.r);
    og.addColorStop(0, '#ffffff'); og.addColorStop(1, near ? '#ffd166' : '#4fd1ff');
    ctx.fillStyle = og;
    ctx.beginPath(); ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2); ctx.fill();
  }

  ctx.textAlign = 'center';
  ctx.font = `800 ${Math.max(16, orbRadius() * 0.6)}px Segoe UI, system-ui, sans-serif`;
  for (const p of state.pops) {
    ctx.globalAlpha = 1 - p.t / 0.8;
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, p.x, p.y - 30 - p.t * 60);
  }
  ctx.globalAlpha = 1;
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}

renderBoard();
refreshBoard();
try { new QRCode($('qr'), { text: location.href, width: 96, height: 96 }); } catch (_) { $('qr-wrap').classList.add('hidden'); }
requestAnimationFrame(frame);

// exposed for the automated check in tests/
window.__skyclutch = { state, start, closeTime, spawnGap, judge, ROUND_SECONDS };
