// Turbo Kart Rally — bootstrap, renderer, post-processing, game state machine and main loop.
import * as THREE from 'three';
import { createPostFX } from './postfx.js';
import { preloadCC0Assets } from './cc0-assets.js';
import { bus } from './events.js';
import { CHARACTERS, RACE, PHYSICS, TRACKS, CUP_POINTS } from './config.js';
import { getTrackStats, recordTrackResult, recordCupResult, loadGhost, saveGhost } from './progress.js';
import { RaceManager } from './race.js';
import { HUD } from './hud.js';
import { Menu } from './menu.js';
import { AudioEngine } from './audio.js';
import { MPClient } from './mp.js';
import * as trackMod from './track.js';
import * as kartMod from './kart.js';
import * as aiMod from './ai.js';
import * as inputMod from './input.js';
import * as itemsMod from './items.js';
import * as effectsMod from './effects.js';
import * as modelsMod from './models.js';
import * as cameraMod from './camera.js';

// ---------------------------------------------------------------------------------------------
// Error isolation: one failing subsystem must never freeze the loop. Log once per error type.
// ---------------------------------------------------------------------------------------------
const seenErrors = new Set();
function report(tag, err) {
  const key = tag + '|' + (err && err.message);
  if (seenErrors.has(key)) return;
  seenErrors.add(key);
  console.error(`[${tag}]`, err);
}
function safe(tag, fn) {
  try { return fn(); } catch (err) { report(tag, err); return undefined; }
}

// ---------------------------------------------------------------------------------------------
// Renderer / camera / post / adaptive quality scaler
// ---------------------------------------------------------------------------------------------
const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
const canvas = document.getElementById('game-canvas');
const uiRoot = document.getElementById('ui-root');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
const baseDpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.25 : 1.5);
renderer.setPixelRatio(baseDpr);
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.toneMapping = THREE.NoToneMapping; // Handled in linear HDR inside postfx ACES CinemaGradePass!
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

// Tightened 0.5..2200 frustum gives ~10x better depth-buffer precision for TAA & shadows!
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 2200);
camera.position.set(0, 30, 60);

const fallbackScene = new THREE.Scene();
fallbackScene.background = new THREE.Color(0x41a6f7);

const postfx = createPostFX(renderer, fallbackScene, camera, window.innerWidth, window.innerHeight, baseDpr);
const renderPass = postfx.renderPass;
const composer = postfx.composer;

// Adaptive 4-tier FPS quality manager: Auto (default smooth 60fps w/ DRS hysteresis), High, Medium, Low
const QUALITY_MODES = ['auto', 'high', 'medium', 'low'];
const perf = {
  userMode: 'auto',   // Auto default (starts at High on desktop; engages DRS only if FPS dips!)
  activeTier: 'high', // 'high' | 'medium' | 'low'
  frames: 0, elapsed: 0, slowCount: 0, fastCount: 0, drsSlow: 0, drsFast: 0, drsCooldown: 0,
  drsScale: null,
  useComposer: true,
  applyTier(tier) {
    perf.activeTier = tier;
    const dprCap = tier === 'high' ? (isMobile ? 1.25 : 1.5) : tier === 'medium' ? 1.2 : 1.0;
    const minCap = isMobile ? 0.75 : 0.80;
    const effCap = (perf.userMode === 'auto' && perf.drsScale != null) ? Math.min(dprCap, Math.max(minCap, perf.drsScale)) : dprCap;
    const dpr = Math.min(window.devicePixelRatio || 1, effCap);
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    perf.useComposer = tier !== 'low';
    renderer.toneMapping = perf.useComposer ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    postfx.setTier(tier);
    postfx.setSize(window.innerWidth, window.innerHeight, dpr);
    if (world && world.track && world.track.setShadowQuality) world.track.setShadowQuality(tier);
    if (world && world.track && world.track.setReflectionsEnabled) world.track.setReflectionsEnabled(tier !== 'low');
    if (world && world.effects) world.effects.qualityScale = tier === 'high' ? 1.35 : tier === 'medium' ? 0.85 : 0.45;
    _pauseNeedsFrame = true;
  },
  cycleUserMode() {
    const idx = (QUALITY_MODES.indexOf(perf.userMode) + 1) % QUALITY_MODES.length;
    perf.userMode = QUALITY_MODES[idx];
    perf.drsScale = null; perf.drsSlow = 0; perf.drsFast = 0; perf.drsCooldown = 0; perf.slowCount = 0; perf.fastCount = 0;
    if (perf.userMode === 'auto') perf.applyTier(isMobile ? 'medium' : 'high');
    else perf.applyTier(perf.userMode);
    return perf.userMode;
  },
  sample(rawDt) {
    if (perf.userMode !== 'auto') return;
    if (state !== 'racing' && state !== 'title') return;
    if (rawDt <= 0 || rawDt > 0.5) return;
    perf.frames++;
    perf.elapsed += rawDt;
    if (perf.drsCooldown > 0) perf.drsCooldown -= rawDt;
    if (perf.elapsed < 1.2) return;
    const fps = perf.frames / perf.elapsed;
    perf.frames = 0; perf.elapsed = 0;
    // Emergency tier downgrade checked BEFORE DRS so slideshow GPUs drop immediately!
    if (fps < 30 && perf.activeTier !== 'low') {
      perf.slowCount++; perf.fastCount = 0; perf.drsSlow = 0; perf.drsFast = 0;
      if (perf.slowCount >= 2) { perf.drsScale = null; perf.applyTier('low'); perf.slowCount = 0; }
      return;
    }
    // Lightweight Dynamic Resolution Scaling (DRS) with 3-window hysteresis up & down + 4s cooldown
    const maxCap = perf.activeTier === 'high' ? (isMobile ? 1.25 : 1.5) : perf.activeTier === 'medium' ? 1.2 : 1.0;
    const minCap = isMobile ? 0.75 : 0.80;
    perf.drsScale = perf.drsScale ?? maxCap;
    if (fps < 50 && perf.drsScale > minCap && perf.drsCooldown <= 0) {
      perf.drsSlow++; perf.drsFast = 0; perf.fastCount = 0;
      if (perf.drsSlow >= 3) {
        perf.drsScale = Math.max(minCap, perf.drsScale - 0.12);
        const dpr = Math.min(window.devicePixelRatio || 1, perf.drsScale);
        renderer.setPixelRatio(dpr); renderer.setSize(window.innerWidth, window.innerHeight, false);
        postfx.setSize(window.innerWidth, window.innerHeight, dpr);
        perf.drsSlow = 0; perf.drsCooldown = 4.0;
        return;
      }
    } else if (fps > 58 && perf.drsScale < maxCap && perf.drsCooldown <= 0) {
      perf.drsFast++; perf.drsSlow = 0;
      if (perf.drsFast >= 3) {
        perf.drsScale = Math.min(maxCap, perf.drsScale + 0.08);
        const dpr = Math.min(window.devicePixelRatio || 1, perf.drsScale);
        renderer.setPixelRatio(dpr); renderer.setSize(window.innerWidth, window.innerHeight, false);
        postfx.setSize(window.innerWidth, window.innerHeight, dpr);
        perf.drsFast = 0; perf.drsCooldown = 4.0;
      }
    } else {
      perf.drsSlow = 0; perf.drsFast = 0;
    }
    if (fps < 42 && perf.activeTier === 'high') {
      perf.slowCount++; perf.fastCount = 0;
      if (perf.slowCount >= 2) { perf.drsScale = null; perf.applyTier('medium'); perf.slowCount = 0; }
    } else if (fps > 56 && perf.activeTier === 'medium' && !isMobile) {
      perf.fastCount++; perf.slowCount = 0;
      if (perf.fastCount >= 3) { perf.drsScale = null; perf.applyTier('high'); perf.fastCount = 0; }
    } else {
      perf.slowCount = 0; perf.fastCount = 0;
    }
  },
};

function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const dprCap = perf.activeTier === 'high' ? (isMobile ? 1.25 : 1.5) : perf.activeTier === 'medium' ? 1.2 : 1.0;
  const minCap = isMobile ? 0.75 : 0.80;
  const effCap = (perf.userMode === 'auto' && perf.drsScale != null) ? Math.min(dprCap, Math.max(minCap, perf.drsScale)) : dprCap;
  const dpr = Math.min(window.devicePixelRatio || 1, effCap);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  postfx.setSize(w, h, dpr);
  if (world && world.track && world.track.setReflectionSize) world.track.setReflectionSize(w * 0.5, h * 0.5);
  _pauseNeedsFrame = true;
}
window.addEventListener('resize', onResize);

