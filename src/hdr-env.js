// Procedural True-HDR Equirectangular Image-Based Lighting (IBL) & Shared PBR Micro-Detail Maps.
// Zero external files — generates linear floating-point HDR radiance maps fed into PMREMGenerator.
import * as THREE from 'three';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

function toHalf(val) {
  // Clamp extreme floats to safe half-float range
  const v = Number.isFinite(val) ? clamp(val, -60000, 60000) : 0;
  return THREE.DataUtils.toHalfFloat(v);
}

/**
 * Generates a linear HDR equirectangular environment texture (512x256, HalfFloatType)
 * tailored to the exact track theme ('day', 'sunset', 'night') and SUN_DIR,
 * then prefilters it through PMREMGenerator for crisp physically-based specular + diffuse IBL.
 */
export function createHDREnvironment(renderer, theme, sunDir) {
  if (!renderer || !renderer.isWebGLRenderer) return null;
  const W = 512, H = 256;
  const isNight = theme === 'night';
  const isSunset = theme === 'sunset';

  // Linear radiance palettes (calibrated for deep specular contrast without blowing out roads!)
  const zenith = isNight ? [0.02, 0.035, 0.14] : isSunset ? [0.08, 0.06, 0.28] : [0.04, 0.20, 0.72];
  const midSky = isNight ? [0.06, 0.07, 0.26] : isSunset ? [0.52, 0.14, 0.28] : [0.14, 0.48, 0.94];
  const horizon = isNight ? [0.16, 0.10, 0.36] : isSunset ? [1.25, 0.54, 0.24] : [0.78, 0.74, 0.68];
  const sunCol = isNight ? [1.8, 2.4, 3.6] : isSunset ? [10.0, 4.8, 2.0] : [10.5, 8.6, 5.8];
  const groundTop = isNight ? [0.025, 0.03, 0.09] : isSunset ? [0.18, 0.09, 0.08] : [0.09, 0.18, 0.06];
  const groundBot = isNight ? [0.01, 0.012, 0.04] : isSunset ? [0.06, 0.035, 0.05] : [0.035, 0.07, 0.025];

  const sd = sunDir.clone().normalize();
  // Studio-grade opposing sky softbox direction for sculpting curved kart clearcoat fenders
  const fillDir = new THREE.Vector3(-sd.x * 0.85, 0.48, -sd.z * 0.85).normalize();
  const overheadDir = new THREE.Vector3(0.0, 1.0, 0.0);

  let useHalf = true;
  let data;
  try {
    data = new Uint16Array(W * H * 4);
  } catch {
    useHalf = false;
    data = new Float32Array(W * H * 4);
  }

  for (let y = 0; y < H; y++) {
    // v = 0 bottom (-Y), v = 1 top (+Y) in DataTexture equirectangular coords
    const v = (y + 0.5) / H;
    const theta = (1 - v) * Math.PI; // 0 at zenith, PI at nadir
    const sinT = Math.sin(theta);
    const dy = Math.cos(theta);

    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const phi = (u - 0.5) * Math.PI * 2;
      const dx = sinT * Math.cos(phi);
      const dz = sinT * Math.sin(phi);

      const sDot = Math.max(0, dx * sd.x + dy * sd.y + dz * sd.z);
      const fDot = Math.max(0, dx * fillDir.x + dy * fillDir.y + dz * fillDir.z);
      const oDot = Math.max(0, dy);

      let r = 0, g = 0, b = 0;
      if (dy >= 0) {
        const tMid = smoothstep(0.0, 0.28, dy);
        const tZen = Math.pow(smoothstep(0.18, 0.85, dy), 0.9);
        const horBoost = Math.pow(sDot, 1.8) * 0.55 + 0.45;
        const baseSkyMul = isNight ? 0.42 : 0.62; // deeper dome troughs so HDR clearcoat ribbons POP!
        const hr = horizon[0] * horBoost * baseSkyMul, hg = horizon[1] * horBoost * baseSkyMul, hb = horizon[2] * horBoost * baseSkyMul;
        r = lerp(lerp(hr, midSky[0] * baseSkyMul, tMid), zenith[0] * baseSkyMul, tZen);
        g = lerp(lerp(hg, midSky[1] * baseSkyMul, tMid), zenith[1] * baseSkyMul, tZen);
        b = lerp(lerp(hb, midSky[2] * baseSkyMul, tMid), zenith[2] * baseSkyMul, tZen);

        // Crisp narrow specular Sun/Moon disc
        const corona = Math.pow(sDot, 140) * (isNight ? 0.45 : 1.5);
        const disk = smoothstep(isNight ? 0.9972 : 0.9975, isNight ? 0.999 : 0.9992, sDot);
        r += sunCol[0] * (disk + corona * 0.16);
        g += sunCol[1] * (disk + corona * 0.16);
        b += sunCol[2] * (disk + corona * 0.16);

        // Dark negative-fill trough + razor-crisp automotive studio softbox reflection ribbons!
        const darkTrough = 1.0 - 0.72 * Math.exp(-Math.pow((dy - 0.19) * 16.0, 2.0));
        const stripA = Math.exp(-Math.pow((dy - 0.34) * 14.0, 2.0)) * Math.pow(Math.max(0, Math.cos(phi - 0.8)), 6.0);
        const stripB = Math.exp(-Math.pow((dy - 0.56) * 18.0, 2.0)) * Math.pow(fDot, 20.0);
        r = r * darkTrough + (stripA * 5.2 + stripB * 7.2) * (isNight ? 0.55 : isSunset ? 1.15 : 1.0);
        g = g * darkTrough + (stripA * 5.0 + stripB * 7.4) * (isNight ? 0.45 : isSunset ? 0.68 : 1.02);
        b = b * darkTrough + (stripA * 4.8 + stripB * 8.2) * (isNight ? 1.45 : isSunset ? 0.58 : 1.10);

        // Crisp restrained horizon accent strip (reflects cleanly on curved paint, zero neon road nuke!)
        const cityBand = smoothstep(-0.01, 0.02, dy) * (1 - smoothstep(0.03, 0.10, dy));
        if (isNight) {
          const neonWave = 0.5 + 0.5 * Math.sin(phi * 5.0);
          r += cityBand * lerp(0.08, 0.72, neonWave);
          g += cityBand * lerp(0.68, 0.12, neonWave);
          b += cityBand * lerp(0.82, 0.64, neonWave);
        } else if (isSunset) {
          const warm = 0.5 + 0.5 * Math.cos(phi * 2.0 - 0.6);
          r += cityBand * (0.42 + warm * 0.62);
          g += cityBand * (0.22 + warm * 0.28);
          b += cityBand * (0.18 + warm * 0.14);
        } else {
          r += cityBand * 0.42;
          g += cityBand * 0.46;
          b += cityBand * 0.48;
        }
      } else {
        // Hemisphere ground bounce
        const tg = smoothstep(0.0, -0.65, dy);
        r = lerp(groundTop[0], groundBot[0], tg);
        g = lerp(groundTop[1], groundBot[1], tg);
        b = lerp(groundTop[2], groundBot[2], tg);
        // Subtle specular sheen reflection from sunlit horizon into lower hemisphere
        const bounceHor = smoothstep(-0.18, 0.0, dy);
        r += horizon[0] * bounceHor * 0.16;
        g += horizon[1] * bounceHor * 0.16;
        b += horizon[2] * bounceHor * 0.16;
      }

      const idx = (y * W + x) * 4;
      if (useHalf) {
        data[idx] = toHalf(r);
        data[idx + 1] = toHalf(g);
        data[idx + 2] = toHalf(b);
        data[idx + 3] = toHalf(1.0);
      } else {
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 1.0;
      }
    }
  }

  const hdrTex = new THREE.DataTexture(
    data,
    W,
    H,
    THREE.RGBAFormat,
    useHalf ? THREE.HalfFloatType : THREE.FloatType
  );
  hdrTex.mapping = THREE.EquirectangularReflectionMapping;
  hdrTex.colorSpace = THREE.LinearSRGBColorSpace;
  hdrTex.magFilter = THREE.LinearFilter;
  hdrTex.minFilter = THREE.LinearFilter;
  hdrTex.needsUpdate = true;

  let envRT = null;
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    envRT = pmrem.fromEquirectangular(hdrTex);
    pmrem.dispose();
  } catch {
    envRT = null;
  } finally {
    hdrTex.dispose();
  }
  return envRT;
}

