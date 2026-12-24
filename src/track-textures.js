// Procedural high-craft CanvasTextures for E2 Kart Rally (Pixar-style sunlit circuit). No external assets.
import * as THREE from 'three';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function finish(c, { repeat = true, anisotropy = 8, srgb = true } = {}) {
  const tex = new THREE.CanvasTexture(c);
  if (repeat) { tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping; }
  tex.anisotropy = anisotropy;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function speckle(ctx, w, h, count, colors, rand, minS = 1, maxS = 2.0, alpha = 1) {
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = alpha;
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[(rand() * colors.length) | 0];
    const s = minS + rand() * (maxS - minS);
    ctx.fillRect(rand() * w, rand() * h, s, s);
  }
  ctx.globalAlpha = prev;
}

// Rich warm-slate Pixar tarmac: fine subtle grain, darker rubber grooves, crisp painted lines.
// u across road (0 = left edge, 1 = right edge), v along the road.
export function makeAsphaltTexture() {
  const W = 512, H = 512;
  const [c, ctx] = canvas(W, H);
  const rand = rng(107);

  // Clean rich charcoal-slate base (not washed-out grey)
  const base = ctx.createLinearGradient(0, 0, W, 0);
  base.addColorStop(0.0, '#2e3340');
  base.addColorStop(0.08, '#383e4d');
  base.addColorStop(0.5, '#3e4556');
  base.addColorStop(0.92, '#383e4d');
  base.addColorStop(1.0, '#2e3340');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);

  // Subtle macro variation patches (very soft, no blotchy look)
  for (let i = 0; i < 36; i++) {
    const x = rand() * W, y = rand() * H, r = 35 + rand() * 80;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const dark = rand() < 0.52;
    g.addColorStop(0, dark ? 'rgba(20,24,34,0.14)' : 'rgba(110,120,145,0.08)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Fine longitudinal aggregate brushing (gives gorgeous sense of speed)
  ctx.globalAlpha = 0.09;
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = rand() < 0.5 ? '#1c202a' : '#6c748a';
    const x = rand() * W, y = rand() * H, lh = 12 + rand() * 38;
    ctx.fillRect(x, y, 1.2, lh);
  }
  ctx.globalAlpha = 1;

  // Fine mineral grain — subtle so NO polka-dot speckles!
  speckle(ctx, W, H, 12000, ['#2c313d', '#353b4a', '#485062', '#525a6e', '#262b36'], rand, 0.8, 1.6, 0.55);

  // Subtle rubberized racing grooves (left & right lanes)
  for (const cx of [0.30, 0.70]) {
    const g = ctx.createLinearGradient(W * (cx - 0.14), 0, W * (cx + 0.14), 0);
    g.addColorStop(0, 'rgba(18,20,28,0)');
    g.addColorStop(0.5, 'rgba(18,20,28,0.28)');
    g.addColorStop(1, 'rgba(18,20,28,0)');
    ctx.fillStyle = g;
    ctx.fillRect(W * (cx - 0.14), 0, W * 0.28, H);
  }

  // Slight outer edge darkening where curb meets road
  const edgeL = ctx.createLinearGradient(0, 0, W * 0.07, 0);
  edgeL.addColorStop(0, 'rgba(12,15,22,0.55)');
  edgeL.addColorStop(1, 'rgba(12,15,22,0)');
  ctx.fillStyle = edgeL; ctx.fillRect(0, 0, W * 0.07, H);
  const edgeR = ctx.createLinearGradient(W, 0, W * 0.93, 0);
  edgeR.addColorStop(0, 'rgba(12,15,22,0.55)');
  edgeR.addColorStop(1, 'rgba(12,15,22,0)');
  ctx.fillStyle = edgeR; ctx.fillRect(W * 0.93, 0, W * 0.07, H);

  // Crisp painted white edge lines with subtle blue outer accent
  ctx.fillStyle = 'rgba(40,145,255,0.45)';
  ctx.fillRect(W * 0.022, 0, W * 0.012, H);
  ctx.fillRect(W * 0.966, 0, W * 0.012, H);
  ctx.fillStyle = '#f8f9fc';
  ctx.fillRect(W * 0.036, 0, W * 0.024, H);
  ctx.fillRect(W * 0.940, 0, W * 0.024, H);

  // Warm golden dashed centre line (clean rounded dashes)
  ctx.fillStyle = '#ffd447';
  for (let y = 0; y < H; y += 256) {
    ctx.beginPath();
    ctx.roundRect(W * 0.5 - 5.5, y + 34, 11, 154, 4);
    ctx.fill();
  }

  // Faint white lane guide dashes
  ctx.fillStyle = 'rgba(248,250,255,0.28)';
  for (const lx of [0.27, 0.73]) {
    for (let y = 0; y < H; y += 256) {
      ctx.beginPath();
      ctx.roundRect(W * lx - 2.5, y + 148, 5, 68, 2);
      ctx.fill();
    }
  }

  return finish(c, { anisotropy: 16 });
}

