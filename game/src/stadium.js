// The night stadium for NIGHT DERBY v5 — rebuilt from the Opus/Astra spec.
// Grass is a 105x68 segmented plane with a 2048 procedural texture + normal
// map; markings are thin white meshes; the crowd is a blurred ribbon texture
// plus muted instanced silhouettes (never sharp individual people); the LED
// boards are solid red with emissive text; grass blades only near the camera.

import * as THREE from 'three';
import { PITCH_L, PITCH_W, GOAL_W, GOAL_D } from './sim.js';
import {
  grassTexture, grassNormalTexture, crowdTexture, ledTexture,
  netTexture, glowTexture,
} from './textures.js';

const CONCRETE = 0x17191f;
const CONCRETE_DARK = 0x101218;

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function box(w, h, d, color, opts = {}) {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0.02, ...opts }),
  );
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** One stand bank: tiered concrete + crowd-mass ribbon planes that face the
 *  pitch (aimed with lookAt, no fragile Euler math) + muted silhouettes. */
function buildStand(scene, crowdMat, side, silhouettes) {
  const long = side === 'north' || side === 'south';
  const sign = side === 'north' || side === 'west' ? -1 : 1;
  const group = new THREE.Group();

  const length = long ? PITCH_L + 26 : PITCH_W + 12;
  const depth = long ? 13 : 9;
  const tiers = long ? 3 : 2;
  const tierH = 2.6;
  const tierD = depth / tiers;
  const baseDist = long ? PITCH_W / 2 + 3.4 : PITCH_L / 2 + 3.4;

  for (let i = 0; i < tiers; i++) {
    const w = long ? length : tierD;
    const d = long ? tierD : length;
    const t = box(w, tierH, d, i % 2 ? CONCRETE : CONCRETE_DARK);
    if (long) t.position.set(0, tierH * (i + 0.5), sign * (baseDist + tierD * i + tierD / 2));
    else t.position.set(sign * (baseDist + tierD * i + tierD / 2), tierH * (i + 0.5), 0);
    group.add(t);
    // Crowd mass: a blurred ribbon plane on the tier's front slope.
    const crowd = new THREE.Mesh(
      new THREE.PlaneGeometry(length - 2, tierD * 1.15),
      crowdMat,
    );
    if (long) crowd.position.set(0, tierH * (i + 1) + 0.1, sign * (baseDist + tierD * i + tierD * 0.3));
    else crowd.position.set(sign * (baseDist + tierD * i + tierD * 0.3), tierH * (i + 1) + 0.1, 0);
    crowd.lookAt(0, tierH * (i + 1) * 0.35, 0);
    group.add(crowd);
  }
  // Roof lip.
  const roof = box(long ? length : 1.2, 0.7, long ? 1.2 : length, 0x0b0d12);
  if (long) roof.position.set(0, tierH * tiers + 0.6, sign * (baseDist + depth));
  else roof.position.set(sign * (baseDist + depth), tierH * tiers + 0.6, 0);
  group.add(roof);

  // Near silhouettes: small muted capsules scattered on the tier slopes.
  const rnd = mulberry(side === 'north' ? 11 : side === 'south' ? 22 : side === 'west' ? 33 : 44);
  const palette = [0x5a2a26, 0x8a8378, 0x232c3d, 0x1a1a1a, 0x4a3826, 0x3d2f2a, 0x2e2a33, 0x6b5a44];
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  for (let i = 0; i < 150; i++) {
    const tier = (rnd() * tiers) | 0;
    const along = (rnd() - 0.5) * (length - 4);
    const y = tierH * (tier + 1) + 0.35;
    const dist = baseDist + tierD * tier + tierD * 0.45;
    if (long) dummy.position.set(along, y, sign * dist);
    else dummy.position.set(sign * dist, y, along);
    dummy.rotation.set(0, rnd() * Math.PI, (rnd() - 0.5) * 0.12);
    dummy.updateMatrix();
    silhouettes.setMatrixAt(silhouettes.userData.next++, dummy.matrix);
    silhouettes.setColorAt(silhouettes.userData.next - 1, col.setHex(palette[(rnd() * palette.length) | 0]));
  }

  scene.add(group);
}