// ---------------------------------------------------------------------------------------------
// Modules from other agents are loaded dynamically so a broken file degrades instead of killing the game.
// ---------------------------------------------------------------------------------------------
const mods = {
  track: trackMod, kart: kartMod, ai: aiMod, input: inputMod,
  items: itemsMod, effects: effectsMod, models: modelsMod, camera: cameraMod,
};
async function loadModules() { /* static imports: single-file bundle ready */ }

// ---- fallbacks -------------------------------------------------------------------------------
function fallbackKartModel(character) {
  const root = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: character ? character.color : 0xff0000 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 2.4), mat);
  body.position.y = 0.5; body.castShadow = true; root.add(body);
  const anchors = {};
  for (const [n, x, y, z] of [['exhaustL', 0.4, 0.5, -1.3], ['exhaustR', -0.4, 0.5, -1.3], ['wheelRL', 0.8, 0.3, -0.8], ['wheelRR', -0.8, 0.3, -0.8],
    ['wheelFL', 0.8, 0.3, 0.8], ['wheelFR', -0.8, 0.3, 0.8], ['itemHold', 0, 0.6, -1.8]]) {
    const o = new THREE.Object3D(); o.position.set(x, y, z); root.add(o); anchors[n] = o;
  }
  return { root, anchors, animate() {}, setShrunk(s) { root.scale.setScalar(s); }, dispose() { body.geometry.dispose(); mat.dispose(); } };
}
function makeKartModel(character) {
  if (mods.models && mods.models.createKartModel) {
    try { return mods.models.createKartModel(character); } catch (e) { report('models.createKartModel', e); }
  }
  return fallbackKartModel(character);
}

class FallbackAI {
  constructor(kart, track) { this.kart = kart; this.track = track; }
  update() {
    const k = this.kart, tr = this.track;
    const p = tr.getPointAt(((k.trackT || 0) + 25 / (tr.length || 2000)) % 1);
    const dx = p.x - k.position.x, dz = p.z - k.position.z;
    const want = Math.atan2(dx, dz);
    let d = want - k.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
    k.input = { throttle: 1, brake: 0, steer: THREE.MathUtils.clamp(-d * 2, -1, 1), drift: false, item: !!k.item && Math.random() < 0.01, lookBack: false };
  }
}

class FallbackCamera {
  constructor(cam) { this.cam = cam; this.pos = new THREE.Vector3(); this.look = new THREE.Vector3(); }
  snap(k) { this._target(k, this.pos, this.look); this.cam.position.copy(this.pos); this.cam.lookAt(this.look); }
  _target(k, pos, look) {
    const h = k.heading || 0;
    pos.set(k.position.x - Math.sin(h) * 9, k.position.y + 4, k.position.z - Math.cos(h) * 9);
    look.set(k.position.x + Math.sin(h) * 4, k.position.y + 1.2, k.position.z + Math.cos(h) * 4);
  }
  update(dt, k) {
    const p = new THREE.Vector3(), l = new THREE.Vector3();
    this._target(k, p, l);
    const a = 1 - Math.exp(-dt * 6);
    this.pos.lerp(p, a); this.look.lerp(l, a);
    this.cam.position.copy(this.pos); this.cam.lookAt(this.look);
  }
}

// ---------------------------------------------------------------------------------------------
// UI + audio
// ---------------------------------------------------------------------------------------------
const audio = new AudioEngine();
const hud = new HUD(uiRoot);
const mp = new MPClient();
let mpSendTimer = 0;

if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h) { this.rect(x, y, w, h); }; // older iOS/Android
}
let goTimer = 0;
let wakeLock = null;
async function keepAwake() { try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => { if (!document.hidden && mp.room) keepAwake(); });

function makeNameTagSprite(text, colorHex) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(12, 16, 44, 0.82)';
  g.beginPath(); g.roundRect(14, 10, 228, 44, 22); g.fill();
  g.strokeStyle = '#' + (colorHex >>> 0).toString(16).padStart(6, '0');
  g.lineWidth = 5; g.stroke();
  g.font = '900 28px "Lilita One", "Arial Black", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.fillText(String(text || 'Racer').slice(0, 12), 128, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sp.scale.set(2.8, 0.7, 1);
  sp.position.set(0, 2.55, 0);
  sp.renderOrder = 10;
  return sp;
}

const menu = new Menu(uiRoot, {
  onStart: (settings) => {
    if (settings.mode === 'cup') {
      cupState = { active: true, trackIdx: 0, points: new Map(), difficulty: settings.difficulty, laps: settings.laps, characterIndex: settings.characterIndex };
      startRace({ ...settings, trackId: TRACKS[0].id, mode: 'cup' });
    } else {
      cupState = null;
      startRace(settings);
    }
  },
  onMPQuickJoin: (opts) => mp.quickJoin(opts),
  onMPListRooms: (url) => mp.listRooms(url),
  onMPCreate: (opts) => mp.createRoom(opts),
  onMPJoin: (opts) => mp.joinRoom(opts),
  onMPPick: (idx, name) => mp.pickChar(idx, name),
  onMPSettings: (s) => mp.updateSettings(s),
  onMPLeave: () => mp.leave(),
  onMPStart: () => mp.startRace(),
  onResume: () => resume(),
  onRestart: () => { if (world?.mode === 'multiplayer') return resume(); menu.hideAll(); startRace(lastSettings); },
  onQuit: () => { cupState = null; if (lastSettings.mode === 'multiplayer') mp.leave(); goToTitle(); },
  onScreen: (s) => {
    const next = s === 'select' ? 'select' : s === 'tracks' ? 'tracks' : s === 'mp' ? 'mp' : 'title';
    setState(next);
    if (next === 'select' || next === 'tracks') syncShowcaseKart(menu.charIndex);
    else clearShowcase();
    if (next === 'mp') {
      const url = menu.mpEl?.querySelector('.mp-url')?.value?.trim();
      mp.listRooms(url).catch(() => {
        const listEl = menu.mpEl?.querySelector('.mp-open-list');
        if (listEl && !listEl.querySelector('.mp-orow')) {
          listEl.innerHTML = '<div class="mp-open-empty">Could not reach server — tap Create Room or check Server URL</div>';
        }
      });
    }
  },
  onSelectChar: (i) => { if (state === 'select') syncShowcaseKart(i); },
  onMute: () => {
    const m = audio.toggleMute();
    hud.toast(m ? 'SOUND OFF' : 'SOUND ON');
    menu.setMutedUI(m);
    return m;
  },
  onToggleMusic: () => {
    const on = audio.toggleMusic();
    hud.toast(on ? 'MUSIC ON' : 'MUSIC OFF');
    return on;
  },
  onToggleSfx: () => {
    const on = audio.toggleSfx();
    hud.toast(on ? 'SFX ON' : 'SFX OFF');
    return on;
  },
  onCycleQuality: () => {
    const mode = perf.cycleUserMode();
    hud.toast(`GRAPHICS: ${mode.toUpperCase()}`);
    return mode;
  },
});
let input = null;
let cupState = null; // { active, trackIdx, points: Map<charId, number>, difficulty, laps, characterIndex }
let podium = null;
let ghostRec = null;
let ghostObj = null;
let finishSlowMo = 0;