// Companion roughness map for asphalt: worn rubber grooves catch warm golden-hour sheen!
export function makeAsphaltRoughnessTexture() {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = rng(211);
  // Base medium-matte asphalt (~0.78 -> 199)
  ctx.fillStyle = '#c7c7c7';
  ctx.fillRect(0, 0, W, H);
  // Subtle glossy rubber grooves (~0.56 -> 142)
  for (const cx of [0.30, 0.70]) {
    const g = ctx.createLinearGradient(W * (cx - 0.14), 0, W * (cx + 0.14), 0);
    g.addColorStop(0, 'rgba(142,142,142,0)');
    g.addColorStop(0.5, 'rgba(142,142,142,0.72)');
    g.addColorStop(1, 'rgba(142,142,142,0)');
    ctx.fillStyle = g;
    ctx.fillRect(W * (cx - 0.14), 0, W * 0.28, H);
  }
  speckle(ctx, W, H, 6000, ['#9c9c9c', '#d4d4d4', '#b0b0b0', '#e0e0e0'], rand, 1, 2, 0.4);
  // Painted edge lines slightly smoother
  ctx.fillStyle = '#888888';
  ctx.fillRect(W * 0.036, 0, W * 0.024, H);
  ctx.fillRect(W * 0.940, 0, W * 0.024, H);
  return finish(c, { anisotropy: 8, srgb: false });
}

// Crisp red/white rumble strip with molded groove shading & subtle tire scuffs
export function makeCurbTexture() {
  const [c, ctx] = canvas(128, 256);
  const rand = rng(55);
  // Red block
  const rg = ctx.createLinearGradient(0, 0, 128, 0);
  rg.addColorStop(0, '#c61f24'); rg.addColorStop(0.5, '#f43638'); rg.addColorStop(1, '#c61f24');
  ctx.fillStyle = rg; ctx.fillRect(0, 0, 128, 128);
  // Cream-white block
  const wg = ctx.createLinearGradient(0, 0, 128, 0);
  wg.addColorStop(0, '#e3e6ea'); wg.addColorStop(0.5, '#ffffff'); wg.addColorStop(1, '#dfe3e8');
  ctx.fillStyle = wg; ctx.fillRect(0, 128, 128, 128);
  // Rumble grooves
  ctx.fillStyle = 'rgba(0,0,0,0.09)';
  for (let y = 8; y < 256; y += 32) ctx.fillRect(0, y, 128, 4);
  // Crisp block seam
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(0, 126, 128, 4);
  ctx.fillRect(0, 253, 128, 3);
  // Subtle rubber scuff marks
  speckle(ctx, 128, 256, 300, ['#1a1a20'], rand, 2, 5, 0.08);
  // Bevel highlight on outer edges
  const bev = ctx.createLinearGradient(0, 0, 128, 0);
  bev.addColorStop(0, 'rgba(0,0,0,0.28)');
  bev.addColorStop(0.16, 'rgba(255,255,255,0.16)');
  bev.addColorStop(0.5, 'rgba(255,255,255,0.04)');
  bev.addColorStop(0.84, 'rgba(255,255,255,0.14)');
  bev.addColorStop(1, 'rgba(0,0,0,0.26)');
  ctx.fillStyle = bev; ctx.fillRect(0, 0, 128, 256);
  return finish(c, { anisotropy: 16 });
}

