// Preloader for local FREE CC0 assets (Poly Haven HDRIs & 1K PBR maps + Quaternius Nature/Street GLBs).
// Gracefully degrades to null entries if any file is unreachable (e.g., standalone file:// mode without assets/).
import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const cache = {
  ready: false,
  hdris: {},       // 'day' | 'sunset' | 'night' -> { envTex, pmremRT, rawTex }
  pbr: {},         // 'asphalt'|'grass'|'sand'|'concrete'|'bark'|'rock'|'metal_roof' -> { map, normalMap, roughnessMap }
  models: {},      // key -> { parts: [{ geo, role, baseColor }] }
};

function setupTex(tex, { srgb = false, repeat = [1, 1], anisotropy = 8 } = {}) {
  if (!tex) return null;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function classifyRole(matName, meshName) {
  const n = `${matName || ''} ${meshName || ''}`.toLowerCase();
  if (n.includes('wood') || n.includes('bark') || n.includes('trunk')) return 'bark';
  if (n.includes('darkgreen')) return 'leafDark';
  if (n.includes('green') || n.includes('leaf') || n.includes('foliage') || n.includes('grass')) return 'leaf';
  if (n.includes('rock') || n.includes('stone')) return 'rock';
  if (n.includes('glass')) return 'glass';
  if (n.includes('light') || n.includes('emiss')) return 'light';
  if (n.includes('cyan') || n.includes('yellow') || n.includes('petal') || n.includes('flower')) return 'flower';
  return 'default';
}

function normalizeGLB(gltf, targetHeight) {
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  rawBox.getSize(size);
  rawBox.getCenter(center);
  if (size.y < 1e-5) return null;

  const scale = targetHeight / size.y;
  const groups = new Map(); // role|hex -> { geos: [], role, color }

  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    const g = obj.geometry.clone();
    g.applyMatrix4(obj.matrixWorld);
    g.translate(-center.x, -rawBox.min.y, -center.z);
    g.scale(scale, scale, scale);
    // Ensure consistent attributes for merging
    const nonIdx = g.index ? g.toNonIndexed() : g;
    if (nonIdx !== g) g.dispose();
    if (!nonIdx.attributes.normal) nonIdx.computeVertexNormals();
    // Strip UVs if missing on some sub-parts so merge won't fail; generate simple planar fallback for bark/rock
    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const role = classifyRole(mat?.name, obj.name);
    const colHex = mat?.color ? mat.color.getHex() : 0xffffff;
    const key = `${role}|${colHex}`;
    if (!groups.has(key)) groups.set(key, { geos: [], role, color: colHex });
    groups.get(key).geos.push(nonIdx);
  });

  const parts = [];
  for (const { geos, role, color } of groups.values()) {
    if (!geos.length) continue;
    // Align UV presence across all geos in this bucket
    const allHaveUV = geos.every((g) => !!g.attributes.uv);
    if (!allHaveUV) {
      for (const g of geos) {
        if (g.attributes.uv) g.deleteAttribute('uv');
        // Generate simple cylindrical-ish UVs from position so CC0 PBR normal/roughness maps wrap seamlessly!
        const p = g.attributes.position;
        const uv = new Float32Array(p.count * 2);
        for (let i = 0; i < p.count; i++) {
          const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
          uv[i * 2] = Math.atan2(vx, vz) / (Math.PI * 2) + 0.5;
          uv[i * 2 + 1] = vy * 0.45;
        }
        g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      }
    }
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (merged) {
      merged.computeVertexNormals();
      merged.computeBoundingSphere();
      parts.push({ geo: merged, role, color });
    }
  }
  return parts.length ? { parts } : null;
}

