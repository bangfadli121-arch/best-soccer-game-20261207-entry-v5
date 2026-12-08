// NIGHT DERBY renderer v5 — rebuilt from the Opus/Astra spec.
// Warm night lighting (hemisphere 0.35, 4 corner spot rigs, one low-angle
// directional key for long shadows), a broadcast camera driven by the spec's
// framing formula (FOV 40, look height 1.05, dynamic zoom), and post:
// UnrealBloom (lamps/LED only) + FXAA + OutputPass.
// Two judgement calls, both toward the eFootball reference: the spec's
// distanceBack 8.0 + sideOffset 7.5 give ~22% screen height at the target,
// so the dynamic zoom's `d` is treated as the TOTAL camera distance (base
// 6.6m) — the nearest player then lands at 35-50%, which is the actual goal.
// Spot shadows run at 1024 (spec: 2048) so the software renderer stays usable;
// the directional key keeps the spec's 3072.

import * as THREE from 'three';
import { PITCH_L, PITCH_W, GOAL_W } from './sim.js';
import { buildStadium } from './stadium.js';
import { buildPlayerMesh, animatePlayerMesh } from './players.js';
import { ballTexture, blobTexture } from './textures.js';
import {
  EffectComposer, RenderPass, UnrealBloomPass, FXAAPass, OutputPass,
} from '../vendor/postprocessing.min.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class NightDerbyRenderer {
  constructor(container, sim, opts = {}) {
    this.sim = sim;
    this.lowfx = !!opts.lowfx;
    this.useBloom = opts.bloom !== false && !this.lowfx;
    this.renderer = new THREE.WebGLRenderer({ antialias: !this.lowfx, powerPreference: 'high-performance' });
    // Lowfx (software renderer): render at half resolution and let the
    // browser upscale the canvas — ~4x fewer pixels to shade per frame.
    this.resScale = this.lowfx ? 0.5 : 1;
    this.pixelRatio = this.lowfx ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(
      (container.clientWidth || 1280) * this.resScale / this.pixelRatio,
      (container.clientHeight || 720) * this.resScale / this.pixelRatio, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.shadowMap.enabled = !this.lowfx;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x060812);
    this.scene.fog = new THREE.FogExp2(0x070914, 0.012);

    this.camera = new THREE.PerspectiveCamera(40, 1280 / 720, 0.05, 180);
    this.camPos = V3(0, 2.6, 7);
    this.camTarget = V3(0, 1.05, 0);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);

    // ---- Lights: hemisphere base, 4 warm spot rigs, one low directional key.
    const hemi = new THREE.HemisphereLight(0x8fa8c8, 0x1d120b, 0.35);
    this.scene.add(hemi);
    // Warmer key than before (0xffc28a/2.4): deeper amber + a touch more
    // punch for the eFootball warm pools, without lifting the pitch white.
    this.keyLight = new THREE.DirectionalLight(0xffb168, 2.7);
    this.keyLight.castShadow = !this.lowfx;
    this.keyLight.shadow.mapSize.set(3072, 3072);
    this.keyLight.shadow.camera.left = -28;
    this.keyLight.shadow.camera.right = 28;
    this.keyLight.shadow.camera.top = 28;
    this.keyLight.shadow.camera.bottom = -28;
    this.keyLight.shadow.camera.near = 1;
    this.keyLight.shadow.camera.far = 90;
    this.keyLight.shadow.bias = -0.00015;
    this.keyLight.shadow.normalBias = 0.035;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);
    this.spots = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        // Intensity 220, not the spec's 950: with decay 1.2, 950 gives ~20x
        // at 25m and washes the pitch white. 220 gives warm pools of light.
        const spot = new THREE.SpotLight(0xffc98f, 240, 95, THREE.MathUtils.degToRad(32), 0.45, 1.2);
        spot.position.set(sx * (PITCH_L / 2 + 9), 18, sz * (PITCH_W / 2 + 9));
        spot.target.position.set(0, 0, 0);
        spot.castShadow = !this.lowfx;
        if (!this.lowfx) {
          spot.shadow.mapSize.set(1024, 1024);
          spot.shadow.bias = -0.00015;
          spot.shadow.normalBias = 0.035;
        }
        this.scene.add(spot);
        this.scene.add(spot.target);
        this.spots.push(spot);
      }
    }

    const stadium = buildStadium(this.scene, this.lowfx);
    this.updateBlades = stadium.updateBlades;

    // ---- Players + ball. ----
    // BALL_R = 0.11 m: a real ball is 22 cm across (player 1.78 m, ratio
    // ~1:8). The old 0.34 m (68 cm, ~3x real) read as a beach ball.
    const BALL_R = 0.11;
    this.ballR = BALL_R;
    this.playerMeshes = sim.players.map((p) => {
      const m = buildPlayerMesh(p);
      this.scene.add(m.group);
      return m;
    });
    const ballTex = ballTexture();
    this.ball = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_R, 24, 18),
      new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.6 }),
    );
    this.ball.castShadow = true;
    this.scene.add(this.ball);
    this.ballSpin = new THREE.Vector3();
    // Ball contact blob, scaled to the real ball (was 0.55x0.4 for the 0.34 ball).
    this.ballBlob = new THREE.Mesh(
      new THREE.PlaneGeometry(0.22, 0.16),
      new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, opacity: 0.28, depthWrite: false }),
    );
    this.ballBlob.rotation.x = -Math.PI / 2;
    this.ballBlob.position.y = 0.006;
    this.scene.add(this.ballBlob);

    // ---- Goal confetti. ----
    const confettiGeo = new THREE.BufferGeometry();
    this.confettiCount = 420;
    this.confettiPos = new Float32Array(this.confettiCount * 3);
    this.confettiVel = new Float32Array(this.confettiCount * 3);
    this.confettiCol = new Float32Array(this.confettiCount * 3);
    confettiGeo.setAttribute('position', new THREE.BufferAttribute(this.confettiPos, 3));
    confettiGeo.setAttribute('color', new THREE.BufferAttribute(this.confettiCol, 3));
    this.confetti = new THREE.Points(confettiGeo, new THREE.PointsMaterial({
      size: 0.16, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false,
    }));
    this.confetti.visible = false;
    this.confettiLife = 0;
    this.scene.add(this.confetti);

    // ---- Post: bloom (lamps/LED only) + FXAA + output. ----
    // The bloom mip chain runs at half resolution: a blur effect needs no
    // full-res targets, and it keeps the software renderer usable.
    if (this.useBloom) {
      const w = container.clientWidth || 1280, h = container.clientHeight || 720;
      const size = new THREE.Vector2(w, h);
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      const bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.32, 0.55, 0.78);
      this.composer.addPass(bloom);
      this.composer.addPass(new OutputPass());
      this.composer.addPass(new FXAAPass());
    }

    this.time = 0;
    this.frames = 0;
    this.goalFlash = 0;
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
  }

  burstConfetti(x, z) {
    const palette = [[0xd21f2e, 0], [0xf5f5f5, 0], [0xe8b400, 0], [0x1c5fd6, 0], [0xffd9a0, 0]];
    for (let i = 0; i < this.confettiCount; i++) {
      this.confettiPos[i * 3] = x + (Math.random() - 0.5) * 2;
      this.confettiPos[i * 3 + 1] = 1 + Math.random() * 2;
      this.confettiPos[i * 3 + 2] = z + (Math.random() - 0.5) * 2;
      const a = Math.random() * Math.PI * 2;
      const sp = 2 + Math.random() * 5;
      this.confettiVel[i * 3] = Math.cos(a) * sp;
      this.confettiVel[i * 3 + 1] = 3 + Math.random() * 6;
      this.confettiVel[i * 3 + 2] = Math.sin(a) * sp;
      const c = palette[(Math.random() * palette.length) | 0][0];
      this.confettiCol[i * 3] = ((c >> 16) & 255) / 255;
      this.confettiCol[i * 3 + 1] = ((c >> 8) & 255) / 255;
      this.confettiCol[i * 3 + 2] = (c & 255) / 255;
    }
    this.confetti.geometry.attributes.position.needsUpdate = true;
    this.confetti.geometry.attributes.color.needsUpdate = true;
    this.confetti.visible = true;
    this.confettiLife = 2.6;
  }

  resize(w, h) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w * this.resScale / this.pixelRatio, h * this.resScale / this.pixelRatio, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    if (this.composer) this.composer.setSize(w * this.resScale, h * this.resScale);
  }

  /** Broadcast framing for the current phase, from the spec's formula.
   *  screenFraction = height / (2 * d * tan(fov/2)); FOV 40, d = total distance.
   *  Returns {pos, target, fov}. */
  frameFor(phase) {
    const sim = this.sim;
    const b = sim.ball;
    if (phase === 'fulltime') {
      return { pos: V3(0, 15, 27), target: V3(0, 0.5, 0), fov: 50 };
    }
    if (phase === 'goal') {
      const scorer = sim.lastGoal
        ? sim.players.find((p) => p.team === sim.lastGoal.team && p.number === sim.lastGoal.scorer)
        : null;
      const cx = scorer ? (scorer.x + b.x) / 2 : b.x;
      const cz = scorer ? (scorer.z + b.z) / 2 : b.z;
      const dir = new THREE.Vector3(-0.62, 0, 0.78).normalize();
      const d = 7.0;
      return {
        pos: V3(clamp(cx + dir.x * d, -44, 44), 2.4, clamp(cz + dir.z * d, -22, 22)),
        target: V3(cx, 1.05, cz),
        fov: 40,
      };
    }
    // Play + kickoff: target = lerp(ball, carrier, 0.45) + attackDir * 1.8,
    // look height 1.05 (chest, never the ground).
    const carrier = sim.players.find((p) => p.hasBall) || null;
    const attackDir = carrier ? (carrier.team === 0 ? 1 : -1)
      : (sim.possessionTeam === 1 ? -1 : 1);
    let tx = b.x, tz = b.z;
    if (carrier) {
      tx = b.x + (carrier.x - b.x) * 0.45;
      tz = b.z + (carrier.z - b.z) * 0.45;
    }
    tx += attackDir * 1.8;
    // Dynamic zoom: speed pulls out, the nearest player to the ball pulls out.
    // (The spec's "nearestPlayerDistance" is the ball's nearest player — the
    // 3rd-nearest reading pushed the camera to d=10 at kickoff, ~24%.)
    const ballSpeed = Math.hypot(b.vx, b.vz);
    const nearest = sim.players.reduce((m, p) => Math.min(m, Math.hypot(p.x - b.x, p.z - b.z)), 99);
    const d = clamp(6.6 + clamp(ballSpeed * 0.18, 0, 3.0) + clamp(nearest * 0.25, 0, 2.0), 6.2, 12.5);
    // Camera sits behind the play (against the attack) and to the south side,
    // 2.4m up. `d` is the total distance to the target.
    const dir = new THREE.Vector3(-attackDir * 0.62, 0, 0.78).normalize();
    return {
      pos: V3(clamp(tx + dir.x * d, -44, 44), 2.4, clamp(tz + dir.z * d, -22, 22)),
      target: V3(tx, 1.05, tz),
      fov: 40,
    };
  }

  /** Screen-height fraction of the largest visible player (head to feet).
   *  Used by the playtest to check the 35-50% broadcast framing. */
  nearestPlayerFraction() {
    let best = 0;
    for (const p of this.sim.players) {
      this._v.set(p.x, 1.82, p.z).project(this.camera);
      if (this._v.z > 1 || Math.abs(this._v.x) > 1.05 || Math.abs(this._v.y) > 1.05) continue;
      this._v2.set(p.x, 0, p.z).project(this.camera);
      const frac = Math.abs(this._v2.y - this._v.y) / 2;
      if (frac > best) best = frac;
    }
    return best;
  }

  update(dt) {
    this.time += dt;
    this.frames++;
    const sim = this.sim;
    const phase = sim.state;

    // Sync player meshes.
    for (let i = 0; i < sim.players.length; i++) {
      const p = sim.players[i];
      const mesh = this.playerMeshes[i];
      mesh.group.position.set(p.x, 0, p.z);
      mesh.group.rotation.y = Math.atan2(Math.cos(p.facing), Math.sin(p.facing));
      animatePlayerMesh(mesh, p, this.time);
    }
    // Ball + spin + contact blob.
    this.ball.position.set(sim.ball.x, this.ballR, sim.ball.z);
    this.ballBlob.position.set(sim.ball.x, 0.006, sim.ball.z);
    const sp = Math.hypot(sim.ball.vx, sim.ball.vz);
    if (sp > 0.2) {
      const axis = new THREE.Vector3(-sim.ball.vz, 0, sim.ball.vx).normalize();
      this.ball.rotateOnWorldAxis(axis, (sp / this.ballR) * dt);
    }
    // Confetti physics.
    if (this.confetti.visible) {
      this.confettiLife -= dt;
      for (let i = 0; i < this.confettiCount; i++) {
        this.confettiVel[i * 3 + 1] -= 8.5 * dt;
        this.confettiPos[i * 3] += this.confettiVel[i * 3] * dt;
        this.confettiPos[i * 3 + 1] += this.confettiVel[i * 3 + 1] * dt;
        this.confettiPos[i * 3 + 2] += this.confettiVel[i * 3 + 2] * dt;
        if (this.confettiPos[i * 3 + 1] < 0.05) {
          this.confettiPos[i * 3 + 1] = 0.05;
          this.confettiVel[i * 3 + 1] = 0;
          this.confettiVel[i * 3] *= 0.9;
          this.confettiVel[i * 3 + 2] *= 0.9;
        }
      }
      this.confetti.geometry.attributes.position.needsUpdate = true;
      if (this.confettiLife <= 0) this.confetti.visible = false;
    }
    // Key light follows the ball so the long shadows stay in frame.
    this.keyLight.position.set(sim.ball.x - 28, 16, sim.ball.z - 18);
    this.keyLight.target.position.set(sim.ball.x, 0, sim.ball.z);
    this.keyLight.target.updateMatrixWorld();
    // Grass blades follow the action.
    if (this.updateBlades) this.updateBlades(this.camTarget.x, this.camTarget.z);
    // Camera: damped chase toward this phase's framing.
    const frame = this.frameFor(phase);
    const kPos = 1 - Math.exp(-dt * 3.2);
    const kTgt = 1 - Math.exp(-dt * 4.8);
    this.camPos.lerp(frame.pos, kPos);
    this.camTarget.lerp(frame.target, kTgt);
    if (Math.abs(this.camera.fov - frame.fov) > 0.05) {
      this.camera.fov += (frame.fov - this.camera.fov) * kPos;
      this.camera.updateProjectionMatrix();
    }
    // Tiny handheld shake while the goal banner is up.
    const shake = phase === 'goal' ? 0.05 : 0;
    this.camera.position.set(
      this.camPos.x + (shake ? (Math.random() - 0.5) * shake : 0),
      this.camPos.y + (shake ? (Math.random() - 0.5) * shake : 0),
      this.camPos.z,
    );
    this.camera.lookAt(this.camTarget);
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  stats() {
    const info = this.renderer.info;
    return { calls: info.render.calls, tris: info.render.triangles };
  }
}