// Live 3D showcase kart parked cleanly on the sunlit starting line during Racer Select!
let showcase = null;
function syncShowcaseKart(charIdx) {
  const w = world;
  if (!w || !w.scene || !w.track) return;
  if (showcase && showcase.scene === w.scene && showcase.charIdx === charIdx) return;
  clearShowcase();
  const ch = CHARACTERS[charIdx % CHARACTERS.length];
  const sp = w.track.startPositions[0] || { position: new THREE.Vector3(0, 0, 0), heading: 0 };
  // Hide attract karts during Racer Select so nothing ever clips the hero showcase kart!
  for (const k of w.karts) if (k.object3D) k.object3D.visible = false;
  const model = makeKartModel(ch);
  model.root.position.copy(sp.position);
  model.root.position.y += 0.14;
  model.root.rotation.y = sp.heading + Math.PI;
  w.scene.add(model.root);
  // Sleek satin-brushed studio turntable podium (light enough to read bevels & cast shadows!)
  const pedGeo = new THREE.CylinderGeometry(2.15, 2.55, 0.18, 48);
  const pedMat = new THREE.MeshStandardMaterial({ color: 0x3b4458, roughness: 0.52, metalness: 0.28, envMapIntensity: 0.8 });
  const ped = new THREE.Mesh(pedGeo, pedMat);
  ped.position.copy(sp.position);
  ped.position.y += 0.05;
  ped.castShadow = true;
  ped.receiveShadow = true;
  w.scene.add(ped);
  // Subtle feathered ground contact AO disc flush under the turntable pedestal
  const pAoGeo = new THREE.PlaneGeometry(7.2, 7.2).rotateX(-Math.PI / 2);
  const pAoTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 18, 64, 64, 62);
    gr.addColorStop(0.0, 'rgba(2,4,10,0.82)'); gr.addColorStop(0.68, 'rgba(2,4,10,0.45)'); gr.addColorStop(1.0, 'rgba(2,4,10,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const pAoMat = new THREE.MeshBasicMaterial({ map: pAoTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
  const pedAO = new THREE.Mesh(pAoGeo, pAoMat);
  pedAO.position.copy(sp.position); pedAO.position.y += 0.015;
  w.scene.add(pedAO);
  // Subtle thin racer-accent LED rim ring + true rear backlight rim PointLight (behind/above kart — ZERO chin glow!)
  const ringGeo = new THREE.TorusGeometry(2.26, 0.032, 10, 56).rotateX(Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(ch.color).multiplyScalar(1.2), toneMapped: false });
  const pedRing = new THREE.Mesh(ringGeo, ringMat);
  pedRing.position.copy(sp.position);
  pedRing.position.y += 0.14;
  w.scene.add(pedRing);
  const rimLight = new THREE.PointLight(ch.color, ch.id === 'nova' ? 24.0 : 18.0, 10.0, 2);
  rimLight.position.set(
    sp.position.x + Math.sin(sp.heading) * 2.2,
    sp.position.y + 1.75,
    sp.position.z + Math.cos(sp.heading) * 2.2
  );
  w.scene.add(rimLight);
  showcase = { scene: w.scene, charIdx, model, ped, pedRing, pedAO, rimLight, pedGeo, pedMat, ringGeo, ringMat, pAoGeo, pAoMat, pAoTex, pos: sp.position.clone(), baseHeading: sp.heading, angle: 0 };
  postfx.resetHistory();
}
function clearShowcase() {
  if (!showcase) return;
  try {
    if (world && world.karts) for (const k of world.karts) if (k.object3D) k.object3D.visible = true;
    showcase.scene.remove(showcase.model.root, showcase.ped, showcase.pedRing, showcase.pedAO, showcase.rimLight);
    showcase.model.dispose?.();
    showcase.pedGeo.dispose();
    showcase.pedMat.dispose();
    showcase.ringGeo?.dispose();
    showcase.ringMat?.dispose();
    showcase.pAoGeo?.dispose();
    showcase.pAoMat?.dispose();
    showcase.pAoTex?.dispose();
  } catch (e) { /* ignore */ }
  showcase = null;
}

// Live 3D stepped Winner Podium (Top 3 celebrating under falling confetti!)
function showPodium(results) {
  clearPodium();
  const w = world;
  if (!w || !w.scene || !w.track || !results || !results.length) return;
  const center = w.track.getPointAt(0);
  const tang = w.track.getTangentAt(0);
  const h = Math.atan2(tang.x, tang.z);
  const grp = new THREE.Group();
  grp.position.copy(center).addScaledVector(tang, 14);
  grp.rotation.y = h + Math.PI;
  const mats = [];
  const geos = [];
  const models = [];
  const slots = [
    { x: 0,    h: 1.45, color: 0xffd23f }, // 1st center tallest gold
    { x: -2.9, h: 0.95, color: 0xe2e8f0 }, // 2nd left silver
    { x: 2.9,  h: 0.65, color: 0xe09152 }, // 3rd right bronze
  ];
  const top3 = results.slice(0, 3);
  top3.forEach((r, idx) => {
    const sl = slots[idx];
    const g = new THREE.BoxGeometry(2.5, sl.h, 2.5);
    const m = new THREE.MeshStandardMaterial({ color: sl.color, roughness: 0.25, metalness: 0.72 });
    const blk = new THREE.Mesh(g, m);
    blk.position.set(sl.x, sl.h / 2, 0);
    blk.castShadow = true; blk.receiveShadow = true;
    grp.add(blk);
    geos.push(g); mats.push(m);
    if (r.character) {
      const mdl = makeKartModel(r.character);
      mdl.root.position.set(sl.x, sl.h, 0);
      mdl.root.scale.setScalar(0.88);
      if (w.track.theme === 'night') mdl.setHeadlights?.(true);
      grp.add(mdl.root);
      models.push(mdl);
    }
  });
  for (const k of w.karts) if (k.object3D) k.object3D.visible = false;
  w.scene.add(grp);
  podium = { scene: w.scene, grp, geos, mats, models, basePos: grp.position.clone(), baseHeading: h };
  postfx.resetHistory();
  if (w.effects) w.effects.burst('confetti', grp.position);
}
function clearPodium() {
  if (!podium) return;
  try {
    podium.scene.remove(podium.grp);
    for (const m of podium.models) m.dispose?.();
    for (const g of podium.geos) g.dispose();
    for (const m of podium.mats) m.dispose();
    if (world && world.karts) for (const k of world.karts) if (k.object3D) k.object3D.visible = true;
  } catch (e) {}
  podium = null;
}

// ---------------------------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------------------------
let state = 'boot';
let prevState = null;
let world = null;
let lastSettings = { characterIndex: 0, difficulty: 'normal', laps: RACE.laps, trackId: TRACKS[0].id, mode: 'race' };
let introTimer = 0;
let resultsShown = false;
let time = 0;
const clock = new THREE.Clock();
const NEUTRAL = Object.freeze({ throttle: 0, brake: 0, steer: 0, drift: false, item: false, lookBack: false });

function setState(s) {
  if (state === s) return;
  state = s;
  document.body.dataset.state = s;
  bus.emit('game:state', { state: s });
}

const RACE_STATES = new Set(['intro', 'countdown', 'racing', 'finished']);

// ---------------------------------------------------------------------------------------------
// World lifecycle
// ---------------------------------------------------------------------------------------------
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; }

