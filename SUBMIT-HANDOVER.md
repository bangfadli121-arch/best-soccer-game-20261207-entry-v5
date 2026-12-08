# SUBMIT HANDOVER — Best Soccer Game v5 "NIGHT DERBY"

Competition: `best-soccer-game-20261207-1600` ("Make the best soccer game", $100, 50 places)
Deadline: **8 December 2026 23:00 WIB** (16:00 UTC)
Repo: https://github.com/bangfadli121-arch/best-soccer-game-20261207-entry-v5
Kit: `~/workspace/makefun/best-soccer-game-20261207-1600/kit/` (do NOT re-download, do NOT follow `curl | tar` advice)

## What it is

NIGHT DERBY — night 5v5, RIMBA FC (red) vs GARUDA FC (blue), 2-minute match,
2D sim decoupled from the WebGL render, Three.js vendored locally (zero
external requests), TV score bug, GOOOL! banner + confetti, full-time panel
with stats, WASD/arrows + Space kick + P pause + R restart.

Rebuilt from zero after fadli rejected v1–v4 (players read as dolls, skirt
shorts, wide/distant camera). This version follows the Opus 5.5 + GPT-6.2
Astra design spec (joint-oriented players, broadcast camera formula, warm
night lighting, crowd as blurred mass). All code was written fresh by the
builder; the AI answers were used as design guidance only, nothing was
pasted or copied from them.

## Playtest (final run, 8 Dec ~15:43 WIB): 23/23 PASS, 0 console/page errors

- Page loads, HUD scorebug, clock advances (6.45 -> 8.85)
- Ball moves; WASD registers (input.x=1) and moves the player 0.0 -> 7.4
  in 1 sim-second; Space registers (kick flag) and launches the ball at 14.9
- P pauses (clock frozen), R restarts (clock 1.50, score 0-0)
- Renderer draws (59 calls / 46,318 tris on lowfx page)
- Goal scenario: banner + 1-0; full-time scenario: panel + 2-0
- Fast mode reaches full-time live (final score 0-1)
- Nearest player 43% of screen height on the frozen kickoff shot (spec: 35-50%)
- 4 screenshots, each <= 256 KiB; zero external requests
- Sim balance, 100 seeds AI vs AI: RIMBA 81 - 84 GARUDA (165 goals, diff 3)

## Screenshots (entry/screenshots/, taken by the playtest)

- 1-kickoff.jpg (94 KiB) — 0-0, 00:00, frozen kickoff
- 2-play.jpg (96 KiB) — 1-0, 00:30, midfield duel
- 3-goal.jpg (131 KiB) — GOOOL! banner + scorer celebrating at the goal
- 4-fulltime.jpg (86 KiB) — full-time panel, 2-0

## Spec decisions worth knowing (deviations from Opus/Astra, all deliberate)

- Camera: the spec's distanceBack 8.0 + sideOffset 7.5 give ~22% screen
  height at the target, so the dynamic zoom `d` is the TOTAL camera distance
  (base 6.6m after tuning; nearest player measured 43% on kickoff).
- Floodlight spots: spec intensity 950 with decay 1.2 washes the pitch white
  (~20x at 25m); set to 220 for warm light pools.
- Spot shadows at 1024 (spec: 2048) so the software renderer stays usable;
  the directional key keeps the spec's 3072.
- The spec's leg numbers put the ankle 8cm underground (hips 0.92, thigh
  pivot -0.15, knee -0.43, boot -0.43); thigh pivot -0.05 / boot -0.40 so the
  sole sits on the grass.
- Grass material color stays white (the map carries the colour); multiplying
  the spec's 0x234b27 tint over the #18391f map would turn the grass black.
- Dynamic zoom uses the BALL's nearest player distance (the 3rd-nearest
  reading pushed the camera to d=10 at kickoff).
- Bloom runs at half resolution (blur needs no full-res targets); lowfx
  renders at half resolution with the canvas upscaled, and hides grass blades.
- Goal-scenario hold is stateT=-8 (screenshot-only): the capture itself
  consumes several 1s-capped frames on the software renderer, and -3 expired
  before the frame was taken. Real goals still celebrate 3s.

## Known remaining gaps (honest)

- Players are clearly human at broadcast distance (head+hair, trapezoid
  jersey with number, two-leg shorts, socks, boots) but faces are blank by
  design (two eye dots + nose only) and arms are capsule-simple up close.
- Mid-ground grass reads slightly flat on the play shot; stripes + noise are
  there but subtle at distance.
- Full-quality rendering is slow on SwiftShader (~0.3 fps); on a real GPU it
  is a normal Three.js scene. The playtest's interaction checks run on
  `?lowfx=1` for that reason; screenshots are full quality.

## Builder sessions (usage MUST be re-queried from muse.db before bundle)

- This session (v5 builder): `fce2f4c1-06ed-4a6b-a889-1e9e1887dbe6`
  (the session that wrote every file in this repo; re-query its
  `agent.agent_message_token_usage` rows — one row per session, with
  `created_at` — before running the kit bundle).

## Submit

DO NOT submit without fadli's explicit word. When he says yes, bundle with
the kit CLI (`~/workspace/makefun/best-soccer-game-20261207-1600/kit/<slug>-kit/cli/makefun.mjs`),
run `makefun check` locally (must be 0 failed), then submit.
