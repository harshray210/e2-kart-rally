// Local progress, trophies, personal best times & Time Trial ghost storage (localStorage, zero server).
const KEY = 'e2-progress-v1';
const GHOST_PREFIX = 'e2-ghost-';

function loadAll() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && typeof p === 'object') return p;
    }
  } catch {}
  return { tracks: {}, cups: {} };
}

function saveAll(data) {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {}
}

export function getTrackStats(trackId) {
  const all = loadAll();
  return all.tracks[trackId] || { bestLap: null, bestTotal: null, wins: 0, trophy: null };
}

export function getCupTrophy(diff) {
  const all = loadAll();
  return all.cups[diff] || null;
}

export function recordTrackResult(trackId, { place, totalTime, bestLap }) {
  const all = loadAll();
  const cur = all.tracks[trackId] || { bestLap: null, bestTotal: null, wins: 0, trophy: null };
  let newBestLap = false, newBestTotal = false;
  if (bestLap && isFinite(bestLap) && (!cur.bestLap || bestLap < cur.bestLap)) {
    cur.bestLap = bestLap; newBestLap = true;
  }
  if (totalTime && isFinite(totalTime) && (!cur.bestTotal || totalTime < cur.bestTotal)) {
    cur.bestTotal = totalTime; newBestTotal = true;
  }
  if (place === 1) { cur.wins = (cur.wins || 0) + 1; cur.trophy = 'gold'; }
  else if (place === 2 && cur.trophy !== 'gold') cur.trophy = 'silver';
  else if (place === 3 && !cur.trophy) cur.trophy = 'bronze';
  all.tracks[trackId] = cur;
  saveAll(all);
  return { stats: cur, newBestLap, newBestTotal };
}

export function recordCupResult(diff, place) {
  const all = loadAll();
  const rank = { gold: 3, silver: 2, bronze: 1 };
  const got = place === 1 ? 'gold' : place === 2 ? 'silver' : place === 3 ? 'bronze' : null;
  if (got && (!all.cups[diff] || rank[got] > rank[all.cups[diff]])) {
    all.cups[diff] = got;
    saveAll(all);
  }
  return all.cups[diff] || null;
}

export function loadGhost(trackId) {
  try {
    const raw = localStorage.getItem(GHOST_PREFIX + trackId);
    if (!raw) return null;
    const g = JSON.parse(raw);
    if (g && Array.isArray(g.samples) && g.samples.length > 4) return g;
  } catch {}
  return null;
}

export function saveGhost(trackId, totalTime, samples) {
  try {
    const prev = loadGhost(trackId);
    if (prev && prev.totalTime && prev.totalTime <= totalTime) return false;
    // Compact rounding to keep localStorage lightweight
    const packed = samples.slice(0, 1200).map((s) => [
      Math.round(s.x * 10) / 10,
      Math.round(s.y * 10) / 10,
      Math.round(s.z * 10) / 10,
      Math.round(s.h * 100) / 100,
    ]);
    localStorage.setItem(GHOST_PREFIX + trackId, JSON.stringify({ totalTime, step: 0.2, samples: packed }));
    return true;
  } catch { return false; }
}
