// Environment (Pixar Golden-Hour Tropical Coast):
// Gradient sunlit sky, soft volumetric clouds, sculpted mountains, rich terrain, crystal turquoise water,
// smooth Pixar trees/palms/flowers, grandstands with cheering crowd, E2 balloons, birds, lamp posts & beach tents.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as TX from './track-textures.js';
import { createHDREnvironment } from './hdr-env.js';
import { getCC0Assets, clonePBR } from './cc0-assets.js';
import { createPlanarReflector } from './planar-reflect.js';

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

function hash(ix, iz) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}
function fbm(x, z, oct = 4) {
  let s = 0, a = 0.5, f = 1, norm = 0;
  for (let o = 0; o < oct; o++) { s += a * vnoise(x * f + o * 17.3, z * f - o * 9.1); norm += a; f *= 2.03; a *= 0.5; }
  return s / norm;
}
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function paint(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count;
  const c = new Float32Array(n * 3);
  const col = new THREE.Color(color);
  for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  if (g !== geo) geo.dispose();
  return g;
}
// Paint with vertical sunlit gradient (bottomAO -> topCol) for lush Pixar shading!
function paintGrad(geo, botColor, topColor, minY, maxY) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.attributes.position;
  const n = pos.count;
  const c = new Float32Array(n * 3);
  const cb = new THREE.Color(botColor), ct = new THREE.Color(topColor), tmp = new THREE.Color();
  const inv = 1 / Math.max(0.01, maxY - minY);
  for (let i = 0; i < n; i++) {
    const t = Math.min(1, Math.max(0, (pos.getY(i) - minY) * inv));
    tmp.copy(cb).lerp(ct, t * t * (3 - 2 * t));
    c[i * 3] = tmp.r; c[i * 3 + 1] = tmp.g; c[i * 3 + 2] = tmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  if (g !== geo) geo.dispose();
  return g;
}
const stripUV = (g) => { if (g.attributes.uv) g.deleteAttribute('uv'); return g; };

