// Sky Clutch — a 60-second, one-input timing game for an esports booth.
// Orbs appear around the screen; a ring shrinks onto each one. Tap the orb as the ring touches it.
// Works with mouse, touch or a single arcade button (Space / Enter hits the oldest orb).
'use strict';

const ROUND_SECONDS = 60;
const MAX_SCORE = 20000;
const PERFECT_WINDOW = 0.10;   // seconds either side of the ring touching the orb
const GOOD_WINDOW = 0.25;
const BOARD_KEY = 'skyclutch.board.v1';
const BEST_KEY = 'skyclutch.best.v1';
const MUTE_KEY = 'skyclutch.muted.v1';
const SCORES_URL = '/api/scores';
const ATTRACT_DELAY = 20;
const ATTRACT_CYCLE = 3.5;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const $ = (id) => document.getElementById(id);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
  mode: 'title',          // title | countdown | play | attract | over
  t: 0,                   // seconds since round start
  score: 0, combo: 1, bestCombo: 1,
  hits: 0, perfects: 0, misses: 0,
  orbs: [], pops: [], particles: [], clouds: [],
  nextSpawn: 0,
  countdownLeft: 0, countdownLabel: '', idleFor: 0, attractElapsed: 0, boardCycle: 0,
  bot: null, shake: 0, newBest: false,
};

let globalBoard = null;
let audio = null;
let muted = readMutePreference();
let lastHudScore = null;
let lastHudCombo = null;
let comboGlowTimer = null;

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

function hit(orb, grade, quiet = false) {
  const base = grade === 'PERFECT' ? 100 : 50;
  const gained = Math.min(base * state.combo, MAX_SCORE - state.score);
  const previousLevel = Math.floor(state.combo);
  state.score += gained;
  state.hits++;
  if (grade === 'PERFECT') state.perfects++;
  state.combo = Math.min(8, state.combo + (grade === 'PERFECT' ? 1 : 0.5));
  state.bestCombo = Math.max(state.bestCombo, state.combo);
  state.pops.push({ x: orb.x, y: orb.y, text: gained ? `${grade} +${gained}` : 'MAX SCORE', color: grade === 'PERFECT' ? '#ffd166' : '#4fd1ff', t: 0 });
  if (!reducedMotion) burst(orb, grade);
  if (!quiet) {
    beep(grade.toLowerCase());
    if (Math.floor(state.combo) > previousLevel) {
      beep('combo');
      $('combo-box').classList.add('combo-up');
      clearTimeout(comboGlowTimer);
      comboGlowTimer = setTimeout(() => $('combo-box').classList.remove('combo-up'), 450);
    }
  }
  state.orbs.splice(state.orbs.indexOf(orb), 1);
}

function miss(orb, why) {
  state.misses++;
  state.combo = 1;
  state.pops.push({ x: orb.x, y: orb.y, text: why, color: '#ff5d73', t: 0 });
  if (!reducedMotion) state.shake = 0.18;
  if (state.mode !== 'attract') beep('miss');
  state.orbs.splice(state.orbs.indexOf(orb), 1);
}

function burst(orb, grade) {
  const count = grade === 'PERFECT' ? 28 : 12;
  const color = grade === 'PERFECT' ? '#ffd166' : '#4fd1ff';
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 70 + Math.random() * (grade === 'PERFECT' ? 230 : 140);
    const life = 0.35 + Math.random() * 0.4;
    state.particles.push({ x: orb.x, y: orb.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      r: 2 + Math.random() * 3, color, life, maxLife: life });
  }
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
window.addEventListener('pointerdown', noteUserInput, { capture: true });
window.addEventListener('keydown', (e) => {
  const dismissedAttract = noteUserInput();
  const editing = e.target && typeof e.target.matches === 'function'
    && e.target.matches('input, textarea, select, [contenteditable="true"]');
  const buttonFocused = e.target && typeof e.target.closest === 'function' && e.target.closest('button, a');
  if (!editing && e.key.toLowerCase() === 'm') { e.preventDefault(); toggleMute(); return; }
  if (dismissedAttract) { e.preventDefault(); return; }
  if (editing) return;
  if (buttonFocused) return;
  if (state.mode === 'attract') { e.preventDefault(); return; }
  if (e.code === 'Space' || e.code === 'Enter') {
    if (state.mode === 'play') { e.preventDefault(); tapOldest(); }
    else if (state.mode === 'title') { e.preventDefault(); start(); }
  }
});

