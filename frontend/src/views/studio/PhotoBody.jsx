"use client";
// Corp 3D construit dintr-o poză (kind "custom", spec.type "photo"): silueta extrudată sau rotită,
// cu poza proiectată pe fața principală. Unități: metri, originea la mijlocul bazei.
import { forwardRef, useEffect, useMemo } from "react";
import * as THREE from "three";

const M = 0.01;

/** Proiecție plană: u pe lățime, v pe înălțime, calculată din pozițiile curente. */
function planarUV(geo, axisU, sizeU, sizeV) {
  const pos = geo.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const a = axisU === "x" ? pos.getX(i) : pos.getZ(i);
    uv[i * 2] = a / sizeU + 0.5;
    uv[i * 2 + 1] = pos.getY(i) / sizeV;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

function shapeFrom(outline, sx, sy) {
  const s = new THREE.Shape();
  outline.forEach(([x, y], i) => (i ? s.lineTo((x - 0.5) * sx, y * sy) : s.moveTo((x - 0.5) * sx, y * sy)));
  s.closePath();
  return s;
}

/** Geometria pentru spec + dimensiuni în cm. Exportată pentru teste/consum extern. */
export function buildPhotoGeometry(spec, w, d, h) {
  const W = Math.max(1, w) * M, D = Math.max(1, d) * M, H = Math.max(1, h) * M;
  const outline = Array.isArray(spec?.outline) && spec.outline.length >= 3 ? spec.outline : [[0, 0], [1, 0], [1, 1], [0, 1]];
  if (spec?.mode === "rotatie" && Array.isArray(spec.profile) && spec.profile.length >= 2) {
    const pts = [new THREE.Vector2(0, 0)];
    for (const [r, y] of spec.profile) pts.push(new THREE.Vector2(Math.max(0.0005, r * W / 2), y * H));
    pts.push(new THREE.Vector2(0, H));
    const geo = new THREE.LatheGeometry(pts, 48);
    geo.scale(1, 1, D / W);
    planarUV(geo, "x", W, H);
    geo.computeVertexNormals();
    return geo;
  }
  if (spec?.mode === "profil") {
    const geo = new THREE.ExtrudeGeometry(shapeFrom(outline, D, H), { depth: W, bevelEnabled: false, steps: 1 });
    planarUV(geo, "x", D, H);
    geo.translate(0, 0, -W / 2);
    geo.rotateY(Math.PI / 2);
    return geo;
  }
  const geo = new THREE.ExtrudeGeometry(shapeFrom(outline, W, H), { depth: D, bevelEnabled: false, steps: 1 });
  planarUV(geo, "x", W, H);
  geo.translate(0, 0, -D / 2);
  return geo;
}

const PhotoBody = forwardRef(function PhotoBody({ spec, w, d, h }, ref) {
  const geo = useMemo(() => buildPhotoGeometry(spec, w, d, h), [spec, w, d, h]);
  const tex = useMemo(() => {
    if (!spec?.tex) return null;
    const t = new THREE.TextureLoader().load(spec.tex);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, [spec?.tex]);
  const mats = useMemo(() => {
    const face = new THREE.MeshStandardMaterial({ map: tex, color: tex ? "#ffffff" : spec?.color || "#9a8f84", roughness: 0.62 });
    const side = new THREE.MeshStandardMaterial({ color: spec?.color || "#9a8f84", roughness: 0.7 });
    // Lathe are un singur grup: fața cu poza peste tot; extrudările au [capace, laterale].
    return spec?.mode === "rotatie" ? face : [face, side];
  }, [tex, spec?.color, spec?.mode]);
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => { tex?.dispose(); }, [tex]);
  useEffect(() => () => (Array.isArray(mats) ? mats : [mats]).forEach((m) => m.dispose()), [mats]);
  return (
    <group ref={ref} name={spec?.name || "produs"}>
      <mesh geometry={geo} material={mats} castShadow receiveShadow />
    </group>
  );
});

export default PhotoBody;

/** Exportă un obiect 3D ca GLB (ArrayBuffer), cu texturile incluse. */
export async function exportGLB(object) {
  const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
  return new GLTFExporter().parseAsync(object, { binary: true, onlyVisible: true, maxTextureSize: 1024 });
}
