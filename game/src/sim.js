// NIGHT DERBY 2D match simulation. Pure logic, no DOM, no rendering — the same
// module runs in the browser and in Node (balance test). A match is 5v5 on a
// 64 x 40 pitch, 120 seconds, RIMBA FC (red, attacks +x) vs GARUDA FC (blue,
// attacks -x). One human-controlled red player; everyone else is AI.

export const PITCH_L = 64; // x: -32..32
export const PITCH_W = 40; // z: -20..20
export const GOAL_W = 8;
export const GOAL_D = 2.5;
export const MATCH_LEN = 120;
export const TEAM_COUNT = 5;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

// Formation spots, in "attack +x" coordinates: [x, z, role].
const FORMATION = [
  [-29, 0, 'GK'],
  [-17, -10, 'DF'],
  [-17, 10, 'DF'],
  [-5, 0, 'MF'],
  [9, 0, 'FW'],
];
const SKINS = [0xc68e5e, 0x8d5a3b, 0xe0ac69, 0x6b4423, 0xd9a066];
const HAIRS = [0x1a1a1a, 0x2e1d12, 0x4a2f18, 0x0d0d0d, 0x6b4a1f];

export function makePlayer(team, idx, seed) {
  const rnd = mulberry32(seed * 7919 + idx * 131 + team * 17);
  const [bx, bz, role] = FORMATION[idx];
  return {
    team, idx, role, number: idx + 1,
    x: team === 0 ? bx : -bx, z: bz,
    homeX: team === 0 ? bx : -bx, homeZ: bz,
    vx: 0, vz: 0, facing: team === 0 ? 0 : Math.PI,
    speed: 0, stamina: 100, skin: SKINS[(rnd() * SKINS.length) | 0],
    hair: HAIRS[(rnd() * HAIRS.length) | 0],
    hasBall: false, kickCooldown: 0, runPhase: rnd() * Math.PI * 2,
    // Render-only animation state, written by the renderer.
    anim: { mode: 'idle', phase: 0, kickT: 0, celebrateT: 0 },
  };
}

export function createMatch(seed = 1, humanTeam = 0) {
  const rnd = mulberry32(seed);
  const players = [];
  for (let t = 0; t < 2; t++) {
    for (let i = 0; i < TEAM_COUNT; i++) players.push(makePlayer(t, i, seed + t * 100 + i));
  }
  const m = {
    seed, rnd, humanTeam,
    players,
    ball: { x: 0, z: 0, vx: 0, vz: 0 },
    clock: 0, // seconds elapsed
    state: 'play', // play | goal | fulltime
    stateT: 0,
    score: [0, 0],
    shots: [0, 0],
    possessionTime: [0, 0],
    possessionTeam: -1,
    scorers: [], // {team, number, minute}
    lastGoal: null, // {team, scorer}
    controlledIdx: 4, // red FW starts on the ball
    kickFlash: 0,
    goalPause: 0,
    idleT: 99, // seconds since the human last touched a key; AI takes over when idle
    events: [],
  };
  // Kickoff: alternate the kickoff team by seed so no team starts with the
  // ball every match.
  const kickTeam = seed % 2 === 0 ? 0 : 1;
  const kicker = players.find((p) => p.team === kickTeam && p.role === 'FW');
  kicker.hasBall = true;
  m.possessionTeam = kickTeam;
  m.ball.x = kicker.x + Math.cos(kicker.facing) * 0.85;
  m.ball.z = kicker.z + Math.sin(kicker.facing) * 0.85;
  return m;
}

function resetKickoff(m, concedingTeam) {
  for (const p of m.players) {
    p.x = p.homeX; p.z = p.homeZ;
    p.vx = 0; p.vz = 0;
    p.facing = p.team === 0 ? 0 : Math.PI;
    p.hasBall = false;
    p.anim.mode = 'idle'; p.anim.celebrateT = 0;
  }
  m.ball.x = 0; m.ball.z = 0; m.ball.vx = 0; m.ball.vz = 0;
  // The team that conceded kicks off.
  const kicker = m.players.find((p) => p.team === concedingTeam && p.role === 'FW');
  if (kicker) {
    kicker.x = -0.9 * (concedingTeam === 0 ? 1 : -1);
    kicker.z = 0;
    kicker.hasBall = true;
    m.possessionTeam = concedingTeam;
  }
  m.controlledIdx = m.players.findIndex((p) => p.team === m.humanTeam && p.role === 'FW');
}