// Lush Pixar meadow grass with sunlit stripes and tiny clover/flower flecks
export function makeGrassTexture() {
  const W = 512, H = 512;
  const [c, ctx] = canvas(W, H);
  const rand = rng(23);
  ctx.fillStyle = '#4fb336';
  ctx.fillRect(0, 0, W, H);
  // Soft mowing bands
  ctx.fillStyle = 'rgba(195,255,110,0.13)';
  ctx.fillRect(0, 0, W, H * 0.5);
  // Organic lush patches
  for (let i = 0; i < 45; i++) {
    const x = rand() * W, y = rand() * H, r = 24 + rand() * 58;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rand() < 0.5 ? 'rgba(130,220,70,0.22)' : 'rgba(42,135,34,0.2)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Directional grass blade strokes
  for (let i = 0; i < 4500; i++) {
    ctx.fillStyle = ['#3f9a2b', '#62c842', '#7be054', '#4da833', '#92e864'][(rand() * 5) | 0];
    const x = rand() * W, y = rand() * H;
    ctx.fillRect(x, y, 1.5 + rand() * 1.5, 4 + rand() * 6);
  }
  // Tiny sunlit wildflowers
  for (let i = 0; i < 55; i++) {
    ctx.fillStyle = ['#fff480', '#ffffff', '#ff9ec4', '#ffd04d'][(rand() * 4) | 0];
    ctx.beginPath();
    ctx.arc(rand() * W, rand() * H, 1.8 + rand() * 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  return finish(c, { anisotropy: 16 });
}

export function makeSandTexture() {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = rng(31);
  ctx.fillStyle = '#f2d493'; ctx.fillRect(0, 0, W, H);
  speckle(ctx, W, H, 5000, ['#e5c078', '#fae2ae', '#d9b46c', '#f5dca4'], rand, 1, 2.2, 0.7);
  return finish(c);
}

export function makeConcreteTexture() {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = rng(41);
  ctx.fillStyle = '#d3d5dc'; ctx.fillRect(0, 0, W, H);
  speckle(ctx, W, H, 3500, ['#bfc3cc', '#e2e4ea', '#b2b7c2'], rand, 1, 2, 0.55);
  ctx.strokeStyle = 'rgba(70,76,92,0.28)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(W, 2); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(0, 4, W, 3);
  return finish(c);
}

// Premium glossy E2 Kart Rally sponsor boards
export function makeBarrierTexture() {
  const W = 1024, H = 128;
  const [c, ctx] = canvas(W, H);
  const panels = [
    { bg1: '#0d47a1', bg2: '#2196f3', fg: '#ffffff', stroke: '#0a2558', text: 'E2 KART', stripe: '#ffd54f' },
    { bg1: '#ff6d00', bg2: '#ffca28', fg: '#ffffff', stroke: '#7a2a00', text: 'RALLY!', stripe: '#ff1744' },
    { bg1: '#b71c1c', bg2: '#ff3d47', fg: '#fff59d', stroke: '#4a0707', text: 'E2 TURBO', stripe: '#ffffff' },
    { bg1: '#eef4ff', bg2: '#ffffff', fg: '#1565c0', stroke: '#b3d4fc', text: '★ GO! ★', stripe: '#00bcd4' },
  ];
  const pw = W / panels.length;
  panels.forEach((p, i) => {
    const x0 = i * pw;
    const grd = ctx.createLinearGradient(x0, 0, x0, H);
    grd.addColorStop(0, p.bg2); grd.addColorStop(1, p.bg1);
    ctx.fillStyle = grd;
    ctx.fillRect(x0, 0, pw, H);

    // Dynamic diagonal speed stripe accent
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, 0, pw, H); ctx.clip();
    ctx.fillStyle = p.stripe;
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.moveTo(x0 - 20, H); ctx.lineTo(x0 + 36, 0); ctx.lineTo(x0 + 68, 0); ctx.lineTo(x0 + 12, H);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x0 + pw - 50, H); ctx.lineTo(x0 + pw + 6, 0); ctx.lineTo(x0 + pw + 32, 0); ctx.lineTo(x0 + pw - 24, H);
    ctx.closePath(); ctx.fill();
    // Glossy top sheen band
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x0, 0, pw, H * 0.34);
    ctx.restore();

    // Metallic top/bottom rails
    ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fillRect(x0, 0, pw, 9);
    ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(x0, H - 12, pw, 12);

    // Crisp bold lettering with generous panel padding
    ctx.font = 'italic 900 44px "Lilita One", "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 7; ctx.strokeStyle = p.stroke;
    ctx.strokeText(p.text, x0 + pw / 2, H / 2 + 3);
    ctx.fillStyle = p.fg;
    ctx.fillText(p.text, x0 + pw / 2, H / 2 + 3);

    // Divider post seam
    ctx.fillStyle = 'rgba(10,14,24,0.45)'; ctx.fillRect(x0, 0, 5, H);
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(x0 + 5, 0, 2, H);
  });
  return finish(c, { anisotropy: 16 });
}