/** One goal: white posts, crossbar, net box. `atX` is the goal-line x. */
function buildGoal(scene, atX) {
  const g = new THREE.Group();
  const postMat = new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.35, metalness: 0.1 });
  const postR = 0.07;
  const height = 2.44;
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(postR, postR, height, 10), postMat);
    post.position.set(0, height / 2, s * GOAL_W / 2);
    post.castShadow = true;
    g.add(post);
  }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(postR, postR, GOAL_W + postR * 2, 10), postMat);
  bar.rotation.x = Math.PI / 2;
  bar.position.set(0, height, 0);
  bar.castShadow = true;
  g.add(bar);
  const netTex = netTexture();
  netTex.repeat.set(4, 2);
  const netMat = new THREE.MeshBasicMaterial({
    map: netTex, transparent: true, side: THREE.DoubleSide, depthWrite: false, opacity: 0.85,
  });
  const dir = atX > 0 ? 1 : -1;
  const back = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_W, height), netMat);
  back.position.set(dir * GOAL_D, height / 2, 0);
  back.rotation.y = Math.PI / 2;
  g.add(back);
  for (const s of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_D, height), netMat);
    side.position.set(dir * GOAL_D / 2, height / 2, s * GOAL_W / 2);
    side.rotation.y = s > 0 ? 0 : Math.PI;
    g.add(side);
  }
  const top = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_D, GOAL_W), netMat);
  top.rotation.x = -Math.PI / 2;
  top.rotation.z = Math.PI / 2;
  top.position.set(dir * GOAL_D / 2, height, 0);
  g.add(top);
  g.position.set(atX, 0, 0);
  scene.add(g);
}

/** Pitch markings as thin white meshes (y 0.012, opacity 0.92). */
function buildMarkings(scene) {
  const mat = new THREE.MeshBasicMaterial({ color: 0xe8e8dc, transparent: true, opacity: 0.92 });
  const g = new THREE.Group();
  const strip = (w, d, x, z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.012, z);
    g.add(m);
  };
  const L = PITCH_L, W = PITCH_W;
  strip(L, 0.12, 0, -W / 2); strip(L, 0.12, 0, W / 2);
  strip(0.12, W, -L / 2, 0); strip(0.12, W, L / 2, 0);
  strip(0.12, W, 0, 0); // halfway line
  const circle = new THREE.Mesh(new THREE.RingGeometry(9.15, 9.27, 48), mat);
  circle.rotation.x = -Math.PI / 2;
  circle.position.y = 0.012;
  g.add(circle);
  for (const s of [-1, 1]) {
    const gx = s * L / 2;
    const dir = -s;
    // Penalty box: 16.5 deep, 40.32 wide (outline).
    const px = gx + dir * 16.5 / 2;
    strip(16.5, 0.12, px, -20.16); strip(16.5, 0.12, px, 20.16);
    strip(0.12, 40.32, gx + dir * 16.5, 0);
    // Six-yard box: 5.5 deep, 18.32 wide.
    const sx = gx + dir * 5.5 / 2;
    strip(5.5, 0.12, sx, -9.16); strip(5.5, 0.12, sx, 9.16);
    strip(0.12, 18.32, gx + dir * 5.5, 0);
    // Penalty spot.
    const spot = new THREE.Mesh(new THREE.CircleGeometry(0.12, 12), mat);
    spot.rotation.x = -Math.PI / 2;
    spot.position.set(gx + dir * 11, 0.012, 0);
    g.add(spot);
  }
  const spotC = new THREE.Mesh(new THREE.CircleGeometry(0.12, 12), mat);
  spotC.rotation.x = -Math.PI / 2;
  spotC.position.set(0, 0.012, 0);
  g.add(spotC);
  scene.add(g);
}

/** LED boards ringing the pitch: 12x0.9x0.08, solid red, emissive text. */
function buildLedBoards(scene) {
  const texts = ['RIMBA FC  •  GARUDA FC', 'MAKE.FUN  •  NIGHT DERBY'];
  const mkBoard = (text) => {
    const tex = ledTexture(text);
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(12, 0.9, 0.08),
      new THREE.MeshStandardMaterial({
        map: tex, emissive: 0xff1515, emissiveMap: tex, emissiveIntensity: 1.35, roughness: 0.4,
      }),
    );
    m.position.y = 0.45;
    return m;
  };
  for (const s of [-1, 1]) {
    for (let i = -2; i <= 2; i++) {
      const b = mkBoard(texts[(i + 2) % 2]);
      b.position.set(i * 12.4, 0.45, s * (PITCH_W / 2 + 2.2));
      scene.add(b);
    }
    for (let i = -1; i <= 1; i++) {
      const b = mkBoard(texts[(i + 1) % 2]);
      b.rotation.y = Math.PI / 2;
      b.position.set(s * (PITCH_L / 2 + 2.2), 0.45, i * 12.4);
      scene.add(b);
    }
  }
}

/** Four corner floodlight towers with warm glow sprites (visual rigs only;
 *  the actual SpotLights live in render.js). */
