// Articulated footballer meshes for NIGHT DERBY v5 — rebuilt from the
// Opus/Astra spec. Joint-oriented hierarchy, all pivots AT the joint:
//   PlayerGroup -> hips (y 0.92) -> torso -> neck -> head
//   hips -> shoulder -> elbow -> hand ; hips -> thigh -> knee -> boot
// Limbs are CapsuleGeometry. Shorts are TWO separate boxes (anti-skirt).
// One spec inconsistency was fixed: the spec's leg numbers (hips 0.92,
// thigh pivot -0.15, knee -0.43, boot -0.43) put the ankle 8cm underground,
// so the thigh pivot is -0.05 and the boot -0.40, leaving the sole on the grass.

import * as THREE from 'three';
import { jerseyTexture, blobTexture, sockTexture, skinTexture } from './textures.js';

export const TEAM_STYLE = [
  { // RIMBA FC — red
    shorts: '#f2f2f2', boots: '#161616', name: 'RIMBA FC',
  },
  { // GARUDA FC — blue
    shorts: '#16233f', boots: '#c8102e', name: 'GARUDA FC',
  },
];

const BLOB_TEX = blobTexture();

function std(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.04, ...opts });
}

function shadowed(mesh) {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// Capsule whose TOTAL length (cylinder + two hemispheres) is `len`.
function capsule(r, len, mat, radial = 10) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, len - 2 * r), 4, radial), mat);
  return shadowed(m);
}

// Trapezoid torso: shoulders 0.46 wide, waist 0.30, depth 0.17 -> 0.13,
// height 0.62. Built from a box whose bottom vertices are scaled in.
function trapezoidTorso(mats) {
  const geo = new THREE.BoxGeometry(0.46, 0.62, 0.17);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) < 0) {
      pos.setX(i, pos.getX(i) * (0.30 / 0.46));
      pos.setZ(i, pos.getZ(i) * (0.13 / 0.17));
    }
  }
  geo.computeVertexNormals();
  return shadowed(new THREE.Mesh(geo, mats));
}

/**
 * Build one footballer. Returns { group, joints }.
 * The model faces +z locally; the renderer rotates the group so +z matches
 * the sim facing direction.
 */