export async function preloadCC0Assets(renderer, onProgress) {
  if (cache.ready) return cache;
  const isHttp = /^https?:/i.test(location.protocol);
  if (!isHttp) {
    console.info('[cc0] non-http protocol — using built-in procedural fallback');
    cache.ready = true;
    return cache;
  }

  const maxAniso = Math.min(16, renderer?.capabilities?.getMaxAnisotropy?.() || 8);
  const rgbe = new RGBELoader();
  const texLoader = new THREE.TextureLoader();
  const gltfLoader = new GLTFLoader();
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const tasks = [];
  let done = 0;
  const tick = () => { done++; onProgress?.(done / tasks.length); };

  // 1) Real Poly Haven CC0 pure-sky HDRIs
  for (const name of ['day', 'sunset', 'night']) {
    tasks.push((async () => {
      try {
        const hdr = await rgbe.loadAsync(`./assets/hdri/${name}.hdr`);
        hdr.mapping = THREE.EquirectangularReflectionMapping;
        hdr.colorSpace = THREE.LinearSRGBColorSpace;
        const pmremRT = pmrem.fromEquirectangular(hdr);
        cache.hdris[name] = { rawTex: hdr, pmremRT, envTex: pmremRT.texture };
      } catch (e) {
        console.warn(`[cc0] hdri ${name} failed:`, e.message);
      } finally { tick(); }
    })());
  }

  // 2) Real Poly Haven CC0 1K PBR Texture Sets
  const pbrNames = ['asphalt', 'grass', 'sand', 'concrete', 'bark', 'rock', 'metal_roof', 'fabric'];
  for (const name of pbrNames) {
    tasks.push((async () => {
      try {
        const [map, normalMap, roughnessMap] = await Promise.all([
          texLoader.loadAsync(`./assets/pbr/${name}_diff.webp`),
          texLoader.loadAsync(`./assets/pbr/${name}_nor.webp`),
          texLoader.loadAsync(`./assets/pbr/${name}_rough.webp`),
        ]);
        cache.pbr[name] = {
          map: setupTex(map, { srgb: true, anisotropy: maxAniso }),
          normalMap: setupTex(normalMap, { srgb: false, anisotropy: maxAniso }),
          roughnessMap: setupTex(roughnessMap, { srgb: false, anisotropy: maxAniso }),
        };
      } catch (e) {
        console.warn(`[cc0] pbr ${name} failed:`, e.message);
      } finally { tick(); }
    })());
  }

  // 3) Real Quaternius CC0 Nature & Street GLB Models
  const modelSpecs = [
    ['tree1', 'CommonTree_1.glb', 8.8],
    ['tree3', 'CommonTree_3.glb', 8.2],
    ['pine1', 'PineTree_1.glb', 10.2],
    ['pine3', 'PineTree_3.glb', 9.4],
    ['palm1', 'PalmTree_1.glb', 9.6],
    ['palm2', 'PalmTree_2.glb', 8.6],
    ['bush1', 'Bush_1.glb', 2.4],
    ['rock1', 'Rock_1.glb', 1.8],
    ['rock4', 'Rock_4.glb', 2.2],
    ['grass', 'Grass_Short.glb', 0.9],
    ['flowers', 'Flowers.glb', 0.65],
    ['streetLight', 'StreetLight.glb', 7.4],
    ['trafficLight', 'TrafficLight.glb', 6.2],
    ['signTriangle', 'Sign_Triangle.glb', 2.8],
  ];
  for (const [key, file, h] of modelSpecs) {
    tasks.push((async () => {
      try {
        const gltf = await gltfLoader.loadAsync(`./assets/models/${file}`);
        const norm = normalizeGLB(gltf, h);
        if (norm) cache.models[key] = norm;
      } catch (e) {
        console.warn(`[cc0] model ${file} failed:`, e.message);
      } finally { tick(); }
    })());
  }

  await Promise.all(tasks);
  pmrem.dispose();
  cache.ready = true;
  console.info(
    `[cc0] loaded ${Object.keys(cache.hdris).length}/3 HDRIs, ${Object.keys(cache.pbr).length}/${pbrNames.length} PBR sets, ${Object.keys(cache.models).length}/${modelSpecs.length} GLBs`
  );
  return cache;
}

export function getCC0Assets() {
  return cache;
}

export function clonePBR(name, repX = 1, repY = 1) {
  const src = cache.pbr[name];
  if (!src) return null;
  const cloneOne = (t) => {
    const c = t.clone();
    c.wrapS = THREE.RepeatWrapping;
    c.wrapT = THREE.RepeatWrapping;
    c.repeat.set(repX, repY);
    c.needsUpdate = true;
    return c;
  };
  return {
    map: cloneOne(src.map),
    normalMap: cloneOne(src.normalMap),
    roughnessMap: cloneOne(src.roughnessMap),
  };
}
