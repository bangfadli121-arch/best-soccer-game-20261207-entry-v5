// Procedural textures for NIGHT DERBY v5 — written from the Opus/Astra spec.
// All canvas-generated at runtime, no external requests. Each function returns
// a ready THREE.CanvasTexture.

import * as THREE from 'three';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- grass ----
// 2048 canvas: base #18391f, per-pixel noise +/-28, 18000 grass strokes,
// 10 mowing stripes. Repeat 8x5, anisotropy 16.
export function grassTexture() {
  const S = 2048;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rnd = mulberry(1337);
  ctx.fillStyle = '#18391f';
  ctx.fillRect(0, 0, S, S);
  // Mowing stripes (alternating light / dark bands).
  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.055)';
    ctx.fillRect(0, (i * S) / 10, S, S / 10);
  }
  // Per-pixel noise (small random rects).
  for (let i = 0; i < 26000; i++) {
    const v = rnd();
    const g = v < 0.5 ? 0 : 255;
    ctx.fillStyle = `rgba(${g},${g},${g},${0.02 + rnd() * 0.05})`;
    ctx.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 3, 1 + rnd() * 3);
  }
  // Grass strokes.
  for (let i = 0; i < 18000; i++) {
    const x = rnd() * S, y = rnd() * S;
    const len = 3 + rnd() * 9;
    const ang = -Math.PI / 2 + (rnd() - 0.5) * 0.9;
    const light = rnd() < 0.5;
    ctx.strokeStyle = light ? `rgba(120,190,110,${0.05 + rnd() * 0.13})` : `rgba(8,30,12,${0.05 + rnd() * 0.13})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(8, 5);
  t.anisotropy = 16;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Procedural normal map for the grass (1024, neutral + speckle).
export function grassNormalTexture() {
  const S = 1024;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rnd = mulberry(777);
  ctx.fillStyle = 'rgb(128,128,255)';
  ctx.fillRect(0, 0, S, S);
  const img = ctx.getImageData(0, 0, S, S);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = 128 + Math.floor((rnd() - 0.5) * 44);
    d[i + 1] = 128 + Math.floor((rnd() - 0.5) * 44);
    d[i + 2] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(8, 5);
  return t;
}

// --------------------------------------------------------------- jersey ----
// 512x512: base colour, 9000 cloth-noise particles (alpha <= 0.045),
// diagonal white lines alpha 0.10 every 42px, dark side panels 55px,
// back number bold 150px Arial white alpha 0.92 + black stroke at (256,285).
export function jerseyTexture(team, number) {
  const S = 512;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rnd = mulberry(900 + team * 31 + (number || 0));
  const base = team === 0 ? '#b00018' : '#0a2a6b';
  const dark = team === 0 ? '#7d0012' : '#071d4d';
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);
  // Cloth noise.
  for (let i = 0; i < 9000; i++) {
    const v = rnd() < 0.5;
    ctx.fillStyle = v ? `rgba(255,255,255,${rnd() * 0.045})` : `rgba(0,0,0,${rnd() * 0.045})`;
    ctx.fillRect(rnd() * S, rnd() * S, 1.5, 1.5);
  }
  // Diagonal pinstripes.
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 3;
  for (let x = -S; x < S * 2; x += 42) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + S * 0.35, S);
    ctx.stroke();
  }
  // Dark side panels.
  ctx.fillStyle = dark;
  ctx.fillRect(0, 0, 55, S);
  ctx.fillRect(S - 55, 0, 55, S);
  // Back number.
  if (number) {
    ctx.font = 'bold 150px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText(String(number), 256, 285);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText(String(number), 256, 285);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------ crowd mass ----
// 1024x256 ribbon: dark gradient, muted palette blobs (6500, 1-3.5px),
// dark seat bands every 34px, downscaled to 256x64 and upscaled again
// for a manual blur — the crowd must read as a mass, never sharp dots.
export function crowdTexture() {
  const W = 1024, H = 256;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const rnd = mulberry(4242);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#101018');
  g.addColorStop(1, '#050507');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const palette = ['#5a2a26', '#8a8378', '#232c3d', '#1a1a1a', '#4a3826', '#3d2f2a', '#2e2a33', '#6b5a44'];
  for (let i = 0; i < 6500; i++) {
    ctx.fillStyle = palette[Math.floor(rnd() * palette.length)];
    ctx.globalAlpha = 0.35 + rnd() * 0.5;
    const r = 1 + rnd() * 2.5;
    ctx.beginPath();
    ctx.arc(rnd() * W, rnd() * H, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Dark seat bands.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  for (let y = 0; y < H; y += 34) ctx.fillRect(0, y, W, 5);
  // Manual blur: downscale then upscale.
  const small = makeCanvas(256, 64);
  const sctx = small.getContext('2d');
  sctx.drawImage(c, 0, 0, 256, 64);
  ctx.clearRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(small, 0, 0, W, H);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

// ------------------------------------------------------------------ LED ----
// 1024x128: solid red #b00000, white scan lines alpha 0.05 every 4px,
// white bold 56px Arial text.
export function ledTexture(text) {
  const W = 1024, H = 128;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#b00000';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 56px Arial';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, W / 2, H / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------------ skin ----
// Skin with life: base tone + soft vertical gradient (lit top, warmer
// shadowed bottom) + fine noise + a few faint blotches, so arms/legs/face
// stop reading as one flat plastic orange. 128x128, seeded per tone.
export function skinTexture(hex) {
  const S = 128;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const base = `#${hex.toString(16).padStart(6, '0')}`;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);
  const rnd = mulberry(hex * 31 + 7);
  // Soft vertical gradient: lighter toward the top, deeper/warmer at bottom.
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, 'rgba(255,235,210,0.16)');
  g.addColorStop(0.55, 'rgba(255,235,210,0.02)');
  g.addColorStop(1, 'rgba(90,40,15,0.20)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  // Faint blotches (slightly darker / redder patches).
  for (let i = 0; i < 26; i++) {
    const x = rnd() * S, y = rnd() * S, r = 6 + rnd() * 16;
    const bg = ctx.createRadialGradient(x, y, 0, x, y, r);
    const dark = rnd() < 0.5;
    bg.addColorStop(0, dark ? 'rgba(80,35,10,0.07)' : 'rgba(255,220,180,0.07)');
    bg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  // Fine grain so flat light does not look airbrushed.
  for (let i = 0; i < 2600; i++) {
    const v = rnd() < 0.5;
    ctx.fillStyle = v ? `rgba(255,255,255,${rnd() * 0.05})` : `rgba(0,0,0,${rnd() * 0.05})`;
    ctx.fillRect(rnd() * S, rnd() * S, 1.5, 1.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ----------------------------------------------------------------- ball ----
// Panelled ball: white with dark pentagons + team-colour accents.
export function ballTexture() {
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f4f2ea';
  ctx.fillRect(0, 0, S, S);
  const rnd = mulberry(99);
  for (let i = 0; i < 14; i++) {
    const x = rnd() * S, y = rnd() * S, r = 14 + rnd() * 16;
    ctx.fillStyle = i % 3 === 0 ? '#b00018' : '#151515';
    ctx.beginPath();
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 - Math.PI / 2;
      const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo(rnd() * S, rnd() * S);
    ctx.lineTo(rnd() * S, rnd() * S);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ------------------------------------------------------- glow + blob + net --
export function glowTexture() {
  const S = 128;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,225,170,0.9)');
  g.addColorStop(0.4, 'rgba(255,200,120,0.35)');
  g.addColorStop(1, 'rgba(255,200,120,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return new THREE.CanvasTexture(c);
}

// Cheap radial contact shadow.
export function blobTexture() {
  const S = 128;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.85)');
  g.addColorStop(0.6, 'rgba(0,0,0,0.4)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return new THREE.CanvasTexture(c);
}

export function netTexture() {
  const S = 128;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= S; i += 16) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(S, i); ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Sock stripes: white with team-colour bands.
export function sockTexture(team) {
  const S = 128;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rnd = mulberry(555 + team);
  ctx.fillStyle = '#f2f0ea';
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = team === 0 ? '#b00018' : '#0a2a6b';
  ctx.fillRect(0, 20, S, 14);
  ctx.fillRect(0, 84, S, 14);
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  for (let i = 0; i < 300; i++) ctx.fillRect(rnd() * S, rnd() * S, 1.5, 1.5);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