// ---------------------------------------------------------------- sound (tiny synth, no files)
function updateMuteButton() {
  const button = $('mute');
  button.textContent = muted ? 'SOUND: OFF' : 'SOUND: ON';
  button.setAttribute('aria-pressed', String(muted));
  button.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
}

function unlockAudio() {
  if (audio) { if (audio.state === 'suspended') audio.resume().catch(() => {}); return; }
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (Audio) {
      audio = new Audio();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
    }
  } catch (_) { /* sound is optional */ }
}

function beep(kind) {
  if (!audio || muted) return;
  const notes = {
    perfect: [880, 1175], good: [660], miss: [180], combo: [1047, 1319],
    'game-over': [440, 330, 220],
  }[kind];
  if (!notes) return;
  try {
    notes.forEach((frequency, index) => {
      const start = audio.currentTime + index * 0.07;
      const duration = kind === 'miss' ? 0.13 : 0.09;
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = 'triangle';
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.12, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(start);
      oscillator.stop(start + duration);
    });
  } catch (_) { /* sound is optional */ }
}

function toggleMute() {
  muted = !muted;
  try { localStorage.setItem(MUTE_KEY, String(muted)); } catch (_) { /* private mode */ }
  updateMuteButton();
}

function noteUserInput() {
  unlockAudio();
  if (state.mode === 'attract') {
    stopAttract();
    return true;
  }
  if (state.mode === 'title') state.idleFor = 0;
  return false;
}

// ---------------------------------------------------------------- round flow
let last = 0;
function start() {
  Object.assign(state, { mode: 'countdown', t: 0, score: 0, combo: 1, bestCombo: 1, hits: 0, perfects: 0, misses: 0,
    orbs: [], pops: [], particles: [], nextSpawn: 0, countdownLeft: 4, countdownLabel: '' });
  $('title').classList.add('hidden'); $('over').classList.add('hidden'); $('hud').classList.remove('hidden');
  $('countdown').classList.remove('hidden');
  $('name-entry').classList.remove('hidden');
  $('save').disabled = false;
  $('save').textContent = 'SAVE';
  lastHudScore = null; lastHudCombo = null;
  updateHud();
  updateCountdown();
}

function beginRound() {
  state.mode = 'play';
  state.t = 0;
  state.nextSpawn = 0.4;
  $('countdown').classList.add('hidden');
}

function readPersonalBest() {
  try {
    const best = Number(localStorage.getItem(BEST_KEY));
    return Number.isInteger(best) && best >= 0 && best <= MAX_SCORE ? best : 0;
  } catch (_) { return 0; }
}

function finish() {
  state.mode = 'over';
  $('hud').classList.add('hidden');
  $('countdown').classList.add('hidden');
  $('final').textContent = state.score.toLocaleString();
  const total = state.hits + state.misses;
  const acc = total ? Math.round((100 * state.hits) / total) : 0;
  $('stats').textContent = `${state.hits} hits · ${state.perfects} perfect · best combo x${Math.floor(state.bestCombo)} · ${acc}% accuracy`;
  state.newBest = state.score > readPersonalBest();
  if (state.newBest) {
    try { localStorage.setItem(BEST_KEY, String(state.score)); } catch (_) { /* private mode */ }
  }
  $('best-badge').classList.toggle('hidden', !state.newBest);
  $('name-entry').classList.toggle('hidden', state.score === 0);
  $('rank').classList.toggle('hidden', state.score === 0);
  if (state.score > 0) {
    $('save').disabled = false;
    $('save').textContent = 'SAVE';
  }
  $('rank').textContent = rankMessage(state.score, globalBoard);
  $('over').classList.remove('hidden');
  beep('game-over');
  if (state.score > 0) setTimeout(() => $('tag').focus(), 50);
}

function rankMessage(score, board) {
  if (!board) return 'Enter a tag to submit your score; global rank appears when online.';
  const rank = SkyClutchLogic.rankForScore(score, board);
  return rank ? `Current global rank: #${rank} — submit your tag to confirm.` : 'Not currently in the global top 10 — submit to check again.';
}

