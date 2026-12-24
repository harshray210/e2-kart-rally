# E2 Kart Rally (CC0 Ultra Edition)

🏁 **Play: https://openarcade.lol/e2-kart-rally**

A vibrant, Pixar-style 3D arcade kart racing game built with **Three.js**, upgraded with free CC0 HDRI skies, PBR textures and nature models (see `ASSETS-CREDITS.md`), post-processing, planar reflections and online multiplayer.

The binary CC0 assets are not stored in this repo. After cloning, fetch them with:

```bash
node scripts/download-cc0-assets.mjs
```

The game still runs without them, with procedural fallback graphics.

Based on **Turbo Kart Rally** (MIT License) © 2026 BridgeMind. Three.js is included under its MIT License (`vendor/three/LICENSE`).

## Quick Play (Offline)
Double-click **`e2-kart-rally-all-in-one.html`** in any modern browser (Chrome, Edge, Firefox, Safari, Android Chrome). All JavaScript, CSS, Three.js, procedural textures, 3D models, audio, and MIT licenses are inlined into that single file.

## Features (Round 1 + Round 2)
- **3 Distinct Original Circuits**:
  1. **Palm Cove** — Golden tropical lagoon, beach palms, turquoise caustics water, festival tents, hot-air balloons.
  2. **E2 City Sunset** — Coral-gold harbor skyline with glowing skyscrapers, warm sunset atmosphere, sunset water shimmer.
  3. **Starvard Circuit** — Starlit night neon expressway with glowing cyan/magenta lane strips, lit city towers, and kart headlight beam cones.
- **3 Game Modes**:
  - **Single Race** (8 racers, 3 laps default, 50cc/100cc/150cc).
  - **E2 Cup** (race all 3 tracks in sequence with cumulative points, Cup Standings, and Gold/Silver/Bronze trophies saved in `localStorage`).
  - **Time Trial** (solo + starting Triple Mushrooms + translucent cyan Ghost replay saved in `localStorage`).
- **Live 3D Winner Podium & Confetti** on finish/results with celebrating top-3 karts.
- **Game Feel & HUD**: Live drift charge meter (Blue → Orange → Purple), incoming homing shell warning pill, best lap readout, subtle finish slow-motion, adaptive 4-tier Graphics setting (`AUTO / HIGH / MEDIUM / LOW`), separate **Music** & **SFX** toggles, crowd cheer on GO/finish.
- **Full Mobile & Desktop Support**: Sliding multi-touch steering pad, big thumb buttons, portrait rotate hint, keyboard + gamepad menu navigation.

## Play Online Multiplayer (Human Players Only, Zero Bots!)
Requires only Node.js (zero `npm install` packages needed):

```bash
node scripts/mp-server.mjs
```

1. Open `http://127.0.0.1:8088/` on your PC (friends on the **same Wi-Fi/LAN** open the printed `http://<YOUR-IP>:8088/` link — or deploy `scripts/mp-server.mjs` free to Render/Fly.io/Railway for internet play!).
2. Click **🌐 MULTIPLAYER** → **CREATE ROOM** to get a 4-letter Room Code.
3. Friends click **MULTIPLAYER**, type the code, and click **JOIN ROOM** (up to **8 human players, zero AI bots**).
4. Pick your racer, host picks Track & Laps, then click **🏁 START RACE!**

## Run Locally (Single-Player / Static Server)
Serve this folder with any static HTTP server:

```bash
# Built-in helper server (serves e2-kart-rally-all-in-one.html at http://127.0.0.1:8088/)
node scripts/serve.mjs

# or Node.js / npx
npx serve .

# or Python 3
python3 -m http.server 8080
```

## Rebuild the Single-File Offline HTML
Requires only Node.js (zero npm packages needed):

```bash
node scripts/build-single.mjs
```

This bundles `src/main.js`, all imported `src/*.js` modules, vendored `vendor/three` + addons, `src/styles.css`, and both MIT licenses into `e2-kart-rally-all-in-one.html`.

## Controls
| Action | Keyboard | Phone Touch |
| --- | --- | --- |
| Accelerate | `W` or `↑` | `GAS` |
| Brake / Reverse | `S` or `↓` | `BRAKE` |
| Steer | `A`/`D` or `←`/`→` | Sliding `◀ ▶` pad |
| Hop / Drift | `Space` or `Right Shift` | `DRIFT` |
| Use Item | `E`, `X`, or `Left Shift` | `★ ITEM` |
| Look Back | `C` | — |
| Pause | `Esc` or `P` | `⏸` button |
| Mute Sound | `M` | `🔊` button |

Hold **Drift** around corners for 3 mini-turbo boost levels (**Blue → Orange → Purple**)!

## The 8 E2 Racers
1. **Harsh** — Red kart, gold trim, woven straw hat, glossy black aviator sunglasses, warm brown skin, confident smile.
2. **Dave** — Blue kart, white trim, blue cap with original E2 star crest.
3. **Sam** — Pink kart, sunny yellow trim, pink bow.
4. **Sally** — Teal kart, white trim, teal bow.
5. **Raj** — Green kart, yellow trim, green cap with chevron crest (heavy/fast).
6. **Erm** — Purple kart, gold trim, jeweled golden crown.
7. **Dinesh** — Yellow kart, blue trim, yellow cap with engineer crest.
8. **Nova** — Purple kart with pink accents, smooth matte black shadow face, huge glowing purple-pink oval eyes, tiny pink mouth, purple curved wizard hat with gold 5-point star charm, cozy pink scarf.

## License & Credits
- **E2 Kart Rally** — based on **Turbo Kart Rally** (MIT) © 2026 BridgeMind — see [`LICENSE`](LICENSE).
- **Three.js** (MIT) — see [`vendor/three/LICENSE`](vendor/three/LICENSE).
- All 3D meshes, procedural canvas textures, shaders, portraits, sound effects, and WebAudio music are original and generated in code. No Nintendo / Mario assets or names are used.
