// Environment (Pixar Golden-Hour Tropical Coast):
// Gradient sunlit sky, soft volumetric clouds, sculpted mountains, rich terrain, crystal turquoise water,
// smooth Pixar trees/palms/flowers, grandstands with cheering crowd, E2 balloons, birds, lamp posts & beach tents.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as TX from './track-textures.js';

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

  // Theme-specific Pixar palettes & sun/moon angles
  const SUN_DIR = isNight
    ? new THREE.Vector3(-0.42, 0.48, 0.77).normalize()
    : isSunset
      ? new THREE.Vector3(0.28, 0.19, 0.94).normalize()
      : new THREE.Vector3(0.46, 0.42, 0.78).normalize();
  const COL = isNight ? {
    zenith:  new THREE.Color(0x090b2a),
    mid:     new THREE.Color(0x1b1c5c),
    horizon: new THREE.Color(0x523196),
    fogCol:  new THREE.Color(0x1d1c4c),
    bottom:  new THREE.Color(0x141538),
    sun:     new THREE.Color(0xeef5ff),
  } : isSunset ? {
    zenith:  new THREE.Color(0x28236e),
    mid:     new THREE.Color(0xc4487d),
    horizon: new THREE.Color(0xffb56b),
    fogCol:  new THREE.Color(0xe68f78),
    bottom:  new THREE.Color(0x9e5874),
    sun:     new THREE.Color(0xffe0a3),
  } : {
    zenith:  new THREE.Color(0x1656c4),
    mid:     new THREE.Color(0x41a6f7),
    horizon: new THREE.Color(0xffdcb0),
    fogCol:  new THREE.Color(0xcbe2f8),
    bottom:  new THREE.Color(0x7fbbe3),
    sun:     new THREE.Color(0xffe7b8),
  };

  const cx = (L.bounds.minX + L.bounds.maxX) / 2, cz = (L.bounds.minZ + L.bounds.maxZ) / 2;
  const ISLAND_R = 760;

  // ------------------------------------------------------------------ sky dome (day / sunset / starry aurora night)
  const skyMat = keep(new THREE.ShaderMaterial({
    uniforms: {
      uZenith: { value: COL.zenith }, uMid: { value: COL.mid }, uHorizon: { value: COL.horizon },
      uFog: { value: COL.fogCol }, uBottom: { value: COL.bottom },
      uSunDir: { value: SUN_DIR }, uSunColor: { value: COL.sun },
      uTime: uniforms.uTime,
      uNight: { value: isNight ? 1.0 : 0.0 },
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
      varying vec3 vDir;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        float sd = max(dot(d, uSunDir), 0.0);
        vec3 horMix = mix(uFog, uHorizon, pow(sd, 1.6) * 0.78 + 0.22);
        vec3 col;
        if (y > 0.0) {
          vec3 low = mix(horMix, uMid, smoothstep(0.0, 0.24, y));
          col = mix(low, uZenith, pow(smoothstep(0.18, 0.82, y), 0.85));
          if (uNight > 0.5 && y > 0.04) {
            // Soft cyan-violet aurora ribbon
            float band = sin(d.x * 5.0 + uTime * 0.25 + vn(vec2(d.x * 3.0, d.z * 3.0)) * 2.5);
            float aur = smoothstep(0.12, 0.42, y) * (1.0 - smoothstep(0.45, 0.78, y)) * smoothstep(0.3, 0.95, band);
            col += mix(vec3(0.1, 0.78, 0.9), vec3(0.75, 0.25, 0.95), 0.5 + 0.5 * sin(d.z * 4.0 + uTime * 0.15)) * aur * 0.24;
            // Twinkling stars
            vec2 sp = floor(d.xz / (y + 0.22) * 140.0);
            float st = h21(sp);
            if (st > 0.992) {
              float tw = 0.65 + 0.35 * sin(uTime * (2.5 + st * 4.0) + st * 90.0);
              col += vec3(0.9, 0.95, 1.0) * tw * smoothstep(0.04, 0.22, y) * 1.4;
            }
          } else if (y > 0.05) {
            vec2 cuv = d.xz / (y + 0.18) * 1.4 + vec2(uTime * 0.004, uTime * 0.002);
            float c1 = vn(cuv * 2.2) * 0.6 + vn(cuv * 5.0 + 3.1) * 0.4;
            float wisp = smoothstep(0.56, 0.88, c1) * smoothstep(0.05, 0.26, y) * (1.0 - smoothstep(0.6, 0.95, y));
            col = mix(col, mix(vec3(1.0, 0.96, 0.9), uSunColor, pow(sd, 2.0) * 0.7), wisp * 0.24);
          }
        } else {
          col = mix(horMix, uBottom, smoothstep(0.0, -0.18, y));
        }
        // Sun / Moon disk + atmospheric glow
        float disk = smoothstep(uNight > 0.5 ? 0.9985 : 0.9988, uNight > 0.5 ? 0.9991 : 0.9995, sd);
        col += uSunColor * (disk * (uNight > 0.5 ? 2.6 : 3.8) + pow(sd, 80.0) * 0.65 + pow(sd, 12.0) * 0.26 + pow(sd, 3.0) * 0.10);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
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

  // Rich PMREM environment map built from our golden-hour sky + lush bounce for PBR karts & chrome
  let envRT = null;
  const prevEnv = scene.environment, prevBg = scene.background, prevFog = scene.fog;
  try {
    if (renderer && renderer.isWebGLRenderer) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      envScene.add(makeSky());
      const ground = new THREE.Mesh(
        new THREE.CircleGeometry(450, 32).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0x5aa644 })
      );
      ground.position.y = -20; envScene.add(ground);
      envRT = pmrem.fromScene(envScene, 0.025, 0.1, 2000);
      ground.geometry.dispose(); ground.material.dispose();
      pmrem.dispose();
      scene.environment = envRT.texture;
      if ('environmentIntensity' in scene) scene.environmentIntensity = 0.72;
    }
  } catch (e) { envRT = null; }
  scene.background = COL.fogCol.clone();
  scene.fog = new THREE.FogExp2(COL.fogCol.getHex(), isNight ? 0.00062 : isSunset ? 0.00056 : 0.00050);

  // ------------------------------------------------------------------ rich themed Pixar 3-point lighting
  const hemi = new THREE.HemisphereLight(
    isNight ? 0x6b8cff : isSunset ? 0xffb3a0 : 0x9bd6ff,
    isNight ? 0x26215a : isSunset ? 0x633b50 : 0x6ea04c,
    isNight ? 1.15 : isSunset ? 1.05 : 1.12
  );
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(isNight ? 0xbdd7ff : isSunset ? 0xffb470 : 0xffe1b0, isNight ? 2.05 : isSunset ? 3.25 : 3.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const SH = 78;
  Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 1, far: 620 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.045;
  sun.shadow.radius = 2.5;
  scene.add(sun);
  scene.add(sun.target);

  // Opposite-side cool/magenta fill light for crisp Pixar rim separation!
  const fill = new THREE.DirectionalLight(isNight ? 0xd966ff : isSunset ? 0x8f9eff : 0x9ad2ff, isNight ? 0.85 : 0.65);
  fill.position.set(-SUN_DIR.x * 100, 55, -SUN_DIR.z * 100);
  scene.add(fill);

  // Safety ambient lift so night track & shadowed kart faces stay vibrant and super readable!
  const amb = new THREE.AmbientLight(isNight ? 0x454a8a : 0xfff0e0, isNight ? 0.65 : 0.20);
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
    const sandWet = new THREE.Color(isNight ? 0x2c3259 : isSunset ? 0xb57863 : 0xcab072);
    const sand    = new THREE.Color(isNight ? 0x3b4875 : isSunset ? 0xe8ab7b : 0xfbe2a2);
    const g1      = new THREE.Color(isNight ? 0x1d3b66 : isSunset ? 0x5c803b : 0x47a832);
    const g2      = new THREE.Color(isNight ? 0x2c5685 : isSunset ? 0x9aa842 : 0x88d948);
    const g3      = new THREE.Color(isNight ? 0x162b4f : isSunset ? 0x3e5e32 : 0x2f7d32);
    const rock    = new THREE.Color(isNight ? 0x32335e : isSunset ? 0x8e6b6b : 0xa6947e);
    const under   = new THREE.Color(isNight ? 0x1c4a6b : isSunset ? 0x5c6878 : 0x4da89b);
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
  const terrainMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, map: detail, roughness: 0.92, metalness: 0.0 }));
  const terrain = new THREE.Mesh(tGeo, terrainMat);
  terrain.receiveShadow = true; terrain.name = 'terrain';
  root.add(terrain);

  // ------------------------------------------------------------------ crystal turquoise water
  const depthTex = keep(new THREE.DataTexture(depthData, res, res, THREE.RGBAFormat));
  depthTex.magFilter = THREE.LinearFilter; depthTex.minFilter = THREE.LinearFilter;
  depthTex.needsUpdate = true;
  const waterMat = keep(new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 },
      uSunDir: { value: SUN_DIR.clone() },
      uDeep:    { value: new THREE.Color(isNight ? 0x05184a : isSunset ? 0x2c2463 : 0x045ba8) },
      uShallow: { value: new THREE.Color(isNight ? 0x1a78cc : isSunset ? 0xd96875 : 0x28e2d8) },
      uSky:     { value: new THREE.Color(isNight ? 0x4b2ea8 : isSunset ? 0xff9b78 : 0x8ed2ff) },
      uSunCol:  { value: new THREE.Color(isNight ? 0xaaddff : isSunset ? 0xffd07a : 0xffe5b4) },
      uFoam: { value: new THREE.Color(0xffffff) },
      uDepth: { value: null },
      uBounds: { value: new THREE.Vector3(cx - T_SIZE / 2, cz - T_SIZE / 2, T_SIZE) },
    }]),
    vertexShader: /* glsl */`
      varying vec3 vWorld;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform vec3 uSunDir; uniform vec3 uDeep; uniform vec3 uShallow;
      uniform vec3 uSky; uniform vec3 uSunCol; uniform vec3 uFoam;
      uniform sampler2D uDepth; uniform vec3 uBounds;
      varying vec3 vWorld;
      #include <fog_pars_fragment>
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      vec2 waveGrad(vec2 p, float t) {
        vec2 g = vec2(0.0);
        vec2 d1 = normalize(vec2(0.7, 0.4)), d2 = normalize(vec2(-0.3, 0.9)), d3 = normalize(vec2(0.9, -0.5)), d4 = normalize(vec2(-0.8, -0.3));
        g += d1 * cos(dot(p, d1) * 0.12 + t * 1.4) * 0.22;
        g += d2 * cos(dot(p, d2) * 0.21 + t * 1.8) * 0.16;
        g += d3 * cos(dot(p, d3) * 0.39 + t * 2.5) * 0.11;
        g += d4 * cos(dot(p, d4) * 0.65 + t * 3.1) * 0.08;
        float e = 0.35;
        vec2 q = p * 0.36 + vec2(t * 0.42, t * 0.28);
        float n0 = vn(q), nx = vn(q + vec2(e, 0.0)), nz = vn(q + vec2(0.0, e));
        g += vec2(nx - n0, nz - n0) / e * 0.2;
        return g;
      }
      void main() {
        vec2 p = vWorld.xz;
        vec2 g = waveGrad(p, uTime);
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 V = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - max(dot(n, V), 0.0), 3.6);
        vec2 duv = (p - uBounds.xy) / uBounds.z;
        float depth = 1.0;
        if (duv.x > 0.0 && duv.x < 1.0 && duv.y > 0.0 && duv.y < 1.0) depth = texture2D(uDepth, duv).r;
        vec3 col = mix(uShallow, uDeep, smoothstep(0.02, 0.58, depth));
        // Subtle turquoise shallow caustics shimmer
        float caus = smoothstep(0.58, 0.92, vn(p * 0.45 + vec2(uTime * 0.5, -uTime * 0.35)) * vn(p * 0.52 - vec2(uTime * 0.3, uTime * 0.45)) * 2.2);
        col += vec3(0.18, 0.48, 0.5) * caus * (1.0 - smoothstep(0.0, 0.45, depth)) * 0.45;
        // Fresnel sky + golden sun reflection
        vec3 refSky = mix(uSky, uSunCol, pow(max(dot(reflect(-V, n), uSunDir), 0.0), 4.0) * 0.7);
        col = mix(col, refSky, clamp(fres * 0.78, 0.0, 0.8));
        // Specular sun glitter ribbon
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(n, H), 0.0), 220.0) * 3.5;
        float sparkle = step(0.980, vn(p * 1.9 + uTime * 0.9)) * pow(max(dot(n, H), 0.0), 16.0) * 1.9;
        // Crisp shoreline foam
        float foamBand = smoothstep(0.12, 0.0, depth);
        float foamWave = 0.5 + 0.5 * sin(depth * 76.0 - uTime * 2.6 + vn(p * 0.25) * 6.5);
        float foam = clamp(foamBand * foamWave + smoothstep(0.032, 0.0, depth), 0.0, 1.0) * step(0.001, depth + 0.001);
        col = mix(col, uFoam, foam * 0.92);
        col += (spec + sparkle) * vec3(1.0, 0.92, 0.75);
        float alpha = mix(0.62, 0.96, smoothstep(0.0, 0.32, depth));
        alpha = max(alpha, foam);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true, fog: true, depthWrite: true,
  }));
  waterMat.uniforms.uDepth.value = depthTex;
  const waterGeo = keep(new THREE.PlaneGeometry(9000, 9000, 1, 1).rotateX(-Math.PI / 2));
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.position.set(cx, WATER, cz);
  water.name = 'water';
  water.renderOrder = 1;
  root.add(water);

  // ------------------------------------------------------------------ sculpted Pixar coastal mountains (smooth, layered, hazy)
  {
    const rnd = mulberry(99);
    const geos = [];
    const haze = COL.fogCol.clone();
    const grass = new THREE.Color(0x479444), rockC = new THREE.Color(0x767f98), warmRock = new THREE.Color(0x9a8c82), snow = new THREE.Color(0xfff6ea);
    const count = 24;
    for (let m = 0; m < count; m++) {
      const ang = (m / count) * Math.PI * 2 + rnd() * 0.16;
      const dist = 1040 + rnd() * 420;
      const rad = 165 + rnd() * 195, hgt = 165 + rnd() * 270;
      const g = new THREE.ConeGeometry(rad, hgt, 18, 8).toNonIndexed();
      const pos = g.attributes.position;
      const seed = rnd() * 100;
      for (let k = 0; k < pos.count; k++) {
        let x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k);
        const hr = (y + hgt / 2) / hgt;
        const a = Math.atan2(z, x);
        const nn = fbm(Math.cos(a) * 2.2 + seed, Math.sin(a) * 2.2 + hr * 2.6, 3);
        // Sculpted ridges & softer rounded shoulder
        const ridge = 1 + (nn - 0.5) * 0.65 * (1 - hr * 0.65);
        const peakCurve = Math.pow(Math.max(0, hr), 0.92);
        x *= ridge * (0.95 + 0.15 * Math.sin(a * 3 + seed));
        z *= ridge;
        y = -hgt / 2 + peakCurve * hgt + (nn - 0.5) * hgt * 0.08 * hr;
        pos.setXYZ(k, x, y, z);
      }
      g.computeVertexNormals();
      const nrm = g.attributes.normal;
      const colors = new Float32Array(pos.count * 3);
      const c = new THREE.Color();
      for (let k = 0; k < pos.count; k++) {
        const y = pos.getY(k), ny = nrm.getY(k);
        const hr = Math.min(1, Math.max(0, (y + hgt / 2) / hgt));
        c.copy(grass).lerp(warmRock, smoothstep(0.32, 0.56, hr));
        c.lerp(rockC, smoothstep(0.50, 0.72, hr) * (1 - smoothstep(0.65, 0.92, ny)));
        c.lerp(snow, smoothstep(0.68, 0.84, hr) * (0.65 + 0.35 * ny));
        const hazeAmt = 0.28 + 0.28 * ((dist - 1040) / 420) + (1 - hr) * 0.18;
        c.lerp(haze, Math.min(0.68, hazeAmt));
        colors[k * 3] = c.r; colors[k * 3 + 1] = c.g; colors[k * 3 + 2] = c.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      stripUV(g);
      g.translate(cx + Math.cos(ang) * dist, hgt / 2 - 30, cz + Math.sin(ang) * dist);
      geos.push(g);
    }
    const mg = keep(mergeGeometries(geos));
    geos.forEach((g) => g.dispose());
    const mm = new THREE.Mesh(mg, keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.0, fog: false })));
    mm.name = 'mountains';
    root.add(mm);
  }

  // ------------------------------------------------------------------ soft volumetric-style sunlit Pixar clouds
  const cloudGroup = new THREE.Group();
  cloudGroup.position.set(cx, 0, cz);
  root.add(cloudGroup);
  {
    const rnd = mulberry(5);
    const parts = [];
    // Sculpted plump multi-puff cumulus silhouette (smooth spheres, NO flat icosahedrons!)
    const puffs = [
      [0, 5.5, 0, 12.5],
      [-10, 2.2, 1.5, 9.2],
      [10.5, 2.0, -1.0, 9.5],
      [-18, -0.5, -1, 6.8],
      [18.5, -0.8, 1.2, 6.4],
      [-4.5, 3.0, 6.0, 7.6],
      [5.5, 2.5, -5.5, 7.8],
    ];
    for (const [px, py, pz, r] of puffs) {
      const g = new THREE.SphereGeometry(r, 16, 12);
      g.scale(1.12, 0.72, 1.0);
      g.translate(px, py, pz);
      parts.push(stripUV(g.toNonIndexed()));
      g.dispose();
    }
    const cg = keep(mergeGeometries(parts));
    parts.forEach((g) => g.dispose());
    // Soft gradient cloud material (themed day/sunset/night!)
    const cm = keep(new THREE.ShaderMaterial({
      uniforms: {
        uTop: { value: new THREE.Color(isNight ? 0x6c5ba8 : isSunset ? 0xffd6a6 : 0xfffaf0) },
        uBot: { value: new THREE.Color(isNight ? 0x1c1a48 : isSunset ? 0x8b4478 : 0xbcd3f2) },
        uSun: { value: new THREE.Color(isNight ? 0x88ccff : isSunset ? 0xff8c5a : 0xffe1a8) },
        uSunDir: { value: SUN_DIR },
      },
      vertexShader: /* glsl */`
        varying vec3 vNormalW;
        varying float vH;
        void main() {
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vNormalW = normalize(mat3(modelMatrix * instanceMatrix) * normal);
          vH = clamp((position.y + 4.0) / 16.0, 0.0, 1.0);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uTop; uniform vec3 uBot; uniform vec3 uSun; uniform vec3 uSunDir;
        varying vec3 vNormalW; varying float vH;
        void main() {
          float up = vNormalW.y * 0.5 + 0.5;
          float lit = max(dot(vNormalW, uSunDir), 0.0);
          vec3 col = mix(uBot, uTop, smoothstep(0.15, 0.85, up * 0.65 + vH * 0.35));
          col = mix(col, uSun, pow(lit, 2.0) * 0.32);
          gl_FragColor = vec4(col, 0.94);
          #include <colorspace_fragment>
        }`,
      transparent: true, fog: false, depthWrite: true,
    }));
    const COUNT = 30;
    const im = new THREE.InstancedMesh(cg, cm, COUNT);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    for (let k = 0; k < COUNT; k++) {
      const a = rnd() * Math.PI * 2, r = 280 + rnd() * 780;
      p.set(Math.cos(a) * r, 170 + rnd() * 140, Math.sin(a) * r);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
      const sc = 1.2 + rnd() * 1.9;
      s.set(sc * (0.95 + rnd() * 0.3), sc * (0.75 + rnd() * 0.35), sc);
      im.setMatrixAt(k, m4.compose(p, q, s));
    }
    im.frustumCulled = false;
    cloudGroup.add(im);
  }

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
    // Striped festive roof canopy + brighter cream ceiling underside + metallic supports
    const roof = paintGrad(stripUV(new THREE.BoxGeometry(SEG_LEN + 0.12, 0.42, def.tiers * 1.6 + 3.4)), 0xfff6e5, ((k / segSamples) | 0) % 2 ? (isNight ? 0x6b21a8 : 0xe53935) : 0xfffdf8, -0.2, 0.18);
        roof.rotateX(-0.08);
        standGeos.push(place(roof, 0, roofY, backZ - (def.tiers * 1.6 + 3) / 2 + 0.3));
        // Front metallic fascia trim under canopy
        standGeos.push(place(paint(stripUV(new THREE.BoxGeometry(SEG_LEN + 0.12, 0.25, 0.35)), 0xffd54f), 0, roofY - 0.2, 0.3));
        standGeos.push(place(paint(stripUV(new THREE.CylinderGeometry(0.18, 0.2, roofY - 0.8, 10)), 0xb0bec5), -SEG_LEN / 2 + 0.3, (roofY - 0.8) / 2 + 0.9, 0.5));
      }
    }
    const sg = keep(mergeGeometries(standGeos));
    standGeos.forEach((g) => g.dispose());
    const stands = new THREE.Mesh(sg, keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.08 })));
    stands.castShadow = true; stands.receiveShadow = true; stands.name = 'grandstands';
    root.add(stands);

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

    // Cute rounded Pixar crowd (capsule torso + raised arms + smooth sphere head + cap accents!)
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
      m4.makeRotationY(cr.rot).setPosition(cr.p);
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

    // Lamp posts with warm glowing Pixar globes
    if (lampSpots.length) {
      const lpBase = stripUV(new THREE.CylinderGeometry(0.14, 0.22, 6.2, 8).translate(0, 3.1, 0).toNonIndexed());
      const lpArm = stripUV(new THREE.CylinderGeometry(0.08, 0.08, 1.5, 6).rotateZ(Math.PI / 2).translate(-0.7, 6.1, 0).toNonIndexed());
      const lpGeo = keep(mergeGeometries([lpBase, lpArm]));
      lpBase.dispose(); lpArm.dispose();
      const lpMat = keep(new THREE.MeshStandardMaterial({ color: 0x3b4860, roughness: 0.32, metalness: 0.72 }));
      const bulbGeo = keep(new THREE.SphereGeometry(0.38, 12, 10).translate(-1.35, 6.0, 0));
      const bulbMat = keep(new THREE.MeshStandardMaterial({ color: 0xfff8dc, emissive: 0xffd570, emissiveIntensity: 1.55, roughness: 0.15 }));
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

    const smoothLeaf = (opts) => keep(new THREE.MeshStandardMaterial({ roughness: 0.76, metalness: 0.0, ...opts }));
    const barkMat = keep(new THREE.MeshStandardMaterial({ color: 0x7b4c2d, roughness: 0.92 }));
    const palmBarkMat = keep(new THREE.MeshStandardMaterial({ color: 0xa47849, roughness: 0.90 }));

    // Pixar rounded lush tree (smooth spheres with vertical warm-sunlit gradient!)
    const trunkGeo = keep(stripUV(new THREE.CylinderGeometry(0.32, 0.54, 3.6, 10).translate(0, 1.8, 0)));
    const canopyParts = [
      paintGrad(stripUV(new THREE.SphereGeometry(2.55, 14, 10).translate(0, 4.7, 0)), 0x2d6e26, 0x99ea55, 2.2, 7.6),
      paintGrad(stripUV(new THREE.SphereGeometry(1.95, 12, 9).translate(1.4, 4.0, 0.65)), 0x2b6825, 0x8be24e, 2.2, 7.0),
      paintGrad(stripUV(new THREE.SphereGeometry(1.75, 12, 9).translate(-1.25, 4.2, -0.85)), 0x286223, 0x86df4c, 2.2, 7.0),
      paintGrad(stripUV(new THREE.SphereGeometry(1.65, 12, 9).translate(0.25, 6.15, 0.15)), 0x3b8630, 0xa8f060, 4.2, 7.8),
    ];
    const canopyGeo = keep(mergeGeometries(canopyParts)); canopyParts.forEach((g) => g.dispose());
    const leafGradMat = smoothLeaf({ color: 0xffffff, vertexColors: true });
    const greens = [0x92e362, 0xa7ec72, 0x7cd652, 0xb6f280, 0x8ad95a, 0xc3ef78];
    const c = new THREE.Color();
    instanced(trunkGeo, barkMat, round);
    instanced(canopyGeo, leafGradMat, round, { colors: (it) => c.setHex(greens[(it.hue * greens.length) | 0]) });

    // Stylized smooth pine trees with sunlit layered boughs
    const pineTrunk = keep(stripUV(new THREE.CylinderGeometry(0.24, 0.42, 2.4, 8).translate(0, 1.2, 0)));
    const pineParts = [
      paintGrad(stripUV(new THREE.ConeGeometry(2.8, 3.5, 12).translate(0, 3.4, 0)), 0x1d5b2d, 0x4dbf5a, 1.6, 5.2),
      paintGrad(stripUV(new THREE.ConeGeometry(2.2, 3.2, 12).translate(0, 5.2, 0)), 0x226833, 0x5fd166, 3.6, 6.9),
      paintGrad(stripUV(new THREE.ConeGeometry(1.5, 2.8, 12).translate(0, 6.9, 0)), 0x2b7a3d, 0x78e274, 5.4, 8.4),
    ];
    const pineGeo = keep(mergeGeometries(pineParts)); pineParts.forEach((g) => g.dispose());
    const pineGreens = [0x82e08a, 0x93e898, 0x74d17c, 0x9ef0a2];
    instanced(pineTrunk, barkMat, pines);
    instanced(pineGeo, leafGradMat, pines, { colors: (it, k) => c.setHex(pineGreens[k % pineGreens.length]) });

    // Curved tropical palm trees with arched fronds & coconuts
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
      const f = new THREE.BoxGeometry(4.0, 0.09, 1.0, 5, 1, 1);
      const p = f.attributes.position;
      for (let v = 0; v < p.count; v++) {
        const xx = p.getX(v) + 2.0;
        p.setX(v, xx);
        p.setY(v, p.getY(v) - 0.095 * xx * xx);
        p.setZ(v, p.getZ(v) * (1 - xx / 4.4));
      }
      f.rotateY((k / 9) * Math.PI * 2 + (k % 2) * 0.16);
      f.translate(topX, topY, 0);
      const fn = paintGrad(stripUV(f.toNonIndexed()), 0x2e853c, 0x8ae655, topY - 1.6, topY + 0.2);
      frondParts.push(fn); f.dispose();
    }
    // Coconuts!
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      const cn = paint(stripUV(new THREE.SphereGeometry(0.28, 8, 6).translate(topX + Math.cos(a) * 0.34, topY - 0.34, Math.sin(a) * 0.34)), 0x6b4322);
      frondParts.push(cn);
    }
    const frondGeo = keep(mergeGeometries(frondParts)); frondParts.forEach((g) => g.dispose());
    frondGeo.computeVertexNormals();
    instanced(palmTrunkGeo, palmBarkMat, palms);
    instanced(frondGeo, keep(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.72, side: THREE.DoubleSide })), palms);

    // Smooth bushes & rounded coastal boulders
    const bushGeo = keep(paintGrad(stripUV(new THREE.SphereGeometry(1.35, 12, 9)), 0x2d7a2b, 0x8fe654, -1.2, 1.3));
    instanced(bushGeo, leafGradMat, bushes, { colors: (it, k) => c.setHex(greens[(k * 7) % greens.length]) });
    const rockGeo = keep(stripUV(new THREE.SphereGeometry(1.0, 10, 8)));
    const rp = rockGeo.attributes.position;
    for (let k = 0; k < rp.count; k++) {
      const vx = rp.getX(k), vy = rp.getY(k), vz = rp.getZ(k);
      const n = 0.85 + 0.28 * fbm(vx * 1.8 + 4, vz * 1.8 + vy * 1.2, 2);
      rp.setXYZ(k, vx * n, vy * n, vz * n);
    }
    rockGeo.computeVertexNormals();
    instanced(rockGeo, keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 })), rocks, { colors: (it, k) => c.setHex([0xa99e8e, 0xbbb0a0, 0x90857a, 0xb2a696][k % 4]) });

    // Vibrant meadow flowers & grass tufts
    const flowerGeo = keep(stripUV(new THREE.SphereGeometry(0.28, 7, 5).scale(1, 0.55, 1)));
    const petal = [0xff4f7b, 0xffe04a, 0xffffff, 0xff8ad8, 0xc08cff, 0xff9a3c];
    instanced(flowerGeo, keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 })), flowers, { cast: false, colors: (it) => c.setHex(petal[(it.c * petal.length) | 0]) });
    const tuftGeo = keep(stripUV(new THREE.ConeGeometry(0.28, 0.95, 5).translate(0, 0.45, 0)));
    instanced(tuftGeo, smoothLeaf({ color: 0xffffff }), tufts, { cast: false, colors: (it, k) => c.setHex([0x49a832, 0x67c642, 0x3f912c][k % 3]) });

    // Striped tropical beach umbrellas along the sandy shore
    if (umbrellas.length) {
      const umbCan = keep(new THREE.ConeGeometry(2.6, 0.85, 14, 1, true).translate(0, 2.75, 0));
      const umbPole = keep(new THREE.CylinderGeometry(0.08, 0.09, 2.8, 6).translate(0, 1.4, 0));
      const umbTex = keep(TX.makeUmbrellaTexture('#ff4757', '#fffef8'));
      const umbMat = keep(new THREE.MeshStandardMaterial({ map: umbTex, roughness: 0.6, side: THREE.DoubleSide }));
      const pMat = keep(new THREE.MeshStandardMaterial({ color: 0xe6e0d5, roughness: 0.5 }));
      instanced(umbCan, umbMat, umbrellas, { cast: true });
      instanced(umbPole, pMat, umbrellas, { cast: true });
    }
  }

  // ------------------------------------------------------------------ lighthouse, boats, E2 balloons & soaring birds
  const boats = [];
  const balloons = [];
  const birds = [];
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

    // 6 Giant Festive E2 Hot Air Balloons + Paddock Tents + City/Neon Skyscrapers + Trackside E2 Billboards!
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
    const bBaskMat = keep(new THREE.MeshStandardMaterial({ color: 0x8d5a32, roughness: 0.85 }));
    for (let k = 0; k < bConfigs.length; k++) {
      const cfg = bConfigs[k];
      const tex = keep(TX.makeBalloonTexture(cfg.c1, cfg.c2, '#ffffff'));
      const bMat = keep(new THREE.MeshStandardMaterial({
        map: tex, roughness: 0.42, metalness: 0.05,
        emissive: isNight ? new THREE.Color(cfg.c1) : new THREE.Color(0x000000),
        emissiveMap: isNight ? tex : null,
        emissiveIntensity: isNight ? 0.55 : 0,
      }));
      const grp = new THREE.Group();
      grp.add(new THREE.Mesh(bEnvGeo, bMat));
      grp.add(new THREE.Mesh(bBaskGeo, bBaskMat));
      const bx = cx + Math.cos(cfg.ang) * cfg.dist;
      const bz = cz + Math.sin(cfg.ang) * cfg.dist;
      grp.position.set(bx, cfg.y, bz);
      grp.userData = { bx, bz, baseY: cfg.y, ph: k * 1.1, rad: 16 };
      root.add(grp);
      balloons.push(grp);
    }

    // Vibrant paddock festival tents behind the grandstands (eliminates empty zones on ALL tracks!)
    const tentColors = isNight ? [['#7c3aed', '#00e5ff'], ['#db2777', '#fde047']] : [['#e53935', '#ffffff'], ['#1e88e5', '#ffd23f']];
    const tentTopGeo = keep(new THREE.ConeGeometry(7.2, 4.6, 8).translate(0, 7.2, 0));
    const tentBodyGeo = keep(new THREE.CylinderGeometry(6.2, 6.2, 5.0, 8).translate(0, 2.5, 0));
    const tentBodyMat = keep(new THREE.MeshStandardMaterial({ color: isNight ? 0x262d5e : 0xfffdf6, roughness: 0.65 }));
    for (let k = 0; k < 6; k++) {
      const i = ((Math.round((-110 + k * 42) / L.ds)) % L.N + L.N) % L.N;
      const side = k % 2 === 0 ? 1 : -1;
      const lat = side * ((side > 0 ? L.wallR[i] : L.wallL[i]) + 28);
      const tx = L.px[i] + L.rx[i] * lat, tz = L.pz[i] + L.rz[i] * lat;
      const ty = Math.max(WATER + 0.5, heightAt(tx, tz));
      const pair = tentColors[k % tentColors.length];
      const tTex = keep(TX.makeTentTexture(pair[0], pair[1]));
      const grp = new THREE.Group();
      grp.add(new THREE.Mesh(tentBodyGeo, tentBodyMat));
      const top = new THREE.Mesh(tentTopGeo, keep(new THREE.MeshStandardMaterial({ map: tTex, roughness: 0.5 })));
      top.castShadow = true; grp.add(top);
      grp.position.set(tx, ty - 0.3, tz);
      root.add(grp);
    }

    // Stylized Pixar City Skyscrapers & Glowing Towers for E2 City Sunset & Starvard Night!
    if (isSunset || isNight) {
      const bRnd = mulberry(isNight ? 777 : 555);
      const tMats = [0, 1, 2, 3].map((s) => {
        const tex = keep(TX.makeSkyscraperTexture(THEME, s));
        return keep(new THREE.MeshStandardMaterial({
          map: tex,
          roughness: 0.38, metalness: 0.35,
          emissiveMap: tex, emissive: isNight ? 0xffffff : 0xffaa66,
          emissiveIntensity: isNight ? 0.85 : 0.42,
        }));
      });
      const bBoxGeo = keep(new THREE.BoxGeometry(1, 1, 1));
      const bCapGeo = keep(new THREE.BoxGeometry(1.04, 0.04, 1.04));
      const capMat = keep(new THREE.MeshBasicMaterial({ color: isNight ? 0x00f0ff : 0xffd54f, toneMapped: false }));
      let placed = 0;
      for (let attempt = 0; attempt < 260 && placed < 34; attempt++) {
        const a = bRnd() * Math.PI * 2;
        const dist = 260 + bRnd() * 440;
        const bx = cx + Math.cos(a) * dist, bz = cz + Math.sin(a) * dist;
        if (!spot(bx, bz, 30).ok) continue;
        const by = natural(bx, bz);
        if (by < WATER + 1) continue;
        const w = 18 + bRnd() * 24, d = 18 + bRnd() * 24, h = 52 + bRnd() * 115;
        const m = new THREE.Mesh(bBoxGeo, tMats[placed % tMats.length]);
        m.scale.set(w, h, d);
        m.position.set(bx, by + h / 2 - 4, bz);
        m.rotation.y = bRnd() * 0.6;
        root.add(m);
        const cap = new THREE.Mesh(bCapGeo, capMat);
        cap.scale.set(w, h, d);
        cap.position.set(bx, by + h - 4, bz);
        cap.rotation.y = m.rotation.y;
        root.add(cap);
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

  // ------------------------------------------------------------------ API
  return {
    sunLight: sun,
    sunDir: SUN_DIR,
    hemiLight: hemi,
    heightAt,
    setShadowFocus,
    setShadowQuality,
    update(dt, time) {
      uniforms.uTime.value = time;
      waterMat.uniforms.uTime.value = time;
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
      scene.remove(hemi, sun, sun.target, fill, amb);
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