mp.on('rooms', (list) => menu.renderMPRooms(list));
mp.on('room', (room) => {
  menu.renderMPRoom(room, mp.youId);
  const w = world;
  if (!room || !w || w.mode !== 'multiplayer') return;
  for (let i = w.karts.length - 1; i >= 0; i--) { // remove players who left mid-race
    const k = w.karts[i];
    if (!k._remote || room.players.some((p) => p.id === k._mpId)) continue;
    w.karts.splice(i, 1);
    const j = w.race.standings.indexOf(k);
    if (j >= 0) w.race.standings.splice(j, 1);
    safe('dispose.kart', () => { k.object3D?.removeFromParent(); k.dispose?.(); });
  }
});
mp.on('reconnecting', () => hud.toast('RECONNECTING…'));
mp.on('go', () => { clearTimeout(goTimer); if (world?.mode === 'multiplayer') beginCountdown(); });
mp.on('resumed', ({ room, waiting }) => {
  menu.renderMPRoom(room, mp.youId);
  hud.toast('RECONNECTED');
  const w = world, inRace = w && w.mode === 'multiplayer';
  if (room.phase === 'lobby') {
    if (inRace && !resultsShown && !w.player.finished) toLobby(room);
  } else if (!inRace && state !== 'loading') startMP(room);
  if (waiting) mp.ready();
  const k = world?.player;
  if (inRace && k?.finished) mp.sendFinish(k.finishTime, k.lapTimes.length ? Math.min(...k.lapTimes) : null);
});
mp.on('item', ({ id, item, p, h }) => {
  const w = world;
  const k = w?.mode === 'multiplayer' && w.karts.find((x) => x._mpId === id);
  if (k && p && w.items) safe('items.remote', () => w.items.remoteUse(k, item, p, h));
});
bus.on('item:use', ({ kart, item }) => {
  if (world?.mode !== 'multiplayer' || kart !== world.player) return;
  mp.sendItem(item,
    { x: kart.position.x, y: kart.position.y, z: kart.position.z, h: kart.heading, spd: kart.speed || 0, t: kart.trackT },
    { lookBack: !!kart.input?.lookBack, throwForward: !!kart.input?.throwForward });
});
mp.on('error', (msg) => { menu.setMPError(msg); hud.toast(msg); });
mp.on('status', ({ connected }) => {
  if (!connected && world && world.mode === 'multiplayer') {
    hud.toast('DISCONNECTED FROM ROOM');
    goToTitle();
  }
});
mp.on('start', (msg) => { if (msg.room) startMP(msg.room); });
function startMP(room) {
  keepAwake();
  const me = room.players.find((p) => p.id === mp.youId) || room.players[0];
  startRace({
    mode: 'multiplayer',
    trackId: room.trackId || TRACKS[0].id,
    laps: room.laps || 3,
    characterIndex: me ? me.characterIndex : menu.charIndex,
    mpRoom: room,
  });
}
mp.on('lobby', toLobby);
function toLobby(room) {
  if (!room) return;
  clearPodium(); hud.hide(); hud.hideResults();
  audio.setGameplayActive(false);
  buildAttract();
  menu.showMultiplayer();
  menu.renderMPRoom(room, mp.youId);
  setState('mp');
}
mp.on('state', ({ id, s }) => {
  const w = world;
  if (!w || w.mode !== 'multiplayer' || !s) return;
  const k = w.karts.find((x) => x._mpId === id);
  if (k && k._remote) { s.at = performance.now(); k._mpTarget = s; }
});
mp.on('finish', ({ id, time: ft, bestLap }) => {
  const w = world;
  if (!w || w.mode !== 'multiplayer') return;
  const k = w.karts.find((x) => x._mpId === id);
  if (k && !k.finished) {
    k.finished = true;
    k.finishTime = ft;
    if (bestLap && (!k.lapTimes.length || bestLap < Math.min(...k.lapTimes))) k.lapTimes.push(bestLap);
    w.race._sortPlaces();
  }
});

function buildWorld({ mode, characterIndex = 0, difficulty = 'normal', laps = RACE.laps, trackId = TRACKS[0].id, mpRoom = null }) {
  if (!mods.track || !mods.track.createTrack) throw new Error('track.js unavailable');
  if (!mods.kart || !mods.kart.Kart) throw new Error('kart.js unavailable');
  const isTT = mode === 'timetrial';
  const isMP = mode === 'multiplayer' && mpRoom && Array.isArray(mpRoom.players);
  const w = { mode, difficulty, laps, trackId, karts: [], ais: [], playerAI: null, player: null, scene: new THREE.Scene(), mpRoom };
  w.track = mods.track.createTrack(w.scene, renderer, trackId);
  const isNight = w.track.theme === 'night';

  const { Kart } = mods.kart;
  const gridOrder = [];

  if (isMP) {
    // HUMAN PLAYERS ONLY — zero AI bots!
    const players = mpRoom.players.slice().sort((a, b) => (a.slot || 0) - (b.slot || 0));
    players.forEach((p, i) => {
      const ch = CHARACTERS[p.characterIndex % CHARACTERS.length] || CHARACTERS[0];
      const isPlayer = p.id === mp.youId;
      const model = makeKartModel(ch);
      if (isNight && model.setHeadlights) model.setHeadlights(true);
      const kart = new Kart({ scene: w.scene, track: w.track, character: { ...ch, name: p.name || ch.name }, isPlayer, index: i, model });
      kart._mpId = p.id;
      kart._remote = !isPlayer;
      kart._mpTarget = null;
      if (!isPlayer && kart.object3D) {
        kart.object3D.add(makeNameTagSprite(p.name || ch.name, ch.color));
      }
      w.karts.push(kart);
      gridOrder.push(kart);
      if (isPlayer) w.player = kart;
    });
  } else {
    // roster: attract mode = all 8 in order; time trial = solo player; race/cup = player + 7 AI
    let chars;
    if (isTT) chars = [CHARACTERS[characterIndex]];
    else if (mode === 'race' || mode === 'cup') {
      const others = shuffle(CHARACTERS.filter((_, i) => i !== characterIndex));
      chars = [CHARACTERS[characterIndex], ...others];
    } else chars = CHARACTERS.slice();

    const count = isTT ? 1 : RACE.racers;
    for (let i = 0; i < count; i++) {
      const character = chars[i % chars.length];
      const isPlayer = (mode === 'race' || mode === 'cup' || isTT) && i === 0;
      const model = makeKartModel(character);
      if (isNight && model.setHeadlights) model.setHeadlights(true);
      const kart = new Kart({ scene: w.scene, track: w.track, character, isPlayer, index: i, model });
      w.karts.push(kart);
      if (isPlayer) w.player = kart;
    }

    // grid order: solo player on pole for time trial; otherwise mid-pack
    gridOrder.length = count;
    const rest = shuffle(w.karts.filter((k) => k !== w.player));
    if (w.player) {
      const slot = isTT ? 0 : (4 + ((Math.random() * 2) | 0));
      gridOrder[slot] = w.player;
    }
    for (let i = 0; i < gridOrder.length; i++) if (!gridOrder[i]) gridOrder[i] = rest.shift();
  }

  w.race = new RaceManager({ track: w.track, karts: w.karts, player: w.player, laps, silent: mode === 'attract' });
  w.race.placeOnGrid(gridOrder);

  // Give Time Trial players 3 starting boost mushrooms!
  if (isTT && w.player) {
    w.player.item = 'triple_mushroom';
    w.player.itemCount = 3;
  }

  // Only spawn AI drivers in non-multiplayer modes!
  if (!isMP) {
    const AIClass = (mods.ai && mods.ai.AIDriver) || null;
    for (const k of w.karts) {
      if (k === w.player) continue;
      let ai = null;
      if (AIClass) ai = safe('ai.ctor', () => new AIClass(k, w.track, { difficulty: mode === 'race' ? difficulty : 'hard' }));
      w.ais.push(ai || new FallbackAI(k, w.track));
    }
  }

  if (mods.items && mods.items.ItemSystem) w.items = safe('items.ctor', () => new mods.items.ItemSystem({ scene: w.scene, track: w.track, karts: w.karts }));
  if (mods.effects && mods.effects.Effects) {
    w.effects = safe('effects.ctor', () => new mods.effects.Effects(w.scene, camera));
    if (w.effects) {
      w.effects.qualityScale = perf.activeTier === 'high' ? 1.35 : perf.activeTier === 'medium' ? 0.85 : 0.45;
      if (w.effects.setTheme) w.effects.setTheme(w.track.theme || 'day');
    }
  }
  if (w.track.setShadowQuality) safe('track.shadowQuality', () => w.track.setShadowQuality(perf.activeTier));
  w.chase = (mods.camera && mods.camera.ChaseCamera && safe('camera.ctor', () => new mods.camera.ChaseCamera(camera))) || new FallbackCamera(camera);
  w.ctx = { karts: w.karts, player: w.player || w.karts[0], itemSystem: w.items || null, time: 0 };
  if (w.player) safe('camera.snap', () => w.chase.snap(w.player));

  renderPass.scene = w.scene;
  postfx.resetHistory();
  return w;
}

function disposeWorld() {
  clearShowcase();
  clearPodium();
  ghostRec = null;
  ghostObj = null;
  finishSlowMo = 0;
  const w = world;
  world = null;
  renderPass.scene = fallbackScene;
  if (!w) return;
  safe('dispose.items', () => w.items && w.items.dispose && w.items.dispose());
  safe('dispose.effects', () => w.effects && w.effects.dispose && w.effects.dispose());
  for (const k of w.karts) safe('dispose.kart', () => k.dispose && k.dispose());
  safe('dispose.track', () => w.track && w.track.dispose && w.track.dispose());
  safe('dispose.race', () => w.race && w.race.dispose());
  safe('dispose.ai', () => { for (const a of [...w.ais, w.playerAI]) a && a.dispose && a.dispose(); });
  safe('dispose.chase', () => w.chase && w.chase.dispose && w.chase.dispose());
  // sweep anything left in the scene graph
  safe('dispose.scene', () => {
    const seen = new Set();
    const dispTex = (m) => {
      for (const key in m) {
        const v = m[key];
        if (v && v.isTexture && !seen.has(v)) { seen.add(v); v.dispose(); }
      }
    };
    w.scene.traverse((o) => {
      if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) if (!seen.has(m)) { seen.add(m); dispTex(m); m.dispose(); }
      if (o.isLight && o.shadow && o.shadow.map) o.shadow.map.dispose();
    });
    if (w.scene.background && w.scene.background.isTexture) w.scene.background.dispose();
    if (w.scene.environment && w.scene.environment.isTexture) w.scene.environment.dispose();
    w.scene.clear();
  });
  renderer.renderLists.dispose();
}

