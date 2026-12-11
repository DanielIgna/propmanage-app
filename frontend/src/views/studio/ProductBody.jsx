"use client";
// Corp 3D pentru produsele modelate parametric (kind "custom" + it.spec).
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { buildProduct, partMaterials } from "./model/productBuilder";
import { surfaceMaterial, veneerMaterial } from "./textures";
import PhotoBody from "./PhotoBody";

const M = 0.01;

function makeMaterial(def) {
  if (def.wood) return veneerMaterial(def.color, def.roughness);
  if (def.stone) return surfaceMaterial(def.stone, 60, 60, { roughness: def.roughness });
  return new THREE.MeshStandardMaterial({ color: def.color, roughness: def.roughness ?? 0.7, metalness: def.metalness || 0 });
}

/** Piesele produsului, în metri, cu originea la mijlocul bazei. */
export default function ProductBody({ spec, w, d, h }) {
  if (spec?.type === "photo") return <PhotoBody spec={spec} w={w} d={d} h={h} />;
  return <ParametricBody spec={spec} w={w} d={d} h={h} />;
}

function ParametricBody({ spec, w, d, h }) {
  const parts = useMemo(() => buildProduct(spec, w, d, h), [spec, w, d, h]);
  const mats = useMemo(() => {
    const defs = partMaterials(spec);
    return Object.fromEntries(Object.entries(defs).map(([k, v]) => [k, makeMaterial(v)]));
  }, [spec]);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  return parts.map((p, i) => (
    <mesh key={i} position={[p.pos[0] * M, p.pos[1] * M, p.pos[2] * M]} material={mats[p.mat] || mats.body} castShadow receiveShadow>
      {p.shape === "cyl"
        ? <cylinderGeometry args={[p.size[0] * M, p.size[0] * M, p.size[1] * M, 32]} />
        : <boxGeometry args={[p.size[0] * M, p.size[1] * M, p.size[2] * M]} />}
    </mesh>
  ));
}