function buildFloodlights(scene) {
  const glowTex = glowTexture();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x23262e, roughness: 0.8, metalness: 0.4 });
  const panelMat = new THREE.MeshBasicMaterial({ color: 0xfff2cf, toneMapped: false });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * (PITCH_L / 2 + 9);
      const z = sz * (PITCH_W / 2 + 9);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 17, 8), poleMat);
      pole.position.set(x, 8.5, z);
      pole.castShadow = true;
      scene.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.6, 0.5), poleMat);
      head.position.set(x - sx * 0.6, 17.4, z - sz * 0.6);
      head.lookAt(0, 0, 0);
      scene.add(head);
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 1.3), panelMat);
      panel.position.copy(head.position);
      panel.lookAt(0, 0, 0);
      panel.translateZ(0.28);
      scene.add(panel);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, transparent: true, opacity: 0.55, depthWrite: false,
        blending: THREE.AdditiveBlending,
      }));
      glow.scale.set(11, 11, 1);
      glow.position.copy(head.position);
      scene.add(glow);
    }
  }
}

/** Grass blades near the camera only: one InstancedMesh over a 24x16m patch
 *  that snaps to the action. Returns an updater. Hidden in lowfx (the
 *  software-renderer fallback) where transparent blades are pure cost. */
function buildGrassBlades(scene, lowfx) {
  const COUNT = 4000;
  const geo = new THREE.ConeGeometry(0.02, 0.07, 3);
  geo.translate(0, 0.035, 0);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, transparent: true, opacity: 0.5 });
  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
  const rnd = mulberry(31337);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  for (let i = 0; i < COUNT; i++) {
    dummy.position.set((rnd() - 0.5) * 24, 0, (rnd() - 0.5) * 16);
    dummy.rotation.y = rnd() * Math.PI;
    const s = 0.5 + rnd() * 0.8; // height 0.035..0.09
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    col.setHex(0x1e4d24).offsetHSL(0, 0, (rnd() - 0.5) * 0.06);
    mesh.setColorAt(i, col);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.visible = !lowfx;
  scene.add(mesh);
  return (cx, cz) => {
    // Snap to a 0.5m grid so the patch does not swim while the camera moves.
    mesh.position.set(Math.round(cx * 2) / 2, 0, Math.round(cz * 2) / 2);
  };
}

export function buildStadium(scene, lowfx = false) {
  // Pitch: 105x68 segmented grass with texture + procedural normal map.
  // (Material color stays white: the map carries the colour. Multiplying the
  // spec's 0x234b27 tint over the #18391f map would turn the grass black.)
  const grassTex = grassTexture();
  const pitch = new THREE.Mesh(
    new THREE.PlaneGeometry(105, 68, 128, 80),
    new THREE.MeshStandardMaterial({
      map: grassTex, normalMap: grassNormalTexture(), normalScale: new THREE.Vector2(0.18, 0.18),
      roughness: 0.96, metalness: 0,
    }),
  );
  pitch.rotation.x = -Math.PI / 2;
  pitch.receiveShadow = true;
  scene.add(pitch);
  // Dark apron beyond the pitch so the frame never shows void.
  const apron = new THREE.Mesh(
    new THREE.PlaneGeometry(220, 220),
    new THREE.MeshStandardMaterial({ color: 0x0a0d08, roughness: 1 }),
  );
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.08;
  apron.receiveShadow = true;
  scene.add(apron);

  buildMarkings(scene);
  buildGoal(scene, -PITCH_L / 2);
  buildGoal(scene, PITCH_L / 2);

  const crowdTex = crowdTexture();
  const crowdMat = new THREE.MeshBasicMaterial({ map: crowdTex, side: THREE.DoubleSide });
  const crowdTex2 = crowdTexture();
  crowdTex2.repeat.x = 2;
  const crowdMat2 = new THREE.MeshBasicMaterial({ map: crowdTex2, side: THREE.DoubleSide });
  // One shared InstancedMesh for all near silhouettes (4 banks x 220).
  const silhouettes = new THREE.InstancedMesh(
    new THREE.CapsuleGeometry(0.08, 0.22, 2, 4),
    new THREE.MeshStandardMaterial({ roughness: 0.9, transparent: true, opacity: 0.75 }),
    600,
  );
  silhouettes.userData.next = 0;
  silhouettes.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  scene.add(silhouettes);
  buildStand(scene, crowdMat, 'north', silhouettes);
  buildStand(scene, crowdMat2, 'south', silhouettes);
  buildStand(scene, crowdMat, 'west', silhouettes);
  buildStand(scene, crowdMat2, 'east', silhouettes);
  silhouettes.instanceMatrix.needsUpdate = true;
  if (silhouettes.instanceColor) silhouettes.instanceColor.needsUpdate = true;

  buildLedBoards(scene);
  buildFloodlights(scene);
  const updateBlades = buildGrassBlades(scene, lowfx);
  return { updateBlades };
}
