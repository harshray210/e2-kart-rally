// Title screen, character select (with difficulty / laps options + controls help), pause menu, gamepad navigation.
import { bus } from './events.js';
import { CHARACTERS, GAME_TITLE, TRACKS, MODES } from './config.js';
import { getTrackStats, getCupTrophy } from './progress.js';
import { formatTime } from './race.js';
import { defaultServerUrl } from './mp.js';

const hex = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0').slice(-6);
const DIFFS = ['easy', 'normal', 'hard'];
const DIFF_LABEL = { easy: '50cc · EASY', normal: '100cc · NORMAL', hard: '150cc · HARD' };
const LAPS = [1, 3, 5];
const STAT_KEYS = [['speed', 'SPEED', 'SPD'], ['accel', 'ACCEL', 'ACC'], ['handling', 'HANDLING', 'HDL'], ['weight', 'WEIGHT', 'WGT']];

function el(tag, cls, parent, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  if (parent) parent.appendChild(e);
  return e;
}
const statBar = (v) => `<div class="bar">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= v ? 'on' : ''}"></i>`).join('')}</div>`;

const CONTROLS_HTML = `
  <div class="ctl"><span class="kc">↑</span><span class="kc">W</span> Accelerate</div>
  <div class="ctl"><span class="kc">↓</span><span class="kc">S</span> Brake / Reverse</div>
  <div class="ctl"><span class="kc">←→</span><span class="kc">A D</span> Steer</div>
  <div class="ctl"><span class="kc wide">SPACE</span> Hop / Drift</div>
  <div class="ctl"><span class="kc">E</span><span class="kc">X</span><span class="kc wide">L-SHIFT</span> Use item</div>
  <div class="ctl"><span class="kc">C</span> Look back</div>
  <div class="ctl"><span class="kc wide">ESC</span><span class="kc">P</span> Pause</div>
  <div class="ctl"><span class="kc">M</span> Mute</div>
  <div class="ctl"><span class="kc wide">PAD</span> Stick · RT/LT · RB/LB</div>`;

export class Menu {
  constructor(uiRoot, handlers = {}) {
    this.uiRoot = uiRoot;
    this.h = handlers; // { onStart({characterIndex, difficulty, laps}), onResume, onRestart, onQuit }
    this.screen = null; // 'title' | 'select' | 'tracks' | 'pause' | null
    this.portraitFn = null;
    this.charIndex = 0;
    this.diffIndex = 1;
    this.lapsIndex = 1;
    this.trackIndex = 0;
    this.modeId = 'race';
    this.zone = 'grid';
    this.optIndex = 0;
    this.pauseIndex = 0;
    this._pad = { prev: {}, repeatT: 0, dir: null };
    this.gameState = 'title';
    try {
      const s = JSON.parse(localStorage.getItem('tkr-settings') || '{}');
      if (s.charIndex >= 0 && s.charIndex < CHARACTERS.length) this.charIndex = s.charIndex;
      if (s.diffIndex >= 0 && s.diffIndex < DIFFS.length) this.diffIndex = s.diffIndex;
      if (s.lapsIndex >= 0 && s.lapsIndex < LAPS.length) this.lapsIndex = s.lapsIndex;
      if (s.trackIndex >= 0 && s.trackIndex < TRACKS.length) this.trackIndex = s.trackIndex;
      if (MODES.some((m) => m.id === s.modeId)) this.modeId = s.modeId;
    } catch (e) { /* storage unavailable */ }

    this._buildTitle();
    this._buildSelect();
    this._buildTrackSelect();
    this._buildMultiplayer();
    this._buildPause();
    this._buildLoading();

    this._onKey = (e) => this._key(e);
    window.addEventListener('keydown', this._onKey);
  }

  setPortraitProvider(fn) {
    this.portraitFn = fn;
    this._portraits = new Map();
    this.cards.forEach((c, i) => {
      const url = this.portrait(CHARACTERS[i]);
      if (url) { c.img.src = url; c.img.style.display = ''; c.initial.style.display = 'none'; }
    });
    this._refreshPreview();
  }
  portrait(ch) {
    if (!ch || !this.portraitFn) return '';
    this._portraits = this._portraits || new Map();
    if (this._portraits.has(ch.id)) return this._portraits.get(ch.id);
    let url = '';
    try { url = this.portraitFn(ch) || ''; } catch (e) { url = ''; }
    this._portraits.set(ch.id, url);
    return url;
  }

  // ------------------------------------------------------------------ build
  _buildTitle() {
    const t = this.titleEl = el('div', 'screen title-screen', this.uiRoot);
    const words = GAME_TITLE.toUpperCase().split(' ');
    const first = words.splice(0, 2).join(' ');
    t.innerHTML = `
      <div class="title-vignette"></div>
      <div class="title-top-actions">
        <button class="icon-pill mute-btn" title="Toggle sound" aria-label="Toggle sound">🔊</button>
      </div>
      <div class="logo">
        <div class="logo-line l1" data-text="${first}">${first}</div>
        <div class="logo-line l2" data-text="${words.join(' ')}">${words.join(' ')}</div>
        <div class="logo-swoosh"></div>
      </div>
      <div class="title-cta">
        <div class="title-btn-row">
          <button class="btn primary play-btn">▶ PLAY</button>
          <button class="btn mp-open-btn">🌐 MULTIPLAYER</button>
        </div>
        <div class="title-mode-row">
          ${MODES.map((m) => `<button class="mode-pill" data-m="${m.id}">${m.name}</button>`).join('')}
        </div>
        <div class="title-diff-row">
          <button class="diff-pill" data-d="0">EASY</button>
          <button class="diff-pill" data-d="1">NORMAL</button>
          <button class="diff-pill" data-d="2">HARD</button>
        </div>
        <button class="title-help-btn">Controls & Help</button>
      </div>
      <div class="title-help-panel hidden">
        <div class="thp-title">HOW TO DRIVE</div>
        <div class="controls-help compact">${CONTROLS_HTML}</div>
        <div class="thp-tip">Mobile: On-screen touch buttons appear automatically during the race! Rotate to landscape for best view.</div>
        <button class="btn thp-close">GOT IT</button>
      </div>
      <div class="title-foot">
        <span class="credit-text">E2 Kart Rally</span>
      </div>`;
    const playBtn = t.querySelector('.play-btn');
    playBtn.addEventListener('click', (e) => { e.stopPropagation(); if (this.screen === 'title') this._toSelect(); });
    t.querySelector('.mp-open-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.screen === 'title') { bus.emit('ui:confirm'); this.showMultiplayer(); this.h.onScreen && this.h.onScreen('mp'); }
    });
    this._titleModes = [...t.querySelectorAll('.mode-pill')];
    this._titleModes.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.modeId = btn.dataset.m;
        bus.emit('ui:move');
        this._refreshTitleMode();
      });
    });
    this._refreshTitleMode();
    this._titleDiffs = [...t.querySelectorAll('.diff-pill')];
    this._titleDiffs.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.diffIndex = +btn.dataset.d;
        bus.emit('ui:move');
        this._refreshTitleDiff();
        this._refreshOpts();
      });
    });
    this._refreshTitleDiff();
    const helpPanel = t.querySelector('.title-help-panel');
    t.querySelector('.title-help-btn').addEventListener('click', (e) => { e.stopPropagation(); helpPanel.classList.remove('hidden'); bus.emit('ui:confirm'); });
    t.querySelector('.thp-close').addEventListener('click', (e) => { e.stopPropagation(); helpPanel.classList.add('hidden'); bus.emit('ui:back'); });
    t.querySelector('.mute-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.h.onMute) {
        const m = this.h.onMute();
        this.setMutedUI(m);
      }
    });
  }
  _refreshTitleMode() {
    if (!this._titleModes) return;
    this._titleModes.forEach((b) => b.classList.toggle('active', b.dataset.m === this.modeId));
  }
  _refreshTitleDiff() {
    if (!this._titleDiffs) return;
    this._titleDiffs.forEach((b, i) => b.classList.toggle('active', i === this.diffIndex));
  }
  setMutedUI(muted) {
    for (const btn of this.uiRoot.querySelectorAll('.mute-btn')) btn.textContent = muted ? '🔇' : '🔊';
  }
  setMusicUI(on) {
    const b = this.pauseEl && this.pauseEl.querySelector('[data-a="music"]');
    if (b) b.textContent = on ? 'MUSIC: ON' : 'MUSIC: OFF';
  }
  setSfxUI(on) {
    const b = this.pauseEl && this.pauseEl.querySelector('[data-a="sfx"]');
    if (b) b.textContent = on ? 'SFX: ON' : 'SFX: OFF';
  }
  setQualityUI(label) {
    const qBtn = this.pauseEl && this.pauseEl.querySelector('[data-a="quality"]');
    if (qBtn) qBtn.textContent = `GRAPHICS: ${String(label || 'AUTO').toUpperCase()}`;
  }

  _buildSelect() {
    const s = this.selectEl = el('div', 'screen select-screen', this.uiRoot);
    s.innerHTML = `
      <div class="sel-header"><div class="sel-title">CHOOSE YOUR RACER</div><button class="sel-back">← BACK</button></div>
      <div class="sel-body">
        <div class="sel-grid"></div>
        <div class="sel-side">
          <div class="preview">
            <div class="pv-portrait"><img alt=""><span class="pv-initial"></span></div>
            <div class="pv-info">
              <div class="pv-name"></div>
              <div class="pv-kart"><span class="swatch"></span><span class="pv-kart-lbl"></span></div>
              <div class="pv-stats"></div>
            </div>
          </div>
          <div class="opts">
            <div class="opt" data-i="0"><span class="opt-lbl">CLASS</span><span class="opt-arrow l">◀</span><span class="opt-val"></span><span class="opt-arrow r">▶</span></div>
            <div class="opt" data-i="1"><span class="opt-lbl">LAPS</span><span class="opt-arrow l">◀</span><span class="opt-val"></span><span class="opt-arrow r">▶</span></div>
            <button class="btn primary race-btn" data-i="2">RACE!</button>
          </div>
        </div>
      </div>
      <div class="controls-help">${CONTROLS_HTML}</div>`;
    const grid = s.querySelector('.sel-grid');
    this.cards = CHARACTERS.map((ch, i) => {
      const card = el('div', 'card', grid);
      card.style.setProperty('--kc', hex(ch.color));
      card.style.setProperty('--ka', hex(ch.accent));
      card.innerHTML = `
        <div class="card-portrait"><img alt="" style="display:none"><span class="initial">${ch.name[0]}</span></div>
        <div class="card-name">${ch.name}</div>
        <div class="card-stats">${STAT_KEYS.map(([k, , sh]) => `<div class="st"><span>${sh}</span>${statBar(ch.stats[k])}</div>`).join('')}</div>`;
      card.addEventListener('mouseenter', () => { if (this.screen === 'select') { this.zone = 'grid'; this._setChar(i); } });
      card.addEventListener('click', () => { if (this.screen === 'select') { this._setChar(i); this._confirmChar(); } });
      card.addEventListener('dblclick', () => { if (this.screen === 'select') this._start(); });
      return { card, img: card.querySelector('img'), initial: card.querySelector('.initial') };
    });
    this.pv = {
      img: s.querySelector('.pv-portrait img'),
      initial: s.querySelector('.pv-initial'),
      portrait: s.querySelector('.pv-portrait'),
      name: s.querySelector('.pv-name'),
      swatch: s.querySelector('.swatch'),
      kartLbl: s.querySelector('.pv-kart-lbl'),
      stats: s.querySelector('.pv-stats'),
    };
    const goBtn = s.querySelector('.race-btn');
    if (goBtn) goBtn.textContent = 'NEXT ▶';
    this.optEls = [...s.querySelectorAll('.opts [data-i]')];
    this.optEls.forEach((o, i) => {
      o.addEventListener('mouseenter', () => { if (this.screen === 'select') { this.zone = 'opts'; this.optIndex = i; this._refreshFocus(); } });
      if (i < 2) {
        o.querySelector('.l').addEventListener('click', (e) => { e.stopPropagation(); this.zone = 'opts'; this.optIndex = i; this._changeOpt(-1); });
        o.querySelector('.r').addEventListener('click', (e) => { e.stopPropagation(); this.zone = 'opts'; this.optIndex = i; this._changeOpt(1); });
        o.querySelector('.opt-val').addEventListener('click', () => { this.zone = 'opts'; this.optIndex = i; this._changeOpt(1); });
      } else {
        o.addEventListener('click', () => this._start());
      }
    });
    s.querySelector('.sel-back').addEventListener('click', () => this._toTitle());
    this._refreshPreview();
    this._refreshOpts();
  }

  _drawTrackPreview(canvas, tr) {
    const g = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, tr.cardGrad[0]);
    grd.addColorStop(0.58, tr.cardGrad[1]);
    grd.addColorStop(1, tr.cardGrad[2]);
    g.fillStyle = grd; g.fillRect(0, 0, W, H);

    // Subtle skyline/sun/stars motif
    if (tr.theme === 'night') {
      g.fillStyle = 'rgba(255,255,255,0.85)';
      for (let i = 0; i < 24; i++) {
        g.beginPath(); g.arc((i * 53) % W, (i * 29) % (H * 0.55), (i % 3 === 0 ? 2 : 1.1), 0, Math.PI * 2); g.fill();
      }
      g.beginPath(); g.arc(W * 0.82, H * 0.24, 16, 0, Math.PI * 2); g.fillStyle = '#fff9db'; g.fill();
    } else if (tr.theme === 'sunset') {
      g.beginPath(); g.arc(W * 0.5, H * 0.58, 34, 0, Math.PI * 2); g.fillStyle = 'rgba(255,230,150,0.82)'; g.fill();
      g.fillStyle = 'rgba(42,22,58,0.55)';
      for (let i = 0; i < 9; i++) {
        const bw = 18 + (i % 3) * 10, bh = 22 + ((i * 19) % 44);
        g.fillRect(i * (W / 8.5), H - bh, bw, bh);
      }
    } else {
      g.beginPath(); g.arc(W * 0.78, H * 0.26, 20, 0, Math.PI * 2); g.fillStyle = 'rgba(255,248,200,0.92)'; g.fill();
      g.fillStyle = 'rgba(255,255,255,0.65)';
      for (const [cx, cy, r] of [[50, 32, 16], [68, 30, 12], [175, 42, 14]]) {
        g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
      }
    }

    // Track spline miniature outline
    const pts = tr.cp;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of pts) {
      if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
      if (p[2] < minZ) minZ = p[2]; if (p[2] > maxZ) maxZ = p[2];
    }
    const pad = 22;
    const sc = Math.min((W - pad * 2) / Math.max(1, maxX - minX), (H - pad * 2) / Math.max(1, maxZ - minZ));
    const ox = (W - (maxX - minX) * sc) / 2, oz = (H - (maxZ - minZ) * sc) / 2;
    const trace = () => {
      g.beginPath();
      pts.forEach((p, i) => {
        const x = ox + (p[0] - minX) * sc;
        const y = oz + (p[2] - minZ) * sc;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      });
      g.closePath();
    };
    g.lineJoin = 'round'; g.lineCap = 'round';
    trace(); g.strokeStyle = 'rgba(10,12,28,0.65)'; g.lineWidth = 14; g.stroke();
    trace(); g.strokeStyle = tr.theme === 'night' ? '#00e5ff' : '#ffffff'; g.lineWidth = 9; g.stroke();
    trace(); g.strokeStyle = tr.theme === 'night' ? '#211c52' : '#3a4258'; g.lineWidth = 5; g.stroke();
    // Start dot
    g.fillStyle = '#ffd43b';
    g.beginPath();
    g.arc(ox + (pts[0][0] - minX) * sc, oz + (pts[0][2] - minZ) * sc, 5, 0, Math.PI * 2);
    g.fill();
  }

  _buildTrackSelect() {
    const s = this.trackEl = el('div', 'screen track-screen', this.uiRoot);
    s.innerHTML = `
      <div class="sel-header">
        <div class="sel-title">CHOOSE YOUR TRACK</div>
        <button class="sel-back ts-back">← BACK</button>
      </div>
      <div class="ts-mode-badge"></div>
      <div class="ts-grid"></div>
      <div class="ts-footer">
        <button class="btn primary ts-go">🏁 START RACE!</button>
      </div>`;
    const grid = s.querySelector('.ts-grid');
    this.trackCards = TRACKS.map((tr, i) => {
      const card = el('div', 'tcard', grid);
      card.style.setProperty('--tc', tr.badgeColor);
      card.innerHTML = `
        <div class="tcard-art"><canvas width="280" height="150"></canvas><span class="tcard-trophy"></span></div>
        <div class="tcard-body">
          <div class="tcard-name">${tr.name}</div>
          <div class="tcard-sub">${tr.subtitle}</div>
          <div class="tcard-stars">${'★'.repeat(tr.stars)}${'☆'.repeat(3 - tr.stars)}</div>
          <div class="tcard-best"></div>
        </div>`;
      this._drawTrackPreview(card.querySelector('canvas'), tr);
      card.addEventListener('click', () => { this._setTrack(i); bus.emit('ui:move'); });
      card.addEventListener('dblclick', () => { this._setTrack(i); this._launchFromTrack(); });
      return card;
    });
    s.querySelector('.ts-back').addEventListener('click', () => { bus.emit('ui:back'); this.showSelect(); this.h.onScreen && this.h.onScreen('select'); });
    s.querySelector('.ts-go').addEventListener('click', () => this._launchFromTrack());
  }

  _refreshTrackCards() {
    const cupT = getCupTrophy(DIFFS[this.diffIndex]);
    const badge = this.trackEl.querySelector('.ts-mode-badge');
    const modeObj = MODES.find((m) => m.id === this.modeId) || MODES[0];
    badge.textContent = this.modeId === 'cup'
      ? `E2 GRAND PRIX CUP · ALL 3 TRACKS${cupT ? ` · BEST: ${cupT.toUpperCase()} 🏆` : ''}`
      : `${modeObj.name} · ${DIFF_LABEL[DIFFS[this.diffIndex]]} · ${LAPS[this.lapsIndex]} LAP${LAPS[this.lapsIndex] > 1 ? 'S' : ''}`;
    const goBtn = this.trackEl.querySelector('.ts-go');
    if (goBtn) goBtn.textContent = this.modeId === 'cup' ? '🏆 START E2 CUP!' : this.modeId === 'timetrial' ? '⏱ START TIME TRIAL!' : '🏁 START RACE!';
    this.trackCards.forEach((card, i) => {
      const tr = TRACKS[i];
      const st = getTrackStats(tr.id);
      card.classList.toggle('selected', this.modeId === 'cup' || i === this.trackIndex);
      const tEl = card.querySelector('.tcard-trophy');
      tEl.textContent = st.trophy === 'gold' ? '🥇' : st.trophy === 'silver' ? '🥈' : st.trophy === 'bronze' ? '🥉' : '';
      const bEl = card.querySelector('.tcard-best');
      const parts = [];
      if (st.bestLap) parts.push(`BEST LAP ${formatTime(st.bestLap)}`);
      if (st.bestTotal) parts.push(`RECORD ${formatTime(st.bestTotal)}`);
      bEl.textContent = parts.length ? parts.join(' · ') : 'NO RECORD YET';
    });
  }

  _setTrack(i) {
    this.trackIndex = (i + TRACKS.length) % TRACKS.length;
    this._refreshTrackCards();
  }

  _launchFromTrack() {
    if (this.screen !== 'tracks') return;
    try { localStorage.setItem('tkr-settings', JSON.stringify({ charIndex: this.charIndex, diffIndex: this.diffIndex, lapsIndex: this.lapsIndex, trackIndex: this.trackIndex, modeId: this.modeId })); } catch (e) {}
    bus.emit('ui:confirm');
    this.h.onStart && this.h.onStart(this.settings);
  }

  _buildMultiplayer() {
    const m = this.mpEl = el('div', 'screen mp-screen', this.uiRoot);
    let savedName = 'Racer';
    try { savedName = localStorage.getItem('e2-mp-name') || 'Racer'; } catch {}
    m.innerHTML = `
      <div class="mp-panel">
        <div class="mp-header">
          <div class="sel-title mp-title">ONLINE MULTIPLAYER</div>
          <button class="sel-back mp-back">← BACK</button>
        </div>
        <div class="mp-entry">
          <label class="mp-field">
            <span>YOUR NAME</span>
            <input class="mp-input mp-name" type="text" maxlength="14" value="${savedName.replace(/"/g, '')}" placeholder="Your name">
          </label>
          <div class="mp-top-actions">
            <button class="btn primary mp-quick">⚡ QUICK JOIN</button>
            <button class="btn mp-create">➕ CREATE ROOM</button>
          </div>
          <div class="mp-open-wrap">
            <div class="mp-open-head">
              <span>OPEN ROOMS</span>
              <button class="mp-refresh" type="button" title="Refresh rooms">↻</button>
            </div>
            <div class="mp-open-list">
              <div class="mp-open-empty">Checking live rooms...</div>
            </div>
          </div>
          <div class="mp-status"></div>
          <div class="mp-divider"><span>OR JOIN WITH CODE</span></div>
          <div class="mp-join-box">
            <input class="mp-input mp-code-in" type="text" maxlength="4" placeholder="CODE">
            <button class="btn mp-join">JOIN</button>
          </div>
          <details class="mp-srv-wrap">
            <summary>Server URL (auto-filled)</summary>
            <input class="mp-input mp-url" type="text" value="${defaultServerUrl()}">
          </details>
          <div class="mp-note">Human players only (2–8 racers, zero bots). Host any room and friends can Quick Join in 1 tap!</div>
        </div>
        <div class="mp-lobby hidden">
          <div class="mp-code-bar">
            <div class="mp-code-label">ROOM CODE</div>
            <button class="mp-code-big" title="Click to copy invite link">----</button>
            <span class="mp-copy-hint">Click to copy invite link</span>
          </div>
          <div class="mp-players"></div>
          <div class="mp-picker-label">PICK YOUR RACER</div>
          <div class="mp-picker">
            ${CHARACTERS.map((ch, i) => `<button class="mp-ch" data-i="${i}" style="--kc:${hex(ch.color)}">${ch.name}</button>`).join('')}
          </div>
          <div class="mp-settings">
            <label class="mp-set"><span>TRACK</span>
              <select class="mp-track">${TRACKS.map((tr) => `<option value="${tr.id}">${tr.name}</option>`).join('')}</select>
            </label>
            <label class="mp-set"><span>LAPS</span>
              <select class="mp-laps">${LAPS.map((l) => `<option value="${l}" ${l === 3 ? 'selected' : ''}>${l} Laps</option>`).join('')}</select>
            </label>
          </div>
          <div class="mp-lobby-foot">
            <button class="btn mp-leave">LEAVE</button>
            <button class="btn primary mp-start">🏁 START RACE!</button>
          </div>
          <div class="mp-wait hidden">Waiting for host to start...</div>
        </div>
      </div>`;

    const nameIn = m.querySelector('.mp-name');
    const codeIn = m.querySelector('.mp-code-in');
    const urlIn = m.querySelector('.mp-url');
    const statusEl = m.querySelector('.mp-status');
    const setStatus = (msg, err = false) => {
      statusEl.textContent = msg || '';
      statusEl.classList.toggle('err', !!err);
    };
    const saveName = () => { try { localStorage.setItem('e2-mp-name', nameIn.value.trim() || 'Racer'); } catch {} };

    const joinWithCode = async (code) => {
      saveName();
      const c = String(code || '').trim().toUpperCase();
      if (c.length < 3) { setStatus('Enter the 4-letter room code', true); return; }
      setStatus(`Joining room ${c}...`);
      try {
        await this.h.onMPJoin?.({
          code: c,
          name: nameIn.value.trim() || 'Guest',
          characterIndex: this.charIndex,
          url: urlIn.value.trim(),
        });
        setStatus('');
      } catch (e) { setStatus(e.message || 'Could not join', true); }
    };
    const refreshRooms = async () => {
      const listEl = m.querySelector('.mp-open-list');
      if (listEl && !listEl.querySelector('.mp-orow')) listEl.innerHTML = '<div class="mp-open-empty">Checking live rooms...</div>';
      try {
        await this.h.onMPListRooms?.(urlIn.value.trim());
      } catch (e) {
        if (listEl && !listEl.querySelector('.mp-orow')) {
          listEl.innerHTML = '<div class="mp-open-empty">Could not reach server — tap Create Room or check Server URL</div>';
        }
      }
    };

    m.querySelector('.mp-back').addEventListener('click', () => {
      if (this.h.onMPLeave) this.h.onMPLeave();
      this._toTitle();
    });
    m.querySelector('.mp-quick').addEventListener('click', async () => {
      saveName();
      setStatus('Finding an open room...');
      try {
        await this.h.onMPQuickJoin?.({
          name: nameIn.value.trim() || 'Guest',
          characterIndex: this.charIndex,
          url: urlIn.value.trim(),
        });
        setStatus('');
      } catch (e) { setStatus(e.message || 'Could not connect', true); }
    });
    m.querySelector('.mp-create').addEventListener('click', async () => {
      saveName();
      setStatus('Connecting...');
      try {
        await this.h.onMPCreate?.({
          name: nameIn.value.trim() || 'Host',
          characterIndex: this.charIndex,
          trackId: TRACKS[this.trackIndex].id,
          laps: LAPS[this.lapsIndex],
          url: urlIn.value.trim(),
        });
        setStatus('');
      } catch (e) { setStatus(e.message || 'Could not connect', true); }
    });
    m.querySelector('.mp-join').addEventListener('click', () => joinWithCode(codeIn.value));
    codeIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); joinWithCode(codeIn.value); }
    });
    m.querySelector('.mp-refresh').addEventListener('click', refreshRooms);
    m.querySelector('.mp-open-list').addEventListener('click', (e) => {
      const row = e.target.closest('.mp-orow');
      if (row && row.dataset.code) joinWithCode(row.dataset.code);
    });
    m.querySelector('.mp-code-big').addEventListener('click', (e) => {
      const code = e.currentTarget.textContent.trim();
      const canUrl = /^https?:$/i.test(location.protocol);
      const text = canUrl ? `${location.origin}${location.pathname}?room=${encodeURIComponent(code)}` : code;
      navigator.clipboard?.writeText(text).catch(() => {});
      const hint = m.querySelector('.mp-copy-hint');
      if (hint) {
        hint.textContent = canUrl ? 'Invite link copied!' : 'Code copied!';
        setTimeout(() => { hint.textContent = 'Click to copy invite link'; }, 1600);
      }
    });
    this._mpJoinCode = joinWithCode;
    this._mpRefreshRooms = refreshRooms;
    m.querySelectorAll('.mp-ch').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = +btn.dataset.i;
        this.charIndex = idx;
        bus.emit('ui:move');
        this.h.onMPPick?.(idx, nameIn.value.trim() || 'Racer');
      });
    });
    const trSel = m.querySelector('.mp-track');
    const lpSel = m.querySelector('.mp-laps');
    const sendSet = () => this.h.onMPSettings?.({ trackId: trSel.value, laps: +lpSel.value });
    trSel.addEventListener('change', sendSet);
    lpSel.addEventListener('change', sendSet);
    m.querySelector('.mp-leave').addEventListener('click', () => {
      this.h.onMPLeave?.();
      this.renderMPRoom(null, null);
      this._mpRefreshRooms?.();
    });
    m.querySelector('.mp-start').addEventListener('click', () => {
      bus.emit('ui:confirm');
      this.h.onMPStart?.();
    });
    this._mpStatus = setStatus;
  }

  setMPError(msg) { if (this._mpStatus) this._mpStatus(msg, true); }
  setMPStatus(msg, err = false) { if (this._mpStatus) this._mpStatus(msg, err); }

  renderMPRooms(list) {
    const m = this.mpEl;
    if (!m) return;
    const rooms = Array.isArray(list) ? list : [];
    const quickBtn = m.querySelector('.mp-quick');
    if (quickBtn) {
      quickBtn.innerHTML = rooms.length
        ? `⚡ QUICK JOIN <span class="mp-qbadge">${rooms.length}</span>`
        : '⚡ QUICK JOIN';
    }
    const listEl = m.querySelector('.mp-open-list');
    if (!listEl) return;
    if (!rooms.length) {
      listEl.innerHTML = '<div class="mp-open-empty">No open rooms yet — tap <b>Create Room</b> to host!</div>';
      return;
    }
    const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    listEl.innerHTML = rooms.map((r) => {
      const tr = TRACKS.find((t) => t.id === r.trackId) || TRACKS[0];
      return `<button type="button" class="mp-orow" data-code="${esc(r.code)}">
        <span class="mp-o-main">
          <span class="mp-o-host">${esc(r.host || 'Host')}'s Room</span>
          <span class="mp-o-meta">${esc(tr.name)} · ${r.laps || 3} Laps · <b>#${esc(r.code)}</b></span>
        </span>
        <span class="mp-o-count">${r.count || 1}/8</span>
        <span class="mp-o-join">JOIN</span>
      </button>`;
    }).join('');
  }

  renderMPRoom(room, youId) {
    const m = this.mpEl;
    if (!m) return;
    const entry = m.querySelector('.mp-entry');
    const lobby = m.querySelector('.mp-lobby');
    if (!room) {
      entry.classList.remove('hidden');
      lobby.classList.add('hidden');
      return;
    }
    entry.classList.add('hidden');
    lobby.classList.remove('hidden');
    const isHost = youId && room.hostId === youId;
    m.querySelector('.mp-code-big').textContent = room.code;
    const plEl = m.querySelector('.mp-players');
    plEl.innerHTML = room.players.map((p) => {
      const ch = CHARACTERS[p.characterIndex] || CHARACTERS[0];
      const url = this.portrait(ch);
      return `<div class="mp-prow ${p.id === youId ? 'you' : ''}" style="--kc:${hex(ch.color)}">
        <div class="mp-av">${url ? `<img src="${url}" alt="">` : ch.name[0]}</div>
        <div class="mp-pname">${p.name.replace(/</g, '&lt;')} ${p.id === youId ? '<em>YOU</em>' : ''}</div>
        <div class="mp-pracer">${ch.name}</div>
        ${p.isHost ? '<span class="mp-host">HOST</span>' : ''}
      </div>`;
    }).join('');
    const me = room.players.find((p) => p.id === youId);
    m.querySelectorAll('.mp-ch').forEach((b, i) => {
      const owner = room.players.find((p) => p.id !== youId && p.characterIndex === i);
      const ch = CHARACTERS[i];
      b.classList.toggle('active', me ? me.characterIndex === i : i === this.charIndex);
      b.classList.toggle('taken', !!owner);
      b.disabled = !!owner;
      b.textContent = owner ? `${ch.name} · TAKEN` : ch.name;
      b.title = owner ? `Picked by ${owner.name}` : ch.name;
    });
    const trSel = m.querySelector('.mp-track');
    const lpSel = m.querySelector('.mp-laps');
    trSel.value = room.trackId;
    lpSel.value = String(room.laps);
    trSel.disabled = !isHost;
    lpSel.disabled = !isHost;
    const startBtn = m.querySelector('.mp-start');
    const waitEl = m.querySelector('.mp-wait');
    startBtn.classList.toggle('hidden', !isHost);
    waitEl.classList.toggle('hidden', !!isHost);
  }

  _buildPause() {
    const p = this.pauseEl = el('div', 'screen pause-screen', this.uiRoot);
    p.innerHTML = `
      <div class="pause-panel">
        <div class="pause-title">PAUSED</div>
        <button class="btn primary" data-a="resume">RESUME</button>
        <button class="btn" data-a="restart">RESTART</button>
        <button class="btn" data-a="select">CHANGE RACER</button>
        <button class="btn" data-a="quality">GRAPHICS: AUTO</button>
        <button class="btn" data-a="music">MUSIC: ON</button>
        <button class="btn" data-a="sfx">SFX: ON</button>
        <button class="btn" data-a="quit">MAIN MENU</button>
        <div class="touch-cfg">
          <label><span>Touch Size</span><input type="range" min="0.85" max="1.30" step="0.05" value="1" data-tc="scale" /></label>
          <label><span>Touch Opacity</span><input type="range" min="0.45" max="1.00" step="0.05" value="1" data-tc="opacity" /></label>
        </div>
        <div class="controls-help compact">${CONTROLS_HTML}</div>
      </div>`;
    this.pauseBtns = [...p.querySelectorAll('.btn')];
    this.pauseBtns.forEach((b, i) => {
      b.addEventListener('mouseenter', () => { if (this.pauseIndex !== i) { this.pauseIndex = i; this._refreshPause(); bus.emit('ui:move'); } });
      b.addEventListener('click', () => this._pauseAct(b.dataset.a));
    });
    const tcScale = p.querySelector('[data-tc="scale"]');
    const tcAlpha = p.querySelector('[data-tc="opacity"]');
    const emitTc = () => {
      const cfg = { scale: Number(tcScale?.value || 1), opacity: Number(tcAlpha?.value || 1) };
      bus.emit('ui:touchCfg', cfg);
    };
    if (tcScale && tcAlpha) {
      try {
        const saved = JSON.parse(localStorage.getItem('e2-touch-cfg') || '{}');
        if (saved.scale) tcScale.value = String(saved.scale);
        if (saved.opacity) tcAlpha.value = String(saved.opacity);
      } catch {}
      tcScale.addEventListener('input', emitTc);
      tcAlpha.addEventListener('input', emitTc);
    }
  }

  _buildLoading() {
    this.loadingEl = el('div', 'screen loading-screen', this.uiRoot, '<div class="spinner"></div><div class="loading-text">LOADING</div>');
  }

  // ------------------------------------------------------------------ screens
  _showOnly(elm) {
    for (const s of [this.titleEl, this.selectEl, this.trackEl, this.mpEl, this.pauseEl, this.loadingEl]) {
      if (s) s.classList.toggle('active', s === elm);
    }
  }
  showTitle() { this.screen = 'title'; this._refreshTitleMode(); this._refreshTitleDiff(); this._showOnly(this.titleEl); }
  showSelect() {
    this.screen = 'select'; this.zone = 'grid';
    this._showOnly(this.selectEl);
    this._setChar(this.charIndex, true);
    this._refreshOpts();
  }
  showTracks() {
    this.screen = 'tracks';
    this._refreshTrackCards();
    this._showOnly(this.trackEl);
  }
  showMultiplayer() {
    this.screen = 'mp';
    this._showOnly(this.mpEl);
  }
  showPause() { this.screen = 'pause'; this.pauseIndex = 0; this._refreshPause(); this._showOnly(this.pauseEl); }
  showLoading(text = 'LOADING') {
    this.screen = 'loading';
    this.loadingEl.querySelector('.loading-text').textContent = text;
    this._showOnly(this.loadingEl);
  }
  hideAll() { this.screen = null; this._showOnly(null); }
  get settings() {
    return {
      characterIndex: this.charIndex,
      difficulty: DIFFS[this.diffIndex],
      laps: LAPS[this.lapsIndex],
      trackId: this.modeId === 'cup' ? TRACKS[0].id : TRACKS[this.trackIndex].id,
      mode: this.modeId,
    };
  }

  _toSelect() { bus.emit('ui:confirm'); this.showSelect(); this.h.onScreen && this.h.onScreen('select'); }
  _toTitle() { bus.emit('ui:back'); this.showTitle(); this.h.onScreen && this.h.onScreen('title'); }

  _setChar(i, silent) {
    i = (i + CHARACTERS.length) % CHARACTERS.length;
    if (i !== this.charIndex && !silent) bus.emit('ui:move');
    this.charIndex = i;
    this.cards.forEach((c, j) => c.card.classList.toggle('selected', j === i));
    this._refreshPreview();
    this._refreshFocus();
    if (this.h.onSelectChar) this.h.onSelectChar(i);
  }
  _confirmChar() {
    bus.emit('ui:confirm');
    this.zone = 'opts'; this.optIndex = 2;
    const c = this.cards[this.charIndex].card;
    c.classList.remove('picked'); void c.offsetWidth; c.classList.add('picked');
    this._refreshFocus();
  }
  _refreshPreview() {
    if (!this.pv) return;
    const ch = CHARACTERS[this.charIndex];
    const url = this.portrait(ch);
    if (url) { this.pv.img.src = url; this.pv.img.style.display = ''; this.pv.initial.style.display = 'none'; }
    else { this.pv.img.style.display = 'none'; this.pv.initial.style.display = ''; this.pv.initial.textContent = ch.name[0]; }
    this.pv.portrait.style.setProperty('--kc', hex(ch.color));
    this.pv.name.textContent = ch.name.toUpperCase();
    this.pv.swatch.style.background = `linear-gradient(135deg, ${hex(ch.color)} 60%, ${hex(ch.accent)} 60%)`;
    this.pv.kartLbl.textContent = `${ch.hat.toUpperCase()} · KART`;
    this.pv.stats.innerHTML = STAT_KEYS.map(([k, l]) => `<div class="st big"><span>${l}</span>${statBar(ch.stats[k])}</div>`).join('');
    this.pv.portrait.classList.remove('pop'); void this.pv.portrait.offsetWidth; this.pv.portrait.classList.add('pop');
  }
  _refreshOpts() {
    if (!this.optEls) return;
    this.optEls[0].querySelector('.opt-val').textContent = DIFF_LABEL[DIFFS[this.diffIndex]];
    this.optEls[1].querySelector('.opt-val').textContent = `${LAPS[this.lapsIndex]} LAP${LAPS[this.lapsIndex] > 1 ? 'S' : ''}`;
  }
  _refreshFocus() {
    this.cards.forEach((c, j) => c.card.classList.toggle('focus', this.zone === 'grid' && j === this.charIndex));
    this.optEls.forEach((o, j) => o.classList.toggle('focus', this.zone === 'opts' && j === this.optIndex));
  }
  _changeOpt(d) {
    if (this.optIndex === 0) this.diffIndex = (this.diffIndex + d + DIFFS.length) % DIFFS.length;
    else if (this.optIndex === 1) this.lapsIndex = (this.lapsIndex + d + LAPS.length) % LAPS.length;
    else return;
    bus.emit('ui:move');
    this._refreshOpts(); this._refreshFocus();
    const v = this.optEls[this.optIndex].querySelector('.opt-val');
    v.classList.remove('bump'); void v.offsetWidth; v.classList.add('bump');
  }
  _start() {
    if (this.screen !== 'select') return;
    bus.emit('ui:confirm');
    this.showTracks();
    this.h.onScreen && this.h.onScreen('tracks');
  }
  _gridCols() {
    try {
      const g = this.selectEl.querySelector('.sel-grid');
      const n = getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length;
      return n >= 1 && n <= 8 ? n : 2;
    } catch (e) { return 2; }
  }
  _refreshPause() { this.pauseBtns.forEach((b, i) => b.classList.toggle('focus', i === this.pauseIndex)); }
  _pauseAct(a) {
    if (this.screen !== 'pause') return;
    bus.emit('ui:confirm');
    if (a === 'resume') this.h.onResume && this.h.onResume();
    else if (a === 'restart') this.h.onRestart && this.h.onRestart();
    else if (a === 'select') { this.showSelect(); this.h.onScreen && this.h.onScreen('select'); }
    else if (a === 'quality') { if (this.h.onCycleQuality) this.setQualityUI(this.h.onCycleQuality()); }
    else if (a === 'music') { if (this.h.onToggleMusic) this.setMusicUI(this.h.onToggleMusic()); }
    else if (a === 'sfx') { if (this.h.onToggleSfx) this.setSfxUI(this.h.onToggleSfx()); }
    else if (a === 'quit') this.h.onQuit && this.h.onQuit();
  }

  // ------------------------------------------------------------------ input
  _key(e) {
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    const c = e.code;
    const isEnter = c === 'Enter' || c === 'NumpadEnter' || c === 'Space';
    if (this.screen === 'title') {
      if ((isEnter || c === 'KeyE') && !e.repeat) { e.preventDefault(); this._toSelect(); }
      return;
    }
    if (this.screen === 'select') {
      const up = c === 'ArrowUp' || c === 'KeyW', down = c === 'ArrowDown' || c === 'KeyS';
      const left = c === 'ArrowLeft' || c === 'KeyA', right = c === 'ArrowRight' || c === 'KeyD';
      if (up || down || left || right || isEnter) e.preventDefault();
      if (c === 'Escape' || c === 'Backspace') {
        if (this.zone === 'opts') { this.zone = 'grid'; this._refreshFocus(); bus.emit('ui:back'); }
        else this._toTitle();
        return;
      }
      if (this.zone === 'grid') {
        const cols = this._gridCols(), i = this.charIndex, col = i % cols, row = Math.floor(i / cols), rows = Math.ceil(CHARACTERS.length / cols);
        if (left) this._setChar(col === 0 ? i + cols - 1 : i - 1);
        else if (right) {
          if (col === cols - 1) { this.zone = 'opts'; this.optIndex = 0; bus.emit('ui:move'); this._refreshFocus(); }
          else this._setChar(i + 1);
        } else if (up) this._setChar(((row - 1 + rows) % rows) * cols + col);
        else if (down) this._setChar(((row + 1) % rows) * cols + col);
        else if (isEnter && !e.repeat) this._confirmChar();
      } else {
        if (up) {
          if (this.optIndex === 0) { this.zone = 'grid'; } else this.optIndex--;
          bus.emit('ui:move'); this._refreshFocus();
        } else if (down) { this.optIndex = Math.min(2, this.optIndex + 1); bus.emit('ui:move'); this._refreshFocus(); }
        else if (left) {
          if (this.optIndex === 2) { this.zone = 'grid'; bus.emit('ui:move'); this._refreshFocus(); } else this._changeOpt(-1);
        } else if (right) { if (this.optIndex < 2) this._changeOpt(1); }
        else if (isEnter && !e.repeat) { if (this.optIndex === 2) this._start(); else this._changeOpt(1); }
      }
      return;
    }
    if (this.screen === 'tracks') {
      if (c === 'Escape' || c === 'Backspace') { bus.emit('ui:back'); this.showSelect(); this.h.onScreen && this.h.onScreen('select'); }
      else if (c === 'ArrowLeft' || c === 'KeyA') { this._setTrack(this.trackIndex - 1); bus.emit('ui:move'); }
      else if (c === 'ArrowRight' || c === 'KeyD') { this._setTrack(this.trackIndex + 1); bus.emit('ui:move'); }
      else if (isEnter && !e.repeat) { e.preventDefault(); this._launchFromTrack(); }
      return;
    }
    if (this.screen === 'pause') {
      const n = this.pauseBtns.length;
      if (c === 'ArrowUp' || c === 'KeyW') { this.pauseIndex = (this.pauseIndex + n - 1) % n; this._refreshPause(); bus.emit('ui:move'); e.preventDefault(); }
      else if (c === 'ArrowDown' || c === 'KeyS') { this.pauseIndex = (this.pauseIndex + 1) % n; this._refreshPause(); bus.emit('ui:move'); e.preventDefault(); }
      else if (isEnter && !e.repeat) { e.preventDefault(); this._pauseAct(this.pauseBtns[this.pauseIndex].dataset.a); }
    }
  }

  /** Poll gamepads; translate to synthetic key presses for menus (and Start -> Escape for pause). */
  update(dt, gameState) {
    this.gameState = gameState;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let gp = null;
    for (const p of pads || []) if (p && p.connected) { gp = p; break; }
    if (!gp) return;
    const b = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
    const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
    const now = {
      up: b(12) || ay < -0.6, down: b(13) || ay > 0.6, left: b(14) || ax < -0.6, right: b(15) || ax > 0.6,
      a: b(0), b: b(1), start: b(9),
    };
    const prev = this._pad.prev;
    const inMenu = this.screen === 'title' || this.screen === 'select' || this.screen === 'pause' || gameState === 'results';
    const fire = (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true }));
    if (inMenu) {
      const dirs = [['up', 'ArrowUp'], ['down', 'ArrowDown'], ['left', 'ArrowLeft'], ['right', 'ArrowRight']];
      let held = null;
      for (const [k, code] of dirs) {
        if (now[k] && !prev[k]) { fire(code); this._pad.repeatT = 0.4; }
        if (now[k]) held = code;
      }
      if (held) { this._pad.repeatT -= dt; if (this._pad.repeatT <= 0) { fire(held); this._pad.repeatT = 0.14; } }
      if (now.a && !prev.a) fire('Enter');
      if (now.b && !prev.b) fire(this.screen === 'pause' ? 'Escape' : 'Backspace');
    }
    if (now.start && !prev.start) fire(this.screen === 'title' ? 'Enter' : 'Escape');
    if (gameState === 'intro' && now.a && !prev.a) fire('Enter');
    this._pad.prev = now;
  }

  dispose() {
    window.removeEventListener('keydown', this._onKey);
    for (const s of [this.titleEl, this.selectEl, this.trackEl, this.pauseEl, this.loadingEl]) s && s.remove();
  }
}