// Bridge parapet: tropical ocean-blue, pearl-white & warm gold trim
export function makeRailTexture() {
  const W = 256, H = 64;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = '#f8fbff'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#0288d1';
  for (let x = -H; x < W + H; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, H); ctx.lineTo(x + 30, H); ctx.lineTo(x + 30 + H, 0); ctx.lineTo(x + H, 0);
    ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#ffd54f'; ctx.fillRect(0, 0, W, 7);
  ctx.fillStyle = '#b0bec5'; ctx.fillRect(0, H - 8, W, 8);
  return finish(c);
}

// Boost pad: electric glowing turquoise -> golden-yellow plasma chevrons!
export function makeBoostTexture() {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const bg = ctx.createLinearGradient(0, 0, W, 0);
  bg.addColorStop(0, '#0056d2');
  bg.addColorStop(0.25, '#00e5ff');
  bg.addColorStop(0.5, '#fff59d');
  bg.addColorStop(0.75, '#00e5ff');
  bg.addColorStop(1, '#0056d2');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

  for (let k = 0; k < 2; k++) {
    const y0 = k * 128;
    // Glow shadow behind chevron
    ctx.fillStyle = '#ff9100';
    ctx.beginPath();
    ctx.moveTo(24, y0 + 104); ctx.lineTo(128, y0 + 22); ctx.lineTo(232, y0 + 104);
    ctx.lineTo(232, y0 + 132); ctx.lineTo(128, y0 + 50); ctx.lineTo(24, y0 + 132);
    ctx.closePath(); ctx.fill();
    // Bright white-gold inner chevron
    ctx.fillStyle = '#fffff0';
    ctx.beginPath();
    ctx.moveTo(32, y0 + 96); ctx.lineTo(128, y0 + 28); ctx.lineTo(224, y0 + 96);
    ctx.lineTo(224, y0 + 118); ctx.lineTo(128, y0 + 50); ctx.lineTo(32, y0 + 118);
    ctx.closePath(); ctx.fill();
  }
  // Carbon side housing rails
  ctx.fillStyle = '#182235';
  ctx.fillRect(0, 0, 14, H);
  ctx.fillRect(W - 14, 0, 14, H);
  ctx.fillStyle = '#00e5ff';
  for (let y = 16; y < H; y += 32) {
    ctx.beginPath(); ctx.arc(7, y, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(W - 7, y, 3.5, 0, Math.PI * 2); ctx.fill();
  }
  return finish(c, { anisotropy: 16 });
}

// Jump ramp top: sleek vibrant cobalt/white chevron launch pad with glowing golden arrow
export function makeRampTexture() {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  for (let i = 0; i < 8; i++) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    if (i % 2) { g.addColorStop(0, '#00b0ff'); g.addColorStop(1, '#1565c0'); }
    else { g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#cbe7ff'); }
    ctx.fillStyle = g;
    ctx.fillRect(i * 32, 0, 32, H);
  }
  ctx.fillStyle = '#ffea00';
  ctx.strokeStyle = '#0e1a38'; ctx.lineWidth = 8; ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(128, 18); ctx.lineTo(214, 120); ctx.lineTo(164, 120); ctx.lineTo(164, 236);
  ctx.lineTo(92, 236); ctx.lineTo(92, 120); ctx.lineTo(42, 120); ctx.closePath();
  ctx.fill(); ctx.stroke();
  return finish(c, { repeat: false, anisotropy: 16 });
}

export function makeCheckerTexture(cols = 8, rows = 2) {
  const S = 32;
  const [c, ctx] = canvas(cols * S, rows * S);
  for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) {
    ctx.fillStyle = (x + y) % 2 ? '#161822' : '#fcfcfd';
    ctx.fillRect(x * S, y * S, S, S);
  }
  const t = finish(c, { anisotropy: 16 });
  t.magFilter = THREE.LinearFilter;
  return t;
}

