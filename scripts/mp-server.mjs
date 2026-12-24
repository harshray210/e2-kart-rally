// Zero-dependency HTTP + RFC 6455 WebSocket Room Server for E2 Kart Rally Multiplayer
// Serves e2-kart-rally-all-in-one.html AND relays real-time human-only multiplayer rooms on /ws!
// Run: node scripts/mp-server.mjs   (default port 8088, override with PORT=XXXX)
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 8088);
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.hdr': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.zip': 'application/zip',
};

// ----------------------------------------------------------------------------- RFC 6455 minimal WebSocket helper
function wsEncode(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81; header[1] = 126; header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81; header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function wsSend(client, obj) {
  if (!client || client.closed || client.socket.destroyed) return;
  try { client.socket.write(wsEncode(JSON.stringify(obj))); } catch {}
}

function wsPong(socket, data) {
  const payload = data || Buffer.alloc(0);
  const len = Math.min(payload.length, 125);
  const header = Buffer.from([0x8a, len]);
  try { socket.write(Buffer.concat([header, payload.subarray(0, len)])); } catch {}
}

// ----------------------------------------------------------------------------- Rooms (human players only, max 8 per room)
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const rooms = new Map(); // code -> { code, hostId, trackId, laps, phase, players: Map<id, player> }
const clients = new Set();
let nextClientId = 1;

function openRoomsList() {
  return [...rooms.values()]
    .filter((r) => r.phase === 'lobby' && r.players.size > 0 && r.players.size < 8)
    .map((r) => ({
      code: r.code,
      host: r.players.get(r.hostId)?.name || 'Host',
      trackId: r.trackId,
      laps: r.laps,
      count: r.players.size,
    }))
    .sort((a, b) => b.count - a.count);
}
function broadcastRooms() {
  const list = openRoomsList();
  for (const c of clients) if (!c.closed && !c.roomCode) wsSend(c, { type: 'rooms', rooms: list });
}

function makeCode() {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) code += CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0];
    if (!rooms.has(code)) return code;
  }
  return String(Math.floor(1000 + Math.random() * 9000));
}

function roomSnapshot(room) {
  const players = [];
  for (const p of room.players.values()) {
    players.push({
      id: p.id,
      name: p.name,
      characterIndex: p.characterIndex,
      isHost: p.id === room.hostId,
      slot: p.slot,
      finished: !!p.finished,
      finishTime: p.finishTime ?? null,
      bestLap: p.bestLap ?? null,
    });
  }
  return {
    code: room.code,
    hostId: room.hostId,
    trackId: room.trackId,
    laps: room.laps,
    phase: room.phase,
    players,
  };
}

function broadcast(room, msg, excludeId = null) {
  const encoded = wsEncode(JSON.stringify(msg));
  for (const p of room.players.values()) {
    if (p.id === excludeId || p.closed || p.socket.destroyed) continue;
    if (msg.type === 'state' && p.socket.writableLength > 32768) continue; // slow link: skip stale positions
    try { p.socket.write(encoded); } catch {}
  }
}

function pickFreeChar(room, wanted = 0) {
  const used = new Set([...room.players.values()].map((p) => p.characterIndex));
  if (!used.has(wanted)) return wanted;
  for (let i = 0; i < 8; i++) if (!used.has(i)) return i;
  return wanted % 8;
}

function checkGo(room, force = false) {
  if (!room.waiting) return;
  if (!force && [...room.players.values()].some((p) => !p.closed && !p.ready)) return;
  room.waiting = false; clearTimeout(room.goTimer);
  broadcast(room, { type: 'go' });
}

function leaveRoom(client) {
  clearTimeout(client.dropTimer);
  if (!client.roomCode) return;
  const room = rooms.get(client.roomCode);
  client.roomCode = null;
  if (!room) return;
  room.players.delete(client.id);
  if (room.players.size === 0) {
    rooms.delete(room.code);
    broadcastRooms();
    return;
  }
  if (room.hostId === client.id) {
    room.hostId = room.players.keys().next().value;
  }
  broadcast(room, { type: 'room', room: roomSnapshot(room) });
  checkGo(room);
  if ([...room.players.values()].every((p) => p.finished)) room.phase = 'lobby';
  broadcastRooms();
}