function beginAttract() {
  state.mode = 'attract';
  state.t = 0; state.score = 0; state.combo = 1; state.bestCombo = 1;
  state.hits = 0; state.perfects = 0; state.misses = 0;
  state.orbs = []; state.pops = []; state.particles = [];
  state.nextSpawn = 0.25; state.attractElapsed = 0; state.boardCycle = 0; state.bot = null;
  $('title').classList.add('attracting');
  $('attract').classList.remove('hidden');
  renderAttractBoard();
}

function stopAttract() {
  if (state.mode !== 'attract') return;
  state.mode = 'title';
  state.idleFor = 0;
  state.orbs = []; state.pops = []; state.particles = []; state.bot = null;
  $('title').classList.remove('attracting');
  $('attract').classList.add('hidden');
  renderBoard();
}

function saveBoard(b) { try { localStorage.setItem(BOARD_KEY, JSON.stringify(b)); } catch (_) { /* private mode */ } }
function readMutePreference() { try { return localStorage.getItem(MUTE_KEY) === 'true'; } catch (_) { return false; } }

function validBoardEntry(entry) {
  return entry && typeof entry.tag === 'string' && /^[A-Z0-9]{3,6}$/.test(entry.tag)
    && Number.isInteger(entry.score) && entry.score >= 0 && entry.score <= MAX_SCORE;
}

function loadBoard() {
  try {
    const board = JSON.parse(localStorage.getItem(BOARD_KEY) || '[]');
    return Array.isArray(board) ? board.filter(validBoardEntry).sort((a, b) => b.score - a.score).slice(0, 10) : [];
  } catch (_) { return []; }
}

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

function renderAttractBoard() {
  const entries = (globalBoard || loadBoard()).slice(0, 10);
  const list = $('attract-board');
  list.replaceChildren();
  if (!entries.length) {
    const item = document.createElement('li');
    item.textContent = 'Be the first!';
    list.append(item);
    return;
  }
  const pages = Math.ceil(entries.length / 5);
  const page = state.boardCycle % pages;
  entries.slice(page * 5, page * 5 + 5).forEach((entry, index) => {
    const item = document.createElement('li');
    const label = document.createElement('span');
    const score = document.createElement('span');
    label.textContent = `${page * 5 + index + 1}. ${entry.tag}`;
    score.textContent = entry.score.toLocaleString();
    item.append(label, score);
    list.append(item);
  });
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
      .filter((entry) => entry && typeof entry.tag === 'string' && /^[A-Z0-9]{3,6}$/.test(entry.tag)
        && Number.isInteger(entry.score) && entry.score >= 0 && entry.score <= 20000)
      .slice(0, 10);
  } catch (_) {
    globalBoard = null;
  }
  renderBoard();
  if (state.mode === 'attract') renderAttractBoard();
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
    return true;
  } catch (_) {
    globalBoard = null;
    renderBoard();
    if (state.mode === 'attract') renderAttractBoard();
    return false;
  }
}

$('play').addEventListener('click', start);
$('mute').addEventListener('click', toggleMute);
$('again').addEventListener('click', () => {
  state.mode = 'title'; state.idleFor = 0;
  $('over').classList.add('hidden'); $('title').classList.remove('hidden');
  $('name-entry').classList.remove('hidden'); $('tag').value = '';
  renderBoard();
});
$('save').addEventListener('click', async () => {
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
  $('save').textContent = 'SAVING...';
  $('tag').blur();
  globalBoard = null;
  renderBoard();
  const submitted = await submitScore(entry);
  $('name-entry').classList.add('hidden');
  $('save').textContent = 'SAVED';
  if (submitted && globalBoard) {
    const rankedBoard = [...globalBoard];
    const ownEntry = rankedBoard.findIndex((item) => item.tag === entry.tag && item.score === entry.score);
    if (ownEntry !== -1) rankedBoard.splice(ownEntry, 1);
    const rank = SkyClutchLogic.rankForScore(entry.score, rankedBoard);
    $('rank').textContent = rank ? `GLOBAL RANK: #${rank} — TOP 10!` : 'Score saved — outside the global top 10.';
  } else {
    $('rank').textContent = submitted
      ? 'Score submitted, but the global rank is unavailable.'
      : 'Saved on this device. Global rank is unavailable offline.';
  }
});
$('tag').addEventListener('input', () => $('tag').setCustomValidity(''));
$('tag').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('save').click(); });

