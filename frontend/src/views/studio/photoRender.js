/**
 * Randare foto în browser (path tracing): aceeași scenă 3D, cu finisajele și produsele exacte, luminată fizic.
 * Rulează pe un renderer separat, deci vederea de lucru nu se oprește. Gratuit: nu folosește AI.
 *
 * Limitări ale motorului: doar MeshStandard/MeshPhysical (Lambert/Phong se convertesc, restul — ajutoare,
 * contururi, texte, zone — se omit), fără geometrie instanțiată (se desface) și fără atribute întrețesute.
 */
import * as THREE from "three";
import { deinterleaveGeometry } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export const PHOTO_FORMATS = {
  "16:9": { label: "16:9", aspect: 16 / 9, hfov: 74 },
  "4:3": { label: "4:3", aspect: 4 / 3, hfov: 70 },
  "4:5": { label: "Vertical", aspect: 4 / 5, hfov: 62 },
};

/** Calitate: rapid = pentru calculatoare slabe (rezoluție înjumătățită, puține eșantioane). */
export const PHOTO_QUALITY = {
  rapid: { label: "Rapidă", samples: 48, bounces: 3, scale: 0.5, long: 1280 },
  buna: { label: "Bună", samples: 220, bounces: 5, scale: 1, long: 1600 },
  maxima: { label: "Maximă", samples: 500, bounces: 7, scale: 1, long: 2400 },
};

export const PHOTO_LIGHT = {
  zi: { label: "Zi", zenith: [0.32, 0.52, 1.0], horizon: [1.0, 0.96, 0.9], ground: [0.32, 0.3, 0.27], sky: 1.1, sun: 3.2, sunColor: "#fff3e0", sunElev: 48, lamps: 0, exposure: 1 },
  seara: { label: "Seară", zenith: [0.18, 0.2, 0.42], horizon: [1.0, 0.55, 0.3], ground: [0.12, 0.1, 0.09], sky: 0.22, sun: 0.9, sunColor: "#ffb070", sunElev: 6, lamps: 1, exposure: 1.35 },
  noapte: { label: "Noapte", zenith: [0.02, 0.03, 0.08], horizon: [0.06, 0.07, 0.12], ground: [0.02, 0.02, 0.02], sky: 0.05, sun: 0, sunColor: "#ffffff", sunElev: 0, lamps: 1.25, exposure: 1.6 },
};

/** Dimensiunea imaginii în pixeli pentru format și calitate (latura lungă = q.long). */
export function photoSize(format, quality) {
  const f = PHOTO_FORMATS[format] || PHOTO_FORMATS["16:9"], q = PHOTO_QUALITY[quality] || PHOTO_QUALITY.buna;
  return f.aspect >= 1
    ? { width: q.long, height: Math.round(q.long / f.aspect) }
    : { width: Math.round(q.long * f.aspect), height: q.long };
}

/** Câmp vizual vertical (grade) din cel orizontal, pentru un raport de aspect. */
export const vfovOf = (hfov, aspect) => (2 * Math.atan(Math.tan((hfov * Math.PI) / 360) / aspect) * 180) / Math.PI;

