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

// Rich 2048px ULTRA Pixar tarmac: razor-sharp mineral aggregate, darker rubber grooves, hairline cracks, edge gravel & crisp painted lines.
// u across road (0 = left edge, 1 = right edge), v along the road.
export function makeAsphaltTexture() {
  const W = 2048, H = 2048;
  const [c, ctx] = canvas(W, H);
  const rand = rng(107);

  const base = ctx.createLinearGradient(0, 0, W, 0);
  base.addColorStop(0.0, '#272c38');
  base.addColorStop(0.08, '#343a49');
  base.addColorStop(0.5, '#3d4456');
  base.addColorStop(0.92, '#343a49');
  base.addColorStop(1.0, '#272c38');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);

  // Subtle longitudinal elliptical tire-wear streaks (ZERO circular puddles!)
  for (let i = 0; i < 42; i++) {
    const x = rand() * W, y = rand() * H, r = 46 + rand() * 88;
    const dark = rand() < 0.58;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(0.32, 2.8);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, dark ? 'rgba(18,22,32,0.11)' : 'rgba(116,126,152,0.06)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  }

  // Fine longitudinal brushed aggregate
  ctx.globalAlpha = 0.08;
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = rand() < 0.5 ? '#1a1e28' : '#7a849e';
    const x = rand() * W, y = rand() * H, lh = 44 + rand() * 140;
    ctx.fillRect(x, y, 2.0, lh);
  }
  ctx.globalAlpha = 1;

  // Fine low-contrast mineral aggregate micro-grain (ZERO white dandruff dots!)
  speckle(ctx, W, H, 45000, ['#2a2f39', '#323743', '#3b404e', '#404654', '#252932'], rand, 1.0, 1.6, 0.42);

  // Subtle hairline tar cracks (clean & realistic, never mud-gouged!)
  ctx.strokeStyle = 'rgba(15, 17, 25, 0.16)';
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  for (let k = 0; k < 6; k++) {
    let x = 180 + rand() * (W - 360), y = rand() * H;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let s = 0; s < 8; s++) {
      x += (rand() - 0.5) * 70; y += 44 + rand() * 78;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Dusty gravel blend + strong contact AO along outer edges
  for (const [x0, dir] of [[0, 1], [W, -1]]) {
    const eg = ctx.createLinearGradient(x0, 0, x0 + dir * 112, 0);
    eg.addColorStop(0, 'rgba(116, 102, 78, 0.30)');
    eg.addColorStop(1, 'rgba(116, 102, 78, 0)');
    ctx.fillStyle = eg;
    ctx.fillRect(dir > 0 ? 0 : W - 112, 0, 112, H);
  }

  // Rubberized racing grooves
  for (const cx of [0.30, 0.70]) {
    const g = ctx.createLinearGradient(W * (cx - 0.14), 0, W * (cx + 0.14), 0);
    g.addColorStop(0, 'rgba(14,16,24,0)');
    g.addColorStop(0.5, 'rgba(14,16,24,0.36)');
    g.addColorStop(1, 'rgba(14,16,24,0)');
    ctx.fillStyle = g;
    ctx.fillRect(W * (cx - 0.14), 0, W * 0.28, H);
  }

  // Strong curb-base ambient occlusion darkening
  const edgeL = ctx.createLinearGradient(0, 0, W * 0.08, 0);
  edgeL.addColorStop(0, 'rgba(8,10,18,0.68)');
  edgeL.addColorStop(1, 'rgba(8,10,18,0)');
  ctx.fillStyle = edgeL; ctx.fillRect(0, 0, W * 0.08, H);
  const edgeR = ctx.createLinearGradient(W, 0, W * 0.92, 0);
  edgeR.addColorStop(0, 'rgba(8,10,18,0.68)');
  edgeR.addColorStop(1, 'rgba(8,10,18,0)');
  ctx.fillStyle = edgeR; ctx.fillRect(W * 0.92, 0, W * 0.08, H);

  // Subtle pre-line weather speckles BEFORE painted lines so yellow dashes stay 100% spotless!
  speckle(ctx, W, H, 3000, ['#343946'], rand, 1.0, 2.0, 0.18);

  // Crisp painted edge lines with subtle blue accent
  ctx.fillStyle = 'rgba(40,145,255,0.48)';
  ctx.fillRect(W * 0.022, 0, W * 0.012, H);
  ctx.fillRect(W * 0.966, 0, W * 0.012, H);
  ctx.fillStyle = '#f8f9fc';
  ctx.fillRect(W * 0.036, 0, W * 0.024, H);
  ctx.fillRect(W * 0.940, 0, W * 0.024, H);

  // Warm golden dashed centre line
  ctx.fillStyle = '#ffd447';
  for (let y = 0; y < H; y += 1024) {
    ctx.beginPath();
    ctx.roundRect(W * 0.5 - 22, y + 136, 44, 616, 16);
    ctx.fill();
  }

  // Faint white lane guide dashes
  ctx.fillStyle = 'rgba(248,250,255,0.28)';
  for (const lx of [0.27, 0.73]) {
    for (let y = 0; y < H; y += 1024) {
      ctx.beginPath();
      ctx.roundRect(W * lx - 10, y + 592, 20, 272, 8);
      ctx.fill();
    }
  }

  return finish(c, { anisotropy: 16 });
}