/**
 * Helper: grayscale height canvas -> seamless tangent-space normal map Data/CanvasTexture.
 */
function heightToNormalTex(srcCanvas, strength = 2.0, repeat = [1, 1], anisotropy = 8) {
  const W = srcCanvas.width, H = srcCanvas.height;
  const src = srcCanvas.getContext('2d').getImageData(0, 0, W, H).data;
  const nc = document.createElement('canvas');
  nc.width = W; nc.height = H;
  const nctx = nc.getContext('2d');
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
      const inv = 1 / Math.hypot(dx, dy, 1.0);
      const o = (y * W + x) * 4;
      dst.data[o] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      dst.data[o + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      dst.data[o + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      dst.data[o + 3] = 255;
    }
  }
  nctx.putImageData(dst, 0, 0);
  const tex = new THREE.CanvasTexture(nc);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

let _flakeNormalTex = null;
export function getMetallicFlakeNormalTexture() {
  if (_flakeNormalTex) return _flakeNormalTex;
  const W = 256, H = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, W, H);
  let s = 48271;
  const rnd = () => { s = (Math.imul(s, 48271) >>> 0) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 14000; i++) {
    const v = 96 + ((rnd() * 64) | 0);
    g.fillStyle = `rgb(${v},${v},${v})`;
    const sz = rnd() < 0.7 ? 1 : 2;
    g.fillRect(rnd() * W, rnd() * H, sz, sz);
  }
  _flakeNormalTex = heightToNormalTex(c, 0.85, [4, 4], 4);
  _flakeNormalTex.userData.shared = true;
  return _flakeNormalTex;
}