/** Cer echirectangular generat local (fără fișiere HDR): zenit, orizont, sol. */
function skyTexture(L) {
  const W = 256, H = 128, data = new Float32Array(W * H * 4);
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  for (let y = 0; y < H; y++) {
    const e = (0.5 - (y + 0.5) / H) * Math.PI; // elevație
    const c = e >= 0 ? mix(L.horizon, L.zenith, Math.pow(Math.sin(e), 0.6)) : mix(L.horizon, L.ground, Math.min(1, -e * 6));
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      data[i] = c[0] * L.sky; data[i + 1] = c[1] * L.sky; data[i + 2] = c[2] * L.sky; data[i + 3] = 1;
    }
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/**
 * Material acceptat de motor: Standard/Physical rămân; Lambert/Phong se convertesc; restul → null (omis).
 * Hărțile pe care motorul nu le folosește (relief, deplasare, lumină, AO) se scot din copie.
 */
function toPBR(m, made, memo) {
  if (!m || m.visible === false) return null;
  if (memo.mats.has(m)) return memo.mats.get(m);
  let s = null;
  if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) s = m.clone();
  else if (m.isMeshLambertMaterial || m.isMeshPhongMaterial) {
    s = new THREE.MeshStandardMaterial({
      color: m.color, map: m.map, roughness: m.isMeshPhongMaterial ? 0.45 : 0.85, metalness: 0,
      transparent: m.transparent, opacity: m.opacity, side: m.side, emissive: m.emissive, emissiveMap: m.emissiveMap,
    });
  }
  if (s) {
    s.bumpMap = null; s.displacementMap = null; s.lightMap = null; s.aoMap = null;
    // materialele identice (aceeași culoare, hartă, luciu etc.) devin unul singur
    const key = [s.type, s.color.getHex(), s.map?.uuid, s.normalMap?.uuid, s.roughnessMap?.uuid, s.roughness, s.metalness,
      s.opacity, s.transparent, s.side, s.emissive.getHex(), s.emissiveIntensity, s.emissiveMap?.uuid,
      s.transmission, s.ior, s.thickness].join("|");
    const same = memo.keys.get(key);
    if (same) { s.dispose(); s = same; } else { memo.keys.set(key, s); made.push(s); }
  }
  memo.mats.set(m, s);
  return s;
}

/**
 * Geometrie acceptată de motor: fără atribute întrețesute și fără grupuri. Motorul pune câte un grup pe obiect
 * și citește lista de materiale desfăcută, deci fiecare obiect trebuie să aibă exact un material: obiectele cu
 * mai multe materiale se împart în câte o bucată pe grup (aceleași vârfuri, doar indicii grupului).
 * Întoarce [[geometrie, indexMaterial], ...].
 */
function splitGeometry(g, made, cache) {
  if (cache.has(g)) return cache.get(g);
  const inter = Object.values(g.attributes).some((a) => a.isInterleavedBufferAttribute);
  let base = g;
  if (inter || g.groups.length) {
    base = g.clone();
    if (inter) deinterleaveGeometry(base);
    base.clearGroups();
    made.push(base);
  }
  let parts;
  if (!g.groups.length) parts = [[base, 0]];
  else {
    const n = base.attributes.position.count;
    const idx = base.index ? base.index.array : null;
    const total = idx ? idx.length : n;
    parts = g.groups.map((gr) => {
      const start = Math.max(0, gr.start), end = Math.min(total, start + (Number.isFinite(gr.count) ? gr.count : total));
      if (end <= start) return null;
      const sub = new THREE.BufferGeometry();
      for (const k in base.attributes) sub.setAttribute(k, base.attributes[k]);
      const A = n > 65535 ? Uint32Array : Uint16Array, arr = new A(end - start);
      for (let i = start; i < end; i++) arr[i - start] = idx ? idx[i] : i;
      sub.setIndex(new THREE.BufferAttribute(arr, 1));
      made.push(sub);
      return [sub, gr.materialIndex || 0];
    }).filter(Boolean);
  }
  cache.set(g, parts);
  return parts;
}

/** Copiază din scena de lucru doar ce poate randa motorul, cu poziția din lume aplicată. */
export function buildPhotoScene(src, { showMep = false } = {}) {
  const scene = new THREE.Scene(), madeMat = [], madeGeo = [], memo = { mats: new Map(), keys: new Map() }, geoCache = new Map();
  let skipped = 0;
  src.updateMatrixWorld(true);
  src.traverseVisible((o) => {
    if (!o.isMesh || o.isSkinnedMesh || !o.geometry?.attributes?.position) return;
    if (o.userData?.photoHide && !showMep) { skipped++; return; } // instalații: doar la cerere (unde trec țevile/cablurile)
    if (o.material?.depthTest === false) { skipped++; return; } // marcaje desenate peste tot
    const list = Array.isArray(o.material) ? o.material : [o.material];
    const pieces = splitGeometry(o.geometry, madeGeo, geoCache)
      .map(([geo, mi]) => [geo, toPBR(list[Array.isArray(o.material) ? mi : 0], madeMat, memo)])
      .filter(([, m]) => m);
    if (!pieces.length) { skipped++; return; }
    const put = (matrix) => pieces.forEach(([geo, mat]) => {
      const m = new THREE.Mesh(geo, mat);
      m.matrixAutoUpdate = false;
      m.matrix.copy(matrix);
      scene.add(m);
    });
    if (o.isInstancedMesh) {
      const im = new THREE.Matrix4();
      for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, im); put(o.matrixWorld.clone().multiply(im)); }
    } else put(o.matrixWorld);
  });
  scene.updateMatrixWorld(true);
  return { scene, skipped, dispose: () => { madeMat.forEach((m) => m.dispose()); madeGeo.forEach((g) => g.dispose()); } };
}