// Companion 1024px roughness map for asphalt: satin worn rubber grooves, zero oily disco puddles!
export function makeAsphaltRoughnessTexture() {
  const W = 1024, H = 1024;
  const [c, ctx] = canvas(W, H);
  const rand = rng(211);
  // Base matte-satin asphalt (~0.84 -> 214)
  ctx.fillStyle = '#d6d6d6';
  ctx.fillRect(0, 0, W, H);
  // Subtle longitudinal tire-wear roughness streaks (ZERO circular puddles on curved bridges!)
  for (let i = 0; i < 28; i++) {
    const x = rand() * W, y = rand() * H, r = 42 + rand() * 84;
    const smooth = rand() < 0.48;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(0.32, 2.8);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, smooth ? 'rgba(186,186,186,0.42)' : 'rgba(232,232,232,0.30)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  }
  // Subtle matte-satin tire racing grooves (~0.77 -> 196, ZERO grazing white glare wash!)
  for (const cx of [0.30, 0.70]) {
    const g = ctx.createLinearGradient(W * (cx - 0.14), 0, W * (cx + 0.14), 0);
    g.addColorStop(0, 'rgba(196,196,196,0)');
    g.addColorStop(0.5, 'rgba(196,196,196,0.72)');
    g.addColorStop(1, 'rgba(196,196,196,0)');
    ctx.fillStyle = g;
    ctx.fillRect(W * (cx - 0.14), 0, W * 0.28, H);
  }
  // Band-limited fine low-contrast aggregate grain (ZERO polka-dot dandruff!)
  speckle(ctx, W, H, 9000, ['#c6c6c6', '#d8d8d8', '#cfcfcf'], rand, 1.0, 1.8, 0.22);
  // Painted edge lines slightly smoother thermoplastic
  ctx.fillStyle = '#9c9c9c';
  ctx.fillRect(W * 0.036, 0, W * 0.024, H);
  ctx.fillRect(W * 0.940, 0, W * 0.024, H);
  for (let y = 0; y < H; y += 512) {
    ctx.beginPath(); ctx.roundRect(W * 0.5 - 11, y + 68, 22, 308, 8); ctx.fill();
  }
  return finish(c, { anisotropy: 16, srgb: false });
}

// Convert grayscale heightfield canvas into seamless tangent-space normal map via Sobel filter!
function heightCanvasToNormal(srcCanvas, strength = 2.0, anisotropy = 8) {
  const W = srcCanvas.width, H = srcCanvas.height;
  const sctx = srcCanvas.getContext('2d');
  const src = sctx.getImageData(0, 0, W, H).data;
  const [nc, nctx] = canvas(W, H);
  const dst = nctx.createImageData(W, H);
  const hAt = (x, y) => {
    const wx = ((x % W) + W) % W, wy = ((y % H) + H) % H;
    return src[(wy * W + wx) * 4] / 255;
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const tl = hAt(x - 1, y - 1), l = hAt(x - 1, y), bl = hAt(x - 1, y + 1);
      const t = hAt(x, y - 1), b = hAt(x, y + 1);
      const tr = hAt(x + 1, y - 1), r = hAt(x + 1, y), br = hAt(x + 1, y + 1);
      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const nz = 1.0;
      const inv = 1 / Math.hypot(dx, dy, nz);
      const o = (y * W + x) * 4;
      dst.data[o] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      dst.data[o + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      dst.data[o + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      dst.data[o + 3] = 255;
    }
  }
  nctx.putImageData(dst, 0, 0);
  return finish(nc, { anisotropy, srgb: false });
}

export function makeAsphaltNormalTexture() {
  const W = 512, H = 512;
  const [c, ctx] = canvas(W, H);
  const rand = rng(307);
  // Pure seamless fine 1px mineral micro-grain (tiled 4x4 independently -> ~1cm tarmac grit, ZERO lava-rock!)
  const img = ctx.createImageData(W, H);
  const d = img.data;
  for (let i = 0; i < W * H; i++) {
    const v = 128 + (((rand() - 0.5) * 18) | 0);
    const o = i * 4;
    d[o] = v; d[o + 1] = v; d[o + 2] = v; d[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return heightCanvasToNormal(c, 0.42, 16);
}

// Companion PBR roughness maps for curbs, barriers, corrugated roofs, concrete, grass, bark, foliage & rock!
export function makeCurbRoughnessTexture() {
  const [c, ctx] = canvas(128, 256);
  const rand = rng(59);
  ctx.fillStyle = '#8e8e8e'; ctx.fillRect(0, 0, 128, 256);
  for (let y = 8; y < 256; y += 32) { ctx.fillStyle = '#c8c8c8'; ctx.fillRect(0, y, 128, 6); }
  speckle(ctx, 128, 256, 600, ['#d8d8d8', '#686868'], rand, 1, 3, 0.35);
  return finish(c, { anisotropy: 8, srgb: false });
}

export function makeBarrierNormalTexture() {
  const W = 512, H = 64;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, W, H);
  const pw = W / 4;
  for (let i = 0; i < 4; i++) {
    const x0 = i * pw;
    ctx.fillStyle = '#c8c8c8'; ctx.fillRect(x0 + 3, 0, pw - 6, 5);
    ctx.fillStyle = '#383838'; ctx.fillRect(x0 + 3, H - 7, pw - 6, 7);
    ctx.fillStyle = '#1f1f1f'; ctx.fillRect(x0, 0, 3, H);
    ctx.fillStyle = '#b4b4b4'; ctx.fillRect(x0 + 3, 0, 2, H);
    // Horizontal brushed aluminum rib
    ctx.fillStyle = '#929292'; ctx.fillRect(x0 + 6, H * 0.48, pw - 12, 2);
  }
  return heightCanvasToNormal(c, 2.0, 8);
}

export function makeBarrierRoughnessTexture() {
  const W = 512, H = 64;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = '#6c6c6c'; ctx.fillRect(0, 0, W, H); // glossy vinyl panel
  ctx.fillStyle = '#484848'; ctx.fillRect(0, 0, W, 6); // metallic top rail
  ctx.fillStyle = '#b8b8b8'; ctx.fillRect(0, H - 8, W, 8); // scuffed base
  return finish(c, { anisotropy: 8, srgb: false });
}

export function makeRoofNormalTexture() {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  // Smooth wide sine-wave architectural ribbing (eliminates zebra moire at grazing angles!)
  for (let x = 0; x < W; x++) {
    const v = Math.round(128 + Math.sin((x / W) * Math.PI * 8) * 32);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, 0, 1, H);
  }
  return heightCanvasToNormal(c, 0.55, 16);
}

export function makeRoofRoughnessTexture() {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  // Subtle matte-satin steel roof uniformity (zero alternating strobe bands!)
  ctx.fillStyle = '#b4b4b4'; ctx.fillRect(0, 0, W, H);
  for (let x = 0; x < W; x++) {
    const v = Math.round(180 + Math.sin((x / W) * Math.PI * 8) * 14);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, 0, 1, H);
  }
  return finish(c, { anisotropy: 16, srgb: false });
}

export function makeConcreteRoughnessTexture() {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = rng(523);
  ctx.fillStyle = '#d4d4d4'; ctx.fillRect(0, 0, W, H);
  speckle(ctx, W, H, 4000, ['#b6b6b6', '#ececec', '#c8c8c8'], rand, 1, 3, 0.55);
  return finish(c, { anisotropy: 8, srgb: false });
}

export function makeBarkRoughnessTexture() {
  const W = 128, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = rng(621);
  ctx.fillStyle = '#e0e0e0'; ctx.fillRect(0, 0, W, H);
  speckle(ctx, W, H, 1500, ['#c4c4c4', '#f2f2f2'], rand, 1, 3, 0.5);
  return finish(c, { anisotropy: 4, srgb: false });
}

export function makeFoliageRoughnessTexture() {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = rng(715);
  ctx.fillStyle = '#b4b4b4'; ctx.fillRect(0, 0, W, H);
  // Waxy upper leaves slightly glossier (~0.52) for sunlit leaf sheen!
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = rand() < 0.5 ? '#868686' : '#d8d8d8';
    ctx.globalAlpha = 0.45;
    const r = 5 + rand() * 10;
    ctx.beginPath(); ctx.ellipse(rand() * W, rand() * H, r, r * 0.7, rand() * Math.PI, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  return finish(c, { anisotropy: 8, srgb: false });
}

export function makeRockRoughnessTexture() {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = rng(811);
  ctx.fillStyle = '#dadada'; ctx.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 12) {
    const shade = 160 + ((rand() * 75) | 0);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(0, y, W, 8 + ((rand() * 6) | 0));
  }
  return finish(c, { anisotropy: 8, srgb: false });
}

export function makeCurbNormalTexture() {
  const W = 128, H = 256;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = '#a8a8a8'; ctx.fillRect(0, 0, W, H);
  // Deep molded rumble ridges
  for (let y = 0; y < H; y += 32) {
    ctx.fillStyle = '#383838'; ctx.fillRect(0, y, W, 6);
    ctx.fillStyle = '#d4d4d4'; ctx.fillRect(0, y + 6, W, 12);
  }
  // Block seam
  ctx.fillStyle = '#181818'; ctx.fillRect(0, 125, W, 6); ctx.fillRect(0, 252, W, 4);
  return heightCanvasToNormal(c, 2.6, 8);
}

export function makeGrassNormalTexture() {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = rng(419);
  ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 6500; i++) {
    ctx.fillStyle = ['#4f4f4f', '#6c6c6c', '#9a9a9a', '#b8b8b8'][(rand() * 4) | 0];
    ctx.fillRect(rand() * W, rand() * H, 1.5, 3 + rand() * 5);
  }
  return heightCanvasToNormal(c, 1.6, 8);
}