// ---------------------------------------------------------------------------------------------
// Flow
// ---------------------------------------------------------------------------------------------
function buildAttract() {
  disposeWorld();
  try {
    world = buildWorld({ mode: 'attract' });
    world.race.startImmediately();
    // stagger: let them drive for a few seconds instantly so the title shows a spread-out pack
    attractCam.targetIndex = 0; attractCam.switchT = 0;
    uiRoot.classList.remove('no-world');
  } catch (e) {
    report('attract', e);
    disposeWorld();
    uiRoot.classList.add('no-world');
  }
}

function goToTitle() {
  hud.hide(); hud.hideResults();
  audio.setPaused(false);
  audio.setGameplayActive(false);
  resultsShown = false;
  menu.showLoading('LOADING');
  setTimeout(() => {
    buildAttract();
    menu.showTitle();
    setState('title');
    audio.playMusic('menu');
  }, 30);
}

function startRace(settings) {
  clearShowcase();
  clearPodium();
  lastSettings = { ...lastSettings, ...settings };
  const mode = lastSettings.mode || 'race';
  const trackId = lastSettings.trackId || TRACKS[0].id;
  hud.hide(); hud.hideResults();
  menu.showLoading(mode === 'cup' ? `E2 CUP · RACE ${(cupState?.trackIdx || 0) + 1}/3` : 'GET READY!');
  audio.setPaused(false);
  audio.stopMusic();
  setState('loading');
  setTimeout(() => {
    disposeWorld();
    try {
      world = buildWorld({ mode, ...lastSettings, trackId });
    } catch (e) {
      report('buildWorld', e);
      menu.showLoading('RACE FAILED TO LOAD — SEE CONSOLE');
      setTimeout(goToTitle, 2500);
      return;
    }
    resultsShown = false;
    introTimer = 0;
    finishSlowMo = 0;
    seenErrors.clear();
    // Set up Time Trial ghost recording + cyan hologram ghost replay!
    if (mode === 'timetrial') {
      ghostRec = { t: 0, samples: [] };
      const saved = loadGhost(trackId);
      if (saved && saved.samples && saved.samples.length > 4) {
        const ch = CHARACTERS[lastSettings.characterIndex] || CHARACTERS[0];
        const gm = makeKartModel(ch);
        gm.root.traverse((o) => {
          if (o.isMesh && o.material) {
            o.material = o.material.clone();
            o.material.transparent = true;
            o.material.opacity = 0.42;
            o.material.color.setHex(0x38e8ff);
            o.material.emissive?.setHex(0x00aaff);
            o.material.emissiveIntensity = 0.55;
            o.castShadow = false;
          }
        });
        world.scene.add(gm.root);
        ghostObj = { model: gm, data: saved };
      }
    }
    const tStats = getTrackStats(trackId);
    hud.reset({ player: world.player, track: world.track, laps: lastSettings.laps, mode, bestLapRecord: tStats.bestLap });
    hud.show();
    menu.hideAll();
    audio.setGameplayActive(true);
    uiRoot.classList.remove('no-world');
    setState('intro');
    document.body.classList.toggle('mp-race', mode === 'multiplayer');
    if (mode === 'multiplayer') {
      mp.ready(); // countdown starts when every device has loaded
      clearTimeout(goTimer);
      goTimer = setTimeout(beginCountdown, 15000);
    }
    else showIntroCard();
  }, 40);
}

let introCard = null;
function showIntroCard() {
  if (!introCard) introCard = Object.assign(document.createElement('div'), { className: 'intro-card' });
  uiRoot.appendChild(introCard);
  const name = (world && world.track && world.track.name) || 'Grand Circuit';
  const d = { easy: '50cc', normal: '100cc', hard: '150cc' }[lastSettings.difficulty] || '';
  introCard.innerHTML = `<div class="ic-sub">${d} · ${lastSettings.laps} LAP${lastSettings.laps > 1 ? 'S' : ''}</div><div class="ic-name">${name}</div><div class="ic-skip">ENTER · SKIP</div>`;
  introCard.classList.remove('show'); void introCard.offsetWidth; introCard.classList.add('show');
}
function hideIntroCard() { if (introCard) introCard.classList.remove('show'); }

function beginCountdown() {
  if (state !== 'intro' || !world) return;
  hideIntroCard();
  world.race.startCountdown();
  setState('countdown');
  safe('camera.snap', () => world.chase.snap(world.player));
  postfx.resetHistory();
}

function pause() {
  if (!RACE_STATES.has(state) || resultsShown) return;
  prevState = state;
  setState('paused');
  menu.showPause();
  if (world?.mode !== 'multiplayer') audio.setPaused(true);
}
function resume() {
  if (state !== 'paused') return;
  menu.hideAll();
  setState(prevState || 'racing');
  audio.setPaused(false);
  clock.getDelta();
}

bus.on('race:go', () => {
  if (state === 'countdown' || (state === 'paused' && prevState === 'countdown')) {
    if (state === 'paused') prevState = 'racing'; else setState('racing');
    const th = (world && world.track && world.track.theme) || 'day';
    audio.playMusic(th === 'night' ? 'race_night' : th === 'sunset' ? 'race_sunset' : 'race_day');
  }
});
// Unified gamepad + phone haptic feedback & live touch-control settings
bus.on('ui:touchCfg', (cfg) => hud.setTouchConfig(cfg));
bus.on('kart:boost', (d) => { if (d?.kart?.isPlayer) input?.rumble?.(0.45, 0.75, 130); });
bus.on('kart:miniTurbo', (d) => { if (d?.kart?.isPlayer) input?.rumble?.(0.35 + (d.level || 1) * 0.14, 0.55, 95); });
bus.on('kart:hit', (d) => { if (d?.kart?.isPlayer) input?.rumble?.(0.9, 0.65, 190); });
bus.on('kart:wallBump', (d) => { if (d?.kart?.isPlayer) input?.rumble?.(0.55 * (d.intensity ?? 0.6), 0.35, 80); });
bus.on('item:pickup', (d) => { if (d?.kart?.isPlayer) input?.rumble?.(0.2, 0.45, 45); });
bus.on('race:finish', (d) => {
  if (!world || !d || !d.kart || !d.kart.isPlayer) return;
  if (world.mode === 'multiplayer') {
    const best = d.kart.lapTimes && d.kart.lapTimes.length ? Math.min(...d.kart.lapTimes) : null;
    mp.sendFinish(d.kart.finishTime, best);
  }
  if (state === 'paused') menu.hideAll();
  setState('finished');
  finishSlowMo = 1.2; // crisp celebratory slow-motion moment crossing the finish line!
  // hand the player's kart to an AI so it keeps cruising during the finish camera
  const AIClass = mods.ai && mods.ai.AIDriver;
  world.playerAI = (AIClass && safe('ai.player', () => new AIClass(world.player, world.track, { difficulty: 'easy' }))) || new FallbackAI(world.player, world.track);
});
bus.on('race:end', (d) => {
  if (!world || world.mode === 'attract') return;
  resultsShown = true;
  const rawResults = (d && d.results) || world.race.computeResults();
  const me = rawResults.find((r) => r.isPlayer);
  const trackId = world.trackId || TRACKS[0].id;
  const mode = world.mode || 'race';

  // Save best lap / track record / trophy in localStorage!
  const rec = me ? recordTrackResult(trackId, { place: me.place, totalTime: me.time, bestLap: me.bestLap }) : { newBestLap: false, newBestTotal: false };
  if (mode === 'timetrial' && me && ghostRec && ghostRec.samples.length > 4) {
    saveGhost(trackId, me.time, ghostRec.samples);
  }

  // Cup mode points accumulation & progression
  let results = rawResults;
  let cupInfo = null;
  let cupTrophy = null;
  let onNextTrack = null;
  if (mode === 'cup' && cupState) {
    rawResults.forEach((r) => {
      const id = r.character?.id || r.name;
      const racePts = CUP_POINTS[r.place - 1] || 1;
      const total = (cupState.points.get(id) || 0) + racePts;
      cupState.points.set(id, total);
      r.racePts = racePts;
      r.cupPoints = total;
    });
    const isFinal = cupState.trackIdx >= TRACKS.length - 1;
    cupInfo = { index: cupState.trackIdx, total: TRACKS.length, isFinal };
    if (isFinal) {
      results = rawResults.slice().sort((a, b) => (b.cupPoints || 0) - (a.cupPoints || 0));
      results.forEach((r, i) => { r.place = i + 1; });
      const cupMe = results.find((r) => r.isPlayer);
      if (cupMe) cupTrophy = recordCupResult(cupState.difficulty, cupMe.place);
    } else {
      onNextTrack = () => {
        cupState.trackIdx++;
        startRace({ ...lastSettings, trackId: TRACKS[cupState.trackIdx].id, mode: 'cup' });
      };
    }
  }

  if (state === 'paused') resume();
  setTimeout(() => {
    if (!world || !resultsShown) return;
    audio.playMusic('menu');
    showPodium(results);
    hud.hide();
    hud.showResults(results, {
      laps: world.race.laps,
      mode,
      trackName: world.track?.name || '',
      cupInfo,
      cupTrophy,
      newBestLap: rec.newBestLap,
      newBestTotal: rec.newBestTotal,
      onNextTrack,
      onRestart: () => {
        if (mode === 'multiplayer') {
          if (mp.isHost) mp.returnToLobby();
          else { menu.showMultiplayer(); setState('mp'); menu.renderMPRoom(mp.room, mp.youId); }
        } else startRace(lastSettings);
      },
      onChangeRacer: () => {
        if (mode === 'multiplayer') mp.leave();
        clearPodium();
        hud.hide(); hud.hideResults();
        audio.setGameplayActive(false);
        buildAttract();
        menu.showSelect();
        setState('select');
        syncShowcaseKart(menu.charIndex);
      },
      onMenu: () => { if (mode === 'multiplayer') mp.leave(); cupState = null; goToTitle(); },
    });
  }, 240);
});