// Stadium marquee banner with gold trim, checkered ends & glowing marquee bulbs
export function makeBannerTexture(title) {
  const W = 1024, H = 160;
  const [c, ctx] = canvas(W, H);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#1e2c72');
  g.addColorStop(0.5, '#d62839');
  g.addColorStop(1, '#8c1220');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  // Diagonal racing gloss
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.beginPath(); ctx.moveTo(120, 0); ctx.lineTo(480, 0); ctx.lineTo(360, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();

  // Checkered end caps
  const S = 20;
  for (const x0 of [0, W - 100]) for (let x = 0; x < 5; x++) for (let y = 0; y < 8; y++) {
    ctx.fillStyle = (x + y) % 2 ? '#12151f' : '#ffffff';
    ctx.fillRect(x0 + x * S, y * S, S, S);
  }
  // Gold metallic borders
  const gold = ctx.createLinearGradient(0, 0, W, 0);
  gold.addColorStop(0, '#ffd54f'); gold.addColorStop(0.5, '#fff59d'); gold.addColorStop(1, '#ffb300');
  ctx.fillStyle = gold;
  ctx.fillRect(100, 0, W - 200, 12);
  ctx.fillRect(100, H - 12, W - 200, 12);
  // Marquee light bulbs
  for (let x = 128; x < W - 120; x += 48) {
    for (const y of [6, H - 6]) {
      ctx.fillStyle = '#fffde7';
      ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  // Bold glowing title
  ctx.font = 'italic 900 84px "Lilita One", "Arial Black", Impact, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(0,0,0,0.65)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 5;
  ctx.lineWidth = 14; ctx.strokeStyle = '#14122b';
  ctx.strokeText(title, W / 2, H / 2 + 4);
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  const tg = ctx.createLinearGradient(0, 30, 0, H - 30);
  tg.addColorStop(0, '#fff9c4'); tg.addColorStop(0.55, '#ffd54f'); tg.addColorStop(1, '#ff8f00');
  ctx.fillStyle = tg;
  ctx.fillText(title, W / 2, H / 2 + 4);
  return finish(c, { repeat: false, anisotropy: 16 });
}

// Sharp-corner apex chevron sign (super readable gameplay signifier!)
export function makeChevronSignTexture() {
  const W = 256, H = 128;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = '#161b2e'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#ffd43b';
  for (let k = -1; k < 3; k++) {
    const x = k * 100 + 24;
    ctx.beginPath();
    ctx.moveTo(x, 12); ctx.lineTo(x + 48, 12); ctx.lineTo(x + 88, H / 2);
    ctx.lineTo(x + 48, H - 12); ctx.lineTo(x, H - 12); ctx.lineTo(x + 40, H / 2);
    ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 8; ctx.strokeRect(4, 4, W - 8, H - 8);
  return finish(c, { repeat: false, anisotropy: 8 });
}

// Hot air balloon striped E2 canvas texture
export function makeBalloonTexture(c1 = '#ff4757', c2 = '#ffd23f', c3 = '#ffffff') {
  const W = 512, H = 256;
  const [c, ctx] = canvas(W, H);
  const cols = [c1, c2, c3, c2];
  const sw = W / 8;
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = cols[i % cols.length];
    ctx.fillRect(i * sw, 0, sw, H);
  }
  // Equatorial gold ribbon + E2 badges
  ctx.fillStyle = '#18224a';
  ctx.fillRect(0, H * 0.42, W, H * 0.16);
  ctx.fillStyle = '#ffd54f';
  ctx.fillRect(0, H * 0.40, W, 6);
  ctx.fillRect(0, H * 0.58, W, 6);
  ctx.font = 'italic 900 32px "Lilita One", "Arial Black", sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 4; i++) ctx.fillText('E2', (i + 0.5) * (W / 4), H * 0.5);
  return finish(c, { repeat: true, anisotropy: 4 });
}

// Beach umbrella radial stripe texture
export function makeUmbrellaTexture(c1 = '#ff4757', c2 = '#ffffff') {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const cx = W / 2, cy = H / 2;
  for (let i = 0; i < 12; i++) {
    const a0 = (i / 12) * Math.PI * 2, a1 = ((i + 1) / 12) * Math.PI * 2;
    ctx.fillStyle = i % 2 ? c2 : c1;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, W * 0.52, a0, a1); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#ffd54f';
  ctx.beginPath(); ctx.arc(cx, cy, 18, 0, Math.PI * 2); ctx.fill();
  return finish(c, { repeat: false, anisotropy: 4 });
}

// Grandstand front fascia banner (track-specific name!)
export function makeGrandstandBannerTexture(trackName = 'PALM COVE') {
  const W = 1024, H = 128;
  const [c, ctx] = canvas(W, H);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#123880'); g.addColorStop(1, '#091b47');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#ffd54f';
  ctx.fillRect(0, 0, W, 10); ctx.fillRect(0, H - 10, W, 10);
  ctx.font = 'italic 900 48px "Lilita One", "Arial Black", sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`E2 KART RALLY  ★  ${String(trackName).toUpperCase()}  ★  GO!`, W / 2, H / 2 + 2);
  return finish(c, { repeat: true, anisotropy: 8 });
}

// Stand canopy stripes
export function makeStripeTexture(a = '#ffffff', b = '#e8322f', n = 8) {
  const [c, ctx] = canvas(256, 32);
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = i % 2 ? b : a;
    ctx.fillRect(i * 256 / n, 0, 256 / n, 32);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  ctx.fillRect(0, 26, 256, 6);
  return finish(c);
}

// Stylized Pixar skyscraper facade with warm sunlit / glowing night windows!
export function makeSkyscraperTexture(theme = 'sunset', seed = 1) {
  const W = 256, H = 512;
  const [c, ctx] = canvas(W, H);
  const rand = rng(seed * 97 + 13);
  const night = theme === 'night';
  const base = night ? ['#181c42', '#221c4c', '#152548'][seed % 3] : ['#4c3b68', '#68446c', '#3c4a75', '#87546e'][seed % 4];
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, base);
  g.addColorStop(1, night ? '#0e1026' : '#2a2240');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Subtle vertical pilasters
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (let x = 0; x < W; x += 64) ctx.fillRect(x, 0, 8, H);
  // Window grid
  const cols = 6, rows = 14;
  const padX = 10, padY = 10;
  const cw = (W - padX * 2) / cols, ch = (H - 36) / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const lit = rand() < (night ? 0.62 : 0.45);
      if (lit) {
        if (night) ctx.fillStyle = ['#64f0ff', '#ff80e5', '#ffe680', '#9f85ff'][(rand() * 4) | 0];
        else ctx.fillStyle = ['#ffe28a', '#ffb86b', '#fff4cc', '#ff8fa8'][(rand() * 4) | 0];
      } else {
        ctx.fillStyle = night ? 'rgba(30,38,78,0.65)' : 'rgba(255,210,170,0.16)';
      }
      ctx.beginPath();
      ctx.roundRect(padX + col * cw + 4, 18 + r * ch + 4, cw - 8, ch - 8, 3);
      ctx.fill();
    }
  }
  // Glowing rooftop accent band
  ctx.fillStyle = night ? (seed % 2 ? '#00e5ff' : '#ff4fd8') : '#ffd54f';
  ctx.fillRect(0, 0, W, 8);
  return finish(c, { repeat: false, anisotropy: 4 });
}