export function makeConcreteNormalTexture() {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = rng(521);
  ctx.fillStyle = '#8c8c8c'; ctx.fillRect(0, 0, W, H);
  speckle(ctx, W, H, 5000, ['#686868', '#a2a2a2', '#7d7d7d'], rand, 1, 2.2, 0.55);
  ctx.fillStyle = '#282828'; ctx.fillRect(0, 0, W, 4);
  ctx.fillStyle = '#cfcfcf'; ctx.fillRect(0, 4, W, 3);
  return heightCanvasToNormal(c, 1.7, 8);
}

// Furrowed Pixar bark albedo + matching normal map for trees & palm stems!
export function makeBarkTexture(base = '#7b4c2d', dark = '#4c2c18', light = '#9e6842') {
  const W = 128, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = rng(613);
  ctx.fillStyle = base; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 240; i++) {
    ctx.fillStyle = rand() < 0.52 ? dark : light;
    ctx.globalAlpha = 0.25 + rand() * 0.35;
    const x = rand() * W, y = rand() * H, w = 2 + rand() * 5, h = 18 + rand() * 46;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  return finish(c, { anisotropy: 4 });
}

export function makeBarkNormalTexture() {
  const W = 128, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = rng(619);
  ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 220; i++) {
    ctx.fillStyle = rand() < 0.5 ? '#2f2f2f' : '#c8c8c8';
    ctx.beginPath(); ctx.roundRect(rand() * W, rand() * H, 2 + rand() * 4, 20 + rand() * 44, 2); ctx.fill();
  }
  return heightCanvasToNormal(c, 2.2, 4);
}

