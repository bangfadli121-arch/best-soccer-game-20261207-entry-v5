// NIGHT DERBY bootstrap: input, HUD, game loop, screenshot scenarios.
// The sim runs on a fixed 1/60 step; the renderer chases the ball with a low
// broadcast camera. URL params: ?shot=kickoff|play|goal|fulltime,
// ?fast=1 (8x sim for tests), ?lowfx=1 (SwiftShader-friendly), ?seed=N.

import * as THREE from 'three';
import { createMatch, stepMatch, clockText, possessionPct, MATCH_LEN } from './sim.js';
import { NightDerbyRenderer } from './render.js';

const params = new URLSearchParams(location.search);
const seed = parseInt(params.get('seed') || '20261208', 10);
const fast = params.get('fast') === '1';
const lowfx = params.get('lowfx') === '1';
const nobloom = params.get('nobloom') === '1';
const frozen = params.get('freeze') === '1'; // hold the sim still (clean kickoff shot)
const shot = params.get('shot') || '';

const sim = createMatch(seed, 0);
const app = document.getElementById('app');
const renderer = new NightDerbyRenderer(app, sim, { lowfx, bloom: !nobloom });

// ---- HUD ----
const $ = (id) => document.getElementById(id);
const scoreEl = $('score');
const clockEl = $('clock');
const liveEl = $('live');
const bannerEl = $('goalbanner');
const bannerSubEl = $('goalsub');
const ftEl = $('fulltime');
const ftScoreEl = $('ftscore');
const ftStatsEl = $('ftstats');
const ftScorersEl = $('ftscorers');
const pausedEl = $('paused');

let paused = false;
let bannerShownFor = -1;

function updateHud() {
  scoreEl.textContent = `${sim.score[0]} - ${sim.score[1]}`;
  clockEl.textContent = sim.state === 'fulltime' ? 'FT' : clockText(sim);
  liveEl.textContent = paused ? 'JEDA' : 'LIVE';
  liveEl.classList.toggle('paused', paused);
  if (sim.state === 'goal' && bannerShownFor !== sim.scorers.length) {
    bannerShownFor = sim.scorers.length;
    const g = sim.lastGoal;
    bannerSubEl.textContent = `${g.team === 0 ? 'RIMBA FC' : 'GARUDA FC'} \u2022 #${g.scorer}`;
    bannerEl.classList.add('show');
    renderer.burstConfetti(sim.ball.x, sim.ball.z);
  }
  if (sim.state !== 'goal') bannerEl.classList.remove('show');
  if (sim.state === 'fulltime' && !ftEl.classList.contains('show')) {
    const [p0, p1] = possessionPct(sim);
    ftScoreEl.textContent = `${sim.score[0]} - ${sim.score[1]}`;
    ftStatsEl.innerHTML =
      `<div><span>Tembakan</span><b>${sim.shots[0]} - ${sim.shots[1]}</b></div>` +
      `<div><span>Penguasaan bola</span><b>${p0}% - ${p1}%</b></div>`;
    ftScorersEl.innerHTML = sim.scorers.length
      ? sim.scorers.map((s) => `<div>${s.team === 0 ? 'RIMBA' : 'GARUDA'} #${s.number} \u2014 ${String(s.minute).padStart(2, '0')}:00</div>`).join('')
      : '<div>Tanpa gol</div>';
    ftEl.classList.add('show');
  }
  pausedEl.classList.toggle('show', paused);
}

$('again').addEventListener('click', () => restart());

// ---- Input: WASD/arrows move (screen-relative: up is away from the camera),
// Space kicks, Shift sprints, P pauses, R restarts. Click kicks toward the point.
const keys = new Set();
let kickQueued = false;
let clickAim = null;

function inputVector() {
  let x = 0;
  let z = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) z -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) z += 1;
  const len = Math.hypot(x, z) || 1;
  return { x: x / len, z: z / len, active: x !== 0 || z !== 0 };
}

