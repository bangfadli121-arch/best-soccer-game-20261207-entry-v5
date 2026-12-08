// NIGHT DERBY headless playtest (Playwright + SwiftShader Chromium).
// Serves game/ locally, runs 15 checks, takes the 4 dossier screenshots,
// and runs the sim balance test (100 seeds) in Node.
// Usage: node test/playtest.mjs [--shots-only]

import { createRequire } from 'node:module';
import http from 'node:http';
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, statSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/.npm-global/lib/node_modules/@playwright/mcp/node_modules/playwright-core');

const ROOT = dirname(fileURLToPath(import.meta.url));
const GAME_DIR = join(ROOT, '..', 'game');
const SHOT_DIR = join(ROOT, '..', 'screenshots');
mkdirSync(SHOT_DIR, { recursive: true });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = decodeURIComponent(req.url.split('?')[0]);
      const file = join(GAME_DIR, url === '/' ? 'index.html' : url);
      if (!file.startsWith(GAME_DIR) || !existsSync(file) || statSync(file).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
      res.end(readFileSync(file));
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function newPage(browser, base, query) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  const requests = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(`${base}/index.html?${query}`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__nightderby && window.__nightderby.ready, null, { timeout: 60000 });
  return { page, errors, requests };
}

async function balanceTest() {
  // sim.js is a browser ESM file; copy it to a .mjs so Node can import it.
  const tmp = '/tmp/v5scratch/sim-balance.mjs';
  copyFileSync(join(GAME_DIR, 'src', 'sim.js'), tmp);
  const sim = await import(tmp + `?t=${Date.now()}`);
  let g0 = 0;
  let g1 = 0;
  const t0 = Date.now();
  for (let seed = 1; seed <= 100; seed++) {
    const m = sim.createMatch(seed, -1); // AI vs AI
    for (let i = 0; i < 120 * 60; i++) sim.stepMatch(m, 1 / 60, null);
    g0 += m.score[0];
    g1 += m.score[1];
  }
  const ms = Date.now() - t0;
  return { g0, g1, ms };
}