export function buildPlayerMesh(player) {
  const style = TEAM_STYLE[player.team];
  // Skin: textured (two-tone + grain) instead of one flat plastic colour,
  // slightly less rough so the warm key light gives a soft sheen, not chalk.
  const skin = new THREE.MeshStandardMaterial({
    map: skinTexture(player.skin), roughness: 0.62, metalness: 0.02,
  });
  const hairMat = std(player.hair, { roughness: 0.9 });
  const jerseyBack = new THREE.MeshStandardMaterial({
    map: jerseyTexture(player.team, player.number), roughness: 0.78, metalness: 0.04,
  });
  const jerseyPlain = new THREE.MeshStandardMaterial({
    map: jerseyTexture(player.team, 0), roughness: 0.78, metalness: 0.04,
  });
  // Box face order: +x, -x, +y, -y, +z (chest), -z (back, number).
  const torsoMats = [jerseyPlain, jerseyPlain, jerseyPlain, jerseyPlain, jerseyPlain, jerseyBack];
  const shortsMat = std(style.shorts, { roughness: 0.9 });
  const darkSeamMat = std('#111111', { roughness: 0.95 });
  const socksMat = new THREE.MeshStandardMaterial({
    map: sockTexture(player.team), roughness: 0.7, metalness: 0.04,
  });
  const bootsMat = std(style.boots, { roughness: 0.42, metalness: 0.12 });
  const eyeMat = std('#14100c', { roughness: 0.4 });

  const group = new THREE.Group();
  const joints = {};

  // Contact shadow blob (cheap, stays on the ground with the player).
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(0.7, 0.38),
    new THREE.MeshBasicMaterial({ map: BLOB_TEX, transparent: true, opacity: 0.28, depthWrite: false }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.006;
  group.add(blob);

  // ---- Hips group: the root of the whole body, y 0.92 ----
  const hips = new THREE.Group();
  hips.position.y = 0.92;
  group.add(hips);
  joints.hips = hips;

  // ---- Torso (trapezoid), neck, head ----
  const torso = new THREE.Group();
  torso.position.y = 0.28;
  hips.add(torso);
  joints.torso = torso;
  torso.add(trapezoidTorso(torsoMats));

  const neck = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.057, 0.06, 0.09, 12), skin));
  neck.position.y = 0.35; // 0.63 rel hips
  torso.add(neck);

  const headG = new THREE.Group();
  headG.position.y = 0.50; // 0.78 rel hips
  torso.add(headG);
  joints.head = headG;
  const skull = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 16), skin));
  skull.scale.set(0.78, 1.08, 0.88); // oval, not a ball
  headG.add(skull);
  // Hair cap over the top/back of the skull.
  const hair = shadowed(new THREE.Mesh(
    new THREE.SphereGeometry(0.122, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.48), hairMat));
  hair.position.set(0, 0.035, -0.01);
  hair.rotation.x = -0.15;
  headG.add(hair);
  // Nose + two dark eye dots — direction, no face detail.
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.045, 0.035), skin);
  nose.position.set(0, -0.01, 0.108);
  headG.add(nose);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), eyeMat);
    eye.position.set(s * 0.038, 0.015, 0.10);
    headG.add(eye);
    // Eyebrow: thin dark bar above each eye, slight angle.
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.008, 0.012), eyeMat);
    brow.position.set(s * 0.038, 0.045, 0.102);
    brow.rotation.z = s * -0.12;
    headG.add(brow);
  }
  // Mouth: thin dark line under the nose.
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.007, 0.01), eyeMat);
  mouth.position.set(0, -0.055, 0.10);
  headG.add(mouth);

  // ---- Arms: shoulder pivot -> sleeve -> elbow pivot -> forearm -> hand ----
  function buildArm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.28, 0.22, 0); // y 0.50 rel hips
    torso.add(shoulder);
    const upper = capsule(0.062, 0.31, jerseyPlain); // short sleeve
    upper.position.y = -0.155;
    shoulder.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.31;
    shoulder.add(elbow);
    const fore = capsule(0.05, 0.28, skin);
    fore.position.y = -0.14;
    elbow.add(fore);
    const hand = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), skin));
    hand.position.y = -0.32;
    elbow.add(hand);
    shoulder.rotation.z = side * -0.08;
    return { shoulder, elbow };
  }
  const armL = buildArm(-1);
  const armR = buildArm(1);
  joints.shoulderL = armL.shoulder; joints.elbowL = armL.elbow;
  joints.shoulderR = armR.shoulder; joints.elbowR = armR.elbow;

  // ---- Shorts: waistband + TWO separate legs (the anti-skirt fix) ----
  const waist = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.10, 0.15), shortsMat));
  waist.position.y = -0.08;
  hips.add(waist);
  for (const s of [-1, 1]) {
    const leg = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.22, 0.14), shortsMat));
    leg.position.set(s * 0.085, -0.11, 0);
    leg.rotation.z = s * -0.04;
    hips.add(leg);
  }
  // Dark slit between the shorts legs so the gap reads from behind.
  const slit = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.20, 0.10), darkSeamMat);
  slit.position.set(0, -0.11, 0);
  hips.add(slit);

  // ---- Legs: hip pivot -> thigh -> knee pivot -> shin + sock -> boot ----
  function buildLeg(side) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.095, -0.05, 0);
    hips.add(hip);
    const thigh = capsule(0.087, 0.43, skin);
    thigh.position.y = -0.215;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.43;
    hip.add(knee);
    const kneeBall = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), skin));
    knee.add(kneeBall);
    const shin = capsule(0.072, 0.42, skin);
    shin.position.y = -0.21;
    knee.add(shin);
    // Long striped sock over the lower shin.
    const sock = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.068, 0.30, 12), socksMat));
    sock.position.y = -0.27;
    knee.add(sock);
    const boot = new THREE.Group();
    boot.position.y = -0.40;
    knee.add(boot);
    const shoe = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.065, 0.26), bootsMat));
    shoe.position.set(0, 0, 0.055); // elongated forward, like a cleat
    boot.add(shoe);
    return { hip, knee };
  }
  const legL = buildLeg(-1);
  const legR = buildLeg(1);
  joints.hipL = legL.hip; joints.kneeL = legL.knee;
  joints.hipR = legR.hip; joints.kneeR = legR.knee;

  joints.root = group;
  return { group, joints };
}

