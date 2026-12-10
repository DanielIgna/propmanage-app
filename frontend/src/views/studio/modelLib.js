// Modele 3D pentru studio: încărcare GLB (cu cache) și import OBJ/FBX/GLTF/GLB → GLB.
// Totul rulează în browser; serverul primește doar GLB-ul final, validat.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export const MODEL_ACCEPT = ".glb,.gltf,.bin,.obj,.mtl,.fbx,.png,.jpg,.jpeg,.webp";
export const MAX_MODEL_BYTES = 4 * 1024 * 1024;

const BACKEND = process.env.NEXT_PUBLIC_BACKEND_URL || "";
export const modelSrc = (url) => (url && url.startsWith("/api/") ? `${BACKEND}${url}` : url);

// ------------------------------------------------------------------ încărcare (cache per URL)
const cache = new Map();
export function loadModel(url) {
  const src = modelSrc(url);
  if (!cache.has(src)) {
    const p = new GLTFLoader().loadAsync(src).then((g) => {
      const root = g.scene;
      root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      const box = new THREE.Box3().setFromObject(root);
      return { root, box };
    });
    p.catch(() => cache.delete(src));
    cache.set(src, p);
  }
  return cache.get(src);
}

// ------------------------------------------------------------------ import
const base = (s) => decodeURIComponent(String(s)).split(/[\\/]/).pop().toLowerCase();
const ext = (n) => n.toLowerCase().split(".").pop();

/** Primește fișierele alese (modelul + .mtl/.bin/texturi) și întoarce un GLB normalizat:
 *  centrat pe X/Z, așezat pe podea (Y=0), texturi limitate la 1024 px. */
export async function importModelFiles(fileList) {
  const files = [...fileList];
  const main = ["glb", "gltf", "fbx", "obj"].map((e) => files.find((f) => ext(f.name) === e)).find(Boolean);
  if (!main) throw new Error("Alege un fișier .glb, .gltf, .obj sau .fbx (plus .mtl și texturile, dacă există).");

  const urls = {};
  files.forEach((f) => { urls[base(f.name)] = URL.createObjectURL(f); });
  const manager = new THREE.LoadingManager();
  // doar fișierele alese de utilizator; orice altă adresă din model e ignorată (fără cereri externe)
  manager.setURLModifier((u) => (u.startsWith("blob:") || u.startsWith("data:") ? u : urls[base(u)] || "data:,"));

  try {
    const kind = ext(main.name);
    const mainUrl = urls[base(main.name)];
    let root;
    if (kind === "glb" || kind === "gltf") {
      root = (await new GLTFLoader(manager).loadAsync(mainUrl)).scene;
    } else if (kind === "fbx") {
      const { FBXLoader } = await import("three/examples/jsm/loaders/FBXLoader.js");
      root = await new FBXLoader(manager).loadAsync(mainUrl);
    } else {
      const { OBJLoader } = await import("three/examples/jsm/loaders/OBJLoader.js");
      const loader = new OBJLoader(manager);
      const mtl = files.find((f) => ext(f.name) === "mtl");
      if (mtl) {
        const { MTLLoader } = await import("three/examples/jsm/loaders/MTLLoader.js");
        const mats = await new MTLLoader(manager).loadAsync(urls[base(mtl.name)]);
        mats.preload();
        loader.setMaterials(mats);
      }
      root = await loader.loadAsync(mainUrl);
    }

    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    if (box.isEmpty()) throw new Error("Modelul nu conține geometrie.");
    const c = box.getCenter(new THREE.Vector3());
    const wrap = new THREE.Group();
    root.position.sub(new THREE.Vector3(c.x, box.min.y, c.z));
    wrap.add(root);
    wrap.updateMatrixWorld(true);

    const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
    const buf = await new GLTFExporter().parseAsync(wrap, { binary: true, maxTextureSize: 1024, onlyVisible: true });
    const blob = new Blob([buf], { type: "model/gltf-binary" });
    if (blob.size > MAX_MODEL_BYTES) {
      throw new Error(`Modelul are ${(blob.size / 1048576).toFixed(1)} MB după conversie; limita e 4 MB. Simplifică geometria sau texturile.`);
    }
    const s = box.getSize(new THREE.Vector3());
    return { blob, size: { x: s.x, y: s.y, z: s.z }, source: kind };
  } finally {
    Object.values(urls).forEach((u) => URL.revokeObjectURL(u));
  }
}