// ---------------------------------------------------------------------------------------------
// Keyboard (global)
// ---------------------------------------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyM' && !e.repeat) {
    const muted = audio.toggleMute();
    hud.toast(muted ? 'SOUND OFF' : 'SOUND ON');
    menu.setMutedUI(muted);
    return;
  }
  if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
    if (state === 'paused') { if (e.code === 'Escape' || e.code === 'KeyP') { bus.emit('ui:back'); resume(); } }
    else if (RACE_STATES.has(state)) pause();
    return;
  }
  if (state === 'intro' && (e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter') && !e.repeat) {
    beginCountdown();
  }
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code) && state !== 'boot') e.preventDefault();
});
canvas.addEventListener('click', () => { if (state === 'intro') beginCountdown(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && world?.mode !== 'multiplayer' && (state === 'racing' || state === 'countdown')) pause(); });

// ---------------------------------------------------------------------------------------------
// Attract-mode camera (title / select): cinematic orbit around a kart, or around the track centre
// ---------------------------------------------------------------------------------------------
const attractCam = {
  targetIndex: 0, switchT: 0, angle: 0,
  pos: new THREE.Vector3(0, 40, 80), look: new THREE.Vector3(), init: false,
  _p: new THREE.Vector3(), _l: new THREE.Vector3(),
};
function updateAttractCamera(dt) {
  const w = world;
  const ac = attractCam;
  ac.angle += dt * (state === 'select' ? 0.38 : 0.16);
  // Dedicated FRONT-3/4 hero showcase right around the selected racer on the sunlit start line!
  if ((state === 'select' || state === 'tracks') && showcase) {
    showcase.angle += dt * 0.6;
    showcase.model.root.rotation.y = showcase.baseHeading + Math.PI + Math.sin(showcase.angle) * 0.58;
    showcase.model.animate({ dt, speed: 6, steer: Math.sin(showcase.angle * 1.4) * 0.35, drifting: false, boosting: false, time });
    const sp = showcase.pos;
    const h = showcase.baseHeading;
    const back = window.innerWidth < 900 ? 7.6 : 6.0;
    ac._p.set(sp.x - Math.sin(h) * back, sp.y + (window.innerWidth < 900 ? 2.8 : 2.15), sp.z - Math.cos(h) * back);
    ac._l.set(sp.x, sp.y + 1.0, sp.z);
    ac.pos.copy(ac._p);
    ac.look.copy(ac._l);
    camera.position.copy(ac.pos);
    camera.lookAt(ac.look);
    if (w.track && w.track.setShadowFocus) w.track.setShadowFocus(sp);
    if (camera.fov !== 48) { camera.fov = 48; camera.updateProjectionMatrix(); }
    return;
  }
  // Dramatic clean Title screen camera: positioned past the start arch looking along the sunlit track & mountains so the logo floats over pure open sky!
  if (state === 'title' && w && w.track && w.track.getPointAt) {
    const center = w.track.getPointAt(0.025);
    const tang = w.track.getTangentAt(0.025);
    const h = Math.atan2(tang.x, tang.z);
    const portrait = (window.innerWidth / Math.max(1, window.innerHeight)) < 0.9;
    const sway = Math.sin(ac.angle * 0.36) * (portrait ? 3.0 : 8.0);
    const backDist = portrait ? 18 : 14;
    const camH = portrait ? 5.6 : 4.8;
    ac._p.set(center.x - Math.sin(h) * backDist + Math.cos(h) * sway, center.y + camH, center.z - Math.cos(h) * backDist - Math.sin(h) * sway);
    ac._l.set(center.x + Math.sin(h) * 48, center.y + (portrait ? 8.2 : 6.4), center.z + Math.cos(h) * 48);
    ac.pos.lerp(ac._p, ac.init ? 1 - Math.exp(-dt * 2.5) : 1);
    ac.look.lerp(ac._l, ac.init ? 1 - Math.exp(-dt * 2.5) : 1);
    ac.init = true;
    camera.position.copy(ac.pos);
    camera.lookAt(ac.look);
    if (w.track.setShadowFocus) w.track.setShadowFocus(center);
    const wantFov = portrait ? 68 : 56;
    if (Math.abs(camera.fov - wantFov) > 0.1) { camera.fov = wantFov; camera.updateProjectionMatrix(); }
    return;
  }
  let target = null;
  if (w && w.karts.length) {
    if (state === 'select') target = w.karts[menu.charIndex] || w.karts[0];
    else {
      ac.switchT -= dt;
      if (ac.switchT <= 0) {
        ac.switchT = 9;
        const st = w.race.standings;
        const pick = st[(Math.random() * Math.min(4, st.length)) | 0];
        ac.targetIndex = w.karts.indexOf(pick);
      }
      target = w.karts[ac.targetIndex] || w.karts[0];
    }
  }
  if (target) {
    const close = state === 'select';
    const r = close ? 7.5 : 14 + Math.sin(ac.angle * 0.7) * 3;
    const h = target.heading || 0;
    const a = h + (close ? Math.PI * 0.75 + Math.sin(ac.angle) * 0.5 : ac.angle);
    ac._p.set(target.position.x + Math.sin(a) * r, target.position.y + (close ? 2.6 : 5 + Math.sin(ac.angle * 0.5) * 2), target.position.z + Math.cos(a) * r);
    ac._l.set(target.position.x, target.position.y + (close ? 1.1 : 1.5), target.position.z);
    // lead by velocity so the exponential smoothing below has no steady-state lag behind a moving kart
    const v = target.velocity;
    if (v) { const lead = 1 / 2.5; ac._p.addScaledVector(v, lead); ac._l.addScaledVector(v, lead); }
  } else {
    let cx = 0, cz = 0, span = 200;
    const mm = w && w.track && w.track.minimap && w.track.minimap.bounds;
    if (mm) { cx = (mm.minX + mm.maxX) / 2; cz = (mm.minZ + mm.maxZ) / 2; span = Math.max(mm.maxX - mm.minX, mm.maxZ - mm.minZ); }
    ac._p.set(cx + Math.cos(ac.angle) * span * 0.6, span * 0.3, cz + Math.sin(ac.angle) * span * 0.6);
    ac._l.set(cx, 0, cz);
  }
  const k = ac.init ? 1 - Math.exp(-dt * 2.5) : 1;
  ac.init = true;
  ac.pos.lerp(ac._p, k); ac.look.lerp(ac._l, k);
  camera.position.copy(ac.pos);
  camera.lookAt(ac.look);
  if (camera.fov !== 55) { camera.fov = 55; camera.updateProjectionMatrix(); }
}

