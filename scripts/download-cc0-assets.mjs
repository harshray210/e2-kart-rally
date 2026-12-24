// Downloads 100% FREE CC0 assets locally into assets/ and Three.js r170 addons into vendor/three/.
// Sources: Poly Haven (CC0) + Quaternius Ultimate Nature Pack (CC0, via trebeljahr/quaternius-showcase) + Three.js r170 (MIT).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const ASSETS = path.join(ROOT, 'assets');

function ensure(p) { fs.mkdirSync(path.dirname(p), { recursive: true }); }
async function fetchBuf(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'E2KartRally/1.0' } });
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
  return Buffer.from(await r.arrayBuffer());
}
async function download(url, dest) {
  ensure(dest);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 200) {
    console.log(`  [skip] ${path.relative(ROOT, dest)} (${Math.round(fs.statSync(dest).size / 1024)} KB)`);
    return;
  }
  const buf = await fetchBuf(url);
  fs.writeFileSync(dest, buf);
  console.log(`  [ok]   ${path.relative(ROOT, dest)} (${Math.round(buf.length / 1024)} KB)`);
}
async function polyhavenFiles(id) {
  const r = await fetch(`https://api.polyhaven.com/files/${id}`, { headers: { 'User-Agent': 'E2KartRally/1.0' } });
  if (!r.ok) throw new Error(`PolyHaven API ${r.status} for ${id}`);
  return r.json();
}

async function main() {
  console.log('1) Vendoring Three.js r170 loaders/objects...');
  for (const rel of ['loaders/RGBELoader.js', 'loaders/GLTFLoader.js', 'objects/Reflector.js']) {
    await download(
      `https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/${rel}`,
      path.join(ROOT, 'vendor/three/examples/jsm', rel)
    );
  }

  console.log('2) Downloading Poly Haven CC0 1K pure-sky HDRIs...');
  const hdris = [
    ['citrus_orchard_puresky', 'day.hdr'],
    ['belfast_sunset_puresky', 'sunset.hdr'],
    ['qwantani_night_puresky', 'night.hdr'],
  ];
  for (const [id, out] of hdris) {
    const f = await polyhavenFiles(id);
    const url = f.hdri?.['1k']?.hdr?.url;
    if (!url) throw new Error(`No 1k hdr URL for ${id}`);
    await download(url, path.join(ASSETS, 'hdri', out));
  }

  console.log('3) Downloading Poly Haven CC0 1K PBR textures (Color + Normal + Roughness)...');
  const textures = [
    ['asphalt_02', 'asphalt'],
    ['leafy_grass', 'grass'],
    ['coast_sand_01', 'sand'],
    ['concrete_floor_02', 'concrete'],
    ['bark_brown_02', 'bark'],
    ['aerial_rocks_02', 'rock'],
    ['corrugated_iron_02', 'metal_roof'],
  ];
  for (const [id, outName] of textures) {
    const f = await polyhavenFiles(id);
    const pickUrl = (key) => f[key]?.['1k']?.jpg?.url || f[key]?.['1k']?.png?.url;
    const maps = [
      ['Diffuse', `${outName}_diff.jpg`],
      ['nor_gl', `${outName}_nor.jpg`],
      ['Rough', `${outName}_rough.jpg`],
    ];
    for (const [key, fname] of maps) {
      const url = pickUrl(key);
      if (url) await download(url, path.join(ASSETS, 'pbr', fname));
      else console.log(`  [warn] missing ${key} for ${id}`);
    }
  }

  console.log('4) Downloading Quaternius CC0 Ultimate Nature Pack GLBs...');
  const baseQ = 'https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/nature_pack';
  const glbs = [
    'CommonTree_1.glb',
    'CommonTree_3.glb',
    'PineTree_1.glb',
    'PineTree_3.glb',
    'PalmTree_1.glb',
    'PalmTree_2.glb',
    'Bush_1.glb',
    'Rock_1.glb',
    'Rock_4.glb',
    'Grass_Short.glb',
    'Flowers.glb',
  ];
  for (const g of glbs) {
    await download(`${baseQ}/${g}`, path.join(ASSETS, 'models', g));
  }

  console.log('5) Checking Quaternius street lamp GLB...');
  try {
    const rs = await fetch('https://api.github.com/repos/trebeljahr/quaternius-showcase/contents/public/glb/street_pack');
    if (rs.ok) {
      const list = await rs.json();
      const lamps = list.filter((x) => /lamp|light/i.test(x.name) && x.name.endsWith('.glb'));
      console.log('  Available lamps:', lamps.map((x) => `${x.name}(${Math.round(x.size / 1024)}KB)`));
      if (lamps[0]) await download(lamps[0].download_url, path.join(ASSETS, 'models', 'StreetLight.glb'));
    }
  } catch (e) { console.log('  [warn] street lamp skip:', e.message); }

  console.log('DONE!');
}

main().catch((e) => { console.error(e); process.exit(1); });