// Soft feathered contact ambient occlusion shadow disc (grounds karts, trees, palms, tents!)
export function makeContactShadowTexture() {
  const W = 128, H = 128;
  const [c, ctx] = canvas(W, H);
  ctx.clearRect(0, 0, W, H);
  const g = ctx.createRadialGradient(W / 2, H / 2, 4, W / 2, H / 2, W * 0.48);
  g.addColorStop(0.0, 'rgba(8, 12, 24, 0.58)');
  g.addColorStop(0.45, 'rgba(8, 12, 24, 0.28)');
  g.addColorStop(0.80, 'rgba(8, 12, 24, 0.06)');
  g.addColorStop(1.0, 'rgba(8, 12, 24, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  return finish(c, { repeat: false, anisotropy: 4 });
}

// Architectural striped canopy roof texture (smooth broad panels, zero moire!)
export function makeRoofTexture(c1 = '#f4f2ec', c2 = '#d62828') {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = c1; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = c2; ctx.fillRect(0, 0, W / 2, H);
  // Subtle broad sunlit sine panel shading (no hard black/white thin ribs!)
  for (let x = 0; x < W; x++) {
    const s = Math.sin((x / W) * Math.PI * 8);
    ctx.fillStyle = s > 0 ? `rgba(255,255,255,${s * 0.05})` : `rgba(0,0,0,${-s * 0.06})`;
    ctx.fillRect(x, 0, 1, H);
  }
  return finish(c, { anisotropy: 16 });
}

// Dappled leafy-cluster albedo + normal maps (transforms smooth sphere trees into rich Pixar foliage!)
export function makeFoliageTexture() {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = rng(701);
  ctx.fillStyle = '#d4e8c4'; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 620; i++) {
    ctx.fillStyle = ['#8dc96b', '#a8de7d', '#c5f092', '#6fa852', '#e0f7b0'][(rand() * 5) | 0];
    ctx.globalAlpha = 0.45 + rand() * 0.4;
    const x = rand() * W, y = rand() * H, r = 5 + rand() * 11;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.65, rand() * Math.PI, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  return finish(c, { anisotropy: 8 });
}

export function makeFoliageNormalTexture() {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = rng(709);
  ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 550; i++) {
    ctx.fillStyle = rand() < 0.5 ? '#3a3a3a' : '#d2d2d2';
    ctx.globalAlpha = 0.55;
    const r = 4 + rand() * 9;
    ctx.beginPath(); ctx.ellipse(rand() * W, rand() * H, r, r * 0.7, rand() * Math.PI, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  return heightCanvasToNormal(c, 2.2, 8);
}

// Stratified alpine rock normal map for sculpted mountain peaks & boulders!
export function makeRockNormalTexture() {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = rng(809);
  ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, W, H);
  // Horizontal rock strata layers
  for (let y = 0; y < H; y += 10) {
    const shade = 75 + ((rand() * 105) | 0);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(0, y, W, 6 + ((rand() * 8) | 0));
  }
  // Vertical fissure cracks
  ctx.strokeStyle = '#202020'; ctx.lineWidth = 2;
  for (let k = 0; k < 28; k++) {
    let x = rand() * W, y = rand() * H;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let s = 0; s < 5; s++) { x += (rand() - 0.5) * 18; y += 14 + rand() * 20; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  return heightCanvasToNormal(c, 2.4, 8);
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

// Bridge parapet: clean architectural coastal-blue & pearl concrete bands (zero sawtooth zebra aliasing!)
export function makeRailTexture() {
  const W = 256, H = 64;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = '#d8e3ee'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#2d7fb8'; ctx.fillRect(0, 14, W, 24);
  ctx.fillStyle = '#1b5888'; ctx.fillRect(0, 38, W, 6);
  // Subtle recessed architectural panel seams & bolts
  for (let x = 0; x < W; x += 64) {
    ctx.fillStyle = 'rgba(16,32,54,0.26)'; ctx.fillRect(x, 0, 3, H);
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(x + 3, 0, 2, H);
  }
  ctx.fillStyle = '#e8c468'; ctx.fillRect(0, 6, W, 5);
  ctx.fillStyle = '#8b9eb0'; ctx.fillRect(0, H - 10, W, 10);
  return finish(c, { anisotropy: 16 });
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
  // Soft edge-antialiased carbon side housing rails
  ctx.fillStyle = '#182235';
  ctx.fillRect(0, 0, 14, H);
  ctx.fillRect(W - 14, 0, 14, H);
  const edgeFadeL = ctx.createLinearGradient(0, 0, 8, 0);
  edgeFadeL.addColorStop(0, '#2a303d'); edgeFadeL.addColorStop(1, 'rgba(24,34,53,0)');
  ctx.fillStyle = edgeFadeL; ctx.fillRect(0, 0, 8, H);
  const edgeFadeR = ctx.createLinearGradient(W, 0, W - 8, 0);
  edgeFadeR.addColorStop(0, '#2a303d'); edgeFadeR.addColorStop(1, 'rgba(24,34,53,0)');
  ctx.fillStyle = edgeFadeR; ctx.fillRect(W - 8, 0, 8, H);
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
  ctx.font = 'italic 900 36px "Lilita One", "Arial Black", sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`E2 KART RALLY  ★  ${String(trackName).toUpperCase()}  ★  GO!`, W / 2, H / 2 + 2, W - 72);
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
  // Architectural horizontal floor-band office lighting with dark concrete spandrels, mullions & blind variation!
  const cols = 6, rows = 16;
  const padX = 12, padY = 14;
  const cw = (W - padX * 2) / cols, ch = (H - 42) / rows;
  const towerAccent = night ? (seed % 2 ? '#5ce1ff' : '#f278dc') : '#ffd982';
  const towerAccent2 = night ? (seed % 2 ? '#9e78ff' : '#ffe278') : '#ffb36b';
  for (let r = 0; r < rows; r++) {
    const floorLit = rand() < (night ? 0.52 : 0.40);
    const floorCol = (r % 3 === 0) ? towerAccent2 : towerAccent;
    // Matte structural spandrel band between floors
    ctx.fillStyle = night ? 'rgba(6,8,20,0.68)' : 'rgba(28,22,42,0.45)';
    ctx.fillRect(0, 22 + r * ch - 3, W, 6);
    for (let col = 0; col < cols; col++) {
      const lit = floorLit && rand() < 0.72;
      ctx.globalAlpha = lit ? (0.45 + rand() * 0.55) : 1.0;
      ctx.fillStyle = lit ? floorCol : (night ? 'rgba(14,18,40,0.86)' : 'rgba(34,28,58,0.42)');
      const wx = padX + col * cw + 3, wy = 22 + r * ch + 4, ww = cw - 6, wh = ch - 9;
      ctx.fillRect(wx, wy, ww, wh);
      // Subtle vertical window mullion + upper venetian blind shade
      ctx.globalAlpha = 1.0;
      if (lit) {
        ctx.fillStyle = night ? 'rgba(10,12,28,0.38)' : 'rgba(40,30,52,0.22)';
        ctx.fillRect(wx, wy, ww, wh * (0.18 + rand() * 0.30));
        ctx.fillStyle = 'rgba(10,14,28,0.52)';
        ctx.fillRect(wx + ww * 0.48, wy, 2, wh);
      }
    }
  }
  // Glowing rooftop accent band
  ctx.fillStyle = night ? (seed % 2 ? '#00e5ff' : '#ff4fd8') : '#ffd54f';
  ctx.fillRect(0, 0, W, 8);
  return finish(c, { repeat: false, anisotropy: 4 });
}

// Companion glass vs concrete-mullion roughness map for skyscrapers!
export function makeSkyscraperRoughnessTexture() {
  const W = 256, H = 512;
  const [c, ctx] = canvas(W, H);
  // Matte concrete facade (~0.85 -> 216)
  ctx.fillStyle = '#d8d8d8';
  ctx.fillRect(0, 0, W, H);
  const cols = 6, rows = 16;
  const padX = 12, padY = 14;
  const cw = (W - padX * 2) / cols, ch = (H - 42) / rows;
  // Reflective architectural window panes (~0.14 -> 36)
  ctx.fillStyle = '#242424';
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      ctx.fillRect(padX + col * cw + 3, 22 + r * ch + 4, cw - 6, ch - 8);
    }
  }
  return finish(c, { repeat: false, anisotropy: 4, srgb: false });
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

// Clean architectural vertical-striped paddock tent canopy (matches ConeGeometry cylindrical UVs!)
export function makeTentTexture(c1 = '#e53935', c2 = '#fffef8') {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const panels = 8;
  const pw = W / panels;
  for (let i = 0; i < panels; i++) {
    ctx.fillStyle = i % 2 ? c2 : c1;
    ctx.fillRect(i * pw, 0, pw + 1, H);
    // Subtle vertical seam shading
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fillRect(i * pw, 0, 2, H);
  }
  // Golden apex cap + scalloped festival trim skirt along bottom eave
  ctx.fillStyle = '#ffd54f';
  ctx.fillRect(0, 0, W, 22);
  ctx.fillStyle = '#18224a';
  ctx.fillRect(0, H - 18, W, 18);
  ctx.fillStyle = '#ffd54f';
  ctx.fillRect(0, H - 22, W, 4);
  return finish(c, { repeat: false, anisotropy: 8 });
}

// Isotropic cellular boulder rock normal & roughness maps (NO horizontal strata!)
export function makeBoulderNormalTexture() {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = rng(917);
  ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 420; i++) {
    const x = rand() * W, y = rand() * H, r = 8 + rand() * 24;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const v = 60 + ((rand() * 140) | 0);
    g.addColorStop(0, `rgba(${v},${v},${v},0.42)`);
    g.addColorStop(1, 'rgba(128,128,128,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  speckle(ctx, W, H, 6000, ['#4c4c4c', '#b6b6b6', '#767676'], rand, 1, 2.5, 0.35);
  return heightCanvasToNormal(c, 2.2, 8);
}

export function makeBoulderRoughnessTexture() {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = rng(919);
  ctx.fillStyle = '#dcdcdc'; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 240; i++) {
    const x = rand() * W, y = rand() * H, r = 10 + rand() * 26;
    const v = 180 + ((rand() * 65) | 0);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${v},${v},${v},0.4)`);
    g.addColorStop(1, 'rgba(220,220,220,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return finish(c, { anisotropy: 8, srgb: false });
}

// Transparent road markings overlay (white edges + yellow dashed center) layered over real CC0 scanned asphalt PBR!
export function makeRoadMarkingsTexture() {
  const W = 1024, H = 1024;
  const [c, ctx] = canvas(W, H);
  ctx.clearRect(0, 0, W, H);
  // Crisp white thermoplastic edge lines
  ctx.fillStyle = 'rgba(244,244,240,0.92)';
  ctx.fillRect(W * 0.036, 0, W * 0.022, H);
  ctx.fillRect(W * 0.942, 0, W * 0.022, H);
  // Subtle shoulder rumble shadow edge
  ctx.fillStyle = 'rgba(18,20,28,0.22)';
  ctx.fillRect(W * 0.058, 0, 5, H);
  ctx.fillRect(W * 0.937, 0, 5, H);
  // Yellow dashed center divider
  ctx.fillStyle = 'rgba(245,196,42,0.92)';
  for (let y = 0; y < H; y += 512) {
    ctx.beginPath(); ctx.roundRect(W * 0.5 - 11, y + 68, 22, 308, 8); ctx.fill();
  }
  // Faint inner lane ticks
  ctx.fillStyle = 'rgba(225,228,236,0.28)';
  for (let y = 0; y < H; y += 512) {
    ctx.fillRect(W * 0.25 - 6, y + 140, 12, 180);
    ctx.fillRect(W * 0.75 - 6, y + 140, 12, 180);
  }
  return finish(c, { anisotropy: 16 });
}

// Woven canvas micro-grain normal map for festival tents, umbrellas & balloon ripstop!
export function makeFabricNormalTexture() {
  const W = 128, H = 128;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 4) {
    for (let x = 0; x < W; x += 4) {
      const parity = ((x >> 2) + (y >> 2)) & 1;
      ctx.fillStyle = parity ? '#9c9c9c' : '#646464';
      ctx.fillRect(x, y, 3, 3);
    }
  }
  const t = heightCanvasToNormal(c, 1.35, 8);
  t.repeat.set(8, 8);
  return t;
}