// ---------------------------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------------------------
let playerInput = null;
const debug = { autopilot: false };
function simulate(w, dt) {
  time += dt;
  w.ctx.time = time;
  const racing = w.mode === 'race' || w.mode === 'cup' || w.mode === 'timetrial' || w.mode === 'multiplayer';
  const player = w.player;

  // Record & replay Time Trial Ghost Kart!
  if (w.mode === 'timetrial' && state === 'racing' && player && ghostRec) {
    ghostRec.t += dt;
    if (ghostRec.t >= 0.2) {
      ghostRec.t -= 0.2;
      ghostRec.samples.push({ x: player.position.x, y: player.position.y, z: player.position.z, h: player.heading });
    }
    if (ghostObj && ghostObj.data && ghostObj.data.samples.length > 2) {
      const rt = w.race.raceTime;
      const idx = Math.min(ghostObj.data.samples.length - 1, Math.floor(rt / (ghostObj.data.step || 0.2)));
      const s = ghostObj.data.samples[idx];
      ghostObj.model.root.position.set(s[0], s[1], s[2]);
      ghostObj.model.root.rotation.y = s[3];
      ghostObj.model.animate({ dt, speed: 30, steer: 0, drifting: false, time });
    }
  }

  // player input (always drain the controller so edge-triggered presses don't queue up)
  if (racing && player) {
    let raw = null;
    if (input) raw = safe('input.getInput', () => input.getInput());
    if (input) safe('input.pause', () => input.consumePressed && input.consumePressed('pause'));
    playerInput = raw || NEUTRAL;
    if (debug.autopilot && !w.playerAI && !player.controlsLocked) {
      const AIClass = mods.ai && mods.ai.AIDriver;
      w.playerAI = (AIClass && safe('ai.player', () => new AIClass(player, w.track, { difficulty: 'hard' }))) || new FallbackAI(player, w.track);
    }
    if ((player.finished || debug.autopilot) && w.playerAI) {
      safe('ai.player', () => w.playerAI.update(dt, w.ctx));
    } else if (player.controlsLocked || state === 'paused') {
      player.input = { ...NEUTRAL };
    } else {
      player.input = raw || { ...NEUTRAL };
    }
  }

  for (let i = 0; i < w.ais.length; i++) {
    const ai = w.ais[i];
    try { ai.update(dt, w.ctx); } catch (e) { report('ai.update', e); }
  }
  for (let i = 0; i < w.karts.length; i++) {
    const k = w.karts[i];
    if (k._remote) {
      // Smoothly interpolate remote human player kart from WebSocket snapshots!
      const s = k._mpTarget;
      if (s) {
        const a = 1 - Math.exp(-dt * 14);
        const lead = Math.min(0.25, (performance.now() - s.at) / 1000 + 0.05);
        const tx = s.x + Math.sin(s.h) * (s.spd || 0) * lead, tz = s.z + Math.cos(s.h) * (s.spd || 0) * lead;
        if (Math.hypot(tx - k.position.x, tz - k.position.z) > 15) { k.position.x = tx; k.position.z = tz; }
        k.position.x += (tx - k.position.x) * a;
        k.position.y += (s.y - k.position.y) * a;
        k.position.z += (tz - k.position.z) * a;
        k.object3D?.position.copy(k.position);
        if (k.object3D) k.object3D.rotation.y = k.heading;
        k.starTimer = s.st || 0;
        if (!!s.shr !== !!k._shr) { k._shr = !!s.shr; k.model?.setShrunk?.(k._shr ? 0.6 : 1); }
        let dh = s.h - k.heading;
        dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        k.heading += dh * a;
        k.speed = s.spd || 0;
        k.steerSmoothed = s.str || 0;
        k.drifting = !!s.drf;
        k.driftLevel = s.dl || 0;
        k.boostTimer = s.bst || 0;
        k.lap = s.lap || k.lap;
        if (s.fin && !k.finished) { k.finished = true; k.finishTime = s.ft; }
        try { k.trackT = w.track.getSurfaceInfo(k.position, k.trackT).t; } catch {}
      }
      if (k.model && k.model.animate) {
        k.model.animate({ dt, speed: k.speed || 0, steer: k.steerSmoothed || 0, drifting: !!k.drifting, driftDir: 1, boosting: (k.boostTimer || 0) > 0, time });
      }
      continue;
    }
    try { k.update(dt); } catch (e) { report('kart.update', e); }
  }
  // Broadcast local player state at 20Hz during online multiplayer race!
  if (w.mode === 'multiplayer' && player && state !== 'loading' && state !== 'boot') {
    mpSendTimer += dt;
    if (mpSendTimer >= 0.05) {
      mpSendTimer = 0;
      const r2 = (v) => Math.round(v * 100) / 100;
      mp.sendState({
        x: r2(player.position.x), y: r2(player.position.y), z: r2(player.position.z),
        h: r2(player.heading), spd: r2(player.speed || 0), str: r2(player.steerSmoothed || 0),
        drf: player.drifting ? 1 : 0, dl: player.driftLevel || 0,
        bst: r2(player.boostTimer || 0), lap: player.lap || 1,
        st: r2(player.starTimer || 0), shr: player.shrinkTimer > 0 ? 1 : 0,
        fin: player.finished ? 1 : 0, ft: player.finishTime ? r2(player.finishTime) : null,
      });
    }
  }
  if (mods.kart && mods.kart.resolveKartCollisions) safe('resolveKartCollisions', () => mods.kart.resolveKartCollisions(w.karts));
  if (w.items) safe('items.update', () => w.items.update(dt, time));
  safe('race.update', () => w.race.update(dt));
  if (w.effects) safe('effects.update', () => w.effects.update(dt, w.karts));
  safe('track.update', () => w.track.update && w.track.update(dt, time));
  // keep the sun's shadow frustum centred on whatever the camera is following
  const focus = racing ? player : (w.karts[attractCam.targetIndex] || w.karts[0]);
  if (focus && w.track.setShadowFocus) safe('track.setShadowFocus', () => w.track.setShadowFocus(focus.position));

  if (racing && state === 'intro') {
    introTimer += dt;
    if (introTimer > 4.0) beginCountdown();
  }
}