export function createEnvironment(scene, renderer, root, L) {
  const disposables = [];
  const keep = (x) => { disposables.push(x); return x; };
  const uniforms = { uTime: { value: 0 } };
  const WATER = L.waterLevel;

  const THEME = L.theme || 'day';
  const isNight = THEME === 'night';
  const isSunset = THEME === 'sunset';

  // Theme-specific 3/4 cross-key lighting (sculpts karts & shadows, ZERO backlit glare nuke!)
  const SUN_DIR = isNight
    ? new THREE.Vector3(-0.68, 0.56, -0.47).normalize()
    : isSunset
      ? new THREE.Vector3(0.32, 0.24, 0.91).normalize()
      : new THREE.Vector3(0.70, 0.52, -0.48).normalize();
  const COL = isNight ? {
    zenith:  new THREE.Color(0x060722),
    mid:     new THREE.Color(0x161654),
    horizon: new THREE.Color(0x4a248c),
    fogCol:  new THREE.Color(0x14153d),
    bottom:  new THREE.Color(0x0e0f2d),
    sun:     new THREE.Color(0xeef5ff),
  } : isSunset ? {
    zenith:  new THREE.Color(0x1e0e5c),
    mid:     new THREE.Color(0xc82268),
    horizon: new THREE.Color(0xff7b1f),
    fogCol:  new THREE.Color(0xc84a58),
    bottom:  new THREE.Color(0x7d2c54),
    sun:     new THREE.Color(0xffc952),
  } : {
    zenith:  new THREE.Color(0x0648cf),
    mid:     new THREE.Color(0x1f8eff),
    horizon: new THREE.Color(0x6ad0ff),
    fogCol:  new THREE.Color(0x72c8ff),
    bottom:  new THREE.Color(0x3ba6e6),
    sun:     new THREE.Color(0xffea9e),
  };

  const cx = (L.bounds.minX + L.bounds.maxX) / 2, cz = (L.bounds.minZ + L.bounds.maxZ) / 2;
  const ISLAND_R = 760;
  const cc0 = getCC0Assets();
  const realHDRI = cc0.hdris[THEME] || null;

  // ------------------------------------------------------------------ sky dome (REAL Poly Haven CC0 HDRI pure sky + night aurora/stars!)
  const skyMat = keep(new THREE.ShaderMaterial({
    uniforms: {
      uZenith: { value: COL.zenith }, uMid: { value: COL.mid }, uHorizon: { value: COL.horizon },
      uFog: { value: COL.fogCol }, uBottom: { value: COL.bottom },
      uSunDir: { value: SUN_DIR }, uSunColor: { value: COL.sun },
      uTime: uniforms.uTime,
      uNight: { value: isNight ? 1.0 : 0.0 },
      uSkyTex: { value: realHDRI ? realHDRI.rawTex : null },
      uHasSkyTex: { value: (realHDRI && isNight) ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = vec4(p.xy, p.w * 0.99999, p.w);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uZenith; uniform vec3 uMid; uniform vec3 uHorizon; uniform vec3 uFog; uniform vec3 uBottom;
      uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uTime; uniform float uNight;
      uniform sampler2D uSkyTex; uniform float uHasSkyTex;
      varying vec3 vDir;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      float fbmCloud(vec2 p) {
        float s = 0.0, a = 0.5;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 5; i++) { s += a * vn(p); p = rot * p * 2.04 + vec2(3.7, 1.9); a *= 0.5; }
        return s;
      }
      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        float sd = max(dot(d, uSunDir), 0.0);
        vec3 col;
        if (uHasSkyTex > 0.5) {
          vec2 euv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(y, -1.0, 1.0)) * 0.31830989 + 0.5);
          col = max(vec3(0.0), texture2D(uSkyTex, euv).rgb);
          if (uNight > 0.5) {
            // TRUE linear midnight-indigo sky (0.015..0.095 linear -> crisp rich dark blue in sRGB!)
            float nl = dot(col, vec3(0.2126, 0.7152, 0.0722));
            col = mix(vec3(0.004, 0.007, 0.032), vec3(0.016, 0.024, 0.095), smoothstep(0.0, 0.8, nl))
                + min(col, vec3(4.0)) * vec3(0.008, 0.012, 0.038);
            if (y > 0.04) {
              float diag = d.x * 3.8 + d.z * 1.9 + y * 2.2;
              float warp = vn(vec2(d.x * 2.4 - d.z * 1.4, y * 3.2 + uTime * 0.06)) * 2.2;
              float band = sin(diag + uTime * 0.22 + warp);
              float curtain = smoothstep(0.14, 0.36, y) * (1.0 - smoothstep(0.46, 0.78, y));
              float aur = curtain * smoothstep(0.38, 0.96, band) * (0.55 + 0.45 * vn(vec2(diag * 1.8, uTime * 0.14)));
              col += mix(vec3(0.04, 0.58, 0.85), vec3(0.58, 0.14, 0.88), 0.5 + 0.5 * sin(diag * 0.65 + uTime * 0.12)) * aur * 0.22;
              // Crisp twinkling pinpoint stars
              vec2 sCell = (d.xz / (y + 0.26)) * 88.0;
              vec2 si = floor(sCell); vec2 sf = fract(sCell) - 0.5;
              float st = h21(si);
              if (st > 0.952) {
                vec2 ofs = vec2(h21(si + 13.7), h21(si + 41.3)) - 0.5;
                float tw = 0.68 + 0.32 * sin(uTime * (2.2 + st * 4.5) + st * 90.0);
                col += vec3(0.88, 0.94, 1.0) * smoothstep(0.14, 0.015, length(sf - ofs * 0.58)) * tw * smoothstep(0.04, 0.24, y) * 1.65;
              }
            }
            col = mix(col, vec3(0.012, 0.015, 0.055), smoothstep(0.06, -0.06, y) * 0.85);
          } else {
            // Vivid saturated photographic HDR sky matching AgX Punchy exposure (no washed white!)
            float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
            col = max(vec3(0.0), mix(vec3(lum), col, 1.32));
            if (uHorizon.r > 0.95 && uHorizon.g < 0.75) {
              // Sunset golden hour balance
              col *= vec3(1.06, 0.76, 0.58) * 0.58;
            } else {
              // Crisp tropical azure daytime sky
              col *= vec3(0.76, 0.88, 1.08) * 0.68;
            }
            col = mix(col, uFog * 0.72, smoothstep(0.08, -0.05, y) * 0.68);
          }
          gl_FragColor = vec4(col, 1.0);
          return;
        }
        vec3 horMix = mix(uFog, uHorizon, pow(sd, 1.6) * 0.78 + 0.22);
        if (y > 0.0) {
          vec3 low = mix(horMix, uMid, smoothstep(0.0, 0.24, y));
          col = mix(low, uZenith, pow(smoothstep(0.18, 0.82, y), 0.85));
          if (uNight > 0.5 && y > 0.04) {
            // Soft diagonal cyan-violet aurora ribbon (no vertical smear!)
            float diag = d.x * 3.8 + d.z * 1.9 + y * 2.2;
            float warp = vn(vec2(d.x * 2.4 - d.z * 1.4, y * 3.2 + uTime * 0.06)) * 2.2;
            float band = sin(diag + uTime * 0.22 + warp);
            float curtain = smoothstep(0.14, 0.36, y) * (1.0 - smoothstep(0.46, 0.78, y));
            float aur = curtain * smoothstep(0.38, 0.96, band) * (0.55 + 0.45 * vn(vec2(diag * 1.8, uTime * 0.14)));
            col += mix(vec3(0.08, 0.74, 0.92), vec3(0.72, 0.22, 0.96), 0.5 + 0.5 * sin(diag * 0.65 + uTime * 0.12)) * aur * 0.26;
            // Pinpoint round twinkling stars (2 layers, zero blocky square pixels!)
            vec2 spuv = d.xz / (y + 0.26);
            vec2 sCell = spuv * 85.0;
            vec2 si = floor(sCell); vec2 sf = fract(sCell) - 0.5;
            float st = h21(si);
            if (st > 0.955) {
              vec2 ofs = vec2(h21(si + 13.7), h21(si + 41.3)) - 0.5;
              float dist = length(sf - ofs * 0.58);
              float tw = 0.68 + 0.32 * sin(uTime * (2.2 + st * 4.5) + st * 90.0);
              float br = smoothstep(0.14, 0.015, dist) * mix(0.65, 1.45, fract(st * 37.0));
              vec3 sCol = mix(vec3(0.78, 0.88, 1.0), vec3(1.0, 0.92, 0.84), fract(st * 19.0));
              col += sCol * br * tw * smoothstep(0.04, 0.24, y);
            }
            vec2 sCell2 = spuv * 165.0 + 37.4;
            vec2 si2 = floor(sCell2); vec2 sf2 = fract(sCell2) - 0.5;
            float st2 = h21(si2);
            if (st2 > 0.972) {
              vec2 ofs2 = vec2(h21(si2 + 7.1), h21(si2 + 29.5)) - 0.5;
              float dist2 = length(sf2 - ofs2 * 0.5);
              float br2 = smoothstep(0.18, 0.025, dist2) * 0.58;
              col += vec3(0.84, 0.90, 1.0) * br2 * smoothstep(0.06, 0.28, y);
            }
          }
          // Seamless multi-octave volumetric-style FBM cumulus clouds (crisp billowing edges!)
          if (y > 0.03) {
            vec2 cuv = d.xz / (y + 0.20) * 1.05 + vec2(uTime * 0.0045, uTime * 0.0022);
            float base = fbmCloud(cuv * 1.35);
            float litSample = fbmCloud(cuv * 1.35 + normalize(uSunDir.xz + vec2(1e-4)) * 0.11);
            float coverage = uNight > 0.5 ? 0.58 : 0.49;
            float alpha = smoothstep(coverage, coverage + 0.16, base) * smoothstep(0.03, 0.20, y) * (1.0 - smoothstep(0.68, 0.96, y));
            float shade = clamp((base - litSample) * 4.2 + 0.52, 0.0, 1.0);
            float silver = pow(sd, 5.0) * (1.0 - alpha * 0.5) * 0.58;
            vec3 cBot = uNight > 0.5 ? vec3(0.14, 0.14, 0.34) : mix(uMid, uFog, 0.46) * 0.80;
            vec3 cTop = uNight > 0.5 ? vec3(0.40, 0.36, 0.64) : mix(vec3(1.0, 0.99, 0.97), uSunColor, 0.34 + pow(sd, 2.0) * 0.36);
            vec3 cCol = mix(cBot, cTop, smoothstep(0.16, 0.84, shade)) + uSunColor * silver;
            col = mix(col, cCol, alpha * (uNight > 0.5 ? 0.42 : 0.90));
          }
        } else {
          col = mix(horMix, uBottom, smoothstep(0.0, -0.18, y));
        }
        // Sun / Moon disk + atmospheric glow
        float disk = smoothstep(uNight > 0.5 ? 0.9985 : 0.9988, uNight > 0.5 ? 0.9991 : 0.9995, sd);
        col += uSunColor * (disk * (uNight > 0.5 ? 2.6 : 3.8) + pow(sd, 80.0) * 0.65 + pow(sd, 12.0) * 0.26 + pow(sd, 3.0) * 0.10);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, depthTest: false, toneMapped: false, fog: false,
  }));
  const skyGeo = keep(new THREE.SphereGeometry(950, 48, 28));
  const makeSky = () => {
    const m = new THREE.Mesh(skyGeo, skyMat);
    m.frustumCulled = false; m.renderOrder = -1000; m.name = 'sky';
    m.onBeforeRender = (r, s, cam) => { m.position.copy(cam.position); m.updateMatrixWorld(); };
    return m;
  };
  root.add(makeSky());

  // REAL Poly Haven CC0 HDRI -> PMREM (with procedural HDR fallback if opened offline without assets/)
  const envRT = realHDRI ? null : createHDREnvironment(renderer, THEME, SUN_DIR);
  const prevEnv = scene.environment, prevBg = scene.background, prevFog = scene.fog;
  if (realHDRI) {
    scene.environment = realHDRI.envTex;
    if ('environmentIntensity' in scene) scene.environmentIntensity = isNight ? 0.24 : isSunset ? 0.38 : 0.42;
  } else if (envRT) {
    scene.environment = envRT.texture;
    if ('environmentIntensity' in scene) scene.environmentIntensity = isNight ? 0.26 : isSunset ? 0.42 : 0.46;
  }
  scene.background = COL.fogCol.clone();
  // Crisp distance-only atmospheric haze: ZERO milky wash on the track, karts, crowd or nearby trees!
  scene.fog = new THREE.Fog(COL.fogCol.getHex(), isNight ? 200 : isSunset ? 230 : 240, isNight ? 1050 : isSunset ? 1150 : 1200);

  // ------------------------------------------------------------------ calibrated crisp Pixar key-to-fill lighting
  const hemi = new THREE.HemisphereLight(
    isNight ? 0x3850c0 : isSunset ? 0xff6e48 : 0x5eb8ff,
    isNight ? 0x0d0b2a : isSunset ? 0x261040 : 0x245e1c,
    isNight ? 0.18 : isSunset ? 0.38 : 0.44
  );
  scene.add(hemi);

  // Crisp 2048x2048 tight PCFSoft shadows around the player & pack (4x faster than 4096 with razor texels!)
  const sun = new THREE.DirectionalLight(isNight ? 0x9ec0ff : isSunset ? 0xff8b2e : 0xfff2cc, isNight ? 0.95 : isSunset ? 3.35 : 3.15);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const SH = 42;
  Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 1, far: 580 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.00010;
  sun.shadow.normalBias = 0.042;
  sun.shadow.radius = 2.0;
  scene.add(sun);
  scene.add(sun.target);

  // Restrained opposing cool/magenta rim fill & subtle turf bounce (moody Night chiaroscuro + clean rear-kart readability!)
  const fill = new THREE.DirectionalLight(isNight ? 0xb038ff : isSunset ? 0x5b6cff : 0x8cc8ff, isNight ? 0.24 : 0.32);
  fill.position.set(-SUN_DIR.x * 100, 55, -SUN_DIR.z * 100);
  scene.add(fill);
  const giBounce = new THREE.DirectionalLight(isNight ? 0x00d9ff : isSunset ? 0xff8244 : 0x6ea64a, isNight ? 0.16 : 0.14);
  giBounce.position.set(SUN_DIR.x * 40, -35, SUN_DIR.z * 40);
  scene.add(giBounce);

  // Moody minimal ambient on Night; zero flat ambient wash on Day/Sunset so contact shadows breathe!
  const amb = new THREE.AmbientLight(isNight ? 0x1a1e48 : 0xfff0e0, isNight ? 0.06 : 0.0);
  scene.add(amb);

  let shadowRes = 2048;
  let texel = (SH * 2) / shadowRes;
  function setShadowFocus(v) {
    if (!v || !isFinite(v.x)) return;
    const fx = Math.round(v.x / texel) * texel, fz = Math.round(v.z / texel) * texel;
    sun.target.position.set(fx, v.y || 0, fz);
    sun.position.set(fx, v.y || 0, fz).addScaledVector(SUN_DIR, 260);
    sun.target.updateMatrixWorld();
  }
  setShadowFocus(L.startPositions[0]?.position || new THREE.Vector3());

  // ------------------------------------------------------------------ terrain
  function natural(x, z) {
    const dx = x - cx, dz = z - cz;
    const r = Math.hypot(dx, dz) / ISLAND_R;
    let h = 1.2 + 4.8 * fbm(x * 0.0075, z * 0.0075) + 9.5 * Math.pow(fbm(x * 0.004 - 20, z * 0.004 + 13, 3), 2.1);
    const ang = Math.atan2(dz, dx);
    const hillMask = smoothstep(0.58, 0.8, r) * (1 - smoothstep(0.86, 0.95, r)) * (0.45 + 0.55 * Math.max(0, Math.sin(ang * 3 + 1.3)));
    h += hillMask * (16 + 36 * fbm(x * 0.012 + 3, z * 0.012 - 7));
    h = lerp(h, -16, smoothstep(0.9, 1.06, r));
    const dl = Math.hypot(x - L.lake.x, z - L.lake.z);
    h = lerp(h, -9 - 3 * fbm(x * 0.03, z * 0.03), 1 - smoothstep(L.lake.r * 0.72, L.lake.r + 14, dl));
    return h;
  }
  const corridor = { w: 0, y: 0, d: 0, wall: 0, i: -1 };
  function corridorAt(x, z) {
    const q = L.nearest(x, z, true);
    corridor.i = q.i;
    if (q.i < 0) { corridor.w = 0; corridor.d = 1e9; return corridor; }
    const i = q.i, d = Math.sqrt(q.d2);
    const lat = (x - L.px[i]) * L.rx[i] + (z - L.pz[i]) * L.rz[i];
    const wall = lat >= 0 ? L.wallR[i] : L.wallL[i];
    corridor.d = d; corridor.wall = wall; corridor.y = L.py[i];
    corridor.w = (1 - smoothstep(wall + 4, wall + 58, d)) * (1 - L.bridge[i]);
    return corridor;
  }
  function heightAt(x, z) {
    const n = natural(x, z);
    const c = corridorAt(x, z);
    return c.w > 0 ? lerp(n, c.y - 0.6, c.w) : n;
  }

  const T_SIZE = 1900, T_SEG = 260;
  const tGeo = keep(new THREE.PlaneGeometry(T_SIZE, T_SIZE, T_SEG, T_SEG).rotateX(-Math.PI / 2));
  tGeo.translate(cx, 0, cz);
  const tPos = tGeo.attributes.position;
  const tCol = new Float32Array(tPos.count * 3);
  const near = new Float32Array(tPos.count);
  const res = T_SEG + 1;
  const depthData = new Uint8Array(res * res * 4);
  for (let k = 0; k < tPos.count; k++) {
    const x = tPos.getX(k), z = tPos.getZ(k);
    const h = heightAt(x, z);
    tPos.setY(k, h);
    near[k] = corridor.w;
  }
  tGeo.computeVertexNormals();
  {
    const c = new THREE.Color();
    const sandWet = new THREE.Color(isNight ? 0x242c52 : isSunset ? 0x9c6048 : 0xb59452);
    const sand    = new THREE.Color(isNight ? 0x303d69 : isSunset ? 0xd9925c : 0xeec878);
    const g1      = new THREE.Color(isNight ? 0x122b4f : isSunset ? 0x3b5822 : 0x266b22);
    const g2      = new THREE.Color(isNight ? 0x1c3d66 : isSunset ? 0x5c6e26 : 0x458e2a);
    const g3      = new THREE.Color(isNight ? 0x0d1c3b : isSunset ? 0x273c1b : 0x174b1a);
    const rock    = new THREE.Color(isNight ? 0x282952 : isSunset ? 0x785050 : 0x8a7660);
    const under   = new THREE.Color(isNight ? 0x103352 : isSunset ? 0x3a4a5c : 0x12706e);
    const nrm = tGeo.attributes.normal;
    for (let k = 0; k < tPos.count; k++) {
      const x = tPos.getX(k), y = tPos.getY(k), z = tPos.getZ(k);
      const n1 = fbm(x * 0.018, z * 0.018, 3);
      c.copy(g1).lerp(g2, smoothstep(0.32, 0.72, n1));
      c.lerp(g3, smoothstep(14, 32, y) * 0.78);
      c.lerp(g2, near[k] * 0.3);
      const slope = 1 - nrm.getY(k);
      c.lerp(rock, smoothstep(0.20, 0.42, slope));
      const beach = (1 - smoothstep(WATER + 1.8, WATER + 3.6, y)) * (1 - smoothstep(0.02, 0.2, near[k]));
      c.lerp(sand, beach);
      c.lerp(sandWet, (1 - smoothstep(WATER - 0.5, WATER + 0.6, y)) * (1 - near[k]));
      c.lerp(under, smoothstep(WATER - 0.8, WATER - 7, y) * 0.55);
      tCol[k * 3] = c.r; tCol[k * 3 + 1] = c.g; tCol[k * 3 + 2] = c.b;
    }
    for (let k = 0; k < tPos.count; k++) {
      const col = k % res;
      const z = tPos.getZ(k);
      const ix = col, iz = Math.round((z - (cz - T_SIZE / 2)) / T_SIZE * T_SEG);
      const depth = Math.min(1, Math.max(0, (WATER - tPos.getY(k)) / 9));
      const o = (iz * res + ix) * 4;
      depthData[o] = depth * 255; depthData[o + 1] = 0; depthData[o + 2] = 0; depthData[o + 3] = 255;
    }
  }
  tGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3));
  const detail = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#efefef'; ctx.fillRect(0, 0, 256, 256);
    const rnd = mulberry(7);
    for (let i = 0; i < 6500; i++) {
      ctx.fillStyle = ['#dadada', '#fcfcfc', '#e4e4e4', '#cdcdcd'][(rnd() * 4) | 0];
      ctx.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 1.8, 2 + rnd() * 3);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
    t.repeat.set(T_SIZE / 10, T_SIZE / 10);
    return keep(t);
  })();
  // Terrain: REAL Poly Haven CC0 grass PBR maps blended cleanly with vertex sand/rock/underwater colors!
  const cc0GrassTerrain = clonePBR('grass', T_SIZE / 18, T_SIZE / 18);
  const terrainGrassNorm = cc0GrassTerrain ? cc0GrassTerrain.normalMap : keep(TX.makeGrassNormalTexture());
  if (!cc0GrassTerrain) terrainGrassNorm.repeat.set(T_SIZE / 20, T_SIZE / 20);
  else keep(terrainGrassNorm);
  if (cc0GrassTerrain) { keep(cc0GrassTerrain.map); keep(cc0GrassTerrain.roughnessMap); }
  const terrainMat = keep(new THREE.MeshStandardMaterial({
    vertexColors: true,
    color: cc0GrassTerrain ? (isNight ? 0x425e94 : isSunset ? 0x9fa04d : 0x5eb83e) : 0xffffff,
    map: cc0GrassTerrain ? cc0GrassTerrain.map : detail,
    normalMap: terrainGrassNorm,
    roughnessMap: cc0GrassTerrain ? cc0GrassTerrain.roughnessMap : null,
    normalScale: new THREE.Vector2(cc0GrassTerrain ? 0.62 : 0.45, cc0GrassTerrain ? 0.62 : 0.45),
    roughness: 0.92, metalness: 0.0, envMapIntensity: 0.16,
  }));
  const terrain = new THREE.Mesh(tGeo, terrainMat);
  terrain.receiveShadow = true; terrain.name = 'terrain';
  root.add(terrain);

  // ------------------------------------------------------------------ crystal turquoise water + high-res local lagoon depth map!
  const depthTex = keep(new THREE.DataTexture(depthData, res, res, THREE.RGBAFormat));
  depthTex.magFilter = THREE.LinearFilter; depthTex.minFilter = THREE.LinearFilter;
  depthTex.needsUpdate = true;

  const LRES = 256;
  const lSpan = Math.max(80, (L.lake.r || 60) * 2.8);
  const lHalf = lSpan * 0.5;
  const lakeDepthData = new Uint8Array(LRES * LRES * 4);
  for (let iz = 0; iz < LRES; iz++) {
    const lz = (L.lake.z - lHalf) + (iz / (LRES - 1)) * lSpan;
    for (let ix = 0; ix < LRES; ix++) {
      const lx = (L.lake.x - lHalf) + (ix / (LRES - 1)) * lSpan;
      const depth = Math.min(1, Math.max(0, (WATER - heightAt(lx, lz)) / 9));
      const o = (iz * LRES + ix) * 4;
      lakeDepthData[o] = Math.round(depth * 255);
      lakeDepthData[o + 1] = 0; lakeDepthData[o + 2] = 0; lakeDepthData[o + 3] = 255;
    }
  }
  const lakeDepthTex = keep(new THREE.DataTexture(lakeDepthData, LRES, LRES, THREE.RGBAFormat));
  lakeDepthTex.magFilter = THREE.LinearFilter; lakeDepthTex.minFilter = THREE.LinearFilter;
  lakeDepthTex.needsUpdate = true;

  // Real-time half-res planar mirror reflector for Palm Cove lagoon water!
  const waterReflector = createPlanarReflector(renderer, { planeY: WATER, width: 640, height: 360, clipBias: 0.006 });
  disposables.push(waterReflector);

  const waterMat = keep(new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 },
      uSunDir: { value: SUN_DIR.clone() },
      uDeep:    { value: new THREE.Color(isNight ? 0x05184a : isSunset ? 0x2c2463 : 0x045ba8) },
      uShallow: { value: new THREE.Color(isNight ? 0x1a78cc : isSunset ? 0xd96875 : 0x28e2d8) },
      uHorizon: { value: new THREE.Color(isNight ? 0x203568 : isSunset ? 0xff9b72 : 0x52b8ff) },
      uZenith:  { value: COL.zenith.clone() },
      uSunCol:  { value: new THREE.Color(isNight ? 0xaaddff : isSunset ? 0xffd07a : 0xffe5b4) },
      uFoam: { value: new THREE.Color(0xffffff) },
      uDepth: { value: null },
      uBounds: { value: new THREE.Vector3(cx - T_SIZE / 2, cz - T_SIZE / 2, T_SIZE) },
      uLakeDepth: { value: null },
      uLakeBounds: { value: new THREE.Vector3(L.lake.x - lHalf, L.lake.z - lHalf, lSpan) },
      uReflTex: { value: waterReflector.texture },
      uReflMatrix: { value: waterReflector.textureMatrix },
      uHasRefl: { value: 1.0 },
    }]),
    vertexShader: /* glsl */`
      uniform mat4 uReflMatrix;
      varying vec3 vWorld;
      varying vec4 vReflCoord;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vReflCoord = uReflMatrix * wp;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform vec3 uSunDir; uniform vec3 uDeep; uniform vec3 uShallow;
      uniform vec3 uHorizon; uniform vec3 uZenith; uniform vec3 uSunCol; uniform vec3 uFoam;
      uniform sampler2D uDepth; uniform vec3 uBounds;
      uniform sampler2D uLakeDepth; uniform vec3 uLakeBounds;
      uniform sampler2D uReflTex; uniform float uHasRefl;
      varying vec3 vWorld;
      varying vec4 vReflCoord;
      #include <fog_pars_fragment>
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      vec2 waveGrad(vec2 p, float t) {
        vec2 g = vec2(0.0);
        vec2 d1 = normalize(vec2(0.7, 0.4)), d2 = normalize(vec2(-0.3, 0.9)), d3 = normalize(vec2(0.9, -0.5)), d4 = normalize(vec2(-0.8, -0.3));
        g += d1 * cos(dot(p, d1) * 0.22 + t * 1.4) * 0.085;
        g += d2 * cos(dot(p, d2) * 0.38 + t * 1.8) * 0.065;
        g += d3 * cos(dot(p, d3) * 0.67 + t * 2.3) * 0.048;
        g += d4 * cos(dot(p, d4) * 1.15 + t * 2.9) * 0.036;
        // 3 rotated octaves of crisp high-frequency capillary FBM ripples
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        float e = 0.14;
        float amp = 0.052;
        vec2 q = p * 2.05 + vec2(t * 0.52, t * 0.34);
        for (int i = 0; i < 3; i++) {
          float n0 = vn(q), nx = vn(q + vec2(e, 0.0)), nz = vn(q + vec2(0.0, e));
          g += vec2(nx - n0, nz - n0) / e * amp;
          q = rot * q * 1.95 + vec2(-t * 0.28, t * 0.36);
          amp *= 0.48;
        }
        return clamp(g, vec2(-0.38), vec2(0.38));
      }
      void main() {
        vec2 p = vWorld.xz;
        vec2 g = waveGrad(p, uTime);
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 V = normalize(cameraPosition - vWorld);
        float NoV = max(dot(n, V), 0.0);
        float fres = 0.02 + 0.98 * pow(1.0 - NoV, 5.0);
        vec2 duv = (p - uBounds.xy) / uBounds.z;
        float depth = 1.0;
        if (duv.x > 0.0 && duv.x < 1.0 && duv.y > 0.0 && duv.y < 1.0) depth = texture2D(uDepth, duv).r;
        vec2 lduv = (p - uLakeBounds.xy) / uLakeBounds.z;
        if (lduv.x > 0.02 && lduv.x < 0.98 && lduv.y > 0.02 && lduv.y < 0.98) {
          float lEdge = min(min(lduv.x, 1.0 - lduv.x), min(lduv.y, 1.0 - lduv.y));
          depth = mix(depth, texture2D(uLakeDepth, lduv).r, smoothstep(0.02, 0.08, lEdge));
        }
        vec3 absorb = exp(-vec3(2.4, 0.85, 0.42) * depth * 2.2);
        vec3 scatter = mix(uShallow, uDeep, 1.0 - clamp(absorb.g, 0.0, 1.0));
        vec3 col = mix(uShallow * (0.78 + 0.22 * absorb), scatter, smoothstep(0.02, 0.65, depth));
        // Dual-layer animated underwater caustics shimmer
        float ca1 = vn(p * 0.62 + vec2(uTime * 0.45, -uTime * 0.32));
        float ca2 = vn(p * 0.78 - vec2(uTime * 0.28, uTime * 0.41));
        float caus = smoothstep(0.56, 0.92, ca1 * ca2 * 2.4);
        col += vec3(0.24, 0.72, 0.74) * caus * (1.0 - smoothstep(0.0, 0.52, depth)) * 0.48;
        // REAL-TIME PLANAR MIRROR REFLECTION of palms, hills, bridge, sky & karts!
        vec3 R = reflect(-V, n);
        float sunRef = pow(max(dot(R, uSunDir), 0.0), 8.0);
        vec3 skyGrad = mix(uHorizon, uZenith, smoothstep(0.0, 0.55, max(R.y, 0.0)));
        vec3 refSky = mix(skyGrad, uSunCol, sunRef * 0.56);
        if (uHasRefl > 0.5 && vReflCoord.w > 0.01) {
          vec2 rUv = clamp(vReflCoord.xy / vReflCoord.w + g * 0.055, 0.002, 0.998);
          vec3 planarCol = min(max(vec3(0.0), texture2D(uReflTex, rUv).rgb), vec3(3.2));
          refSky = mix(refSky, planarCol, 0.85);
        }
        col = mix(col, refSky, clamp(fres * 0.62 + 0.08, 0.0, 0.62));
        // Tight pinpoint GGX-like sun sparkle glitter (zero blotchy foil glints!)
        vec3 H = normalize(uSunDir + V);
        float NoH = max(dot(n, H), 0.0);
        float spec = min(2.8, pow(NoH, 600.0) * 3.1 + pow(NoH, 128.0) * 0.20);
        float sparkle = smoothstep(0.955, 0.996, vn(p * 6.8 + vec2(uTime * 1.1, -uTime * 0.7))) * pow(NoH, 24.0) * 1.65;
        // Crisp wider lacy shoreline surf foam calibrated on high-res local lagoon depth map!
        float lace = smoothstep(0.20, 0.58, vn(p * 1.25 + vec2(uTime * 0.32, -uTime * 0.24)));
        float foamOuter = smoothstep(0.40, 0.14, depth);
        float foamWave = smoothstep(0.26, 0.84, 0.5 + 0.5 * sin(depth * 44.0 - uTime * 3.0 + vn(p * 0.52) * 5.0));
        float surfLip = smoothstep(0.11, 0.015, depth) * (0.76 + 0.24 * lace);
        float foam = clamp(foamOuter * foamWave * (0.48 + 0.52 * lace) + surfLip * 1.0, 0.0, 1.0);
        col = mix(col, uFoam, foam * 0.96);
        col += (spec + sparkle) * uSunCol * 0.86;
        float alpha = mix(0.64, 0.96, smoothstep(0.0, 0.30, depth));
        alpha = max(alpha, foam);
        gl_FragColor = vec4(col, alpha);
        #include <fog_fragment>
      }`,
    transparent: true, fog: true, depthWrite: true,
  }));
  waterMat.uniforms.uDepth.value = depthTex;
  waterMat.uniforms.uLakeDepth.value = lakeDepthTex;
  const waterGeo = keep(new THREE.PlaneGeometry(9000, 9000, 1, 1).rotateX(-Math.PI / 2));
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.position.set(cx, WATER, cz);
  water.name = 'water';
  water.renderOrder = 1;
  root.add(water);

  // Shared procedural PBR micro-normal/roughness maps (single allocation reused across mountains, rocks, umbrellas, balloons & tents!)
  const fabricNorm = keep(TX.makeFabricNormalTexture());
  const boulderNorm = keep(TX.makeBoulderNormalTexture());
  const boulderRough = keep(TX.makeBoulderRoughnessTexture());

  // ------------------------------------------------------------------ continuous sculpted ridged-FBM mountain amphitheater (ZERO pyramid cones!)
  {
    const buildRidgeRing = (innerR, outerR, baseH, peakH, segA, segR, seed, farMode) => {
      const cols = segA + 1, rows = segR + 1;
      const pos = new Float32Array(cols * rows * 3);
      const uvs = new Float32Array(cols * rows * 2);
      const colors = new Float32Array(cols * rows * 3);
      const idx = [];
      for (let r = 0; r < rows; r++) {
        const vr = r / segR;
        const radius = lerp(innerR, outerR, vr);
        const env = Math.pow(Math.sin(vr * Math.PI), 0.78);
        for (let a = 0; a < cols; a++) {
          const ua = a / segA;
          const ang = ua * Math.PI * 2;
          const nx = Math.cos(ang), nz = Math.sin(ang);
          const n1 = fbm(nx * 2.3 + seed, nz * 2.3 + seed * 0.7, 4);
          const n2 = 1.0 - Math.abs(fbm(nx * 4.8 - seed * 0.4, nz * 4.8 + vr * 2.4, 3) * 2.0 - 1.0);
          const n3 = fbm(nx * 9.5 + vr * 3.1, nz * 9.5 - seed, 2);
          const ridge = Math.pow(Math.max(0, n1 * 0.52 + n2 * 0.34 + n3 * 0.14), 1.16);
          const y = baseH + env * (25 + peakH * ridge);
          const k = r * cols + a;
          pos[k * 3] = cx + nx * radius;
          pos[k * 3 + 1] = y;
          pos[k * 3 + 2] = cz + nz * radius;
          uvs[k * 2] = ua * 24;
          uvs[k * 2 + 1] = vr * 8;
        }
      }
      for (let r = 0; r < segR; r++) {
        for (let a = 0; a < segA; a++) {
          const A = r * cols + a, B = A + 1, C = A + cols, D = C + 1;
          idx.push(A, B, C, B, D, C);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      const nrm = g.attributes.normal;
      const grassC = new THREE.Color(isNight ? 0x1b2b4a : isSunset ? 0x474a38 : 0x3b6e35);
      const rockC = new THREE.Color(isNight ? 0x262952 : isSunset ? 0x734b5c : 0x62738c);
      const warmC = new THREE.Color(isNight ? 0x362f6b : isSunset ? 0x99605b : 0x827d77);
      const snowC = new THREE.Color(isNight ? 0x5c68a8 : isSunset ? 0xffcaa0 : 0x9fb8d4);
      const c = new THREE.Color();
      for (let k = 0; k < cols * rows; k++) {
        const y = pos[k * 3 + 1];
        const hr = Math.min(1, Math.max(0, (y - baseH) / Math.max(1, peakH * 0.9)));
        const slope = 1 - Math.abs(nrm.getY(k));
        c.copy(grassC).lerp(warmC, smoothstep(0.18, 0.45, hr + slope * 0.4));
        c.lerp(rockC, smoothstep(0.32, 0.65, hr + slope * 0.35));
        if (!farMode) c.lerp(snowC, smoothstep(0.76, 0.96, hr) * (1 - smoothstep(0.22, 0.44, slope)));
        colors[k * 3] = c.r; colors[k * 3 + 1] = c.g; colors[k * 3 + 2] = c.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      return keep(g);
    };

    const nearRing = buildRidgeRing(920, 1420, -45, 290, 160, 28, 11.4, false);
    const mtnNorm = boulderNorm.clone(); mtnNorm.repeat.set(6, 2); mtnNorm.needsUpdate = true; keep(mtnNorm);
    const mtnRough = boulderRough.clone(); mtnRough.repeat.set(6, 2); mtnRough.needsUpdate = true; keep(mtnRough);
    const mm = new THREE.Mesh(nearRing, keep(new THREE.MeshStandardMaterial({
      vertexColors: true, normalMap: mtnNorm, roughnessMap: mtnRough,
      normalScale: new THREE.Vector2(0.45, 0.45), roughness: 0.96, metalness: 0.0, fog: true,
    })));
    mm.name = 'mountains';
    root.add(mm);

    const farRing = buildRidgeRing(1380, 1920, -55, 360, 136, 18, 43.7, true);
    const fmm = new THREE.Mesh(farRing, keep(new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.98, metalness: 0.0, fog: true,
    })));
    root.add(fmm);
  }

  // ------------------------------------------------------------------ clouds now rendered seamlessly in sky dome shader (ZERO overlapping spheres!)
  const cloudGroup = new THREE.Group();
  root.add(cloudGroup);

  // ------------------------------------------------------------------ placement helpers
  const standZones = [];
  const inStand = (i, lat, d, wall) => {
    for (const z of standZones) {
      const inRange = z.i0 <= z.i1 ? (i >= z.i0 && i <= z.i1) : (i >= z.i0 || i <= z.i1);
      if (inRange && Math.sign(lat) === z.side && d < wall + z.depth) return true;
    }
    return false;
  };
  function spot(x, z, minClear) {
    const q = L.nearest(x, z, true);
    if (q.i < 0) return { ok: true, d: 1e9, i: -1 };
    const i = q.i, d = Math.sqrt(q.d2);
    const lat = (x - L.px[i]) * L.rx[i] + (z - L.pz[i]) * L.rz[i];
    const wall = lat >= 0 ? L.wallR[i] : L.wallL[i];
    if (d < wall + minClear) return { ok: false };
    if (inStand(i, lat, d, wall)) return { ok: false };
    return { ok: true, d: d - wall, i };
  }

  // ------------------------------------------------------------------ grandstands + cheering Pixar crowd
  const shaderHooks = [];
  const withTime = (material, vertexPatch) => {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.uTime;
      shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vertexPatch);
    };
    shaderHooks.push(material);
    return material;
  };
  {
    const rnd = mulberry(123);
    const nSteps = (m) => Math.round(m / L.ds);
    const defs = [
      { from: -150, to: 70, side: 1, tiers: 8 },
      { from: -70, to: 45, side: -1, tiers: 6 },
    ];
    const standGeos = [];
    const roofGeos = [];
    const fasciaGeos = [];
    const crowd = [];
    const seatCols = [0x1b6ae8, 0xf6f8fc, 0xe83238, 0xffd23f];
    const SEG_LEN = 10;
    for (const def of defs) {
      const i0 = ((nSteps(def.from) % L.N) + L.N) % L.N, i1 = ((nSteps(def.to) % L.N) + L.N) % L.N;
      const depth = 4 + def.tiers * 1.6 + 4;
      standZones.push({ i0, i1, side: def.side, depth });
      const segSamples = nSteps(SEG_LEN);
      const total = nSteps(def.to - def.from);
      for (let k = 0; k <= total - segSamples; k += segSamples) {
        const i = (i0 + k + Math.floor(segSamples / 2)) % L.N;
        const wall = def.side > 0 ? L.wallR[i] : L.wallL[i];
        const base = new THREE.Vector3(L.px[i], L.py[i], L.pz[i]);
        const right = new THREE.Vector3(L.rx[i], 0, L.rz[i]).multiplyScalar(def.side);
        const rotY = Math.atan2(right.x, right.z);
        const place = (g, lx, ly, lz) => {
          g.rotateY(rotY);
          const off = right.clone().multiplyScalar(wall + 3 + lz);
          const along = new THREE.Vector3(-right.z, 0, right.x).multiplyScalar(lx);
          g.translate(base.x + off.x + along.x, base.y + ly, base.z + off.z + along.z);
          return g;
        };
        // Sculpted concrete base wall + glossy E2 fascia banner
        standGeos.push(place(paint(stripUV(new THREE.BoxGeometry(SEG_LEN + 0.05, 4, 0.55)), 0xe2e6ee), 0, -1, 0));
        const bPlane = new THREE.PlaneGeometry(SEG_LEN + 0.02, 1.35);
        bPlane.rotateY(Math.PI);
        fasciaGeos.push(place(bPlane, 0, 1.05, -0.30));

        for (let t = 0; t < def.tiers; t++) {
          const top = 1 + t * 0.85;
          standGeos.push(place(paint(stripUV(new THREE.BoxGeometry(SEG_LEN + 0.05, top + 3, 1.6)), seatCols[(t + ((k / segSamples) | 0)) % 4]), 0, (top - 3) / 2, 0.5 + t * 1.6 + 0.8));
          // Cheerful Pixar spectators
          for (let c = 0; c < 6; c++) {
            if (rnd() < 0.14) continue;
            crowd.push({
              p: base.clone().addScaledVector(right, wall + 3 + 0.5 + t * 1.6 + 0.8 + (rnd() - 0.5) * 0.3)
                .addScaledVector(new THREE.Vector3(-right.z, 0, right.x), (c - 2.5) * (SEG_LEN / 6) + (rnd() - 0.5) * 0.55)
                .setY(base.y + top),
              rot: rotY + Math.PI,
              hasHat: rnd() < 0.45,
            });
          }
        }
        const backZ = 0.5 + def.tiers * 1.6 + 0.3;
        const roofY = 1 + def.tiers * 0.85 + 4.2;
        standGeos.push(place(paint(stripUV(new THREE.BoxGeometry(SEG_LEN + 0.05, roofY + 3, 0.6)), 0xe6e8f0), 0, (roofY - 3) / 2, backZ));
        // Corrugated metal festive roof canopy + metallic supports (separate textured mesh!)
        const roof = new THREE.BoxGeometry(SEG_LEN + 0.12, 0.36, def.tiers * 1.6 + 3.4);
        roof.rotateX(-0.08);
        roofGeos.push(place(roof, 0, roofY, backZ - (def.tiers * 1.6 + 3) / 2 + 0.3));
        // Front metallic fascia trim under canopy + architectural diagonal X-bracing struts
        standGeos.push(place(paint(stripUV(new THREE.BoxGeometry(SEG_LEN + 0.12, 0.25, 0.35)), 0xffd54f), 0, roofY - 0.2, 0.3));
        standGeos.push(place(paint(stripUV(new THREE.CylinderGeometry(0.18, 0.2, roofY - 0.8, 10)), 0xb0bec5), -SEG_LEN / 2 + 0.3, (roofY - 0.8) / 2 + 0.9, 0.5));
        const braceL = new THREE.CylinderGeometry(0.055, 0.055, 2.5, 6);
        braceL.rotateZ(0.85);
        standGeos.push(place(paint(stripUV(braceL), 0x78909c), -SEG_LEN / 2 + 1.15, roofY - 1.1, 0.5));
        const braceR = new THREE.CylinderGeometry(0.055, 0.055, 2.5, 6);
        braceR.rotateZ(-0.85);
        standGeos.push(place(paint(stripUV(braceR), 0x78909c), -SEG_LEN / 2 - 0.55, roofY - 1.1, 0.5));
      }
    }
    const sg = keep(mergeGeometries(standGeos));
    standGeos.forEach((g) => g.dispose());
    const stands = new THREE.Mesh(sg, keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.1 })));
    stands.castShadow = true; stands.receiveShadow = true; stands.name = 'grandstands';
    root.add(stands);

    // Smooth REAL Poly Haven CC0 corrugated metal canopy roof!
    if (roofGeos.length) {
      const rg = keep(mergeGeometries(roofGeos));
      roofGeos.forEach((g) => g.dispose());
      const cc0Roof = clonePBR('metal_roof', 6, 2);
      if (cc0Roof) { keep(cc0Roof.map); keep(cc0Roof.normalMap); keep(cc0Roof.roughnessMap); }
      const rTex = cc0Roof ? cc0Roof.map : keep(TX.makeRoofTexture('#ebe9e2', isNight ? '#4c1d95' : isSunset ? '#b83d14' : '#c82828'));
      const rNorm = cc0Roof ? cc0Roof.normalMap : keep(TX.makeRoofNormalTexture());
      const rRough = cc0Roof ? cc0Roof.roughnessMap : keep(TX.makeRoofRoughnessTexture());
      const rMesh = new THREE.Mesh(rg, keep(new THREE.MeshStandardMaterial({
        map: rTex, normalMap: rNorm, roughnessMap: rRough,
        color: cc0Roof ? (isNight ? 0x6b7299 : isSunset ? 0xe0b0a0 : 0xe4e8f0) : 0xffffff,
        normalScale: new THREE.Vector2(cc0Roof ? 0.55 : 0.08, cc0Roof ? 0.55 : 0.08),
        roughness: cc0Roof ? 0.55 : 0.72, metalness: cc0Roof ? 0.52 : 0.12, envMapIntensity: cc0Roof ? 0.9 : 0.55,
      })));
      rMesh.castShadow = true; rMesh.receiveShadow = true;
      root.add(rMesh);
    }

    // Fascia banners
    if (fasciaGeos.length) {
      const fg = keep(mergeGeometries(fasciaGeos));
      fasciaGeos.forEach((g) => g.dispose());
      const fTex = keep(TX.makeGrandstandBannerTexture(L.trackName || 'E2 CIRCUIT'));
      const fm = keep(new THREE.MeshStandardMaterial({ map: fTex, roughness: 0.42, metalness: 0.05 }));
      const fMesh = new THREE.Mesh(fg, fm);
      fMesh.receiveShadow = true;
      root.add(fMesh);
    }

    // Cute rounded Pixar crowd + animated glowing concert lightsticks on Starvard Night!
    const torsoPart = new THREE.CapsuleGeometry(0.28, 0.42, 4, 8).translate(0, 0.48, 0);
    const armL = new THREE.CapsuleGeometry(0.085, 0.34, 3, 6).rotateZ(0.45).translate(-0.34, 0.72, 0.05);
    const armR = new THREE.CapsuleGeometry(0.085, 0.34, 3, 6).rotateZ(-0.45).translate(0.34, 0.72, 0.05);
    const bodyGeo = keep(mergeGeometries([stripUV(torsoPart.toNonIndexed()), stripUV(armL.toNonIndexed()), stripUV(armR.toNonIndexed())]));
    torsoPart.dispose(); armL.dispose(); armR.dispose();
    const headGeo = keep(new THREE.SphereGeometry(0.27, 10, 8).translate(0, 1.06, 0));
    const capGeo = keep(new THREE.SphereGeometry(0.285, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.52).translate(0, 1.11, 0));
    const bounce = `
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 1.17 + instanceMatrix[3].z * 0.73;
        float jumper = step(0.32, fract(ph * 0.173));
        transformed.y += jumper * max(0.0, sin(uTime * (6.2 + fract(ph) * 2.8) + ph)) * 0.42;
      #endif`;
    const bodyMat = keep(withTime(new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.0 }), bounce));
    const headMat = keep(withTime(new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0.0 }), bounce));
    const capMat = keep(withTime(new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.05 }), bounce));
    const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, crowd.length);
    const heads = new THREE.InstancedMesh(headGeo, headMat, crowd.length);
    const hatted = crowd.filter((cr) => cr.hasHat);
    const caps = new THREE.InstancedMesh(capGeo, capMat, Math.max(1, hatted.length));
    const shirt = [0xff4757, 0x2ecc71, 0x1e88e5, 0xffd23f, 0xab47bc, 0xff7043, 0x00bcd4, 0xff80ab, 0xffffff];
    const skin = [0xffd2a6, 0xf1c08b, 0xc68a5a, 0x9b6440, 0xffe0bd];
    const m4 = new THREE.Matrix4(), c = new THREE.Color();
    let hc = 0;
    crowd.forEach((cr, k) => {
      const sy = 0.88 + rnd() * 0.26;
      m4.makeRotationY(cr.rot).scale(new THREE.Vector3(0.95 + rnd() * 0.1, sy, 1)).setPosition(cr.p);
      bodies.setMatrixAt(k, m4); heads.setMatrixAt(k, m4);
      bodies.setColorAt(k, c.setHex(shirt[(rnd() * shirt.length) | 0]));
      heads.setColorAt(k, c.setHex(skin[(rnd() * skin.length) | 0]));
      if (cr.hasHat) {
        caps.setMatrixAt(hc, m4);
        caps.setColorAt(hc, c.setHex(shirt[(rnd() * shirt.length) | 0]));
        hc++;
      }
    });
    caps.count = hc;
    root.add(bodies, heads, caps);
    // Glowing animated concert lightsticks waving in the stands on Starvard Night!
    if (isNight && crowd.length) {
      const stickGeo = keep(new THREE.CylinderGeometry(0.035, 0.035, 0.52, 5).translate(0.42, 1.02, 0.14));
      const stickMat = keep(withTime(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), `
        #ifdef USE_INSTANCING
          float sph = instanceMatrix[3].x * 1.17 + instanceMatrix[3].z * 0.73;
          transformed.x += sin(uTime * 5.8 + sph) * 0.18;
          transformed.y += max(0.0, sin(uTime * 5.8 + sph)) * 0.24;
        #endif`));
      const stickHolders = crowd.filter((_, i) => i % 2 === 0);
      const sticks = new THREE.InstancedMesh(stickGeo, stickMat, stickHolders.length);
      const sCols = [0x00f0ff, 0xff4fd8, 0xffe66d, 0x9b5cff, 0x69f0ae];
      stickHolders.forEach((cr, k) => {
        m4.makeRotationY(cr.rot).setPosition(cr.p);
        sticks.setMatrixAt(k, m4);
        sticks.setColorAt(k, c.setHex(sCols[k % sCols.length]).multiplyScalar(1.35));
      });
      root.add(sticks);
    }
  }

  // ------------------------------------------------------------------ waving flags & trackside lamp posts
  {
    const flagSpots = [];
    const lampSpots = [];
    const step = Math.round(55 / L.ds);
    for (let i = 0; i < L.N; i += step) {
      if (L.bridge[i] > 0.2) continue;
      const side = L.kS[i] > 0 ? 1 : -1;
      const wall = side > 0 ? L.wallR[i] : L.wallL[i];
      const lat = side * (wall + 2.2);
      const x = L.px[i] + L.rx[i] * lat, z = L.pz[i] + L.rz[i] * lat;
      if (!spot(x, z, 1.5).ok) continue;
      flagSpots.push({ x, y: L.py[i] - 0.5, z, rot: L.head[i] + Math.PI / 2 });
    }
    // Warm stylized lamp posts along start straight & bridge
    const lampStep = Math.round(36 / L.ds);
    for (let i = 0; i < L.N; i += lampStep) {
      const distFromStart = Math.min(i, L.N - i) * L.ds;
      if (distFromStart < 140 || L.bridge[i] > 0.45) {
        for (const side of [1, -1]) {
          const wall = side > 0 ? L.wallR[i] : L.wallL[i];
          const lat = side * (wall + 1.15);
          const x = L.px[i] + L.rx[i] * lat, z = L.pz[i] + L.rz[i] * lat;
          lampSpots.push({ x, y: L.py[i], z, rot: L.head[i] + (side > 0 ? Math.PI : 0) });
        }
      }
    }
    for (const zdef of standZones) {
      const len = ((zdef.i1 - zdef.i0) + L.N) % L.N;
      for (let k = 0; k <= len; k += Math.round(12 / L.ds)) {
        const i = (zdef.i0 + k) % L.N;
        const wall = zdef.side > 0 ? L.wallR[i] : L.wallL[i];
        const lat = zdef.side * (wall + zdef.depth - 4.8);
        flagSpots.push({ x: L.px[i] + L.rx[i] * lat, y: L.py[i] + 1 + 8 * 0.85 + 3.2, z: L.pz[i] + L.rz[i] * lat, rot: L.head[i] + Math.PI / 2, short: true });
      }
    }
    const poleGeo = keep(new THREE.CylinderGeometry(0.1, 0.14, 8.2, 8).translate(0, 4.1, 0));
    const poleMat = keep(new THREE.MeshStandardMaterial({ color: 0xf4f6fb, roughness: 0.35, metalness: 0.45 }));
    const flagGeo = keep(new THREE.PlaneGeometry(3.4, 2.0, 12, 4).translate(1.7, 7.1, 0));
    const flagMat = keep(withTime(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.65 }), `
      #ifdef USE_INSTANCING
        float fph = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.23;
        float fw = clamp(position.x / 3.4, 0.0, 1.0);
        transformed.z += sin(uTime * 6.5 - position.x * 1.8 + fph) * 0.45 * fw;
        transformed.y += sin(uTime * 4.0 - position.x * 1.2 + fph) * 0.14 * fw;
      #endif`));
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, flagSpots.length);
    const flags = new THREE.InstancedMesh(flagGeo, flagMat, flagSpots.length);
    const fcols = [0xff3b47, 0xffd23f, 0x1e88e5, 0x43c65a, 0xff7043, 0xff66b5, 0xffffff];
    const m4 = new THREE.Matrix4(), c = new THREE.Color();
    flagSpots.forEach((f, k) => {
      const sc = f.short ? 0.6 : 1;
      m4.makeRotationY(f.rot).scale(new THREE.Vector3(1, sc, 1)).setPosition(f.x, f.y, f.z);
      poles.setMatrixAt(k, m4);
      const m5 = new THREE.Matrix4().makeRotationY(f.rot).setPosition(f.x, f.y - (1 - sc) * 7.1, f.z);
      flags.setMatrixAt(k, m5);
      flags.setColorAt(k, c.setHex(fcols[k % fcols.length]));
    });
    poles.castShadow = true;
    root.add(poles, flags);

    // Lamp posts: real Quaternius CC0 architectural double-head streetlights (with procedural fallback!)
    if (lampSpots.length) {
      const sl = cc0.models.streetLight;
      if (sl && sl.parts.length) {
        const slPoleMat = keep(new THREE.MeshStandardMaterial({ color: 0x2f3a4f, roughness: 0.34, metalness: 0.78, envMapIntensity: 1.0 }));
        const slGlassMat = keep(new THREE.MeshStandardMaterial({ color: 0xfff8dc, emissive: isNight ? 0x55e8ff : 0xffd570, emissiveIntensity: isNight ? 2.6 : 1.3, roughness: 0.12 }));
        for (const part of sl.parts) {
          const im = new THREE.InstancedMesh(part.geo, part.role === 'light' || part.role === 'glass' ? slGlassMat : slPoleMat, lampSpots.length);
          lampSpots.forEach((lp, k) => { m4.makeRotationY(lp.rot).setPosition(lp.x, lp.y, lp.z); im.setMatrixAt(k, m4); });
          im.castShadow = part.role !== 'light';
          root.add(im);
        }
      } else {
        const lpBase = stripUV(new THREE.CylinderGeometry(0.14, 0.22, 6.2, 8).translate(0, 3.1, 0).toNonIndexed());
        const lpArm = stripUV(new THREE.CylinderGeometry(0.08, 0.08, 1.5, 6).rotateZ(Math.PI / 2).translate(-0.7, 6.1, 0).toNonIndexed());
        const lpGeo = keep(mergeGeometries([lpBase, lpArm]));
        lpBase.dispose(); lpArm.dispose();
        const lpMat = keep(new THREE.MeshStandardMaterial({ color: 0x3b4860, roughness: 0.32, metalness: 0.72 }));
        const bulbGeo = keep(new THREE.SphereGeometry(0.38, 12, 10).translate(-1.35, 6.0, 0));
        const bulbMat = keep(new THREE.MeshStandardMaterial({ color: 0xfff8dc, emissive: isNight ? 0x00e5ff : 0xffd570, emissiveIntensity: isNight ? 2.4 : 1.4, roughness: 0.15 }));
        const lps = new THREE.InstancedMesh(lpGeo, lpMat, lampSpots.length);
        const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lampSpots.length);
        lampSpots.forEach((lp, k) => {
          m4.makeRotationY(lp.rot).setPosition(lp.x, lp.y, lp.z);
          lps.setMatrixAt(k, m4);
          bulbs.setMatrixAt(k, m4);
        });
        lps.castShadow = true;
        root.add(lps, bulbs);
      }
      if (isNight) {
        // TRUE white-centered radial additive light pool (fixes broken black contact-shadow texture bug!)
        const poolTex = (() => {
          const pc = document.createElement('canvas'); pc.width = pc.height = 128;
          const pg = pc.getContext('2d');
          const gr = pg.createRadialGradient(64, 64, 2, 64, 64, 62);
          gr.addColorStop(0.0, 'rgba(255,255,255,0.95)');
          gr.addColorStop(0.35, 'rgba(255,255,255,0.45)');
          gr.addColorStop(0.75, 'rgba(255,255,255,0.08)');
          gr.addColorStop(1.0, 'rgba(255,255,255,0.0)');
          pg.fillStyle = gr; pg.fillRect(0, 0, 128, 128);
          const t = new THREE.CanvasTexture(pc); t.colorSpace = THREE.SRGBColorSpace;
          return keep(t);
        })();
        const poolGeo = keep(new THREE.PlaneGeometry(12.5, 12.5).rotateX(-Math.PI / 2));
        const poolMat = keep(new THREE.MeshBasicMaterial({ map: poolTex, color: 0xffffff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
        const pools = new THREE.InstancedMesh(poolGeo, poolMat, lampSpots.length);
        const pc = new THREE.Color();
        lampSpots.forEach((lp, k) => {
          m4.makeTranslation(lp.x, lp.y + 0.06, lp.z);
          pools.setMatrixAt(k, m4);
          pools.setColorAt(k, pc.setHex(k % 2 === 0 ? 0x55d8ff : 0xffbe7a));
        });
        root.add(pools);
        // Volumetric glowing light shafts beneath streetlights on Starvard Night!
        const shaftGeo = keep(new THREE.ConeGeometry(4.2, 7.6, 12, 1, true).translate(0, 3.6, 0));
        const shaftMat = keep(new THREE.ShaderMaterial({
          uniforms: { uTime: uniforms.uTime },
          vertexShader: /* glsl */`
            varying vec2 vUv;
            varying vec3 vCol;
            void main() {
              vUv = uv;
              #ifdef USE_INSTANCING_COLOR
                vCol = instanceColor;
              #else
                vCol = vec3(0.35, 0.85, 1.0);
              #endif
              vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
              gl_Position = projectionMatrix * viewMatrix * wp;
            }`,
          fragmentShader: /* glsl */`
            uniform float uTime;
            varying vec2 vUv;
            varying vec3 vCol;
            void main() {
              float topFade = smoothstep(0.0, 0.55, vUv.y);
              float botFade = smoothstep(1.0, 0.15, vUv.y);
              float pulse = 0.88 + 0.12 * sin(uTime * 1.8);
              float a = pow(topFade, 1.8) * (1.0 - smoothstep(0.88, 1.0, vUv.y)) * 0.105 * pulse;
              gl_FragColor = vec4(vCol, a * (0.4 + 0.6 * botFade));
            }`,
          transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        }));
        const shafts = new THREE.InstancedMesh(shaftGeo, shaftMat, lampSpots.length);
        lampSpots.forEach((lp, k) => {
          m4.makeTranslation(lp.x, lp.y, lp.z);
          shafts.setMatrixAt(k, m4);
          shafts.setColorAt(k, pc.setHex(k % 2 === 0 ? 0x3be8ff : 0xff6ee4));
        });
        root.add(shafts);
        for (const distOff of [14, -22]) {
          const i = ((Math.round(distOff / L.ds)) % L.N + L.N) % L.N;
          for (const side of [-1, 1]) {
            const pl = new THREE.PointLight(side < 0 ? 0x38e8ff : 0xff5ce1, 24, 38, 2);
            pl.position.set(L.px[i] + L.rx[i] * side * (L.halfWidth + 1.5), L.py[i] + 5.8, L.pz[i] + L.rz[i] * side * (L.halfWidth + 1.5));
            root.add(pl);
          }
        }
      }
    }
  }

  // ------------------------------------------------------------------ sharp-corner apex chevron signs & racing cones
  {
    const chevSpots = [];
    const coneSpots = [];
    const step = Math.round(14 / L.ds);
    for (let i = 0; i < L.N; i += step) {
      if (L.bridge[i] > 0.3) continue;
      if (Math.abs(L.kS[i]) > 1 / 62) {
        const side = L.kS[i] > 0 ? 1 : -1;
        const wall = side > 0 ? L.wallR[i] : L.wallL[i];
        const lat = side * (wall + 1.4);
        const x = L.px[i] + L.rx[i] * lat, z = L.pz[i] + L.rz[i] * lat;
        const rot = L.head[i] + Math.PI + (side > 0 ? -0.35 : 0.35);
        chevSpots.push({ x, y: L.py[i], z, rot, flip: side < 0 });
      }
      // Subtle racing cones near start straight run-off
      const dStart = Math.min(i, L.N - i) * L.ds;
      if (dStart > 45 && dStart < 170 && (i % (step * 2) === 0)) {
        for (const side of [1, -1]) {
          const lat = side * (L.halfWidth + 1.6);
          coneSpots.push({ x: L.px[i] + L.rx[i] * lat, y: L.py[i], z: L.pz[i] + L.rz[i] * lat });
        }
      }
    }
    if (chevSpots.length) {
      const stModel = cc0.models.signTriangle;
      if (stModel && stModel.parts.length) {
        const stMat = keep(new THREE.MeshStandardMaterial({ color: 0xffd54f, roughness: 0.42, metalness: 0.25 }));
        const stPole = keep(new THREE.MeshStandardMaterial({ color: 0x37474f, roughness: 0.38, metalness: 0.65 }));
        for (const part of stModel.parts) {
          const im = new THREE.InstancedMesh(part.geo, part.color === 0xffffff || part.role === 'default' ? stPole : stMat, chevSpots.length);
          const m4 = new THREE.Matrix4();
          chevSpots.forEach((s, k) => { m4.makeRotationY(s.rot).setPosition(s.x, s.y, s.z); im.setMatrixAt(k, m4); });
          im.castShadow = true; root.add(im);
        }
      }
      const signGeo = keep(new THREE.BoxGeometry(2.6, 1.35, 0.16).translate(0, 2.35, 0));
      const postGeo = keep(new THREE.CylinderGeometry(0.08, 0.1, 2.2, 6).translate(0, 1.1, 0));
      const chevTex = keep(TX.makeChevronSignTexture());
      const signMat = keep(new THREE.MeshStandardMaterial({ map: chevTex, roughness: 0.35, metalness: 0.15 }));
      const postMat = keep(new THREE.MeshStandardMaterial({ color: 0x37474f, roughness: 0.4, metalness: 0.6 }));
      const signs = new THREE.InstancedMesh(signGeo, signMat, chevSpots.length);
      const posts = new THREE.InstancedMesh(postGeo, postMat, chevSpots.length);
      const m4 = new THREE.Matrix4();
      chevSpots.forEach((s, k) => {
        m4.makeRotationY(s.rot).setPosition(s.x, s.y, s.z);
        posts.setMatrixAt(k, m4);
        if (s.flip) m4.scale(new THREE.Vector3(-1, 1, 1));
        signs.setMatrixAt(k, m4);
      });
      signs.castShadow = true;
      root.add(posts, signs);
    }
    if (coneSpots.length) {
      const coneTop = paint(stripUV(new THREE.ConeGeometry(0.28, 0.72, 10).translate(0, 0.42, 0)), 0xff6d00);
      const coneRing = paint(stripUV(new THREE.CylinderGeometry(0.16, 0.21, 0.16, 10).translate(0, 0.42, 0)), 0xffffff);
      const coneBase = paint(stripUV(new THREE.BoxGeometry(0.65, 0.08, 0.65).translate(0, 0.04, 0)), 0x263238);
      const cg = keep(mergeGeometries([coneTop, coneRing, coneBase]));
      coneTop.dispose(); coneRing.dispose(); coneBase.dispose();
      const cm = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 }));
      const im = new THREE.InstancedMesh(cg, cm, coneSpots.length);
      const m4 = new THREE.Matrix4();
      coneSpots.forEach((p, k) => { m4.makeTranslation(p.x, p.y, p.z); im.setMatrixAt(k, m4); });
      im.castShadow = true;
      root.add(im);
    }
  }

  // ------------------------------------------------------------------ smooth Pixar vegetation, palms, rocks & beach umbrellas
  const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3();
  const upAxis = new THREE.Vector3(0, 1, 0);
  function instanced(geo, material, list, { cast = true, colors = null } = {}) {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, material, list.length);
    list.forEach((it, k) => {
      tmpQ.setFromAxisAngle(upAxis, it.r);
      if (it.tilt) tmpQ.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(it.tilt, 0, it.tilt2 || 0)));
      if (it.alignNormal) tmpQ.premultiply(new THREE.Quaternion().setFromUnitVectors(upAxis, it.alignNormal));
      tmpS.set(it.s * (it.sx || 1), it.s * (it.sy || 1), it.s * (it.sz || 1));
      im.setMatrixAt(k, tmpM.compose(tmpP.set(it.x, it.y, it.z), tmpQ, tmpS));
      if (colors) im.setColorAt(k, colors(it, k));
    });
    im.count = list.length;
    im.castShadow = cast; im.receiveShadow = true;
    root.add(im);
    return im;
  }
  {
    const rnd = mulberry(2024);
    const round = [], pines = [], palms = [], rocks = [], flowers = [], tufts = [], bushes = [], umbrellas = [];
    const R = ISLAND_R * 0.93;
    let guard = 0;
    while ((round.length < 620 || pines.length < 360 || palms.length < 130) && guard++ < 90000) {
      const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * R;
      const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
      const h = natural(x, z);
      if (h < WATER + 0.3) continue;
      const s = spot(x, z, 6.2);
      if (!s.ok) continue;
      const y = heightAt(x, z);
      if (y < WATER + 0.3) continue;
      const beach = h < WATER + 3.2;
      const forest = fbm(x * 0.008 + 11, z * 0.008 - 4, 3);
      if (beach) {
        if (palms.length < 130 && rnd() < 0.8) palms.push({ x, y: y - 0.3, z, r: rnd() * 6.28, s: 1.0 + rnd() * 0.48, tilt: (rnd() - 0.5) * 0.28, tilt2: (rnd() - 0.5) * 0.28 });
        else if (umbrellas.length < 22 && s.d < 120 && rnd() < 0.14) umbrellas.push({ x, y, z, r: rnd() * 6.28, s: 1.0 + rnd() * 0.3 });
        continue;
      }
      if (forest < 0.42 && rnd() < 0.85) continue;
      if (y > 12 || (forest > 0.62 && rnd() < 0.58)) {
        if (pines.length < 360) pines.push({ x, y: y - 0.3, z, r: rnd() * 6.28, s: 1.05 + rnd() * 0.9 });
      } else if (round.length < 620) round.push({ x, y: y - 0.3, z, r: rnd() * 6.28, s: 1.0 + rnd() * 0.68, hue: rnd() });
    }
    // Palms lining the lagoon & coastal road
    for (let i = 0; i < L.N; i += Math.round(20 / L.ds)) {
      const nearLake = Math.hypot(L.px[i] - L.lake.x, L.pz[i] - L.lake.z) < L.lake.r + 110;
      if (!nearLake) continue;
      for (const side of [1, -1]) {
        const lat = side * ((side > 0 ? L.wallR[i] : L.wallL[i]) + 7 + rnd() * 5);
        const x = L.px[i] + L.rx[i] * lat, z = L.pz[i] + L.rz[i] * lat;
        if (!spot(x, z, 5).ok) continue;
        const y = heightAt(x, z);
        if (y < WATER + 0.3) continue;
        palms.push({ x, y: y - 0.3, z, r: rnd() * 6.28, s: 0.92 + rnd() * 0.34, tilt: (rnd() - 0.5) * 0.3, tilt2: (rnd() - 0.5) * 0.3 });
      }
    }
    guard = 0;
    while ((rocks.length < 150 || flowers.length < 2400 || tufts.length < 2600 || bushes.length < 280) && guard++ < 90000) {
      const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * R;
      const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
      const s = spot(x, z, 1.4);
      if (!s.ok) continue;
      const y = heightAt(x, z);
      if (y < WATER - 0.2) continue;
      const closeToTrack = s.d < 75;
      if (rocks.length < 150 && rnd() < 0.05) {
        const sc = 0.8 + rnd() * rnd() * 3.8;
        rocks.push({ x, y: y - sc * 0.25, z, r: rnd() * 6.28, s: sc, sx: 0.85 + rnd() * 0.55, sy: 0.58 + rnd() * 0.45, sz: 0.85 + rnd() * 0.55, tilt: rnd() * 0.35 });
        continue;
      }
      if (y < WATER + 2.5) continue;
      const meadow = fbm(x * 0.03 - 3, z * 0.03 + 8, 2);
      if (flowers.length < 2400 && meadow > 0.51 && (closeToTrack || rnd() < 0.3)) {
        for (let k = 0; k < 5; k++) flowers.push({ x: x + (rnd() - 0.5) * 3, y: y + 0.14, z: z + (rnd() - 0.5) * 3, r: rnd() * 6.28, s: 0.72 + rnd() * 0.65, c: (meadow * 37 + k * 0.1) % 1 });
      } else if (tufts.length < 2600 && (closeToTrack || rnd() < 0.25)) {
        tufts.push({ x, y: y - 0.04, z, r: rnd() * 6.28, s: 0.7 + rnd() * 0.8 });
      } else if (bushes.length < 280 && rnd() < 0.3) {
        bushes.push({ x, y: y - 0.18, z, r: rnd() * 6.28, s: 0.85 + rnd() * 0.85, sy: 0.74 });
      }
    }

    const foliageTex = keep(TX.makeFoliageTexture());
    const foliageNorm = keep(TX.makeFoliageNormalTexture());
    const foliageRough = keep(TX.makeFoliageRoughnessTexture());
    const smoothLeaf = (opts) => keep(new THREE.MeshStandardMaterial({ map: foliageTex, normalMap: foliageNorm, roughnessMap: foliageRough, normalScale: new THREE.Vector2(0.45, 0.45), roughness: 0.91, metalness: 0.0, envMapIntensity: 0.26, ...opts }));
    const cc0Bark = clonePBR('bark', 2, 4);
    const cc0Rock = clonePBR('rock', 1, 1);
    if (cc0Bark) { keep(cc0Bark.map); keep(cc0Bark.normalMap); keep(cc0Bark.roughnessMap); }
    if (cc0Rock) { keep(cc0Rock.map); keep(cc0Rock.normalMap); keep(cc0Rock.roughnessMap); }
    const barkTex = cc0Bark ? cc0Bark.map : keep(TX.makeBarkTexture('#7b4c2d', '#472814', '#a46e46'));
    const barkNorm = cc0Bark ? cc0Bark.normalMap : keep(TX.makeBarkNormalTexture());
    const barkRough = cc0Bark ? cc0Bark.roughnessMap : keep(TX.makeBarkRoughnessTexture());
    const palmBarkTex = cc0Bark ? cc0Bark.map : keep(TX.makeBarkTexture('#a47849', '#6c4b2a', '#c99c68'));
    const barkMat = keep(new THREE.MeshStandardMaterial({ map: barkTex, normalMap: barkNorm, roughnessMap: barkRough, color: cc0Bark ? 0xd8c4b0 : 0xffffff, normalScale: new THREE.Vector2(0.85, 0.85), roughness: 0.92 }));
    const palmBarkMat = keep(new THREE.MeshStandardMaterial({ map: palmBarkTex, normalMap: barkNorm, roughnessMap: barkRough, color: cc0Bark ? 0xe6cfa8 : 0xffffff, normalScale: new THREE.Vector2(0.75, 0.75), roughness: 0.90 }));
    const aoTex = keep(TX.makeContactShadowTexture());
    const aoDiscGeo = keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
    const aoDiscMat = keep(new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    const leafGradMat = smoothLeaf({ color: 0xffffff, vertexColors: true });
    const greens = [0x4eb834, 0x62cc3c, 0x3c9e2c, 0x74d848, 0x44ad32, 0x79cb3c];
    const pineGreens = [0x2c7a36, 0x22662c, 0x388c42, 0x1b5424];
    const c = new THREE.Color();

    // Helper: instance a multi-part Quaternius CC0 GLB with real Poly Haven PBR materials!
    const glbLeafMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, normalMap: foliageNorm, roughnessMap: foliageRough, normalScale: new THREE.Vector2(0.32, 0.32), roughness: 0.86, metalness: 0.0, envMapIntensity: 0.16, side: THREE.DoubleSide }));
    const glbRockMat = keep(new THREE.MeshStandardMaterial({ map: cc0Rock ? cc0Rock.map : null, normalMap: cc0Rock ? cc0Rock.normalMap : boulderNorm, roughnessMap: cc0Rock ? cc0Rock.roughnessMap : boulderRough, color: 0xffffff, normalScale: new THREE.Vector2(0.65, 0.65), roughness: 0.94, metalness: 0.0, envMapIntensity: 0.18 }));
    const instantiateGLB = (key, items, leafPalette, { cast = true } = {}) => {
      const m = cc0.models[key];
      if (!m || !items.length) return false;
      for (const part of m.parts) {
        if (part.role === 'bark') instanced(part.geo, barkMat, items, { cast });
        else if (part.role === 'rock') instanced(part.geo, glbRockMat, items, { cast, colors: (it, k) => c.setHex([0xc9bfb0, 0xb8afa0, 0xa0968a, 0xd0c6b8][k % 4]) });
        else if (part.role === 'flower') instanced(part.geo, keep(new THREE.MeshStandardMaterial({ color: part.color, roughness: 0.58 })), items, { cast: false });
        else instanced(part.geo, glbLeafMat, items, { cast, colors: (it, k) => c.setHex(leafPalette ? leafPalette[k % leafPalette.length] : part.color).multiplyScalar(part.role === 'leafDark' ? 0.82 : 1.0) });
      }
      return true;
    };

    // Slope-oriented canopy contact AO discs hugging terrain normals (zero clipping/floating on hills!)
    const treeAOItem = (it, k) => {
      const hL = heightAt(it.x - 0.9, it.z), hR = heightAt(it.x + 0.9, it.z);
      const hD = heightAt(it.x, it.z - 0.9), hU = heightAt(it.x, it.z + 0.9);
      const nrm = new THREE.Vector3(hL - hR, 1.8, hD - hU).normalize();
      return { x: it.x, y: heightAt(it.x, it.z) + 0.14, z: it.z, r: 0, s: it.s * k, alignNormal: nrm };
    };
    instanced(aoDiscGeo, aoDiscMat, round.map((it) => treeAOItem(it, 5.8)), { cast: false });
    instanced(aoDiscGeo, aoDiscMat, pines.map((it) => treeAOItem(it, 5.2)), { cast: false });

    // REAL Quaternius CC0 Trees (split into 2 natural silhouettes for zero cloning!)
    const roundA = round.filter((_, i) => i % 2 === 0);
    const roundB = round.filter((_, i) => i % 2 === 1);
    const usedRealRound = instantiateGLB('tree1', roundA, [0x58a842, 0x6ab84a, 0x4b943a, 0x76c252]) & instantiateGLB('tree3', roundB, [0x5ea646, 0x4e963d, 0x6eb854, 0x458435]);
    const pineA = pines.filter((_, i) => i % 2 === 0);
    const pineB = pines.filter((_, i) => i % 2 === 1);
    const usedRealPine = instantiateGLB('pine1', pineA, pineGreens) & instantiateGLB('pine3', pineB, pineGreens);
    const palmA = palms.filter((_, i) => i % 2 === 0);
    const palmB = palms.filter((_, i) => i % 2 === 1);
    const usedRealPalm = instantiateGLB('palm1', palmA, [0x56a83c, 0x68bc48, 0x4a9434]) & instantiateGLB('palm2', palmB, [0x5db042, 0x4d9938, 0x70c250]);

    // Procedural fallback only if GLBs didn't load
    const bumpGeo = (g, amp, freq) => {
      const p = g.attributes.position;
      for (let v = 0; v < p.count; v++) {
        const vx = p.getX(v), vy = p.getY(v), vz = p.getZ(v);
        const n = 1.0 + (fbm(vx * freq + 2.3, vz * freq - vy * 0.7, 2) - 0.5) * amp;
        p.setXYZ(v, vx * n, vy * (0.96 + (n - 1) * 0.7), vz * n);
      }
      g.computeVertexNormals();
      return g;
    };
    if (!usedRealRound) {
      const trunkGeo = keep(new THREE.CylinderGeometry(0.32, 0.54, 3.6, 10).translate(0, 1.8, 0));
      const canopyParts = [
        paintGrad(bumpGeo(new THREE.SphereGeometry(2.55, 16, 12), 0.34, 0.9).translate(0, 4.7, 0), 0x2d6e26, 0x99ea55, 2.2, 7.6),
        paintGrad(bumpGeo(new THREE.SphereGeometry(1.95, 14, 10), 0.32, 1.0).translate(1.4, 4.0, 0.65), 0x2b6825, 0x8be24e, 2.2, 7.0),
        paintGrad(bumpGeo(new THREE.SphereGeometry(1.75, 14, 10), 0.32, 1.0).translate(-1.25, 4.2, -0.85), 0x286223, 0x86df4c, 2.2, 7.0),
        paintGrad(bumpGeo(new THREE.SphereGeometry(1.65, 14, 10), 0.30, 1.1).translate(0.25, 6.15, 0.15), 0x3b8630, 0xa8f060, 4.2, 7.8),
      ];
      const canopyGeo = keep(mergeGeometries(canopyParts)); canopyParts.forEach((g) => g.dispose());
      instanced(trunkGeo, barkMat, round);
      instanced(canopyGeo, leafGradMat, round, { colors: (it) => c.setHex(greens[(it.hue * greens.length) | 0]) });
    }
    if (!usedRealPine) {
      const pineTrunk = keep(stripUV(new THREE.CylinderGeometry(0.24, 0.42, 2.4, 8).translate(0, 1.2, 0)));
      const pineParts = [
        paintGrad(bumpGeo(new THREE.ConeGeometry(2.8, 3.5, 16), 0.38, 1.4).translate(0, 3.4, 0), 0x1d5b2d, 0x4dbf5a, 1.6, 5.2),
        paintGrad(bumpGeo(new THREE.ConeGeometry(2.2, 3.2, 16), 0.36, 1.5).translate(0, 5.2, 0), 0x226833, 0x5fd166, 3.6, 6.9),
        paintGrad(bumpGeo(new THREE.ConeGeometry(1.5, 2.8, 14), 0.34, 1.6).translate(0, 6.9, 0), 0x2b7a3d, 0x78e274, 5.4, 8.4),
      ];
      const pineGeo = keep(mergeGeometries(pineParts)); pineParts.forEach((g) => g.dispose());
      instanced(pineTrunk, barkMat, pines);
      instanced(pineGeo, leafGradMat, pines, { colors: (it, k) => c.setHex(pineGreens[k % pineGreens.length]) });
    }
    if (!usedRealPalm) {
      const palmTrunkParts = [];
      for (let k = 0; k < 6; k++) {
        const g = stripUV(new THREE.CylinderGeometry(0.3 - k * 0.022, 0.37 - k * 0.022, 1.4, 8));
        g.translate(k * k * 0.038, 0.65 + k * 1.26, 0);
        palmTrunkParts.push(g);
      }
      const palmTrunkGeo = keep(mergeGeometries(palmTrunkParts)); palmTrunkParts.forEach((g) => g.dispose());
      const topX = 25 * 0.038, topY = 0.65 + 5 * 1.26 + 0.6;
      const frondParts = [];
      for (let k = 0; k < 9; k++) {
        const f = new THREE.BoxGeometry(4.4, 0.08, 1.15, 6, 1, 1);
        const p = f.attributes.position;
        for (let v = 0; v < p.count; v++) {
          const xx = p.getX(v) + 2.2;
          const u = Math.min(1, xx / 4.4);
          p.setX(v, xx);
          p.setY(v, p.getY(v) - (0.09 + (k % 3) * 0.02) * xx * xx);
          p.setZ(v, p.getZ(v) * Math.max(0.02, Math.sin(u * Math.PI * 0.92) * (1 - u * 0.85)));
        }
        f.rotateY((k / 9) * Math.PI * 2 + (k % 2) * 0.2);
        f.translate(topX, topY, 0);
        const fn = paintGrad(stripUV(f.toNonIndexed()), 0x2b8238, 0x8be856, topY - 1.8, topY + 0.25);
        frondParts.push(fn); f.dispose();
      }
      const frondGeo = keep(mergeGeometries(frondParts)); frondParts.forEach((g) => g.dispose());
      frondGeo.computeVertexNormals();
      instanced(palmTrunkGeo, palmBarkMat, palms);
      instanced(frondGeo, keep(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.78, envMapIntensity: 0.30, side: THREE.DoubleSide })), palms);
    }

    // REAL Quaternius CC0 Bushes, Rocks, 3D Grass Tufts & Wildflowers!
    if (!instantiateGLB('bush1', bushes, [0x4c9436, 0x5ca842, 0x428230])) {
      const bushGeo = keep(paintGrad(stripUV(new THREE.SphereGeometry(1.35, 12, 9)), 0x2d7a2b, 0x8fe654, -1.2, 1.3));
      instanced(bushGeo, leafGradMat, bushes, { colors: (it, k) => c.setHex(greens[(k * 7) % greens.length]) });
    }
    const rockA = rocks.filter((_, i) => i % 2 === 0);
    const rockB = rocks.filter((_, i) => i % 2 === 1);
    if (!(instantiateGLB('rock1', rockA, null) & instantiateGLB('rock4', rockB, null))) {
      const rockGeo = keep(new THREE.SphereGeometry(1.0, 12, 10));
      const rp = rockGeo.attributes.position;
      for (let k = 0; k < rp.count; k++) {
        const vx = rp.getX(k), vy = rp.getY(k), vz = rp.getZ(k);
        const n = 0.85 + 0.28 * fbm(vx * 1.8 + 4, vz * 1.8 + vy * 1.2, 2);
        rp.setXYZ(k, vx * n, vy * n, vz * n);
      }
      rockGeo.computeVertexNormals();
      instanced(rockGeo, glbRockMat, rocks, { colors: (it, k) => c.setHex([0xa99e8e, 0xbbb0a0, 0x90857a, 0xb2a696][k % 4]) });
    }
    if (!instantiateGLB('flowers', flowers, [0x4da034, 0x5cb53f], { cast: false })) {
      const flowerGeo = keep(stripUV(new THREE.SphereGeometry(0.28, 7, 5).scale(1, 0.55, 1)));
      const petal = [0xff4f7b, 0xffe04a, 0xffffff, 0xff8ad8, 0xc08cff, 0xff9a3c];
      instanced(flowerGeo, keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 })), flowers, { cast: false, colors: (it) => c.setHex(petal[(it.c * petal.length) | 0]) });
    }
    if (!instantiateGLB('grass', tufts, [0x4c9e32, 0x62b840, 0x42882a], { cast: false })) {
      const tuftGeo = keep(stripUV(new THREE.ConeGeometry(0.28, 0.95, 5).translate(0, 0.45, 0)));
      instanced(tuftGeo, smoothLeaf({ color: 0xffffff }), tufts, { cast: false, colors: (it, k) => c.setHex([0x49a832, 0x67c642, 0x3f912c][k % 3]) });
    }

    // Striped tropical beach umbrellas along the sandy shore
    if (umbrellas.length) {
      const umbCan = keep(new THREE.ConeGeometry(2.6, 0.85, 14, 1, true).translate(0, 2.75, 0));
      const umbPole = keep(new THREE.CylinderGeometry(0.08, 0.09, 2.8, 6).translate(0, 1.4, 0));
      const umbTex = keep(TX.makeUmbrellaTexture('#ff4757', '#fffef8'));
      const umbMat = keep(new THREE.MeshStandardMaterial({ map: umbTex, normalMap: fabricNorm, normalScale: new THREE.Vector2(0.28, 0.28), roughness: 0.72, envMapIntensity: 0.35, side: THREE.DoubleSide }));
      const pMat = keep(new THREE.MeshStandardMaterial({ color: 0xe6e0d5, roughness: 0.5 }));
      instanced(umbCan, umbMat, umbrellas, { cast: true });
      instanced(umbPole, pMat, umbrellas, { cast: true });
    }
  }

  // ------------------------------------------------------------------ lighthouse, boats, E2 balloons & soaring birds
  const boats = [];
  const balloons = [];
  const birds = [];
  let ferrisWheel = null;
  const ferrisPods = [];
  let envMotes = null;
  {
    const dir = new THREE.Vector2(L.lake.x - cx, L.lake.z - cz).normalize();
    let lx = cx, lz = cz;
    for (let r = ISLAND_R * 0.6; r < ISLAND_R * 1.1; r += 4) {
      const x = cx + dir.x * r, z = cz + dir.y * r;
      if (natural(x, z) < WATER + 1.5) break;
      lx = x; lz = z;
    }
    const gy = natural(lx, lz);
    const parts = [];
    parts.push(paint(stripUV(new THREE.CylinderGeometry(6.2, 8.5, 10, 14).translate(0, gy - 4, 0)), 0x9e9588));
    for (let k = 0; k < 6; k++) {
      parts.push(paint(stripUV(new THREE.CylinderGeometry(2.6 - k * 0.18, 2.8 - k * 0.18, 3.2, 18).translate(0, gy + 2.6 + k * 3.2, 0)), k % 2 ? 0xffffff : 0xe53935));
    }
    const topY = gy + 1 + 6 * 3.2;
    parts.push(paint(stripUV(new THREE.CylinderGeometry(2.5, 2.5, 0.5, 18).translate(0, topY + 0.2, 0)), 0x2f3a4a));
    parts.push(paint(stripUV(new THREE.ConeGeometry(2.2, 2.0, 16).translate(0, topY + 3.8, 0)), 0xd62828));
    const g = keep(mergeGeometries(parts)); parts.forEach((p) => p.dispose());
    g.translate(lx, 0, lz);
    const lh = new THREE.Mesh(g, keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.08 })));
    lh.castShadow = true; lh.name = 'lighthouse';
    root.add(lh);
    // Glowing beacon glass
    const beacon = new THREE.Mesh(keep(new THREE.CylinderGeometry(1.45, 1.45, 2.4, 16)), keep(new THREE.MeshStandardMaterial({ color: 0xfff8c2, emissive: 0xffd54f, emissiveIntensity: 2.2, roughness: 0.1 })));
    beacon.position.set(lx, topY + 1.6, lz);
    root.add(beacon);

    // Sailboats on the crystal ocean
    const hull = paint(stripUV(new THREE.BoxGeometry(2.4, 1.2, 7.2, 1, 1, 2)), 0xffffff);
    const hp = hull.attributes.position;
    for (let v = 0; v < hp.count; v++) if (hp.getZ(v) > 3 && hp.getY(v) > -0.1) hp.setX(v, hp.getX(v) * 0.2);
    const mast = paint(stripUV(new THREE.CylinderGeometry(0.11, 0.12, 8.2, 6).translate(0, 4.6, 0)), 0x7c5333);
    const sail = paint(stripUV(new THREE.ConeGeometry(2.5, 7.2, 3).scale(0.08, 1, 1).translate(0, 4.9, -1.2)), 0xfffdf5);
    const stripe = paint(stripUV(new THREE.BoxGeometry(2.46, 0.34, 6.8).translate(0, 0.32, 0)), 0x0288d1);
    const bg = keep(mergeGeometries([hull, mast, sail, stripe]));
    [hull, mast, sail, stripe].forEach((p) => p.dispose());
    bg.computeVertexNormals();
    const bm = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42 }));
    const rnd = mulberry(77);
    for (let k = 0; k < 6; k++) {
      const a = rnd() * Math.PI * 2, r = ISLAND_R * (1.12 + rnd() * 0.3);
      const b = new THREE.Mesh(bg, bm);
      b.position.set(cx + Math.cos(a) * r, WATER, cz + Math.sin(a) * r);
      b.rotation.y = a + Math.PI / 2;
      b.userData = { a, r, speed: (0.004 + rnd() * 0.004) * (rnd() < 0.5 ? 1 : -1), ph: rnd() * 6 };
      b.scale.setScalar(1.7);
      root.add(b); boats.push(b);
    }

    // 6 Giant Festive E2 Hot Air Balloons + Iconic Animated Ferris Wheel + Paddock Tents + City/Neon Skyscrapers!
    // Iconic Giant Animated Ferris Wheel landmark overlooking the circuit skyline!
    {
      const fi = Math.floor(L.N * 0.12) % L.N;
      const fx = L.px[fi] + L.rx[fi] * -105;
      const fz = L.pz[fi] + L.rz[fi] * -105;
      const fy = Math.max(WATER + 1, natural(fx, fz)) - 1;
      const fRoot = new THREE.Group();
      fRoot.position.set(fx, fy, fz);
      fRoot.rotation.y = L.head[fi] + 0.5;
      const steelM = keep(new THREE.MeshStandardMaterial({ color: isNight ? 0x6b7aa1 : 0xf4f7ff, roughness: 0.28, metalness: 0.72 }));
      const legGeo = keep(new THREE.CylinderGeometry(0.9, 1.35, 48, 8));
      for (const side of [-4.2, 4.2]) {
        for (const tilt of [-0.36, 0.36]) {
          const leg = new THREE.Mesh(legGeo, steelM);
          leg.position.set(side, 22, tilt * 24);
          leg.rotation.x = tilt;
          leg.castShadow = true;
          fRoot.add(leg);
        }
      }
      const wheel = new THREE.Group();
      wheel.position.y = 42;
      const rimGeo = keep(new THREE.TorusGeometry(28, 0.9, 10, 48));
      const rimInner = keep(new THREE.TorusGeometry(24.5, 0.55, 8, 48));
      const glowRimMat = keep(new THREE.MeshBasicMaterial({ color: isNight ? 0x00f0ff : isSunset ? 0xffd54f : 0xff4757, toneMapped: false }));
      const r1 = new THREE.Mesh(rimGeo, steelM); r1.position.z = -3.0; wheel.add(r1);
      const r2 = new THREE.Mesh(rimGeo, steelM); r2.position.z = 3.0; wheel.add(r2);
      const rg1 = new THREE.Mesh(rimInner, glowRimMat); rg1.position.z = -3.1; wheel.add(rg1);
      const rg2 = new THREE.Mesh(rimInner, glowRimMat); rg2.position.z = 3.1; wheel.add(rg2);
      const spokeGeo = keep(new THREE.CylinderGeometry(0.28, 0.28, 56, 6));
      const podGeo = keep(new THREE.BoxGeometry(3.4, 3.2, 4.4));
      const bulbGeo = keep(new THREE.SphereGeometry(0.65, 8, 6));
      const bulbMat = keep(new THREE.MeshBasicMaterial({ color: isNight ? 0xff77e9 : 0xfff59d, toneMapped: false }));
      const podCols = [0xff4757, 0xffd23f, 0x2ecc71, 0x1e88e5, 0xab47bc, 0xff80ab];
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        if (k < 6) {
          const sp = new THREE.Mesh(spokeGeo, steelM);
          sp.rotation.z = a;
          wheel.add(sp);
        }
        const pod = new THREE.Mesh(podGeo, keep(new THREE.MeshStandardMaterial({ color: podCols[k % podCols.length], roughness: 0.3, metalness: 0.2, emissive: isNight ? podCols[k % podCols.length] : 0, emissiveIntensity: isNight ? 0.45 : 0 })));
        pod.position.set(Math.cos(a) * 28, Math.sin(a) * 28, 0);
        wheel.add(pod);
        ferrisPods.push(pod);
        const bulb = new THREE.Mesh(bulbGeo, bulbMat);
        bulb.position.set(Math.cos(a) * 28, Math.sin(a) * 28, 3.5);
        wheel.add(bulb);
      }
      fRoot.add(wheel);
      root.add(fRoot);
      ferrisWheel = wheel;
    }
    const bConfigs = [
      { c1: '#ff4757', c2: '#ffd23f', ang: 0.25, dist: 330, y: 78 },
      { c1: '#1e88e5', c2: '#69f0ae', ang: 1.35, dist: 380, y: 92 },
      { c1: '#ab47bc', c2: '#ff80ab', ang: 2.45, dist: 350, y: 84 },
      { c1: '#ff8a1f', c2: '#fff176', ang: 3.45, dist: 410, y: 96 },
      { c1: '#00acc1', c2: '#ffffff', ang: 4.55, dist: 340, y: 80 },
      { c1: '#43a047', c2: '#ffd54f', ang: 5.55, dist: 370, y: 88 },
    ];
    const bEnvGeo = keep(new THREE.SphereGeometry(12, 22, 16));
    bEnvGeo.scale(1, 1.18, 1);
    const bBaskGeo = keep(new THREE.BoxGeometry(4.2, 3.2, 4.2).translate(0, -16.8, 0));
    const bRopeGeo = keep(new THREE.CylinderGeometry(0.08, 0.08, 6.2, 5));
    const bBaskMat = keep(new THREE.MeshStandardMaterial({ color: 0x8d5a32, roughness: 0.85 }));
    const bRopeMat = keep(new THREE.MeshStandardMaterial({ color: 0x5c4028, roughness: 0.9 }));
    for (let k = 0; k < bConfigs.length; k++) {
      const cfg = bConfigs[k];
      const tex = keep(TX.makeBalloonTexture(cfg.c1, cfg.c2, '#ffffff'));
      const bMat = keep(new THREE.MeshStandardMaterial({
        map: tex, normalMap: fabricNorm, normalScale: new THREE.Vector2(0.24, 0.24),
        roughness: 0.56, metalness: 0.04, envMapIntensity: 0.62,
        emissive: isNight ? new THREE.Color(cfg.c1) : new THREE.Color(0x000000),
        emissiveMap: isNight ? tex : null,
        emissiveIntensity: isNight ? 0.55 : 0,
      }));
      const grp = new THREE.Group();
      grp.add(new THREE.Mesh(bEnvGeo, bMat));
      grp.add(new THREE.Mesh(bBaskGeo, bBaskMat));
      for (const [rx, rz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) {
        const rp = new THREE.Mesh(bRopeGeo, bRopeMat);
        rp.position.set(rx * 1.15, -13.2, rz * 1.15);
        rp.rotation.set(rz * -0.09, 0, rx * 0.09);
        grp.add(rp);
      }
      const bx = cx + Math.cos(cfg.ang) * cfg.dist;
      const bz = cz + Math.sin(cfg.ang) * cfg.dist;
      grp.position.set(bx, cfg.y, bz);
      grp.userData = { bx, bz, baseY: cfg.y, ph: k * 1.1, rad: 16 };
      root.add(grp);
      balloons.push(grp);
    }

    // Soft feathered atmospheric dust / pollen motes drifting in sunlight (adds subtle AAA depth & air volume!)
    const moteCount = 420;
    const mPos = new Float32Array(moteCount * 3);
    const mRnd = mulberry(909);
    for (let k = 0; k < moteCount; k++) {
      const i = (mRnd() * L.N) | 0;
      const lat = (mRnd() - 0.5) * 85;
      mPos[k * 3] = L.px[i] + L.rx[i] * lat;
      mPos[k * 3 + 1] = L.py[i] + 1.2 + mRnd() * 14.0;
      mPos[k * 3 + 2] = L.pz[i] + L.rz[i] * lat;
    }
    const moteGeo = keep(new THREE.BufferGeometry());
    moteGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
    const moteTex = (() => {
      const mc = document.createElement('canvas'); mc.width = mc.height = 32;
      const mg = mc.getContext('2d');
      const gr = mg.createRadialGradient(16, 16, 1, 16, 16, 15);
      gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.5, 'rgba(255,245,215,0.35)'); gr.addColorStop(1, 'rgba(255,245,215,0)');
      mg.fillStyle = gr; mg.fillRect(0, 0, 32, 32);
      const t = new THREE.CanvasTexture(mc); t.colorSpace = THREE.SRGBColorSpace;
      return keep(t);
    })();
    const moteMat = keep(new THREE.PointsMaterial({
      map: moteTex, color: isNight ? 0x9fe8ff : isSunset ? 0xffd1a0 : 0xfff7dc,
      size: isNight ? 0.48 : 0.34, transparent: true, opacity: isNight ? 0.24 : isSunset ? 0.12 : 0.0,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
    }));
    const motes = new THREE.Points(moteGeo, moteMat);
    motes.name = 'atmosphericMotes';
    root.add(motes);
    envMotes = motes;

    // Solid-core grounded contact AO skirt under paddock festival tents (visible right to the tent wall!)
    const tentAO = (() => {
      const tc = document.createElement('canvas'); tc.width = tc.height = 128;
      const tg = tc.getContext('2d');
      const gr = tg.createRadialGradient(64, 64, 10, 64, 64, 62);
      gr.addColorStop(0.0, 'rgba(6,10,16,0.92)');
      gr.addColorStop(0.56, 'rgba(6,10,16,0.82)');
      gr.addColorStop(0.80, 'rgba(6,10,16,0.34)');
      gr.addColorStop(1.0, 'rgba(6,10,16,0.0)');
      tg.fillStyle = gr; tg.fillRect(0, 0, 128, 128);
      const t = new THREE.CanvasTexture(tc); t.colorSpace = THREE.SRGBColorSpace;
      return keep(t);
    })();
    const tentAOGeo = keep(new THREE.PlaneGeometry(28, 28).rotateX(-Math.PI / 2));
    const tentAOMat = keep(new THREE.MeshBasicMaterial({ map: tentAO, transparent: true, opacity: 0.94, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    // Vibrant paddock festival tents behind the grandstands (eliminates empty zones on ALL tracks!)
    const tentColors = isNight ? [['#7c3aed', '#00e5ff'], ['#db2777', '#fde047']] : [['#e53935', '#ffffff'], ['#1e88e5', '#ffd23f']];
    const tentTopGeo = keep(new THREE.ConeGeometry(7.2, 4.6, 8).translate(0, 7.2, 0));
    const tentBodyGeo = keep(new THREE.CylinderGeometry(6.2, 6.2, 5.0, 8).translate(0, 2.5, 0));
    // Bold festive carnival tent walls + scalloped valance skirt + gold-framed warm glowing doorway!
    const tentWallTex = (() => {
      const wc = document.createElement('canvas'); wc.width = 512; wc.height = 128;
      const wg = wc.getContext('2d');
      wg.fillStyle = isNight ? '#242c64' : '#f7f2e8'; wg.fillRect(0, 0, 512, 128);
      for (let x = 0; x < 512; x += 64) {
        wg.fillStyle = isNight ? 'rgba(0,229,255,0.52)' : 'rgba(205,42,42,0.72)';
        wg.fillRect(x, 0, 32, 128);
        wg.fillStyle = 'rgba(0,0,0,0.16)'; wg.fillRect(x, 0, 2, 128);
      }
      // Scalloped gold-trimmed valance skirt along roof line
      wg.fillStyle = isNight ? '#7c3aed' : '#ffd54f';
      wg.fillRect(0, 0, 512, 10);
      for (let x = 0; x < 512; x += 32) {
        wg.beginPath(); wg.arc(x + 16, 10, 16, 0, Math.PI); wg.fill();
      }
      // Warm amber glowing interior arched doorway framed in gold
      const dr = wg.createLinearGradient(256, 38, 256, 128);
      dr.addColorStop(0.0, '#2a1812'); dr.addColorStop(0.55, '#4a2916'); dr.addColorStop(1.0, '#7c4b22');
      wg.fillStyle = dr;
      wg.beginPath(); wg.roundRect(226, 38, 60, 90, [26, 26, 0, 0]); wg.fill();
      wg.strokeStyle = '#ffd54f'; wg.lineWidth = 4;
      wg.beginPath(); wg.roundRect(226, 38, 60, 90, [26, 26, 0, 0]); wg.stroke();
      const t = new THREE.CanvasTexture(wc); t.colorSpace = THREE.SRGBColorSpace;
      return keep(t);
    })();
    // Real Quaternius CC0 Traffic Lights along start straight corners (Night & Sunset city tracks!)
    const tlModel = cc0.models.trafficLight;
    if (tlModel && tlModel.parts.length && (isNight || isSunset)) {
      const tlSpots = [];
      for (const distOff of [42, -55, 130]) {
        const i = ((Math.round(distOff / L.ds)) % L.N + L.N) % L.N;
        if (L.bridge[i] > 0.2) continue;
        const side = distOff > 0 ? 1 : -1;
        const lat = side * ((side > 0 ? L.wallR[i] : L.wallL[i]) + 2.4);
        tlSpots.push({ x: L.px[i] + L.rx[i] * lat, y: L.py[i], z: L.pz[i] + L.rz[i] * lat, rot: L.head[i] + Math.PI });
      }
      if (tlSpots.length) {
        const m4 = new THREE.Matrix4();
        for (const part of tlModel.parts) {
          const isBulb = part.role === 'light' || part.role === 'glass';
          const mat = keep(new THREE.MeshStandardMaterial({
            color: isBulb ? 0x00ffaa : part.color,
            emissive: isBulb ? 0x00ff88 : 0x000000,
            emissiveIntensity: isBulb ? 2.2 : 0,
            roughness: isBulb ? 0.15 : 0.45, metalness: isBulb ? 0.1 : 0.55,
          }));
          const im = new THREE.InstancedMesh(part.geo, mat, tlSpots.length);
          tlSpots.forEach((s, k) => { m4.makeRotationY(s.rot).setPosition(s.x, s.y, s.z); im.setMatrixAt(k, m4); });
          im.castShadow = !isBulb;
          root.add(im);
        }
      }
    }
    const cc0Fabric = clonePBR('fabric', 4, 2);
    if (cc0Fabric) { keep(cc0Fabric.map); keep(cc0Fabric.normalMap); keep(cc0Fabric.roughnessMap); }
    const tentBodyMat = keep(new THREE.MeshStandardMaterial({
      map: tentWallTex,
      normalMap: cc0Fabric ? cc0Fabric.normalMap : fabricNorm,
      roughnessMap: cc0Fabric ? cc0Fabric.roughnessMap : null,
      normalScale: new THREE.Vector2(cc0Fabric ? 0.55 : 0.28, cc0Fabric ? 0.55 : 0.28),
      roughness: 0.85, envMapIntensity: 0.30,
    }));
    for (let k = 0; k < 6; k++) {
      const i = ((Math.round((-110 + k * 42) / L.ds)) % L.N + L.N) % L.N;
      const side = k % 2 === 0 ? 1 : -1;
      const lat = side * ((side > 0 ? L.wallR[i] : L.wallL[i]) + 28);
      const tx = L.px[i] + L.rx[i] * lat, tz = L.pz[i] + L.rz[i] * lat;
      const ty = Math.max(WATER + 0.5, heightAt(tx, tz));
      const pair = tentColors[k % tentColors.length];
      const tTex = keep(TX.makeTentTexture(pair[0], pair[1]));
      const grp = new THREE.Group();
      const bodyM = new THREE.Mesh(tentBodyGeo, tentBodyMat); bodyM.castShadow = true; bodyM.receiveShadow = true; grp.add(bodyM);
      const top = new THREE.Mesh(tentTopGeo, keep(new THREE.MeshStandardMaterial({
        map: tTex,
        normalMap: cc0Fabric ? cc0Fabric.normalMap : fabricNorm,
        roughnessMap: cc0Fabric ? cc0Fabric.roughnessMap : null,
        normalScale: new THREE.Vector2(cc0Fabric ? 0.50 : 0.28, cc0Fabric ? 0.50 : 0.28),
        roughness: 0.72, envMapIntensity: 0.38,
      })));
      top.castShadow = true; top.receiveShadow = true; grp.add(top);
      // Raised from 0.08 -> 0.36 so world Y = ty + 0.06 sits FLUSH on grass (zero buried AO!)
      const aoDisc = new THREE.Mesh(tentAOGeo, tentAOMat); aoDisc.position.y = 0.44; grp.add(aoDisc);
      grp.position.set(tx, ty - 0.3, tz);
      root.add(grp);
    }

    // Stylized Pixar City Skyscrapers & Glowing Towers for E2 City Sunset & Starvard Night!
    if (isSunset || isNight) {
      const bRnd = mulberry(isNight ? 777 : 555);
      const skyRough = keep(TX.makeSkyscraperRoughnessTexture());
      const tMats = [0, 1, 2, 3].map((s) => {
        const tex = keep(TX.makeSkyscraperTexture(THEME, s));
        return keep(new THREE.MeshStandardMaterial({
          map: tex,
          roughnessMap: skyRough,
          roughness: 1.0, metalness: 0.45, envMapIntensity: 0.95,
          emissiveMap: tex, emissive: isNight ? 0xffffff : 0xffbb66,
          emissiveIntensity: isNight ? 0.90 : 0.82,
        }));
      });
      const bBoxGeo = keep(new THREE.BoxGeometry(1, 1, 1));
      const bCapGeo = keep(new THREE.BoxGeometry(1.04, 0.04, 1.04));
      const bSpireGeo = keep(new THREE.CylinderGeometry(0.18, 0.45, 18, 6).translate(0, 9, 0));
      const bBeaconGeo = keep(new THREE.SphereGeometry(0.75, 8, 6));
      const capMat = keep(new THREE.MeshBasicMaterial({ color: isNight ? 0x00f0ff : 0xffd54f, toneMapped: false }));
      const beaconMat = keep(new THREE.MeshBasicMaterial({ color: isNight ? 0xff4fd8 : 0xff6b4a, toneMapped: false }));
      const spireMat = keep(new THREE.MeshStandardMaterial({ color: isNight ? 0x262e58 : 0x454f6b, roughness: 0.35, metalness: 0.72 }));
      let placed = 0;
      for (let attempt = 0; attempt < 260 && placed < 34; attempt++) {
        const a = bRnd() * Math.PI * 2;
        const dist = 260 + bRnd() * 440;
        const bx = cx + Math.cos(a) * dist, bz = cz + Math.sin(a) * dist;
        if (!spot(bx, bz, 30).ok) continue;
        const by = natural(bx, bz);
        if (by < WATER + 1) continue;
        const w = 18 + bRnd() * 24, d = 18 + bRnd() * 24, h = 52 + bRnd() * 115;
        const rotY = bRnd() * 0.6;
        const m = new THREE.Mesh(bBoxGeo, tMats[placed % tMats.length]);
        m.scale.set(w, h, d);
        m.position.set(bx, by + h / 2 - 4, bz);
        m.rotation.y = rotY;
        root.add(m);
        const cap = new THREE.Mesh(bCapGeo, capMat);
        cap.scale.set(w, 1, d);
        cap.position.set(bx, by + h - 4, bz);
        cap.rotation.y = rotY;
        root.add(cap);
        // Architectural stepped setback crown + glowing antenna spire on taller towers!
        if (placed % 3 !== 0) {
          const cw = w * 0.62, cd = d * 0.62, ch = 12 + bRnd() * 16;
          const crown = new THREE.Mesh(bBoxGeo, tMats[(placed + 1) % tMats.length]);
          crown.scale.set(cw, ch, cd);
          crown.position.set(bx, by + h - 4 + ch / 2, bz);
          crown.rotation.y = rotY;
          root.add(crown);
          const crownCap = new THREE.Mesh(bCapGeo, capMat);
          crownCap.scale.set(cw, 1, cd);
          crownCap.position.set(bx, by + h - 4 + ch, bz);
          crownCap.rotation.y = rotY;
          root.add(crownCap);
          if (placed % 2 === 0) {
            const spire = new THREE.Mesh(bSpireGeo, spireMat);
            spire.position.set(bx, by + h - 4 + ch, bz);
            root.add(spire);
            const beacon = new THREE.Mesh(bBeaconGeo, beaconMat);
            beacon.position.set(bx, by + h - 4 + ch + 18, bz);
            root.add(beacon);
          }
        }
        placed++;
      }
    }

    // Giant trackside E2 billboards positioned around scenic corners
    {
      const bbGeo = keep(new THREE.BoxGeometry(13, 6.2, 0.6));
      const bbPostGeo = keep(new THREE.CylinderGeometry(0.28, 0.34, 6.5, 8));
      const postM = keep(new THREE.MeshStandardMaterial({ color: isNight ? 0x1b2042 : 0x3b4860, roughness: 0.35, metalness: 0.72 }));
      const slogans = [
        ['E2 KART', 'SPEEDWAY'], ['TURBO!', 'DRIFT BOOST'], ['★ E2 ★', 'PALM RALLY'],
      ];
      const step = Math.floor(L.N / 8);
      for (let k = 1; k < 8; k++) {
        const i = (k * step) % L.N;
        if (L.bridge[i] > 0.3) continue;
        const side = k % 2 ? 1 : -1;
        const lat = side * ((side > 0 ? L.wallR[i] : L.wallL[i]) + 9.5);
        const bx = L.px[i] + L.rx[i] * lat, bz = L.pz[i] + L.rz[i] * lat;
        const by = L.py[i];
        const tex = keep(TX.makeBillboardTexture(slogans[k % 3][0], slogans[k % 3][1], THEME, k));
        const bm = keep(new THREE.MeshStandardMaterial({
          map: tex, roughness: 0.35, emissiveMap: tex,
          emissive: isNight ? 0xffffff : 0x332211, emissiveIntensity: isNight ? 0.9 : 0.2,
        }));
        const g = new THREE.Group();
        const panel = new THREE.Mesh(bbGeo, [postM, postM, postM, postM, bm, bm]);
        panel.position.y = 6.2; panel.castShadow = true; g.add(panel);
        for (const ox of [-4.5, 4.5]) {
          const p = new THREE.Mesh(bbPostGeo, postM); p.position.set(ox, 3.25, 0); p.castShadow = true; g.add(p);
        }
        g.position.set(bx, by - 0.5, bz);
        g.rotation.y = L.head[i] + Math.PI;
        root.add(g);
      }
    }

    // Stylized soaring seabirds circling high above the lagoon & circuit
    const wingGeo = keep(new THREE.BoxGeometry(2.6, 0.08, 0.55));
    const wingMat = keep(new THREE.MeshStandardMaterial({ color: 0xfffdf8, roughness: 0.6 }));
    for (let k = 0; k < 12; k++) {
      const bird = new THREE.Group();
      const wL = new THREE.Mesh(wingGeo, wingMat);
      wL.geometry = wingGeo;
      wL.position.set(-1.1, 0, 0);
      wL.scale.set(0.85, 1, 1);
      const wR = new THREE.Mesh(wingGeo, wingMat);
      wR.position.set(1.1, 0, 0);
      wR.scale.set(0.85, 1, 1);
      bird.add(wL, wR);
      const a = (k / 12) * Math.PI * 2;
      bird.userData = { a, r: 90 + rnd() * 260, y: 42 + rnd() * 34, spd: 0.14 + rnd() * 0.12, ph: rnd() * 6, wL, wR };
      bird.scale.setScalar(0.85 + rnd() * 0.4);
      root.add(bird);
      birds.push(bird);
    }
  }

  // Quality setter for adaptive FPS scaling
  function setShadowQuality(mode) {
    if (mode === 'low') {
      sun.castShadow = false;
    } else if (mode === 'medium') {
      sun.castShadow = true;
      if (shadowRes !== 1024) {
        shadowRes = 1024;
        texel = (SH * 2) / shadowRes;
        sun.shadow.mapSize.set(1024, 1024);
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      }
    } else {
      sun.castShadow = true;
      if (shadowRes !== 2048) {
        shadowRes = 2048;
        texel = (SH * 2) / shadowRes;
        sun.shadow.mapSize.set(2048, 2048);
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      }
    }
  }

  // Live Falling Rain Streaks on Starvard Circuit Night (crisp slanted streaks wrapping smoothly around camera!)
  let rainMesh = null;
  let rainData = null;
  if (isNight) {
    const RAIN_N = 900;
    const pos = new Float32Array(RAIN_N * 2 * 3);
    const seed = new Float32Array(RAIN_N * 3);
    const rRnd = mulberry(31337);
    for (let i = 0; i < RAIN_N; i++) {
      seed[i * 3] = (rRnd() - 0.5) * 76;
      seed[i * 3 + 1] = rRnd() * 38;
      seed[i * 3 + 2] = (rRnd() - 0.5) * 76;
    }
    const rGeo = keep(new THREE.BufferGeometry());
    rGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    const rMat = keep(new THREE.LineBasicMaterial({ color: 0xaad8ff, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false }));
    rainMesh = new THREE.LineSegments(rGeo, rMat);
    rainMesh.frustumCulled = false;
    rainMesh.name = 'nightRain';
    root.add(rainMesh);
    rainData = { pos, seed, count: RAIN_N, attr: rGeo.attributes.position };
  }

  // Animated beacon/billboard flicker refs on Night
  const flickerMats = [];
  root.traverse((o) => {
    if (isNight && o.isMesh && o.material && o.material.isMeshBasicMaterial && o.material.color?.getHex?.() === 0xff4fd8) {
      flickerMats.push(o.material);
    }
  });

  // ------------------------------------------------------------------ API
  return {
    sunLight: sun,
    sunDir: SUN_DIR,
    hemiLight: hemi,
    heightAt,
    setShadowFocus,
    setShadowQuality,
    setReflectionsEnabled(v) { waterReflector.setEnabled(v); },
    setReflectionSize(w, h) { waterReflector.setSize(w, h); },
    updateReflections(scn, cam, extraHide = []) {
      waterReflector.render(scn, cam, [water, ...extraHide]);
      if (rainData && cam) {
        const cx0 = cam.position.x, cy0 = cam.position.y, cz0 = cam.position.z;
        const t = uniforms.uTime.value;
        const { pos, seed, count, attr } = rainData;
        for (let i = 0; i < count; i++) {
          const sx = seed[i * 3], sy = seed[i * 3 + 1], sz = seed[i * 3 + 2];
          const fallY = ((sy - t * 34.0) % 38 + 38) % 38 - 6;
          const x = cx0 + sx, y = cy0 + fallY, z = cz0 + sz;
          const o = i * 6;
          pos[o] = x; pos[o + 1] = y + 1.55; pos[o + 2] = z + 0.14;
          pos[o + 3] = x - 0.12; pos[o + 4] = y; pos[o + 5] = z;
        }
        attr.needsUpdate = true;
      }
    },
    update(dt, time) {
      uniforms.uTime.value = time;
      waterMat.uniforms.uTime.value = time;
      if (flickerMats.length) {
        const f = 0.72 + 0.28 * Math.sin(time * 9.0) * Math.sin(time * 2.7);
        for (const fm of flickerMats) fm.color.setRGB(1.0 * f, 0.31 * f, 0.85 * f);
      }
      if (ferrisWheel) {
        ferrisWheel.rotation.z = time * 0.14;
        for (const pod of ferrisPods) pod.rotation.z = -ferrisWheel.rotation.z;
      }
      if (envMotes) envMotes.position.y = Math.sin(time * 0.35) * 1.4;
      cloudGroup.rotation.y = time * 0.0038;
      for (const b of boats) {
        const u = b.userData;
        const a = u.a + time * u.speed;
        b.position.x = cx + Math.cos(a) * u.r;
        b.position.z = cz + Math.sin(a) * u.r;
        b.position.y = WATER - 0.2 + Math.sin(time * 1.3 + u.ph) * 0.28;
        b.rotation.y = -a + (u.speed > 0 ? 0 : Math.PI);
        b.rotation.z = Math.sin(time * 1.1 + u.ph) * 0.06;
      }
      for (const bl of balloons) {
        const u = bl.userData;
        bl.position.y = u.baseY + Math.sin(time * 0.45 + u.ph) * 5.0;
        bl.position.x = u.bx + Math.cos(time * 0.14 + u.ph) * u.rad;
        bl.position.z = u.bz + Math.sin(time * 0.12 + u.ph) * u.rad;
        bl.rotation.y = time * 0.08 + u.ph;
      }
      for (const br of birds) {
        const u = br.userData;
        const a = u.a + time * u.spd;
        br.position.set(cx + Math.cos(a) * u.r, u.y + Math.sin(time * 0.7 + u.ph) * 3.5, cz + Math.sin(a) * u.r);
        br.rotation.y = -a;
        const flap = Math.sin(time * 6.5 + u.ph) * 0.55;
        u.wL.rotation.z = flap;
        u.wR.rotation.z = -flap;
      }
    },
    dispose() {
      scene.remove(hemi, sun, sun.target, fill, giBounce, amb);
      if (sun.shadow && sun.shadow.map) sun.shadow.map.dispose();
      root.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
      disposables.forEach((d) => d && d.dispose && d.dispose());
      if (envRT) envRT.dispose();
      if (scene.environment === (envRT && envRT.texture)) scene.environment = prevEnv || null;
      scene.fog = prevFog || null;
      scene.background = prevBg || null;
    },
  };
}
