// Native browser WebSocket Multiplayer client for E2 Kart Rally (zero dependencies!)
export function defaultServerUrl() {
  try {
    // only local/Wi-Fi play uses your own computer; everyone else uses the online server
    const local = /^(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname);
    if (!local) return 'wss://e2-kart-rally-online.harshcool.workers.dev/ws';
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`;
    }
  } catch {}
  return 'wss://e2-kart-rally-online.harshcool.workers.dev/ws';
}

export class MPClient {
  constructor() {
    this.ws = null;
    this.url = defaultServerUrl();
    this.youId = null;
    this.room = null; // { code, hostId, trackId, laps, phase, players: [] }
    this.connected = false;
    this.listeners = new Map();
    this._stateAccum = 0;
  }

  on(evt, fn) {
    let arr = this.listeners.get(evt);
    if (!arr) { arr = []; this.listeners.set(evt, arr); }
    arr.push(fn);
    return () => { const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); };
  }
  _emit(evt, data) {
    const arr = this.listeners.get(evt);
    if (arr) for (const fn of arr) { try { fn(data); } catch (e) { console.error('[mp]', e); } }
  }

  _lost() {
    if (this._retrying || !this.room || !this.token) return false;
    this._retrying = true;
    const until = Date.now() + 30000;
    this._emit('reconnecting');
    const attempt = () => {
      if (!this._retrying) return;
      if (Date.now() > until) return this._giveUp();
      this.connect().then(() => this._send({ type: 'resume', token: this.token }))
        .catch(() => setTimeout(attempt, 1000));
    };
    setTimeout(attempt, 300);
    return true;
  }
  _giveUp() {
    this._retrying = false; this.disconnect();
    this._emit('status', { connected: false });
  }
  _drop() { // abandon a silent socket without waiting for the browser to notice
    const ws = this.ws; if (!ws) return;
    ws.onclose = ws.onmessage = null; try { ws.close(); } catch {}
    clearInterval(this._beat); this.ws = null; this.connected = false;
    if (!this._lost()) this._emit('status', { connected: false });
  }

  connect(url) {
    if (url) this.url = url.trim();
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      if (this._connUrl === this.url) return this._connPromise;
      this.disconnect();
    }
    this._connUrl = this.url;
    this._connPromise = new Promise((resolve, reject) => {
      let settled = false;
      try {
        const ws = new WebSocket(this.url);
        this.ws = ws;
        const timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            try { ws.close(); } catch {}
            reject(new Error('Connection timed out — check internet or server URL'));
          }
        }, 9000);
        ws.onopen = () => {
          clearTimeout(timer);
          this.connected = true;
          this._seen = Date.now();
          clearInterval(this._beat);
          let last = Date.now();
          this._beat = setInterval(() => {
            const now = Date.now();
            if (now - last > 8000) this._seen = now; // page was asleep: give it a chance
            last = now;
            if (now - this._seen > 10000) return this._drop();
            this._send({ type: 'ping', ts: now });
          }, 2500);
          settled = true;
          this._emit('status', { connected: true });
          resolve();
        };
        ws.onmessage = (ev) => {
          let msg;
          try { msg = JSON.parse(ev.data); } catch { return; }
          this._seen = Date.now();
          if (msg.type === 'joined') {
            this.token = msg.token; this._retrying = false;
            this.youId = msg.youId;
            this.room = msg.room;
            this._emit(msg.resumed ? 'resumed' : 'room', msg.resumed ? msg : msg.room);
          } else if (msg.type === 'room') {
            this.room = msg.room;
            this._emit('room', msg.room);
          } else if (msg.type === 'rooms') {
            this._emit('rooms', msg.rooms || []);
          } else if (msg.type === 'expired') {
            this._giveUp();
          } else if (msg.type === 'go') {
            this._emit('go');
          } else if (msg.type === 'left') {
            this.room = null;
            this._emit('room', null);
          } else if (msg.type === 'start') {
            this.room = msg.room;
            this._emit('start', msg);
          } else if (msg.type === 'lobby') {
            this.room = msg.room;
            this._emit('lobby', msg.room);
          } else if (msg.type === 'state') {
            this._emit('state', msg);
          } else if (msg.type === 'item') {
            this._emit('item', msg);
          } else if (msg.type === 'finish') {
            this._emit('finish', msg);
          } else if (msg.type === 'error') {
            this._emit('error', msg.message || 'Server error');
          }
        };
        ws.onclose = () => {
          clearTimeout(timer);
          clearInterval(this._beat);
          const wasConnected = this.connected;
          this.connected = false;
          this.ws = null;
          if (!settled) {
            settled = true;
            reject(new Error('Could not connect — run: node scripts/mp-server.mjs'));
          } else if (wasConnected && !this._lost()) {
            this._emit('status', { connected: false });
          }
        };
        ws.onerror = () => {};
      } catch (e) {
        if (!settled) { settled = true; reject(e); }
      }
    });
    return this._connPromise;
  }

  _send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try { this.ws.send(JSON.stringify(obj)); } catch {}
    }
  }

  async createRoom({ name, characterIndex, trackId, laps, url }) {
    await this.connect(url);
    this._send({ type: 'create', name, characterIndex, trackId, laps });
  }
  async joinRoom({ code, name, characterIndex, url }) {
    await this.connect(url);
    this._send({ type: 'join', code: String(code || '').trim().toUpperCase(), name, characterIndex });
  }
  async quickJoin({ name, characterIndex, url }) {
    await this.connect(url);
    this._send({ type: 'quickJoin', name, characterIndex });
  }
  async listRooms(url) {
    await this.connect(url);
    this._send({ type: 'listRooms' });
  }
  pickChar(characterIndex, name) { this._send({ type: 'pick', characterIndex, name }); }
  updateSettings({ trackId, laps }) { this._send({ type: 'settings', trackId, laps }); }
  startRace() { this._send({ type: 'start' }); }
  returnToLobby() { this._send({ type: 'returnLobby' }); }
  sendState(s) { this._send({ type: 'state', s }); }
  sendItem(item, p, h) { this._send({ type: 'item', item, p, h }); }
  sendFinish(time, bestLap) { this._send({ type: 'finish', time, bestLap }); }
  ready() { this._send({ type: 'ready' }); }
  leave() { this._retrying = false; this._send({ type: 'leave' }); this.room = null; this.token = null; }
  disconnect() {
    clearInterval(this._beat); this._retrying = false;
    if (this.ws) { this.ws.onclose = null; try { this.ws.close(); } catch {} this.ws = null; }
    this.connected = false;
    this.room = null;
    this.youId = null;
  }
  get isHost() { return !!(this.room && this.youId && this.room.hostId === this.youId); }
}