/**
 * Randează o fotografie a scenei. lamps: [{ x, y, z, color, intensity }] în metri (lumini de tavan).
 * Întoarce { url (JPEG data URL), width, height, samples, ms }. Se poate opri cu signal (AbortController).
 */
export async function pathTrace({ scene: src, camera: cam, lamps = [], center = [0, 0], format = "16:9", quality = "buna", light = "zi", wide = false, showMep = false, onProgress, signal }) {
  const gl2 = document.createElement("canvas").getContext("webgl2");
  if (!gl2) throw new Error("Browserul nu suportă WebGL2, necesar pentru randarea foto.");
  const { WebGLPathTracer } = await import("three-gpu-pathtracer");
  const f = PHOTO_FORMATS[format] || PHOTO_FORMATS["16:9"], q = PHOTO_QUALITY[quality] || PHOTO_QUALITY.buna;
  const L = PHOTO_LIGHT[light] || PHOTO_LIGHT.zi;
  const { width, height } = photoSize(format, quality);

  const built = buildPhotoScene(src, { showMep });
  const scene = built.scene;
  const sky = skyTexture(L);
  scene.environment = sky; scene.background = sky;
  if (L.sun > 0) {
    const sun = new THREE.DirectionalLight(L.sunColor, L.sun);
    const el = (L.sunElev * Math.PI) / 180;
    sun.position.set(center[0] + Math.cos(el) * 20 * 0.6, Math.sin(el) * 20, center[1] + Math.cos(el) * 20 * 0.8);
    sun.target.position.set(center[0], 0, center[1]);
    scene.add(sun, sun.target);
  }
  if (L.lamps > 0) {
    lamps.forEach((l) => {
      const p = new THREE.PointLight(l.color, (25 + l.intensity * 6) * L.lamps, 0, 2);
      p.position.set(l.x, l.z, l.y);
      scene.add(p);
    });
  }
  scene.updateMatrixWorld(true);

  const camera = new THREE.PerspectiveCamera(wide ? vfovOf(f.hfov, f.aspect) : cam.fov, f.aspect, 0.05, 500);
  camera.position.copy(cam.position); camera.quaternion.copy(cam.quaternion);
  camera.updateMatrixWorld(true);

  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = L.exposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const pt = new WebGLPathTracer(renderer);
  Object.assign(pt, {
    bounces: q.bounces, filterGlossyFactor: 0.5, renderScale: q.scale, minSamples: 0, renderDelay: 0,
    fadeDuration: 0, dynamicLowRes: false, rasterizeScene: false, renderToCanvas: true, synchronizeRenderSize: true,
  });
  pt.tiles.set(2, 2);
  const t0 = performance.now();
  const cleanup = () => {
    pt.dispose(); renderer.dispose(); renderer.forceContextLoss(); sky.dispose(); built.dispose();
  };
  try {
    pt.setScene(scene, camera);
    await new Promise((resolve, reject) => {
      const tick = () => {
        if (signal?.aborted) { reject(new DOMException("Oprit", "AbortError")); return; }
        const until = performance.now() + 28; // câteva eșantioane pe cadru, fără să blocăm pagina
        do pt.renderSample(); while (performance.now() < until && pt.samples < q.samples);
        onProgress?.(Math.min(1, pt.samples / q.samples), Math.floor(pt.samples));
        if (pt.samples >= q.samples) resolve(); else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const url = renderer.domElement.toDataURL("image/jpeg", 0.93);
    return { url, width, height, samples: Math.floor(pt.samples), skipped: built.skipped, ms: Math.round(performance.now() - t0) };
  } finally {
    cleanup();
  }
}