// Giant trackside E2 billboard
export function makeBillboardTexture(title = 'E2 KART RALLY', sub = 'TURBO CIRCUIT', theme = 'day', idx = 0) {
  const W = 512, H = 256;
  const [c, ctx] = canvas(W, H);
  const palettes = {
    day:    [['#0d47a1', '#29b6f6'], ['#d62839', '#ff981f'], ['#1b5e20', '#69f0ae']],
    sunset: [['#4a148c', '#ff6e40'], ['#880e4f', '#ffd54f'], ['#1a237e', '#ff80ab']],
    night:  [['#0c0f38', '#00e5ff'], ['#240b4c', '#ff4fd8'], ['#091e42', '#a855f7']],
  };
  const pair = (palettes[theme] || palettes.day)[idx % 3];
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, pair[0]); g.addColorStop(1, pair[1]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // Diagonal sheen stripes
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath(); ctx.moveTo(40, H); ctx.lineTo(140, 0); ctx.lineTo(220, 0); ctx.lineTo(120, H); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(280, H); ctx.lineTo(380, 0); ctx.lineTo(420, 0); ctx.lineTo(320, H); ctx.closePath(); ctx.fill();
  // Frame
  ctx.strokeStyle = theme === 'night' ? '#00e5ff' : '#ffd54f';
  ctx.lineWidth = 14; ctx.strokeRect(7, 7, W - 14, H - 14);
  // Text
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.font = 'italic 900 58px "Lilita One", "Arial Black", sans-serif';
  ctx.lineWidth = 10; ctx.strokeStyle = '#121028';
  ctx.strokeText(title, W / 2, H * 0.44);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(title, W / 2, H * 0.44);
  ctx.font = '900 28px "Nunito", "Arial Black", sans-serif';
  ctx.fillStyle = theme === 'night' ? '#ffe680' : '#fff59d';
  ctx.fillText(sub, W / 2, H * 0.72);
  return finish(c, { repeat: false, anisotropy: 8 });
}

// Striped paddock festival tent canopy
export function makeTentTexture(c1 = '#ff4757', c2 = '#fffef8') {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const cx = W / 2, cy = H / 2;
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2, a1 = ((i + 1) / 8) * Math.PI * 2;
    ctx.fillStyle = i % 2 ? c2 : c1;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, W * 0.72, a0, a1); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#ffd54f';
  ctx.beginPath(); ctx.arc(cx, cy, 22, 0, Math.PI * 2); ctx.fill();
  return finish(c, { repeat: false, anisotropy: 4 });
}