addEventListener('keydown', (e) => {
  if (e.code === 'Space') { kickQueued = true; e.preventDefault(); return; }
  if (e.code === 'KeyP') { paused = !paused; return; }
  if (e.code === 'KeyR') { restart(); return; }
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

renderer.renderer.domElement.addEventListener('pointerdown', (e) => {
  const rect = renderer.renderer.domElement.getBoundingClientRect();
  const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
  // Raycast onto the pitch plane (y=0) by hand: unproject through the camera.
  const { camera } = renderer;
  const v = { x: nx, y: ny };
  const origin = camera.position.clone();
  const dir = new THREE.Vector3(v.x, v.y, 0.5).unproject(camera).sub(origin).normalize();
  if (Math.abs(dir.y) < 1e-6) return;
  const t = -origin.y / dir.y;
  if (t <= 0) return;
  const px = origin.x + dir.x * t;
  const pz = origin.z + dir.z * t;
  const p = sim.players[sim.controlledIdx];
  if (!p || !p.hasBall) return;
  const dx = px - p.x;
  const dz = pz - p.z;
  const len = Math.hypot(dx, dz) || 1;
  clickAim = { x: dx / len, z: dz / len };
  kickQueued = true;
});

function restart() {
  const fresh = createMatch((Math.random() * 1e9) | 0, 0);
  Object.assign(sim, fresh);
  sim.players.forEach((p, i) => { sim.players[i] = p; });
  ftEl.classList.remove('show');
  bannerShownFor = -1;
  paused = false;
  // Fresh player meshes keep their sim references: rebind by index is enough
  // because createMatch returns the same layout; meshes read sim.players live.
  renderer.playerMeshes.forEach((m, i) => { m.group.position.set(sim.players[i].x, 0, sim.players[i].z); });
}

// ---- Screenshot scenarios (deterministic states for the dossier shots) ----
function applyShot(name) {
  if (name === 'play') {
    // Fast-forward 25 seconds of AI-vs-AI, then let it play live.
    for (let i = 0; i < 25 * 60; i++) stepMatch(sim, 1 / 60, null);
  } else if (name === 'goal') {
    sim.clock = 24;
    sim.score = [1, 0];
    sim.shots = [2, 1];
    sim.scorers = [{ team: 0, number: 5, minute: 1 }];
    sim.lastGoal = { team: 0, scorer: 5 };
    sim.state = 'goal';
    sim.stateT = -8; // hold the celebration (and banner) for the screenshot:
    // on the slow software renderer the capture itself consumes several
    // 1s-capped frames, and -3 expired before the frame was taken
    const scorer = sim.players.find((p) => p.team === 0 && p.number === 5);
    scorer.x = 29.5; scorer.z = 0.6; scorer.facing = Math.PI / 2;
    scorer.anim.mode = 'celebrate'; scorer.anim.celebrateT = 3;
    sim.ball.x = 32.4; sim.ball.z = 0.4; sim.ball.vx = 0; sim.ball.vz = 0;
    for (const p of sim.players) p.hasBall = false;
    bannerShownFor = -1;
    updateHud();
    renderer.burstConfetti(sim.ball.x, sim.ball.z);
  } else if (name === 'fulltime') {
    sim.clock = MATCH_LEN;
    sim.score = [2, 0];
    sim.shots = [3, 2];
    sim.possessionTime = [62, 58];
    sim.scorers = [
      { team: 0, number: 5, minute: 1 },
      { team: 0, number: 5, minute: 2 },
    ];
    sim.state = 'fulltime';
    sim.stateT = 0;
    for (const p of sim.players) { p.hasBall = false; p.anim.mode = 'idle'; }
    sim.ball.x = 4; sim.ball.z = -6;
    updateHud();
  }
  // 'kickoff' (or anything else) is the default fresh state.
}
applyShot(shot);

// ---- Main loop: fixed-step sim, render every frame. ----
let last = performance.now();
let acc = 0;
const STEP = 1 / 60;

function frame(now) {
  requestAnimationFrame(frame);
  // No small dt cap: on a slow software renderer the sim must still keep real
  // time (fixed 1/60 steps, just more of them per frame).
  let dt = Math.min(1, (now - last) / 1000);
  last = now;
  if (!paused && !frozen) {
    acc += dt * (fast ? 8 : 1);
    let n = 0;
    const stepCap = fast ? 600 : 240; // fast mode needs more steps per frame
    while (acc >= STEP && n < stepCap) {
      const iv = inputVector();
      const input = {
        x: iv.active ? iv.x : 0,
        z: iv.active ? iv.z : 0,
        sprint: keys.has('ShiftLeft') || keys.has('ShiftRight'),
        kick: kickQueued,
      };
      if (clickAim) {
        input.x = clickAim.x;
        input.z = clickAim.z;
        clickAim = null;
      }
      stepMatch(sim, STEP, input);
      kickQueued = false;
      acc -= STEP;
      n++;
    }
    if (acc > 4) acc = 4; // safety valve: never spiral after a long stall
  }
  renderer.update(dt);
  updateHud();
}

function onResize() {
  renderer.resize(app.clientWidth, app.clientHeight);
}
addEventListener('resize', onResize);
onResize();
requestAnimationFrame(frame);

// Test hook: the playtest reads state and drives scenarios from here.
window.__nightderby = {
  sim,
  renderer,
  version: 'v5',
  state() {
    return {
      state: sim.state,
      clock: sim.clock,
      score: [...sim.score],
      ball: { x: sim.ball.x, z: sim.ball.z },
      controlled: sim.controlledIdx,
      shots: [...sim.shots],
    };
  },
  stats() {
    return renderer.stats();
  },
  playerFraction() {
    return renderer.nearestPlayerFraction();
  },
  // Test hooks: the live input vector (from the real key state) and a
  // deterministic sim stepper, so input checks do not depend on wall time.
  liveInput() {
    const iv = inputVector();
    return {
      x: iv.x, z: iv.z,
      sprint: keys.has('ShiftLeft') || keys.has('ShiftRight'),
      kick: kickQueued,
    };
  },
  step(inp, n) {
    for (let i = 0; i < n; i++) {
      stepMatch(sim, STEP, inp);
      kickQueued = false;
    }
  },
};
window.__nightderby.ready = true;