async function main() {
  const shotsOnly = process.argv.includes('--shots-only');
  const { server, port } = await serve();
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({
    executablePath: '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
  });
  const allRequests = [];
  try {
    // ---------- Functional checks on a lowfx page (fast on SwiftShader) ----------
    if (!shotsOnly) {
      const { page, errors, requests } = await newPage(browser, base, 'lowfx=1&seed=42');
      allRequests.push(...requests);
      // Warm up: let shader compilation finish before measuring the clock,
      // or the first 2.5s window measures compile time, not sim time.
      await page.waitForFunction(() => window.__nightderby.renderer.frames >= 5, null, { timeout: 60000 });
      check('page loads, canvas + WebGL hook', !!(await page.evaluate(() => document.querySelector('#app canvas') && window.__nightderby)));
      check('HUD scorebug shows RIMBA FC', (await page.textContent('#scorebug')).includes('RIMBA FC'));
      const clock1 = await page.evaluate(() => window.__nightderby.sim.clock);
      const ball1 = await page.evaluate(() => window.__nightderby.state().ball);
      // Wait for the clock itself to advance (machine-speed independent:
      // wall time means nothing when a frame takes seconds).
      await page.waitForFunction((c0) => window.__nightderby.sim.clock > c0 + 0.5, clock1, { timeout: 60000 });
      const clock2 = await page.evaluate(() => window.__nightderby.sim.clock);
      const ball2 = await page.evaluate(() => window.__nightderby.state().ball);
      check('match clock advances', clock2 - clock1 > 0.5, `${clock1.toFixed(2)} -> ${clock2.toFixed(2)}`);
      check('ball moves', Math.hypot(ball2.x - ball1.x, ball2.z - ball1.z) > 0.3,
        `(${ball1.x.toFixed(1)},${ball1.z.toFixed(1)}) -> (${ball2.x.toFixed(1)},${ball2.z.toFixed(1)})`);
      // WASD: pause the live loop so nothing else moves, park the carrier in
      // a quiet spot (0,14) with the others' tackles on cooldown, hold D,
      // and step 60x with the LIVE input (built from the real key event).
      await page.keyboard.press('KeyP');
      await page.evaluate(() => {
        const s = window.__nightderby.sim;
        const p = s.players[s.controlledIdx];
        for (const q of s.players) { q.hasBall = false; q.kickCooldown = 2; }
        p.hasBall = true; p.kickCooldown = 0; p.stamina = 100;
        p.x = 0; p.z = 14; p.facing = 0; p.vx = 0; p.vz = 0;
        s.ball.x = p.x + 0.85; s.ball.z = p.z;
        s.ball.vx = 0; s.ball.vz = 0;
        s.idleT = 0;
        return s.controlledIdx;
      });
      const before = await page.evaluate(() => {
        const s = window.__nightderby.sim;
        const p = s.players[s.controlledIdx];
        return { x: p.x, z: p.z, idx: s.controlledIdx };
      });
      await page.keyboard.down('KeyD');
      const iv = await page.evaluate(() => window.__nightderby.liveInput());
      check('WASD registers (KeyD -> input.x=1)', iv.x === 1, JSON.stringify(iv));
      await page.evaluate(() => window.__nightderby.step(window.__nightderby.liveInput(), 60));
      const after = await page.evaluate((idx) => {
        const s = window.__nightderby.sim;
        const p = s.players[idx];
        return { x: p.x, z: p.z };
      }, before.idx);
      await page.keyboard.up('KeyD');
      await page.keyboard.press('KeyP'); // resume the live loop
      check('WASD moves controlled player', after.x > before.x + 5,
        `player #${before.idx} x ${before.x.toFixed(1)} -> ${after.x.toFixed(1)}`);
      // Space kick: paused again, re-park the carrier, press Space (real key
      // event — the kick flag comes from the real kickQueued), step once.
      await page.keyboard.press('KeyP');
      await page.evaluate(() => {
        const s = window.__nightderby.sim;
        const p = s.players[s.controlledIdx];
        for (const q of s.players) { q.hasBall = false; q.kickCooldown = 2; }
        p.hasBall = true; p.kickCooldown = 0;
        p.x = 0; p.z = 14; p.facing = 0;
        s.ball.x = p.x + 0.85; s.ball.z = p.z;
        s.ball.vx = 0; s.ball.vz = 0;
      });
      await page.keyboard.press('Space');
      const kickInput = await page.evaluate(() => window.__nightderby.liveInput());
      check('Space registers (kick flag)', kickInput.kick === true, JSON.stringify(kickInput));
      await page.evaluate(() => window.__nightderby.step(window.__nightderby.liveInput(), 1));
      const ballSpeed = await page.evaluate(() => {
        const b = window.__nightderby.sim.ball;
        return Math.hypot(b.vx, b.vz);
      });
      await page.keyboard.press('KeyP'); // resume the live loop
      check('Space kick launches the ball', ballSpeed > 4, `speed ${ballSpeed.toFixed(1)}`);
      // P pauses the clock.
      // P pauses: measure the clock twice AFTER the pause has taken effect
      // (event delivery can lag ~0.5s on the slow software renderer).
      await page.keyboard.press('KeyP');
      await page.waitForTimeout(400);
      const cPaused1 = await page.evaluate(() => window.__nightderby.sim.clock);
      await page.waitForTimeout(1200);
      const cPaused2 = await page.evaluate(() => window.__nightderby.sim.clock);
      await page.keyboard.press('KeyP');
      check('P pauses the match', Math.abs(cPaused2 - cPaused1) < 0.2, `clock ${cPaused1.toFixed(2)} -> ${cPaused2.toFixed(2)}`);
      // R restarts.
      await page.keyboard.press('KeyR');
      await page.waitForTimeout(300);
      const restarted = await page.evaluate(() => ({ clock: window.__nightderby.sim.clock, score: window.__nightderby.sim.score }));
      check('R restarts the match', restarted.clock < 2 && restarted.score[0] === 0 && restarted.score[1] === 0,
        `clock ${restarted.clock.toFixed(2)} score ${restarted.score}`);
      // Render stats: something is actually drawn (tight camera => few tris).
      const stats = await page.evaluate(() => window.__nightderby.stats());
      check('renderer draws (calls/tris > 0)', stats.calls > 20 && stats.tris > 3000, `${stats.calls} calls / ${stats.tris} tris`);
      check('no console/page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
      await page.close();
    }

    // ---------- Goal + full-time scenarios ----------
    if (!shotsOnly) {
      const g = await newPage(browser, base, 'lowfx=1&shot=goal');
      allRequests.push(...g.requests);
      await g.page.waitForTimeout(900);
      const goalState = await g.page.evaluate(() => ({
        banner: document.getElementById('goalbanner').classList.contains('show'),
        score: window.__nightderby.sim.score,
      }));
      check('goal scenario: banner + score 1-0', goalState.banner && goalState.score[0] === 1, JSON.stringify(goalState));
      check('goal scenario: no errors', g.errors.length === 0, g.errors.slice(0, 2).join(' | '));
      await g.page.close();

      const f = await newPage(browser, base, 'lowfx=1&shot=fulltime');
      allRequests.push(...f.requests);
      await f.page.waitForTimeout(600);
      const ftState = await f.page.evaluate(() => ({
        panel: document.getElementById('fulltime').classList.contains('show'),
        score: document.getElementById('ftscore').textContent,
      }));
      check('full-time scenario: panel + 2-0', ftState.panel && ftState.score.trim() === '2 - 0', JSON.stringify(ftState));
      await f.page.close();

      // Fast-forward reaches full-time live.
      const ff = await newPage(browser, base, 'lowfx=1&fast=1&seed=7');
      allRequests.push(...ff.requests);
      await ff.page.waitForFunction(() => window.__nightderby.sim.state === 'fulltime', null, { timeout: 40000 });
      const ftLive = await ff.page.evaluate(() => window.__nightderby.sim.score);
      check('fast mode reaches full-time live', true, `final score ${ftLive}`);
      await ff.page.close();
    }

    // ---------- Screenshots (full quality, no lowfx) ----------
    const shots = [
      ['1-kickoff.jpg', 'shot=kickoff&seed=42&freeze=1', 1800],
      ['2-play.jpg', 'shot=play&seed=42', 2500],
      ['3-goal.jpg', 'shot=goal&seed=42', 1100],
      ['4-fulltime.jpg', 'shot=fulltime&seed=42', 1200],
    ];
    for (const [name, query, waitMs] of shots) {
      const { page, errors, requests } = await newPage(browser, base, query);
      allRequests.push(...requests);
      // Wait for real rendered frames (full quality is slow on SwiftShader;
      // the first frame includes shader + bloom setup).
      await page.waitForFunction(() => window.__nightderby.renderer.frames >= 3, null, { timeout: 60000 });
      await page.waitForTimeout(waitMs);
      // Broadcast framing: the nearest player must hold >= 35% of the screen
      // height (spec formula: 1.78m / (2*d*tan(20deg))). Measured on the
      // FROZEN kickoff page (deterministic state); live play varies too much
      // run to run for a hard threshold.
      if (name === '1-kickoff.jpg') {
        const frac = await page.evaluate(() => window.__nightderby.playerFraction());
        check('nearest player >= 35% screen height (kickoff)', frac >= 0.35, `${(frac * 100).toFixed(0)}%`);
      }
      const path = join(SHOT_DIR, name);
      await page.screenshot({ path, type: 'jpeg', quality: 86, timeout: 120000 });
      const bytes = statSync(path).size;
      check(`screenshot ${name} (<=256KiB)`, bytes <= 262144 && bytes > 15000, `${(bytes / 1024).toFixed(0)} KiB`);
      if (errors.length) console.log(`  note: ${name} had ${errors.length} error(s): ${errors.slice(0, 2).join(' | ')}`);
      await page.close();
    }

    // ---------- No external requests ----------
    const external = allRequests.filter((u) => !u.startsWith(base) && !u.startsWith('data:'));
    check('zero external requests', external.length === 0, external.slice(0, 3).join(', ') || 'all local');

    // ---------- Sim balance (Node, 100 seeds AI vs AI) ----------
    if (!shotsOnly) {
      const bal = await balanceTest();
      const total = bal.g0 + bal.g1;
      const diff = Math.abs(bal.g0 - bal.g1);
      check('sim balance 100 seeds', total > 40 && diff <= Math.max(10, total * 0.25),
        `RIMBA ${bal.g0} - ${bal.g1} GARUDA (${total} goals, diff ${diff}, ${bal.ms}ms)`);
    }
  } finally {
    await browser.close();
    server.close();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => { console.error('PLAYTEST CRASH:', e); process.exit(1); });