// ---------------------------------------------------------------- loop
function updateHud() {
  const score = state.score.toLocaleString();
  const combo = `x${Math.floor(state.combo)}`;
  if (score !== lastHudScore) { $('score').textContent = score; lastHudScore = score; }
  if (combo !== lastHudCombo) { $('combo').textContent = combo; lastHudCombo = combo; }
}

function updateCountdown() {
  const label = state.countdownLeft <= 1 ? 'GO' : String(Math.ceil(state.countdownLeft) - 1);
  if (label !== state.countdownLabel) {
    state.countdownLabel = label;
    $('countdown').textContent = label;
  }
}

function updateAttract(dt) {
  state.attractElapsed += dt;
  state.t += dt;
  if (state.attractElapsed >= 20) {
    state.attractElapsed = 0;
    state.t = 0;
    state.score = 0; state.combo = 1; state.bestCombo = 1;
    state.hits = 0; state.perfects = 0; state.misses = 0;
    state.orbs = []; state.pops = []; state.particles = [];
    state.nextSpawn = 0.25;
  }
  const cycle = Math.floor(state.attractElapsed / ATTRACT_CYCLE);
  if (cycle !== state.boardCycle) { state.boardCycle = cycle; renderAttractBoard(); }
  if (state.t >= state.nextSpawn) {
    spawnOrb();
    state.nextSpawn = state.t + spawnGap(state.t);
  }
  const target = state.orbs.slice().sort((a, b) => a.hitAt - b.hitAt)[0];
  state.bot = target ? { x: target.x, y: target.y } : null;
  for (const orb of [...state.orbs]) {
    if (state.t >= orb.hitAt) {
      state.bot = { x: orb.x, y: orb.y };
      hit(orb, 'PERFECT', true);
    }
  }
}

function update(dt) {
  for (const c of state.clouds) { c.x += c.v * dt * 6; if (c.x > 1.2) { c.x = -0.2; c.y = Math.random(); } }
  for (const p of state.pops) p.t += dt;
  state.pops = state.pops.filter((p) => p.t < 0.8);
  for (const p of state.particles) {
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 100 * dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
  state.shake = Math.max(0, state.shake - dt);

  if (state.mode === 'title') {
    state.idleFor += dt;
    if (state.idleFor >= ATTRACT_DELAY) beginAttract();
    return;
  }
  if (state.mode === 'countdown') {
    state.countdownLeft -= dt;
    updateCountdown();
    if (state.countdownLeft <= 0) beginRound();
    return;
  }
  if (state.mode === 'attract') { updateAttract(dt); return; }
  if (state.mode !== 'play') return;

  state.t += dt;
  if (state.t >= state.nextSpawn) { spawnOrb(); state.nextSpawn = state.t + spawnGap(state.t); }
  for (const o of [...state.orbs]) if (state.t > o.hitAt + GOOD_WINDOW) miss(o, 'MISS');
  $('time').textContent = Math.max(0, Math.ceil(ROUND_SECONDS - state.t));
  updateHud();
  if (state.t >= ROUND_SECONDS) finish();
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
  ctx.save();
  if (state.shake > 0 && !reducedMotion) {
    ctx.translate((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12);
  }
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

  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }

  ctx.textAlign = 'center';
  ctx.font = `800 ${Math.max(16, orbRadius() * 0.6)}px Segoe UI, system-ui, sans-serif`;
  for (const p of state.pops) {
    ctx.globalAlpha = 1 - p.t / 0.8;
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, p.x, p.y - 30 - p.t * 60);
  }
  ctx.globalAlpha = 1;

  if (state.mode === 'attract' && state.bot) {
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(state.bot.x, state.bot.y, 22, 0, Math.PI * 2); ctx.stroke();
    ctx.font = '800 14px Segoe UI, system-ui, sans-serif';
    ctx.fillStyle = '#ffd166';
    ctx.fillText('BOT', state.bot.x, state.bot.y - 30);
  }
  ctx.restore();
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}

updateMuteButton();
renderBoard();
refreshBoard();
try { new QRCode($('qr'), { text: location.href, width: 96, height: 96 }); } catch (_) { $('qr-wrap').classList.add('hidden'); }
requestAnimationFrame(frame);

// exposed for the automated check in tests/
window.__skyclutch = { state, start, closeTime, spawnGap, judge, ROUND_SECONDS };