let _tireNormalTex = null;
let _tireRoughTex = null;
export function getTirePBRMaps() {
  if (_tireNormalTex && _tireRoughTex) return { normalMap: _tireNormalTex, roughnessMap: _tireRoughTex };
  const W = 512, H = 128;
  const ch = document.createElement('canvas'); ch.width = W; ch.height = H;
  const gh = ch.getContext('2d');
  const cr = document.createElement('canvas'); cr.width = W; cr.height = H;
  const gr = cr.getContext('2d');

  // Raised rubber lugs = bright height, matte scuffed rubber = high roughness
  gh.fillStyle = '#c8c8c8'; gh.fillRect(0, 0, W, H);
  gr.fillStyle = '#dcdcdc'; gr.fillRect(0, 0, W, H);

  // Sidewall rings slightly recessed and slightly smoother satin rubber
  gh.fillStyle = '#929292';
  gh.fillRect(0, 0, W, H * 0.19); gh.fillRect(0, H * 0.81, W, H * 0.19);
  gr.fillStyle = '#b4b4b4';
  gr.fillRect(0, 0, W, H * 0.19); gr.fillRect(0, H * 0.81, W, H * 0.19);

  // Deep chevron tread channels
  gh.strokeStyle = '#181818'; gh.lineWidth = 10; gh.lineCap = 'round';
  gr.strokeStyle = '#f2f2f2'; gr.lineWidth = 10; gr.lineCap = 'round';
  const n = 22;
  for (let i = 0; i <= n; i++) {
    const x = (i / n) * W;
    for (const ctx of [gh, gr]) {
      ctx.beginPath();
      ctx.moveTo(x - 10, H * 0.23);
      ctx.lineTo(x + 8, H * 0.5);
      ctx.lineTo(x - 10, H * 0.77);
      ctx.stroke();
    }
  }
  gh.fillStyle = '#202020'; gh.fillRect(0, H * 0.46, W, H * 0.08);
  // Fine rubber micro-grain
  let s = 918273;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 3200; i++) {
    const v = 180 + ((rnd() * 55) | 0);
    gr.fillStyle = `rgb(${v},${v},${v})`;
    gr.fillRect(rnd() * W, rnd() * H, 2, 2);
  }

  _tireNormalTex = heightToNormalTex(ch, 2.4, [1, 1], 8);
  _tireRoughTex = new THREE.CanvasTexture(cr);
  _tireRoughTex.wrapS = _tireRoughTex.wrapT = THREE.RepeatWrapping;
  _tireRoughTex.colorSpace = THREE.NoColorSpace;
  _tireRoughTex.anisotropy = 8;
  _tireNormalTex.userData.shared = true;
  _tireRoughTex.userData.shared = true;
  return { normalMap: _tireNormalTex, roughnessMap: _tireRoughTex };
}