/** Nearest player of a team to a point. */
function nearestTo(m, team, x, z) {
  let best = null;
  let bd = Infinity;
  for (const p of m.players) {
    if (p.team !== team) continue;
    const d = dist(p.x, p.z, x, z);
    if (d < bd) { bd = d; best = p; }
  }
  return { player: best, dist: bd };
}

/** Move a player toward a target at a given speed. */
function moveToward(p, tx, tz, speed, dt) {
  const dx = tx - p.x;
  const dz = tz - p.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.05) { p.vx = 0; p.vz = 0; p.speed = 0; return; }
  const s = Math.min(speed, d / dt);
  p.vx = (dx / d) * s;
  p.vz = (dz / d) * s;
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  p.facing = Math.atan2(p.vz, p.vx);
  p.speed = s;
}

function aiThink(m, p, dt) {
  const goalX = p.team === 0 ? PITCH_L / 2 : -PITCH_L / 2;
  const ownGoalX = -goalX;
  const ball = m.ball;
  const dBall = dist(p.x, p.z, ball.x, ball.z);
  const myTeamBall = m.possessionTeam === p.team;
  const chase = nearestTo(m, p.team, ball.x, ball.z).player === p;
  const attackDir = p.team === 0 ? 1 : -1;

  if (p.hasBall) {
    // With the ball: dribble upfield, shoot when in range, else pass.
    const dGoal = dist(p.x, p.z, goalX, 0);
    const goalAngle = Math.atan2(0 - p.z, goalX - p.x);
    // Wrapped angle difference: a player facing -pi and a goal at +pi are
    // actually aligned (the unwrapped check starved the blue team of shots).
    let dA = Math.abs(goalAngle - p.facing) % (Math.PI * 2);
    if (dA > Math.PI) dA = Math.PI * 2 - dA;
    if (dGoal < 17 && dA < 1.2 && p.kickCooldown <= 0) {
      shootAt(m, p, goalX, (m.rnd() < 0.5 ? -1 : 1) * (GOAL_W / 2 - 0.7) * m.rnd());
      return;
    }
    if (p.kickCooldown <= 0 && m.rnd() < dt * 0.55 && dGoal > 20) {
      // Pass to the most advanced open teammate.
      let best = null;
      let bestScore = -Infinity;
      for (const t of m.players) {
        if (t.team !== p.team || t === p) continue;
        const forward = (t.x - p.x) * attackDir;
        const opp = nearestTo(m, 1 - p.team, t.x, t.z).dist;
        const score = forward * 1.4 + opp * 2 - dist(p.x, p.z, t.x, t.z) * 0.4;
        if (score > bestScore) { bestScore = score; best = t; }
      }
      if (best && bestScore > 4) { passTo(m, p, best); return; }
    }
    // Dribble: push upfield, steer away from the nearest opponent.
    const opp = nearestTo(m, 1 - p.team, p.x, p.z);
    let tx = p.x + attackDir * 9;
    let tz = p.z * 0.55;
    if (opp.dist < 3.5) {
      tz += (p.z >= opp.player.z ? 1 : -1) * 5;
    }
    tx = clamp(tx, -PITCH_L / 2 + 2, PITCH_L / 2 - 2);
    tz = clamp(tz, -PITCH_W / 2 + 2, PITCH_W / 2 - 2);
    moveToward(p, tx, tz, 6.4, dt);
    return;
  }

  if (!myTeamBall && chase) {
    // Chase the ball; the keeper stays home unless the ball is very close.
    if (p.role === 'GK' && dBall > 12) {
      moveToward(p, ownGoalX + attackDir * 2.4, 0, 5, dt);
      return;
    }
    moveToward(p, ball.x, ball.z, p.role === 'GK' ? 7.5 : 8.2, dt);
    return;
  }

  if (myTeamBall) {
    // Support: push up, spread out, offer a passing lane.
    const fwd = p.role === 'GK' ? 0 : p.role === 'DF' ? 6 : p.role === 'MF' ? 12 : 16;
    const tx = clamp(p.homeX + attackDir * fwd + (ball.x - p.homeX) * 0.25, -PITCH_L / 2 + 2, PITCH_L / 2 - 2);
    const tz = clamp(p.homeZ * 0.7 + ball.z * 0.2, -PITCH_W / 2 + 2, PITCH_W / 2 - 2);
    moveToward(p, tx, tz, 5.2, dt);
    return;
  }

  // Defending shape: fall back toward our goal, goal-side of the ball.
  const tx = clamp(p.homeX + (ball.x - p.homeX) * 0.3, -PITCH_L / 2 + 2, PITCH_L / 2 - 2);
  const tz = clamp(p.homeZ * 0.8 + ball.z * 0.25, -PITCH_W / 2 + 2, PITCH_W / 2 - 2);
  moveToward(p, tx, tz, 5.6, dt);
}