/** Drive one player's joints from its sim state. `t` is wall time in seconds.
 *  Rotation sign: forward is +z local, so a NEGATIVE rotation.x swings a limb
 *  forward and a POSITIVE one swings it back; knee flexion is positive. */
export function animatePlayerMesh(mesh, player, t) {
  const j = mesh.joints;
  const speedN = Math.min(1, player.speed / 8);
  const phase = player.runPhase;
  const mode = player.anim.mode;

  if (mode === 'celebrate') {
    const bounce = Math.abs(Math.sin(t * 5)) * 0.16;
    j.hips.position.y = 0.92 + bounce;
    j.shoulderL.rotation.x = -2.5;
    j.shoulderR.rotation.x = -2.5;
    j.shoulderL.rotation.z = -0.5;
    j.shoulderR.rotation.z = 0.5;
    j.elbowL.rotation.x = -0.3;
    j.elbowR.rotation.x = -0.3;
    j.hipL.rotation.x = -0.15;
    j.hipR.rotation.x = 0.1;
    j.kneeL.rotation.x = 0.2;
    j.kneeR.rotation.x = 0.15;
    j.torso.rotation.x = -0.06;
    return;
  }

  if (mode === 'kick' && player.anim.kickT > 0) {
    // Right leg: wind back, then whip forward through the ball.
    const k = 1 - player.anim.kickT / 0.45; // 0..1 through the swing
    const swing = k < 0.35 ? 0.9 * (k / 0.35) : 0.9 - 1.5 * ((k - 0.35) / 0.65);
    j.hipR.rotation.x = swing;
    j.kneeR.rotation.x = k < 0.35 ? 0.5 : 0.12;
    j.hipL.rotation.x = 0.12;
    j.kneeL.rotation.x = 0.35;
    j.shoulderL.rotation.x = -0.9;
    j.shoulderR.rotation.x = 0.7;
    j.shoulderL.rotation.z = -0.9;
    j.shoulderR.rotation.z = 0.9;
    j.torso.rotation.x = 0.14;
    j.hips.position.y = 0.92;
    return;
  }

  if (mode === 'run' && speedN > 0.15) {
    const s = Math.sin(phase);
    j.hips.position.y = 0.92 + Math.abs(s) * 0.035;
    j.hipL.rotation.x = -s * 0.55;
    j.hipR.rotation.x = s * 0.55;
    j.kneeL.rotation.x = Math.max(0, s) * 0.75;
    j.kneeR.rotation.x = Math.max(0, -s) * 0.75;
    j.shoulderL.rotation.x = s * 0.5; // counter-swing
    j.shoulderR.rotation.x = -s * 0.5;
    j.elbowL.rotation.x = -0.5;
    j.elbowR.rotation.x = -0.5;
    j.shoulderL.rotation.z = -0.12;
    j.shoulderR.rotation.z = 0.12;
    j.torso.rotation.x = 0.10 + speedN * 0.07; // lean 6-10 deg into the run
    j.head.rotation.x = -0.05; // head stays level
    return;
  }

  // Idle: one foot 5cm forward, torso leaning 3 deg, breathing.
  const breathe = Math.sin(t * 1.8 + player.idx * 1.3);
  j.hips.position.y = 0.92 + breathe * 0.003;
  j.torso.rotation.x = 0.05;
  j.hipL.rotation.x = -0.12;
  j.hipR.rotation.x = 0.06;
  j.kneeL.rotation.x = 0.06;
  j.kneeR.rotation.x = 0.06;
  j.shoulderL.rotation.x = breathe * 0.03;
  j.shoulderR.rotation.x = -breathe * 0.03;
  j.shoulderL.rotation.z = -0.08;
  j.shoulderR.rotation.z = 0.08;
  j.elbowL.rotation.x = -0.15;
  j.elbowR.rotation.x = -0.15;
  j.head.rotation.x = 0;
}