function handleMessage(client, msg) {
  if (!msg || typeof msg !== 'object') return;
  const t = msg.type;
  if (t === 'ping') { wsSend(client, { type: 'pong', ts: msg.ts }); return; }
  if (t === 'listRooms') { wsSend(client, { type: 'rooms', rooms: openRoomsList() }); return; }

  if (t === 'quickJoin') {
    const best = openRoomsList()[0];
    if (!best) { wsSend(client, { type: 'error', message: 'No open room right now — tap Create Room!' }); return; }
    const room = rooms.get(best.code);
    if (!room) { wsSend(client, { type: 'error', message: 'Room just closed — try again!' }); return; }
    leaveRoom(client);
    client.name = String(msg.name || `Player ${room.players.size + 1}`).trim().slice(0, 14) || 'Player';
    client.characterIndex = pickFreeChar(room, Math.max(0, Math.min(7, (msg.characterIndex | 0) || 0)));
    client.slot = room.players.size;
    client.finished = false; client.finishTime = null; client.bestLap = null;
    room.players.set(client.id, client);
    client.roomCode = room.code;
    wsSend(client, { type: 'joined', token: client.token, youId: client.id, room: roomSnapshot(room) });
    broadcast(room, { type: 'room', room: roomSnapshot(room) }, client.id);
    broadcastRooms();
    return;
  }

  if (t === 'resume') {
    for (const r of rooms.values()) for (const p of r.players.values()) {
      if (!msg.token || p.token !== msg.token) continue;
      clearTimeout(p.dropTimer);
      const old = p.socket;
      p.socket = client.socket; p.closed = false;
      if (old !== p.socket) old.destroy();
      wsSend(p, { type: 'joined', resumed: true, youId: p.id, token: p.token, room: roomSnapshot(r), waiting: !!r.waiting });
      return p;
    }
    wsSend(client, { type: 'expired' });
    return;
  }

  if (t === 'create') {
    leaveRoom(client);
    const code = makeCode();
    client.name = String(msg.name || 'Player 1').trim().slice(0, 14) || 'Player 1';
    client.characterIndex = Math.max(0, Math.min(7, (msg.characterIndex | 0) || 0));
    client.slot = 0;
    client.finished = false; client.finishTime = null; client.bestLap = null;
    const room = {
      code,
      hostId: client.id,
      trackId: msg.trackId || 'palm_cove',
      laps: [1, 3, 5].includes(msg.laps) ? msg.laps : 3,
      phase: 'lobby',
      players: new Map([[client.id, client]]),
    };
    rooms.set(code, room);
    client.roomCode = code;
    wsSend(client, { type: 'joined', token: client.token, youId: client.id, room: roomSnapshot(room) });
    broadcastRooms();
    return;
  }

  if (t === 'join') {
    const code = String(msg.code || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) { wsSend(client, { type: 'error', message: `Room "${code}" not found` }); return; }
    if (room.players.size >= 8) { wsSend(client, { type: 'error', message: 'Room is full (max 8 players)' }); return; }
    if (room.phase === 'racing') { wsSend(client, { type: 'error', message: 'Race already in progress' }); return; }
    leaveRoom(client);
    client.name = String(msg.name || `Player ${room.players.size + 1}`).trim().slice(0, 14) || 'Player';
    client.characterIndex = pickFreeChar(room, Math.max(0, Math.min(7, (msg.characterIndex | 0) || 0)));
    client.slot = room.players.size;
    client.finished = false; client.finishTime = null; client.bestLap = null;
    room.players.set(client.id, client);
    client.roomCode = code;
    wsSend(client, { type: 'joined', token: client.token, youId: client.id, room: roomSnapshot(room) });
    broadcast(room, { type: 'room', room: roomSnapshot(room) }, client.id);
    broadcastRooms();
    return;
  }

  if (t === 'leave') {
    leaveRoom(client);
    wsSend(client, { type: 'left' });
    return;
  }

  const room = client.roomCode ? rooms.get(client.roomCode) : null;
  if (!room) return;

  if (t === 'pick') {
    if (typeof msg.characterIndex === 'number') {
      const want = Math.max(0, Math.min(7, msg.characterIndex | 0));
      const owner = [...room.players.values()].find((p) => p.id !== client.id && p.characterIndex === want);
      if (owner) {
        wsSend(client, { type: 'error', message: `Racer already picked by ${owner.name}!` });
        wsSend(client, { type: 'room', room: roomSnapshot(room) });
        return;
      }
      client.characterIndex = want;
    }
    if (typeof msg.name === 'string' && msg.name.trim()) {
      client.name = msg.name.trim().slice(0, 14);
    }
    broadcast(room, { type: 'room', room: roomSnapshot(room) });
    return;
  }

  if (t === 'settings' && client.id === room.hostId) {
    if (typeof msg.trackId === 'string') room.trackId = msg.trackId;
    if ([1, 3, 5].includes(msg.laps)) room.laps = msg.laps;
    broadcast(room, { type: 'room', room: roomSnapshot(room) });
    broadcastRooms();
    return;
  }

  if (t === 'start' && client.id === room.hostId) {
    if (room.phase === 'racing') return;
    room.phase = 'racing';
    const used = new Set();
    let s = 0;
    for (const p of room.players.values()) {
      if (used.has(p.characterIndex)) {
        for (let i = 0; i < 8; i++) if (!used.has(i)) { p.characterIndex = i; break; }
      }
      used.add(p.characterIndex);
      p.slot = s++;
      p.finished = false;
      p.finishTime = null;
      p.bestLap = null;
    }
    room.waiting = true;
    for (const p of room.players.values()) p.ready = false;
    clearTimeout(room.goTimer);
    room.goTimer = setTimeout(() => checkGo(room, true), 12000);
    broadcast(room, {
      type: 'start',
      startAt: Date.now() + 900,
      room: roomSnapshot(room),
    });
    broadcastRooms();
    return;
  }

  if (t === 'returnLobby' && client.id === room.hostId) {
    room.phase = 'lobby';
    for (const p of room.players.values()) {
      p.finished = false; p.finishTime = null; p.bestLap = null;
    }
    broadcast(room, { type: 'lobby', room: roomSnapshot(room) });
    broadcastRooms();
    return;
  }

  if (t === 'ready') {
    client.ready = true;
    if (room.waiting) checkGo(room); else wsSend(client, { type: 'go' });
    return;
  }

  if (t === 'state') {
    broadcast(room, { type: 'state', id: client.id, s: msg.s }, client.id);
    return;
  }

  if (t === 'item') {
    broadcast(room, { type: 'item', id: client.id, item: msg.item, p: msg.p, h: msg.h }, client.id);
    return;
  }

  if (t === 'finish') {
    client.finished = true;
    client.finishTime = typeof msg.time === 'number' ? msg.time : null;
    client.bestLap = typeof msg.bestLap === 'number' ? msg.bestLap : null;
    broadcast(room, { type: 'finish', id: client.id, time: client.finishTime, bestLap: client.bestLap });
    if ([...room.players.values()].every((p) => p.finished)) {
      room.phase = 'lobby';
    }
  }
}

