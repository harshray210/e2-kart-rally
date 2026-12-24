// Round 2 comprehensive CDP verifier for E2 Kart Rally (offline file:// test across ALL 3 tracks, modes & phone views!)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const HTML_URL = 'file:///' + path.join(ROOT, 'e2-kart-rally-all-in-one.html').replace(/\\/g, '/');
const OUT_DIR = 'C:/Users/JEET/.gemini/antigravity/brain/d28c441b-d8c6-4bf9-a073-4e7aad43d8b5';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9344;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForJSON(url, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try { const res = await fetch(url); if (res.ok) return res.json(); } catch {}
    await sleep(250);
  }
  throw new Error('Timed out waiting for Chrome DevTools endpoint');
}

async function main() {
  const userData = path.join(ROOT, '.chrome-r2-profile');
  fs.rmSync(userData, { recursive: true, force: true });
  const proc = spawn(CHROME, [
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${userData}`,
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--window-size=1280,720',
    '--disable-dev-shm-usage',
    'about:blank',
  ], { stdio: 'ignore' });

  const errors = [];
  const warnings = [];
  try {
    const targets = await waitForJSON(`http://127.0.0.1:${PORT}/json/list`);
    const page = targets.find((t) => t.type === 'page') || targets[0];
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

    let seq = 1;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(JSON.stringify(msg.error)));
        else res(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const t = 'EXCEPTION: ' + (msg.params?.exceptionDetails?.exception?.description || msg.params?.exceptionDetails?.text);
        errors.push(t); console.error(t);
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        const type = msg.params.type;
        const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        if (type === 'error') { errors.push('CONSOLE.ERROR: ' + text); console.error('CONSOLE.ERROR:', text); }
        else if (type === 'warning') warnings.push('WARN: ' + text);
      }
    };
    const send = (method, params = {}) => new Promise((res, rej) => {
      const id = seq++;
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evalJS = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result?.value;
    };
    const shot = async (name) => {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(r.data, 'base64'));
      console.log('Saved:', name);
    };

    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: HTML_URL });

    // Wait for boot
    for (let i = 0; i < 60; i++) {
      await sleep(500);
      if ((await evalJS('window.__game?.state').catch(() => '')) === 'title') break;
    }
    await sleep(1400);
    await shot('r2-01-title.png');

    // Racer select — Harsh & Nova
    await evalJS('document.querySelector(".play-btn").click()');
    await sleep(1000);
    await shot('r2-02-racer-harsh.png');
    await evalJS('document.querySelectorAll(".sel-grid .card")[7].click()');
    await sleep(1000);
    await shot('r2-03-racer-nova.png');

    // Track Select screen
    await evalJS('document.querySelectorAll(".sel-grid .card")[0].click(); document.querySelector(".race-btn").click();');
    await sleep(1000);
    await shot('r2-04-track-select.png');

    // Palm Cove race start
    await evalJS('document.querySelectorAll(".ts-grid .tcard")[0].click(); document.querySelector(".ts-go").click();');
    await sleep(1800);
    await evalJS('window.__game.skipIntro()');
    await sleep(1000);
    await shot('r2-05-palm-cove-race.png');

    // Drift charge meter + item + boost + incoming warning preview (in real racing state)!
    await evalJS(`
      window.__game.world?.race?.startImmediately?.();
      window.__game.hud.countEl.className = "hud-countdown";
      const p = window.__game.world?.player;
      if (p) {
        p.controlsLocked = false;
        p.item = "red_shell"; p.itemCount = 1;
        p.drifting = true; p.driftLevel = 3; p.driftCharge = 2.85;
        p.applyBoost(1.5, 1.0, "miniTurbo");
      }
      window.__game.hud.warnEl.textContent = "⚠ SHELL INCOMING!";
      window.__game.hud.warnEl.className = "hud-warning show red";
    `);
    await sleep(600);
    await shot('r2-06-drift-boost.png');

    // Quick functional smoke test: Pause menu + Music/SFX/Quality toggles
    const smoke = await evalJS(`(() => {
      const out = {};
      window.__game.hud.pauseBtn.click();
      out.paused = window.__game.state === 'paused';
      const qBtn = document.querySelector('[data-a="quality"]');
      const mBtn = document.querySelector('[data-a="music"]');
      const sBtn = document.querySelector('[data-a="sfx"]');
      out.qBefore = qBtn?.textContent;
      qBtn?.click();
      out.qAfter = qBtn?.textContent;
      mBtn?.click(); out.musicAfter = mBtn?.textContent;
      mBtn?.click();
      sBtn?.click(); out.sfxAfter = sBtn?.textContent;
      sBtn?.click();
      document.querySelector('[data-a="resume"]')?.click();
      out.resumed = window.__game.state !== 'paused';
      return out;
    })()`);
    console.log('Smoke test:', JSON.stringify(smoke));

    // E2 City Sunset track!
    await evalJS('window.__game.startRace({ trackId: "e2_sunset", mode: "race", characterIndex: 0 })');
    await sleep(2200);
    await evalJS('window.__game.skipIntro()');
    await sleep(1200);
    await shot('r2-07-city-sunset.png');

    // Starvard Circuit Night track (neon strips + glowing towers + headlights!)
    await evalJS('window.__game.startRace({ trackId: "starvard_night", mode: "race", characterIndex: 7 })');
    await sleep(2200);
    await evalJS('window.__game.skipIntro()');
    await sleep(1200);
    await shot('r2-08-starvard-night.png');

    // 3D Top-3 Winner Podium + Cup Results screen!
    await evalJS(`
      const fake = window.__game.world.karts.map((k, i) => ({
        place: i + 1, kart: k, character: k.character, name: k.character.name,
        isPlayer: k.isPlayer, time: 112.34 + i * 2.1, estimated: false,
        bestLap: i === 0 ? 36.45 : 37.8 + i * 0.4,
        cupPoints: 45 - i * 4, racePts: [15,12,10,8,6,4,2,1][i] || 1,
      }));
      const meIdx = fake.findIndex(r => r.isPlayer);
      if (meIdx > 0) { const me = fake.splice(meIdx, 1)[0]; fake.unshift(me); fake.forEach((r, i) => r.place = i + 1); }
      window.__game.showPodium(fake);
      window.__game.hud.hide();
      window.__game.hud.showResults(fake, {
        laps: 3, mode: "cup", trackName: "Starvard Circuit",
        cupInfo: { index: 2, total: 3, isFinal: true }, cupTrophy: "gold",
        newBestLap: true, newBestTotal: true,
        onRestart: () => {}, onChangeRacer: () => {}, onMenu: () => {},
      });
    `);
    await sleep(1200);
    await shot('r2-09-podium-results.png');

    // Phone landscape race (844x390)
    await send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
    await evalJS('window.__game.startRace({ trackId: "e2_sunset", mode: "race", characterIndex: 0 })');
    await sleep(2000);
    await evalJS('window.__game.skipIntro()');
    await sleep(1200);
    await shot('r2-10-phone-race.png');

    // Phone portrait track select (390x844)
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await evalJS('window.__game.goToTitle()');
    await sleep(1600);
    await evalJS('document.querySelector(".play-btn").click()');
    await sleep(800);
    await evalJS('document.querySelector(".race-btn").click()');
    await sleep(1000);
    await shot('r2-11-phone-tracks.png');

    const finalErrs = await evalJS('window.__game?.errors() || []');
    console.log('\n--- ROUND 2 VERIFY SUMMARY ---');
    console.log('Console/Runtime errors:', errors.length);
    errors.forEach((e) => console.log('  ', e));
    console.log('Game internal errors:', finalErrs.length);
    finalErrs.forEach((e) => console.log('  ', e));
    console.log('Warnings:', warnings.length);

    ws.close();
  } finally {
    proc.kill();
    setTimeout(() => fs.rmSync(userData, { recursive: true, force: true }), 400);
  }
}

main().catch((e) => { console.error('VERIFY FAILED:', e); process.exit(1); });