function shootAt(m, p, goalX, targetZ) {
  const dx = goalX - p.x;
  const dz = targetZ - p.z;
  const d = Math.hypot(dx, dz);
  const power = 17 + Math.min(9, d * 0.35);
  const spread = 0.06 + d * 0.002;
  const ang = Math.atan2(dz, dx) + (m.rnd() - 0.5) * spread * 2;
  m.ball.vx = Math.cos(ang) * power;
  m.ball.vz = Math.sin(ang) * power;
  m.ball.x = p.x + Math.cos(ang) * 0.9;
  m.ball.z = p.z + Math.sin(ang) * 0.9;
  p.hasBall = false;
  p.kickCooldown = 0.7;
  m.shots[p.team]++;
  m.kickFlash = 1;
  p.anim.mode = 'kick'; p.anim.kickT = 0.45;
}

function passTo(m, p, mate) {
  const dx = mate.x - p.x;
  const dz = mate.z - p.z;
  const d = Math.hypot(dx, dz);
  const power = clamp(d * 1.15, 7, 15);
  const ang = Math.atan2(dz, dx);
  // Lead the receiver slightly.
  const lead = 0.35;
  const tx = mate.x + mate.vx * lead;
  const tz = mate.z + mate.vz * lead;
  const ang2 = Math.atan2(tz - p.z, tx - p.x);
  m.ball.vx = Math.cos(ang2) * power;
  m.ball.vz = Math.sin(ang2) * power;
  m.ball.x = p.x + Math.cos(ang) * 0.9;
  m.ball.z = p.z + Math.sin(ang) * 0.9;
  p.hasBall = false;
  p.kickCooldown = 0.5;
  m.kickFlash = 0.6;
  p.anim.mode = 'kick'; p.anim.kickT = 0.4;
}

/** Human kick: toward the opponent goal, aimed by the move keys. */
export function humanKick(m, aimX, aimZ) {
  const p = m.players[m.controlledIdx];
  if (!p || !p.hasBall || p.kickCooldown > 0) return false;
  const goalX = p.team === 0 ? PITCH_L / 2 : -PITCH_L / 2;
  const dGoal = dist(p.x, p.z, goalX, 0);
  if (dGoal < 18) {
    const tz = clamp(aimZ * 3.2, -GOAL_W / 2 + 0.6, GOAL_W / 2 - 0.6);
    shootAt(m, p, goalX, tz);
  } else {
    // Long pass upfield toward the aim direction.
    const tx = clamp(p.x + aimX * 14, -PITCH_L / 2 + 2, PITCH_L / 2 - 2);
    const tz = clamp(p.z + aimZ * 10, -PITCH_W / 2 + 2, PITCH_W / 2 - 2);
    let best = null;
    let bd = Infinity;
    for (const t of m.players) {
      if (t.team !== p.team || t === p) continue;
      const d = dist(t.x, t.z, tx, tz);
      if (d < bd) { bd = d; best = t; }
    }
    if (best) passTo(m, p, best);
  }
  return true;
}