let _strawNormalTex = null;
export function getStrawNormalTexture() {
  if (_strawNormalTex) return _strawNormalTex;
  const W = 256, H = 128;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 8) {
    g.fillStyle = y % 16 === 0 ? '#c8c8c8' : '#4a4a4a';
    g.fillRect(0, y, W, 4);
    for (let x = (y % 16 === 0 ? 0 : 12); x < W; x += 24) {
      g.fillStyle = '#252525';
      g.fillRect(x, y, 2, 7);
    }
  }
  _strawNormalTex = heightToNormalTex(c, 1.8, [2, 2], 4);
  _strawNormalTex.userData.shared = true;
  return _strawNormalTex;
}

/**
 * Multi-lobe physically grounded contact shadow texture for karts:
 * 4 crisp tire contact AO patches + soft feathered chassis underbody occlusion skirt.
 */
let _kartContactTex = null;
export function getKartContactShadowTexture() {
  if (_kartContactTex) return _kartContactTex;
  const W = 256, H = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.clearRect(0, 0, W, H);

  // Broad soft chassis ambient occlusion skirt
  g.save();
  g.translate(W * 0.5, H * 0.5);
  g.scale(0.68, 0.92);
  const body = g.createRadialGradient(0, 0, 10, 0, 0, W * 0.46);
  body.addColorStop(0.0, 'rgba(4, 6, 14, 0.62)');
  body.addColorStop(0.45, 'rgba(4, 6, 14, 0.36)');
  body.addColorStop(0.78, 'rgba(4, 6, 14, 0.10)');
  body.addColorStop(1.0, 'rgba(4, 6, 14, 0.0)');
  g.fillStyle = body;
  g.beginPath(); g.arc(0, 0, W * 0.48, 0, Math.PI * 2); g.fill();
  g.restore();

  // 4 dense tire-to-asphalt contact AO lobes matching kart track/wheelbase geometry
  const wheels = [
    [0.23, 0.28, 30, 38], [0.77, 0.28, 30, 38], // front
    [0.22, 0.72, 36, 44], [0.78, 0.72, 36, 44], // rear wider slicks
  ];
  for (const [ux, uy, rx, ry] of wheels) {
    g.save();
    g.translate(W * ux, H * uy);
    g.scale(1, ry / rx);
    const wg = g.createRadialGradient(0, 0, 2, 0, 0, rx);
    wg.addColorStop(0.0, 'rgba(2, 3, 8, 0.88)');
    wg.addColorStop(0.48, 'rgba(2, 3, 8, 0.46)');
    wg.addColorStop(1.0, 'rgba(2, 3, 8, 0.0)');
    g.fillStyle = wg;
    g.beginPath(); g.arc(0, 0, rx, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  _kartContactTex = new THREE.CanvasTexture(c);
  _kartContactTex.colorSpace = THREE.SRGBColorSpace;
  _kartContactTex.anisotropy = 4;
  _kartContactTex.userData.shared = true;
  return _kartContactTex;
}