// ----------------------------------------------------------------------------- HTTP static server + WebSocket upgrade
const server = http.createServer((req, res) => {
  const rawUrl = (req.url || '/').split('?')[0];
  if (rawUrl === '/download' || rawUrl === '/download-zip') {
    const isZip = rawUrl === '/download-zip';
    const fname = isZip ? 'e2-kart-rally-cc0-ultra.zip' : 'e2-kart-rally-all-in-one.html';
    const dlPath = isZip ? path.resolve(ROOT, '..', fname) : path.resolve(ROOT, fname);
    fs.readFile(dlPath, (err, data) => {
      if (err) { res.writeHead(404); res.end('Not found'); return; }
      res.writeHead(200, {
        'Content-Type': isZip ? 'application/zip' : 'text/html; charset=utf-8',
        'Content-Disposition': `attachment; filename="${fname}"`,
        'Cache-Control': 'no-cache',
      });
      res.end(data);
    });
    return;
  }
  let rel = rawUrl === '/' ? '/index.html' : rawUrl === '/offline' ? '/e2-kart-rally-all-in-one.html' : rawUrl;
  if (rel === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  const filePath = path.resolve(ROOT, '.' + decodeURIComponent(rel));
  if (!filePath.startsWith(ROOT)) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write([
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${accept}`,
    '',
    '',
  ].join('\r\n'));

  socket.setNoDelay(true);
  socket.setKeepAlive?.(true, 15000);
  socket.setTimeout(45000, () => socket.destroy());
  let client = { token: crypto.randomUUID(), id: 'p' + nextClientId++, socket, closed: false, roomCode: null, name: 'Player', characterIndex: 0, slot: 0 };
  clients.add(client);
  wsSend(client, { type: 'rooms', rooms: openRoomsList() });
  let buf = Buffer.alloc(0);

  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const b0 = buf[0], b1 = buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let off = 2;
      if (payloadLen === 126) {
        if (buf.length < 4) return;
        payloadLen = buf.readUInt16BE(2); off = 4;
      } else if (payloadLen === 127) {
        if (buf.length < 10) return;
        payloadLen = Number(buf.readBigUInt64BE(2)); off = 10;
      }
      if (payloadLen > 65536) { socket.destroy(); return; }
      const maskLen = masked ? 4 : 0;
      if (buf.length < off + maskLen + payloadLen) return;
      const mask = masked ? buf.subarray(off, off + 4) : null;
      const data = Buffer.from(buf.subarray(off + maskLen, off + maskLen + payloadLen));
      if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      buf = buf.subarray(off + maskLen + payloadLen);

      if (opcode === 0x08) { socket.end(); return; }
      if (opcode === 0x09) { wsPong(socket, data); continue; }
      if (opcode === 0x01) {
        try { client = handleMessage(client, JSON.parse(data.toString('utf8'))) || client; } catch {}
      }
    }
  });

  const cleanup = () => {
    clients.delete(client);
    if (client.socket !== socket || client.closed) return;
    client.closed = true;
    const me = client, room = rooms.get(me.roomCode);
    if (!room) return;
    me.dropTimer = setTimeout(() => leaveRoom(me), 30000); // 30 s to come back
    checkGo(room);
  };
  socket.on('close', cleanup);
  socket.on('end', cleanup);
  socket.on('error', cleanup);
});

server.listen(PORT, HOST, () => {
  const ips = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const info of list || []) {
      if (info.family === 'IPv4' && !info.internal) ips.push(info.address);
    }
  }
  console.log(`E2 Kart Rally MP Server running at:`);
  console.log(`  Local: http://127.0.0.1:${PORT}/  (ws://127.0.0.1:${PORT}/ws)`);
  for (const ip of ips) console.log(`  Wi-Fi/LAN: http://${ip}:${PORT}/`);
});