/** One fixed step. `input` is {x, z, kick, sprint} for the human player (or null). */
export function stepMatch(m, dt, input) {
  if (m.state === 'fulltime') return;
  m.stateT += dt;
  if (m.state === 'goal') {
    // Celebration freeze; ball dead, players idle/celebrate.
    if (m.stateT >= 3.0) {
      resetKickoff(m, 1 - m.lastGoal.team);
      m.state = 'play';
      m.stateT = 0;
    }
    return;
  }
  m.clock += dt;
  if (m.clock >= MATCH_LEN) {
    m.state = 'fulltime';
    m.stateT = 0;
    for (const p of m.players) { p.hasBall = false; p.anim.mode = 'idle'; }
    return;
  }
  m.kickFlash = Math.max(0, m.kickFlash - dt * 2);

  // Possession: nearest player within 1.15 takes a loose ball.
  const carrier = m.players.find((p) => p.hasBall);
  if (!carrier) {
    let best = null;
    let bd = 1.15;
    for (const p of m.players) {
      if (p.kickCooldown > 0) continue;
      const d = dist(p.x, p.z, m.ball.x, m.ball.z);
      if (d < bd) { bd = d; best = p; }
    }
    if (best) {
      best.hasBall = true;
      m.possessionTeam = best.team;
    }
  }
  if (m.possessionTeam >= 0) m.possessionTime[m.possessionTeam] += dt;

  // Human control: nearest red player to the ball.
  if (m.humanTeam >= 0) {
    const near = nearestTo(m, m.humanTeam, m.ball.x, m.ball.z);
    if (near.player) m.controlledIdx = m.players.indexOf(near.player);
  }

  // Idle takeover: if the human hasn't touched a key for 1.2s, the controlled
  // player plays itself (FIFA-style auto-dribble) so the match never stalls.
  if (input && (input.x || input.z || input.kick)) m.idleT = 0;
  else m.idleT += dt;
  const idleAuto = m.idleT > 1.2;

  for (const p of m.players) {
    p.kickCooldown = Math.max(0, p.kickCooldown - dt);
    if (p.anim.kickT > 0) p.anim.kickT -= dt;
    if (p.anim.kickT <= 0 && p.anim.mode === 'kick') p.anim.mode = p.speed > 0.5 ? 'run' : 'idle';
    const isControlled = m.humanTeam >= 0 && m.players.indexOf(p) === m.controlledIdx;
    if (isControlled && input && !idleAuto) {
      const sprint = input.sprint && p.stamina > 1;
      const speed = sprint ? 10.2 : 7.4;
      if (sprint) p.stamina = Math.max(0, p.stamina - 22 * dt);
      else p.stamina = Math.min(100, p.stamina + 13 * dt);
      if (Math.hypot(input.x, input.z) > 0.1) {
        const len = Math.hypot(input.x, input.z);
        const nx = input.x / len;
        const nz = input.z / len;
        p.vx = nx * speed;
        p.vz = nz * speed;
        p.x = clamp(p.x + p.vx * dt, -PITCH_L / 2 + 1, PITCH_L / 2 - 1);
        p.z = clamp(p.z + p.vz * dt, -PITCH_W / 2 + 1, PITCH_W / 2 - 1);
        p.facing = Math.atan2(p.vz, p.vx);
        p.speed = speed;
      } else {
        p.vx = 0; p.vz = 0; p.speed = 0;
      }
      if (input.kick) humanKick(m, input.x || (p.team === 0 ? 1 : -1), input.z || 0);
    } else {
      aiThink(m, p, dt);
      p.x = clamp(p.x, -PITCH_L / 2 + 1, PITCH_L / 2 - 1);
      p.z = clamp(p.z, -PITCH_W / 2 + 1, PITCH_W / 2 - 1);
    }
    // Stamina regen for AI players.
    if (!isControlled) p.stamina = Math.min(100, p.stamina + 10 * dt);
    // Run-phase advance for the render animation.
    p.runPhase += dt * (4 + p.speed * 1.35);
    p.anim.phase = p.runPhase;
    p.anim.mode = p.anim.mode === 'kick' || p.anim.mode === 'celebrate'
      ? p.anim.mode
      : p.speed > 0.6 ? 'run' : 'idle';
    // Dribble: ball sticks just ahead of the carrier.
    if (p.hasBall) {
      m.ball.x = p.x + Math.cos(p.facing) * 0.85;
      m.ball.z = p.z + Math.sin(p.facing) * 0.85;
      m.ball.vx = p.vx;
      m.ball.vz = p.vz;
    }
  }

  // Tackles: an opponent sprinting into the carrier can win the ball.
  const c2 = m.players.find((p) => p.hasBall);
  if (c2) {
    for (const p of m.players) {
      if (p.team === c2.team || p.kickCooldown > 0) continue;
      if (dist(p.x, p.z, c2.x, c2.z) < 1.05 && p.speed > 5.5) {
        if (m.rnd() < dt * 2.2) {
          c2.hasBall = false;
          c2.kickCooldown = 0.5;
          p.hasBall = true;
          m.possessionTeam = p.team;
          m.ball.vx = p.vx * 0.6;
          m.ball.vz = p.vz * 0.6;
        }
      }
    }
  }

  // Ball physics (only when loose).
  if (!m.players.some((p) => p.hasBall)) {
    const damp = Math.exp(-0.55 * dt);
    m.ball.vx *= damp;
    m.ball.vz *= damp;
    m.ball.x += m.ball.vx * dt;
    m.ball.z += m.ball.vz * dt;
    // Side walls bounce.
    if (m.ball.z > PITCH_W / 2 - 0.4) { m.ball.z = PITCH_W / 2 - 0.4; m.ball.vz *= -0.55; }
    if (m.ball.z < -PITCH_W / 2 + 0.4) { m.ball.z = -PITCH_W / 2 + 0.4; m.ball.vz *= -0.55; }
    // Goal-line walls outside the mouth bounce; inside the mouth is a goal.
    if (m.ball.x > PITCH_L / 2 - 0.4) {
      if (Math.abs(m.ball.z) < GOAL_W / 2 - 0.2) {
        scoreGoal(m, 0);
        return;
      }
      m.ball.x = PITCH_L / 2 - 0.4; m.ball.vx *= -0.55;
    }
    if (m.ball.x < -PITCH_L / 2 + 0.4) {
      if (Math.abs(m.ball.z) < GOAL_W / 2 - 0.2) {
        scoreGoal(m, 1);
        return;
      }
      m.ball.x = -PITCH_L / 2 + 0.4; m.ball.vx *= -0.55;
    }
    // The ball can drift behind the line inside the goal mouth; catch it.
    if (m.ball.x > PITCH_L / 2 + 0.6) scoreGoal(m, 0);
    if (m.ball.x < -PITCH_L / 2 - 0.6) scoreGoal(m, 1);
  }
}