function frame() {
  requestAnimationFrame(frame);
  const rawDt = clock.getDelta();
  const baseDt = Math.min(rawDt, 1 / 30);
  // Brief celebratory slow-motion flourish when player crosses finish line!
  let dt = baseDt;
  if (finishSlowMo > 0) {
    finishSlowMo = Math.max(0, finishSlowMo - baseDt);
    dt = baseDt * (0.4 + 0.6 * (1 - finishSlowMo / 1.2));
  }
  perf.sample(rawDt);
  safe('menu.update', () => menu.update(rawDt, resultsShown ? 'results' : state));

  const w = world;
  if (w) {
    const online = w.mode === 'multiplayer'; // online races never pause
    const running = (online || state !== 'paused') && state !== 'loading' && state !== 'boot';
    if (running && online) {
      // real-time fixed steps (capped at 4 catch-up steps so mobile spikes never spiral!)
      let steps = 0;
      for (let left = Math.min(rawDt, 0.25); left > 0.001 && steps < 4; left -= 1 / 60, steps++) {
        simulate(w, Math.min(left, 1 / 60));
      }
    } else if (running) simulate(w, dt);

    // Animate 3D Winner Podium celebrating in upper half of screen above the Results card!
    if (podium) {
      for (const mdl of podium.models) mdl.animate({ dt: baseDt, speed: 0, steer: 0, celebrate: true, time });
      const h = podium.baseHeading;
      const bp = podium.basePos;
      const portrait = (window.innerWidth / Math.max(1, window.innerHeight)) < 0.9;
      const dist = portrait ? 13.5 : 9.4;
      camera.position.set(bp.x - Math.sin(h) * dist + Math.sin(time * 0.4) * 1.4, bp.y + 3.1, bp.z - Math.cos(h) * dist);
      camera.lookAt(bp.x, bp.y + 0.1, bp.z);
    } else if ((w.mode === 'race' || w.mode === 'cup' || w.mode === 'timetrial' || w.mode === 'multiplayer') && w.player) {
      if (state !== 'paused' || w.mode === 'multiplayer') {
        const mode = state === 'intro' ? 'intro' : state === 'countdown' ? 'countdown' : state === 'finished' ? 'finish' : 'race';
        const lookBack = !!(state === 'racing' && playerInput && playerInput.lookBack);
        safe('camera.update', () => w.chase.update(dt, w.player, { lookBack, mode }));
      }
      safe('hud.update', () => hud.update(dt, { player: w.player, karts: w.karts, race: w.race, itemSystem: w.items, track: w.track, time }));
    } else {
      updateAttractCamera(dt);
    }
    safe('audio.update', () => audio.update(dt, { player: w.player, karts: w.karts, camera }));
  } else {
    updateAttractCamera(dt);
    safe('audio.update', () => audio.update(dt, { camera }));
  }

  // Subtle CSS sun lens flare + screen-space VOLUMETRIC GOD-RAYS projecting actual sun/moon direction!
  let _sunX = 0.5, _sunY = 0.72, _godRay = 0, _rayCol = 0xffe6b8;
  if (w && w.track && w.track.sunDir) {
    const _fwd = _flareFwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const dot = _fwd.dot(w.track.sunDir);
    if (dot > 0.08) {
      const _sp = _flarePos.copy(camera.position).addScaledVector(w.track.sunDir, 500).project(camera);
      _sunX = _sp.x * 0.5 + 0.5;
      _sunY = _sp.y * 0.5 + 0.5;
      _godRay = Math.pow(Math.max(0, (dot - 0.08) / 0.92), 1.65) * (w.track.theme === 'night' ? 0.28 : w.track.theme === 'sunset' ? 0.95 : 0.52);
      _rayCol = w.track.theme === 'night' ? 0xaaddff : w.track.theme === 'sunset' ? 0xffae45 : 0xffe49c;
      if ((state === 'racing' || state === 'countdown') && dot > 0.42) {
        hud.setSunFlare(_sunX, 1.0 - _sunY, Math.pow((dot - 0.42) / 0.58, 1.55) * (w.track.theme === 'sunset' ? 0.42 : 0.28));
      } else hud.setSunFlare(0.5, 0.2, 0);
    } else {
      hud.setSunFlare(0.5, 0.2, 0);
    }
  } else {
    hud.setSunFlare(0.5, 0.2, 0);
  }

  // Track rolling FPS & feed AAA HDR post-processing pipeline
  if (rawDt > 0 && rawDt < 0.5) {
    window.__fps = window.__fps ? window.__fps * 0.9 + (1 / rawDt) * 0.1 : 1 / rawDt;
  }
  const boostOn = !!(w && w.player && (w.player.boostTimer > 0 || w.player.starTimer > 0));
  _boostSmooth += ((boostOn ? 1 : 0) - _boostSmooth) * Math.min(1, baseDt * 8);
  const spdFrac = w && w.player ? Math.min(1.3, Math.abs(w.player.speed || 0) / 48) : 0;
  const theme = (w && w.track && w.track.theme) || 'day';
  const lookBackNow = !!(state === 'racing' && playerInput && playerInput.lookBack);
  if (lookBackNow !== _prevLookBack) { _prevLookBack = lookBackNow; postfx.resetHistory(); }
  const exposure = theme === 'night' ? 1.00 : theme === 'sunset' ? 1.02 : 0.98;
  const allowMotionBlur = state === 'racing' && !lookBackNow;
  let _heroX = 0.5, _heroY = 0.36;
  if (w && w.player && allowMotionBlur) {
    const hp = _flarePos.copy(w.player.position); hp.y += 0.9;
    hp.project(camera);
    _heroX = Math.max(0.1, Math.min(0.9, hp.x * 0.5 + 0.5));
    _heroY = Math.max(0.1, Math.min(0.85, hp.y * 0.5 + 0.5));
  }

  // Skip redundant full HDR postFX passes while cleanly paused offline (render once on entry or resize!)
  const pausedOffline = state === 'paused' && (!w || w.mode !== 'multiplayer');
  if (pausedOffline && !_pauseNeedsFrame) return;
  _pauseNeedsFrame = pausedOffline ? false : true;

  try {
    if (w && w.track && w.track.updateReflections && perf.activeTier !== 'low') {
      w.track.updateReflections(w.scene, camera, w.player);
    }
    if (perf.useComposer) {
      postfx.renderFrame({
        dt, time, boostAmt: _boostSmooth, speedFrac: spdFrac, allowMotionBlur,
        sunScreenX: _sunX, sunScreenY: _sunY, heroScreenX: _heroX, heroScreenY: _heroY,
        godRay: _godRay, rayColorHex: _rayCol,
        exposure, theme,
      });
    } else {
      renderer.render(w ? w.scene : fallbackScene, camera);
    }
  } catch (e) { report('render', e); }
}
let _boostSmooth = 0;
let _prevLookBack = false;
let _pauseNeedsFrame = true;
const _flareFwd = new THREE.Vector3();
const _flarePos = new THREE.Vector3();

// ---------------------------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------------------------
async function boot() {
  document.body.dataset.state = 'boot';
  perf.applyTier(isMobile ? 'medium' : 'high');
  menu.showLoading('LOADING HD ASSETS');
  requestAnimationFrame(frame);
  await loadModules();
  await preloadCC0Assets(renderer, (pct) => {
    try { menu.showLoading(`LOADING HD ASSETS ${Math.round(pct * 100)}%`); } catch {}
  });
  if (mods.input && mods.input.InputController) input = safe('input.ctor', () => new mods.input.InputController());
  hud.setActions({
    input,
    onPause: () => { if (state === 'paused') resume(); else if (RACE_STATES.has(state)) pause(); },
    onMute: () => {
      const m = audio.toggleMute();
      hud.toast(m ? 'SOUND OFF' : 'SOUND ON');
      menu.setMutedUI(m);
      return m;
    },
  });
  menu.setQualityUI(perf.userMode);
  if (mods.models && mods.models.createCharacterPortrait) {
    const fn = (c) => mods.models.createCharacterPortrait(c);
    safe('portraits', () => menu.setPortraitProvider(fn));
    hud.setPortraitProvider(fn);
  }
  buildAttract();
  menu.showTitle();
  setState('title');
  audio.playMusic('menu');
  // Direct Invite Link (?room=ABCD): auto-open Multiplayer and join straight into the room!
  try {
    const inviteCode = (new URLSearchParams(location.search).get('room') || '').trim().toUpperCase();
    if (/^[A-Z0-9]{3,6}$/.test(inviteCode)) {
      let name = 'Racer';
      try { name = localStorage.getItem('e2-mp-name') || 'Racer'; } catch {}
      menu.showMultiplayer();
      setState('mp');
      const codeIn = menu.mpEl?.querySelector('.mp-code-in');
      if (codeIn) codeIn.value = inviteCode;
      menu.setMPStatus(`Joining room ${inviteCode}...`);
      const url = menu.mpEl?.querySelector('.mp-url')?.value?.trim();
      mp.joinRoom({ code: inviteCode, name, characterIndex: menu.charIndex, url })
        .catch((e) => menu.setMPError(e.message || `Could not join room ${inviteCode}`));
    }
  } catch {}
}
boot();

// ---------------------------------------------------------------------------------------------
// Debug / test hook
// ---------------------------------------------------------------------------------------------
window.__game = {
  get state() { return state; },
  get world() { return world; },
  get mods() { return mods; },
  audio, hud, menu, mp, renderer, camera, bus,
  startRace: (s = {}) => startRace({ ...lastSettings, ...s }),
  goToTitle,
  showPodium: (res) => showPodium(res),
  skipIntro: () => beginCountdown(),
  errors: () => [...seenErrors],
  /** Put the player on its final lap just behind the line; drive on to finish. */
  toFinalLap() {
    const w = world; if (!w || !w.player) return;
    w.race.debugSetLap(w.player, w.race.laps);
    if (w.race.laps > 1) bus.emit('race:finalLap', {});
  },
  /** Instantly finish the player's race in the current place. */
  finishPlayer() {
    const w = world; if (!w || !w.player) return;
    w.race.debugSetLap(w.player, w.race.laps + 1);
    w.race._finish(w.player);
  },
  PHYSICS,
  debug,
};