function scoreGoal(m, team) {
  const scorer = m.players.find((p) => p.hasBall && p.team === team)
    || nearestTo(m, team, m.ball.x, m.ball.z).player;
  m.score[team]++;
  const minute = Math.max(1, Math.ceil(m.clock / 60));
  m.scorers.push({ team, number: scorer ? scorer.number : 5, minute });
  m.lastGoal = { team, scorer: scorer ? scorer.number : 5 };
  m.state = 'goal';
  m.stateT = 0;
  m.ball.vx = 0; m.ball.vz = 0;
  m.events.push({ type: 'goal', team, clock: m.clock });
  for (const p of m.players) {
    p.hasBall = false;
    if (p.team === team) { p.anim.mode = 'celebrate'; p.anim.celebrateT = 3; }
    else p.anim.mode = 'idle';
  }
}

export function clockText(m) {
  const t = Math.min(MATCH_LEN, Math.floor(m.clock));
  const mm = String(Math.floor(t / 60)).padStart(2, '0');
  const ss = String(t % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function possessionPct(m) {
  const total = m.possessionTime[0] + m.possessionTime[1];
  if (total <= 0) return [50, 50];
  return [
    Math.round((m.possessionTime[0] / total) * 100),
    Math.round((m.possessionTime[1] / total) * 100),
  ];
}
