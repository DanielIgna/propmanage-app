import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, Environment, Lightformer, ContactShadows } from "@react-three/drei";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Layers, Scissors, FlipHorizontal2, Sparkles } from "lucide-react";
import { realismOf, roomLights } from "./model/realism";
import { wallLen, wallAngle, pointOnWall, wallSegments, bounds, centroid, FRAME_COLORS, LEAF_COLORS, MATERIALS } from "./studioLib";
import { registerCustom } from "./model/customMaterial";
import { textureFor, surfaceMaterial } from "./textures";
import { hugWall } from "./Plan2D";
import { loadModel } from "./modelLib";
import { blockers, step, lerpPose, collides, roomStart, freeRun, openYaw, EYE } from "./model/tour";
import { pointInPolygon } from "./studioLib";
import { DISCIPLINES, ELEMENT_TYPES, visible, disciplineOf } from "./model/schema";
import { fixtureBox, runSegments } from "./model/geometry";
import { HEALTH_COLOR, readingText, READING_KINDS } from "./model/health";
import ProductBody from "./ProductBody";
import { SECTION_MODES, SECTION_OFF, sectionRange, sectionPos, sectionPlane } from "./model/section";

const M = 0.01; // cm → m
const DEFAULT_WALL = "vopsea_alb";

function useDisposable(factory, deps) {
  const value = useMemo(factory, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => {
    const list = Array.isArray(value) ? value : [value];
    list.forEach((m) => { m?.map?.dispose?.(); m?.dispose?.(); });
  }, [value]);
  return value;
}

/** Raze X: material semi-transparent care nu ascunde ce e în spatele lui (țevi în perete / în șapă). */
function xrayMat(m, opacity) {
  m.transparent = true; m.opacity = opacity; m.depthWrite = false;
  return m;
}

// ------------------------------------------------------------------ pereți
function WallSegment({ w, seg, L, low, painting, selected, onPick, xray, cut }) {
  const t = w.thickness || 15;
  const ext0 = seg.a <= 0.01 ? t / 2 : 0;
  const ext1 = seg.b >= L - 0.01 ? t / 2 : 0;
  const a = seg.a - ext0, b = seg.b + ext1;
  const y1 = low ? Math.min(seg.y1, 110) : seg.y1;
  const len = b - a, h = y1 - seg.y0;
  const fa = w.finish?.a || DEFAULT_WALL, fb = w.finish?.b || DEFAULT_WALL;
  const mats = useDisposable(() => {
    if (xray) {
      // sticlă: fețe ușor albăstrui, muchia de sus (grosimea peretelui) mai vizibilă
      const glass = (color, opacity) => xrayMat(new THREE.MeshPhysicalMaterial({
        color, roughness: 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1, side: THREE.DoubleSide,
        emissive: selected ? new THREE.Color("#0ea5e9") : new THREE.Color("#000000"), emissiveIntensity: selected ? 0.35 : 0,
      }), opacity);
      const cap = glass("#7dd3fc", 0.55), face = glass("#e0f2fe", 0.16);
      return [cap, cap, cap, cap, face, face];
    }
    const cap = new THREE.MeshStandardMaterial({ color: low ? "#64748b" : "#e5e7eb", roughness: 0.9 });
    const ma = surfaceMaterial(fa, len, h);
    const mb = surfaceMaterial(fb, len, h);
    if (selected) { ma.emissive = new THREE.Color("#0ea5e9"); ma.emissiveIntensity = 0.15; mb.emissive = ma.emissive; mb.emissiveIntensity = 0.15; }
    return [cap, cap, cap, cap, ma, mb];
  }, [fa, fb, MATERIALS[fa]?.rev, MATERIALS[fb]?.rev, len, h, low, selected, xray]);
  const edges = useDisposable(() => (xray && h > 0.5 && len > 0.5
    ? new THREE.EdgesGeometry(new THREE.BoxGeometry(len * M, h * M, t * M)) : null), [xray, len, h, t]);
  if (h <= 0.5 || len <= 0.5) return null;
  const mid = pointOnWall(w, (a + b) / 2);
  return (
    <mesh
      position={[mid.x * M, ((seg.y0 + y1) / 2) * M, mid.y * M]}
      rotation={[0, -wallAngle(w), 0]}
      material={mats}
      renderOrder={xray ? 2 : 0}
      castShadow={!xray} receiveShadow={!xray}
      onClick={(e) => {
        e.stopPropagation();
        const idx = e.face?.materialIndex;
        onPick({ type: "wall", id: w.id, side: idx === 4 ? "a" : idx === 5 ? "b" : null });
      }}
      onPointerOver={painting ? (e) => { e.stopPropagation(); document.body.style.cursor = "copy"; } : undefined}
      onPointerOut={painting ? () => { document.body.style.cursor = ""; } : undefined}
    >
      <boxGeometry args={[len * M, h * M, t * M]} />
      {/* secțiune: fețele interioare văzute prin tăietură apar pline (hașura peretelui); instalațiile din perete rămân în față */}
      {cut && !xray && (
        <mesh raycast={() => null}>
          <boxGeometry args={[len * M, h * M, t * M]} />
          <meshBasicMaterial color="#475569" side={THREE.BackSide} />
        </mesh>
      )}
      {edges && (
        <lineSegments geometry={edges} renderOrder={3} raycast={() => null}>
          <lineBasicMaterial color={selected ? "#0284c7" : "#38bdf8"} transparent opacity={0.9} depthWrite={false} />
        </lineSegments>
      )}
    </mesh>
  );
}

/** Finisajul tâmplăriei: culoare din listă, culoare liberă (#rrggbb) sau material din poză (cheie din catalog). */
function joineryLook(key, table, def) {
  if (typeof key === "string" && /^#[0-9a-f]{6}$/i.test(key)) return key;
  if (table[key]) return table[key].color;
  if (key && MATERIALS[key]) return surfaceMaterial(key, 100, 100);
  return table[def].color;
}
function useJoinery(key, table, def) {
  return useMemo(() => joineryLook(key, table, def), [key, def, MATERIALS[key]?.rev]); // eslint-disable-line react-hooks/exhaustive-deps
}

function OpeningFill({ w, seg, low }) {
  const o = seg.opening;
  const frameC = useJoinery(o?.frame, FRAME_COLORS, "alb");
  if (!o || o.kind === "opening") return null;
  if (low && seg.y0 > 110) return null;
  const t = (w.thickness || 15) * M;
  const len = (seg.b - seg.a) * M;
  const y1 = low ? Math.min(seg.y1, 110) : seg.y1;
  const h = (y1 - seg.y0) * M;
  if (h <= 0) return null;
  const mid = pointOnWall(w, (seg.a + seg.b) / 2);
  const pos = [mid.x * M, ((seg.y0 + y1) / 2) * M, mid.y * M];
  const rot = [0, -wallAngle(w), 0];
  if (o.kind === "door") return <group position={pos} rotation={rot}><DoorBody o={o} len={len} h={h} t={t} frameC={frameC} /></group>;
  return <group position={pos} rotation={rot}><WindowBody o={o} len={len} h={h} t={t} frameC={frameC} hasSill={seg.y0 > 0} /></group>;
}

const Glass = ({ p, s }) => (
  <mesh position={p}><boxGeometry args={s} /><meshPhysicalMaterial color="#cfe8f3" transparent opacity={0.3} roughness={0.05} metalness={0.1} /></mesh>
);
const Handle = ({ x, y, z = 0.03, vertical }) => (
  <>
    {[z, -z].map((zz) => (
      <mesh key={zz} position={[x, y, zz]}><boxGeometry args={vertical ? [0.025, 0.45, 0.03] : [0.12, 0.02, 0.03]} /><meshStandardMaterial color="#a1a1aa" metalness={0.85} roughness={0.25} /></mesh>
    ))}
  </>
);

/** Ușă: toc + foaie (foi) după model. Coordonate locale: x în lungul peretelui, y în sus, centrul golului în origine. */
function DoorBody({ o, len, h, t, frameC }) {
  const style = o.style || "plina";
  const leafC = useJoinery(o.leaf, LEAF_COLORS, style === "intrare" ? "antracit" : "stejar");
  const fw = 0.05;
  const toc = (
    <>
      <B p={[0, h / 2 - fw / 2, 0]} s={[len, fw, t + 0.012]} c={frameC} />
      {[-1, 1].map((s) => <B key={s} p={[s * (len / 2 - fw / 2), 0, 0]} s={[fw, h, t + 0.012]} c={frameC} />)}
    </>
  );
  const lw = len - 2 * fw, lh = h - fw - 0.01, ly = -fw / 2 + 0.005;
  if (style === "glisanta") {
    const pw = lw / 2 + 0.04;
    return (
      <>
        {toc}
        {[-1, 1].map((s) => (
          <group key={s} position={[s * (lw / 4 - 0.02), ly, s * 0.022]}>
            <Glass p={[0, 0, 0]} s={[pw - 0.06, lh - 0.06, 0.012]} />
            <B p={[0, lh / 2 - 0.03, 0]} s={[pw, 0.06, 0.035]} c={frameC} m={0.4} />
            <B p={[0, -lh / 2 + 0.03, 0]} s={[pw, 0.06, 0.035]} c={frameC} m={0.4} />
            {[-1, 1].map((k) => <B key={k} p={[k * (pw / 2 - 0.03), 0, 0]} s={[0.06, lh, 0.035]} c={frameC} m={0.4} />)}
            <Handle x={-s * (pw / 2 - 0.08)} y={0} z={0.025} vertical />
          </group>
        ))}
      </>
    );
  }
  const leaves = style === "dubla" ? [[-lw / 4, lw / 2, 1], [lw / 4, lw / 2, -1]] : [[0, lw, o.flip ? -1 : 1]];
  const thick = style === "intrare" ? 0.07 : 0.04;
  return (
    <>
      {toc}
      {leaves.map(([x, w, hs], i) => (
        <group key={i} position={[x, ly, 0]}>
          <B s={[w - 0.004, lh, thick]} c={leafC} r={style === "intrare" ? 0.35 : 0.6} m={style === "intrare" ? 0.3 : 0} />
          {style === "geam" && <Glass p={[0, lh * 0.12, 0]} s={[w * 0.55, lh * 0.55, thick + 0.006]} />}
          {style === "panouri" && [lh * 0.22, -lh * 0.22].map((py) => [1, -1].map((sz) => (
            <B key={`${py}${sz}`} p={[0, py, sz * (thick / 2 + 0.004)]} s={[w * 0.68, lh * 0.36, 0.008]} c={leafC?.isMaterial ? leafC : lighten(leafC, 0.04)} />
          )))}
          {style === "dubla" && <Glass p={[0, lh * 0.12, 0]} s={[w * 0.5, lh * 0.55, thick + 0.006]} />}
          {style === "intrare"
            ? <Handle x={hs * (w / 2 - 0.1)} y={0.05} z={thick / 2 + 0.015} vertical />
            : <Handle x={hs * (w / 2 - 0.1)} y={1.0 - h / 2 - ly} z={thick / 2 + 0.012} />}
          {style === "intrare" && <Cyl p={[0, lh * 0.2, thick / 2 + 0.003]} rt={0.008} rb={0.008} h={0.01} c="#d4d4d8" />}
        </group>
      ))}
    </>
  );
}

/** Fereastră: toc + canate cu geam, montanți, mânere, pervaz. */
function WindowBody({ o, len, h, t, frameC, hasSill }) {
  const style = o.style || "c2";
  const n = { c1: 1, c2: 2, c3: 3, fix: 1, balcon: 1, mansarda: 1 }[style] || Math.max(1, Math.round(len / 0.7));
  const fw = style === "fix" ? 0.045 : 0.06;
  const d = Math.min(t * 0.6, 0.09);
  const iw = len - 2 * fw, ih = h - 2 * fw;
  const sw = iw / n;
  return (
    <>
      <B p={[0, h / 2 - fw / 2, 0]} s={[len, fw, d]} c={frameC} />
      <B p={[0, -h / 2 + fw / 2, 0]} s={[len, fw, d]} c={frameC} />
      {[-1, 1].map((s) => <B key={s} p={[s * (len / 2 - fw / 2), 0, 0]} s={[fw, h, d]} c={frameC} />)}
      {Array.from({ length: n }, (_, i) => {
        const cx = -iw / 2 + sw * (i + 0.5);
        const sf = style === "fix" ? 0 : 0.045;
        return (
          <group key={i} position={[cx, 0, 0]}>
            <Glass p={[0, 0, 0]} s={[sw - 2 * sf - 0.004, ih - 2 * sf - 0.004, 0.012]} />
            {sf > 0 && (
              <>
                <B p={[0, ih / 2 - sf / 2, 0]} s={[sw, sf, d * 0.8]} c={frameC} />
                <B p={[0, -ih / 2 + sf / 2, 0]} s={[sw, sf, d * 0.8]} c={frameC} />
                {[-1, 1].map((s) => <B key={s} p={[s * (sw / 2 - sf / 2), 0, 0]} s={[sf, ih, d * 0.8]} c={frameC} />)}
                <mesh position={[(i % 2 ? -1 : 1) * (sw / 2 - sf / 2), style === "balcon" ? -0.05 : 0, d * 0.4 + 0.015]}>
                  <boxGeometry args={[0.02, 0.12, 0.025]} /><meshStandardMaterial color="#d4d4d8" metalness={0.7} roughness={0.3} />
                </mesh>
              </>
            )}
            {style === "balcon" && <B p={[0, -ih / 2 + ih * 0.22, 0]} s={[sw - 0.08, ih * 0.44 - 0.06, 0.02]} c={frameC} />}
          </group>
        );
      })}
      {hasSill && <B p={[0, -h / 2 - 0.015, 0]} s={[len + 0.06, 0.03, t + 0.06]} c="#f1f5f9" />}
    </>
  );
}

function Wall({ w, openings, wallHeight, low, painting, selected, onPick, xray, cut }) {
  const L = wallLen(w);
  const segs = wallSegments(w, openings, wallHeight);
  return (
    <group>
      {segs.map((s, i) => (s.opening
        ? <OpeningFill key={i} w={w} seg={s} low={low} />
        : <WallSegment key={i} w={w} seg={s} L={L} low={low} painting={painting} selected={selected} onPick={onPick} xray={xray} cut={cut} />))}
    </group>
  );
}

// ------------------------------------------------------------------ pardoseli
function Floor({ room, selected, onPick, xray }) {
  const geo = useDisposable(() => {
    const shape = new THREE.Shape(room.points.map(([x, y]) => new THREE.Vector2(x * M, -y * M)));
    return new THREE.ShapeGeometry(shape);
  }, [JSON.stringify(room.points)]);
  const mat = useDisposable(() => {
    const m = surfaceMaterial(room.floor || "parchet_stejar", 100, 100, { side: THREE.DoubleSide });
    if (selected) { m.emissive = new THREE.Color("#0ea5e9"); m.emissiveIntensity = 0.12; }
    if (xray) xrayMat(m, 0.3);
    return m;
  }, [room.floor, MATERIALS[room.floor]?.rev, selected, xray]);
  return (
    <mesh geometry={geo} material={mat} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} receiveShadow
      onClick={(e) => { e.stopPropagation(); onPick({ type: "room", id: room.id }); }} />
  );
}

/** Tavan: o singură față, spre jos — se vede din interior (plimbare, secțiune), nu acoperă vederea de sus. */
function Ceiling({ room, height, selected, onPick }) {
  const geo = useDisposable(() => {
    const shape = new THREE.Shape(room.points.map(([x, y]) => new THREE.Vector2(x * M, y * M)));
    return new THREE.ShapeGeometry(shape);
  }, [JSON.stringify(room.points)]);
  const mat = useDisposable(() => {
    const m = surfaceMaterial(room.ceiling, 100, 100);
    if (selected) { m.emissive = new THREE.Color("#0ea5e9"); m.emissiveIntensity = 0.12; }
    return m;
  }, [room.ceiling, MATERIALS[room.ceiling]?.rev, selected]);
  return (
    <mesh geometry={geo} material={mat} rotation={[Math.PI / 2, 0, 0]} position={[0, height * M - 0.002, 0]} receiveShadow
      onClick={(e) => { e.stopPropagation(); onPick({ type: "room", id: room.id, ceiling: true }); }} />
  );
}

// ------------------------------------------------------------------ instalații (obiecte + trasee)
/** Material pe disciplină, partajat; `sel` = evidențiat. Fără transparență — se văd prin pereții în raze X. */
const instMats = new Map();
function instMat(color, sel) {
  const k = `${color}|${sel ? 1 : 0}`;
  if (!instMats.has(k)) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.15 });
    if (sel) { m.emissive = new THREE.Color("#0ea5e9"); m.emissiveIntensity = 0.6; }
    instMats.set(k, m);
  }
  return instMats.get(k);
}
const colorOf = (type) => DISCIPLINES[ELEMENT_TYPES[type]?.discipline]?.color || "#64748b";
const UP = new THREE.Vector3(0, 1, 0);

// instalațiile (aparate și trasee) apar în randarea foto doar cu „Cu instalații”
const NOT_IN_PHOTO = { photoHide: true };

function Fixture3D({ f, selected, onPick }) {
  const b = fixtureBox(f);
  const round = f.type === "coloana" || f.type === "sifon_pardoseala" || f.type === "scurgere";
  return (
    <mesh position={b.pos.map((v) => v * M)} rotation={[0, b.rotY, 0]} material={instMat(colorOf(f.type), selected)} userData={NOT_IN_PHOTO}
      onClick={(e) => { e.stopPropagation(); onPick({ type: "fixture", id: f.id }); }}>
      {round
        ? <cylinderGeometry args={[(b.size[0] / 2) * M, (b.size[0] / 2) * M, b.size[1] * M, 16]} />
        : <boxGeometry args={b.size.map((v) => v * M)} />}
    </mesh>
  );
}

function Run3D({ r, selected, onPick }) {
  const rad = Math.max(0.5, (+r.diameter || 2) / 2) * M;
  // tot traseul într-o singură geometrie (tuburi + coturi): un mesh per traseu, nu sute
  const geo = useMemo(() => {
    const segs = runSegments(r.points);
    const parts = [];
    segs.forEach((s, i) => {
      const dir = new THREE.Vector3(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]).normalize();
      const g = new THREE.CylinderGeometry(rad, rad, s.len * M, 10, 1, true);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir));
      g.translate(s.mid[0] * M, s.mid[1] * M, s.mid[2] * M);
      parts.push(g);
      if (i > 0) { const j = new THREE.SphereGeometry(rad, 10, 8); j.translate(s.a[0] * M, s.a[1] * M, s.a[2] * M); parts.push(j); }
    });
    if (!parts.length) return null;
    const out = mergeGeometries(parts.map((g) => g.toNonIndexed()), false);
    parts.forEach((g) => g.dispose());
    return out;
  }, [JSON.stringify(r.points), rad]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => geo?.dispose(), [geo]);
  const mat = instMat(colorOf(r.type), selected);
  if (!geo) return null;
  return <mesh geometry={geo} material={mat} castShadow userData={NOT_IN_PHOTO} onClick={(e) => { e.stopPropagation(); onPick({ type: "run", id: r.id }); }} />;
}

/** Straturile din vizualizare: ce poate ascunde utilizatorul ca să vadă o singură structură. */
export const VIEW_LAYERS = [
  { id: "walls", label: "Pereți, uși, ferestre" },
  { id: "floors", label: "Pardoseli" },
  { id: "furniture", label: "Mobilier", disc: ["mobilier"] },
  { id: "electric", label: "Electric", disc: ["electric"] },
  { id: "water", label: "Apă și canalizare", disc: ["apa", "canalizare"] },
  { id: "heating", label: "Încălzire", disc: ["incalzire"] },
  { id: "hvac", label: "Ventilație", disc: ["hvac"] },
  { id: "gas", label: "Gaz", disc: ["gaz"] },
  { id: "levels", label: "Alte etaje" },
];
const MEP_LAYERS = ["electric", "water", "heating", "hvac", "gas"];
export const LAYER_PRESETS = [
  { id: "all", label: "Tot", hide: [] },
  { id: "nofurn", label: "Fără mobilă", hide: ["furniture"] },
  { id: "structure", label: "Doar structura", hide: ["furniture", ...MEP_LAYERS, "levels"] },
  { id: "mep", label: "Doar instalațiile", hide: ["walls", "floors", "furniture", "levels"] },
];

/** Planul de tăiere global (toată scena); se scoate la oprire sau la demontare. */
function SectionClip({ plane }) {
  const gl = useThree((s) => s.gl);
  const key = plane ? `${plane.normal.join(",")}|${plane.constant}` : "";
  useEffect(() => {
    gl.clippingPlanes = plane ? [new THREE.Plane(new THREE.Vector3(...plane.normal), plane.constant)] : [];
    return () => { gl.clippingPlanes = []; };
  }, [gl, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/**
 * Semnele (Pin) se văd prin pereți, deci trebuie să prindă click-ul și când un perete e în fața lor:
 * le punem primele în lista de intersecții; click-ul lor oprește propagarea spre perete.
 */
function PinsFirst() {
  const setEvents = useThree((s) => s.setEvents);
  useEffect(() => {
    setEvents({ filter: (items) => [...items.filter((i) => i.object.userData?.pin), ...items.filter((i) => !i.object.userData?.pin)] });
  }, [setEvents]);
  return null;
}

/** Expunerea și intensitatea mediului de lumină, după presetarea de realism. */
function RealismGL({ preset }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = preset.exposure;
    scene.environmentIntensity = preset.envIntensity;
    invalidate();
  }, [gl, scene, invalidate, preset]);
  return null;
}

/** Comutatorul Standard / Realist, lângă Secțiune și Straturi. */
function RealismToggle({ mode, setMode }) {
  const on = mode === "realist";
  return (
    <button type="button" onClick={() => setMode(on ? "standard" : "realist")} data-testid="studio-realism"
      title={on ? "Vedere de lucru (mai rapidă)" : "Lumină caldă în camere, umbre moi și reflexii mai bogate"}
      aria-pressed={on}
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-medium shadow backdrop-blur ${on ? "bg-amber-500 text-slate-900 hover:bg-amber-400" : "bg-slate-900/75 text-white hover:bg-slate-900/90"}`}>
      <Sparkles className="h-3.5 w-3.5" /> Realist
    </button>
  );
}

function SectionMenu({ section, setSection, b, wallHeight }) {
  const [open, setOpen] = useState(false);
  const on = section.mode !== "off";
  const r = sectionRange(section.mode, b, wallHeight);
  const pos = sectionPos(section, b, wallHeight);
  const pick = (mode) => setSection(mode === "off" ? SECTION_OFF : { mode, pos: null, flip: false });
  return (
    <div className="flex flex-col items-end gap-1.5" data-testid="view3d-section">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-medium shadow backdrop-blur ${on ? "bg-amber-500 text-slate-900 hover:bg-amber-400" : "bg-slate-900/75 text-white hover:bg-slate-900/90"}`}>
        <Scissors className="h-3.5 w-3.5" /> Secțiune{on ? ` · ${SECTION_MODES.find((m) => m.id === section.mode)?.label}` : ""}
      </button>
      {open && (
        <div className="w-60 rounded-xl bg-white/95 p-2.5 text-slate-800 shadow-lg ring-1 ring-black/5 backdrop-blur">
          <div className="flex flex-wrap gap-1">
            {SECTION_MODES.map((m) => (
              <button key={m.id} type="button" onClick={() => pick(m.id)} data-testid={`section-mode-${m.id}`}
                className={`rounded-full px-2 py-0.5 ${section.mode === m.id ? "bg-slate-900 text-white" : "bg-slate-100 hover:bg-slate-200"}`}>{m.label}</button>
            ))}
          </div>
          {r && (
            <div className="mt-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-slate-500">
                <span>{section.mode === "h" ? "Înălțime tăietură" : "Poziție tăietură"}</span>
                <span className="font-medium text-slate-800">{(pos / 100).toFixed(2)} m</span>
              </div>
              <input type="range" min={r.min} max={r.max} step={1} value={pos} data-testid="section-pos"
                onChange={(e) => setSection({ ...section, pos: +e.target.value })} className="w-full accent-amber-500" />
              <button type="button" onClick={() => setSection({ ...section, flip: !section.flip })} data-testid="section-flip"
                className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 hover:bg-slate-200">
                <FlipHorizontal2 className="h-3 w-3" /> {section.mode === "h" ? (section.flip ? "Arată partea de sus" : "Arată partea de jos") : "Inversează partea"}
              </button>
              <p className="text-[11px] leading-snug text-slate-500">Pereții tăiați apar plini, iar cablurile și țevile din ei rămân vizibile.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function LayerMenu({ hidden, setHidden, counts }) {
  const [open, setOpen] = useState(false);
  const toggle = (id) => setHidden((h) => (h.includes(id) ? h.filter((x) => x !== id) : [...h, id]));
  const rows = VIEW_LAYERS.filter((l) => counts[l.id] !== 0);
  const preset = LAYER_PRESETS.find((p) => p.hide.length === hidden.length && p.hide.every((x) => hidden.includes(x)));
  return (
    <div className="flex flex-col items-end gap-1.5" data-testid="view3d-layers">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="inline-flex items-center gap-1.5 rounded-full bg-slate-900/75 px-3 py-1.5 font-medium text-white shadow backdrop-blur hover:bg-slate-900/90">
        <Layers className="h-3.5 w-3.5" /> Straturi{hidden.length ? ` · ${VIEW_LAYERS.length - hidden.length}/${VIEW_LAYERS.length}` : ""}
      </button>
      {open && (
        <div className="w-56 rounded-xl bg-white/95 p-2.5 text-slate-800 shadow-lg ring-1 ring-black/5 backdrop-blur">
          <div className="mb-2 flex flex-wrap gap-1">
            {LAYER_PRESETS.map((p) => (
              <button key={p.id} type="button" onClick={() => setHidden(p.hide)}
                className={`rounded-full px-2 py-0.5 ${preset?.id === p.id ? "bg-slate-900 text-white" : "bg-slate-100 hover:bg-slate-200"}`}>{p.label}</button>
            ))}
          </div>
          {rows.map((l) => (
            <label key={l.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 hover:bg-slate-100">
              <input type="checkbox" checked={!hidden.includes(l.id)} onChange={() => toggle(l.id)} className="accent-slate-900" />
              {l.disc && <span className="h-2 w-2 rounded-full" style={{ background: DISCIPLINES[l.disc[0]]?.color }} />}
              <span className="flex-1">{l.label}</span>
              {counts[l.id] != null && <span className="text-slate-400">{counts[l.id]}</span>}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

function Installations({ model, selection, onPick, plan }) {
  const isSel = (t, id) => selection?.type === t && selection.id === id;
  return (
    <group>
      {visible(model, "fixtures", plan).map((f) => <Fixture3D key={f.id} f={f} selected={isSel("fixture", f.id)} onPick={onPick} />)}
      {visible(model, "runs", plan).map((r) => <Run3D key={r.id} r={r} selected={isSel("run", r.id)} onPick={onPick} />)}
    </group>
  );
}

// ------------------------------------------------------------------ alte etaje (fantomă, needitabile)
const noRay = () => null;
function GhostLevel({ data, dy, wallHeight, opacity }) {
  const mat = useDisposable(() => new THREE.MeshStandardMaterial({ color: "#94a3b8", transparent: true, opacity, depthWrite: false }), [opacity]);
  const floorMat = useDisposable(() => new THREE.MeshStandardMaterial({ color: "#cbd5e1", transparent: true, opacity: opacity * 0.6, depthWrite: false, side: THREE.DoubleSide }), [opacity]);
  const floors = useDisposable(() => (data.rooms || []).filter((r) => (r.points || []).length >= 3)
    .map((r) => new THREE.ShapeGeometry(new THREE.Shape(r.points.map(([x, y]) => new THREE.Vector2(x * M, -y * M))))),
  [JSON.stringify((data.rooms || []).map((r) => r.points))]);
  const ops = data.openings || [];
  return (
    <group position={[0, dy * M, 0]}>
      {floors.map((g, i) => <mesh key={i} geometry={g} material={floorMat} rotation={[-Math.PI / 2, 0, 0]} raycast={noRay} />)}
      {(data.walls || []).map((w) => {
        const L = wallLen(w), t = w.thickness || 15;
        if (L < 1) return null;
        return wallSegments(w, ops, wallHeight).filter((s) => !s.opening).map((s, i) => {
          const len = s.b - s.a, h = s.y1 - s.y0;
          if (len <= 0.5 || h <= 0.5) return null;
          const mid = pointOnWall(w, (s.a + s.b) / 2);
          return (
            <mesh key={`${w.id}-${i}`} material={mat} raycast={noRay} position={[mid.x * M, ((s.y0 + s.y1) / 2) * M, mid.y * M]} rotation={[0, -wallAngle(w), 0]}>
              <boxGeometry args={[len * M, h * M, t * M]} />
            </mesh>
          );
        });
      })}
    </group>
  );
}

// ------------------------------------------------------------------ mobilier
const B = ({ p = [0, 0, 0], s, c, r = 0.7, m = 0, children, ...rest }) => (
  <mesh position={p} castShadow receiveShadow {...rest}>
    <boxGeometry args={s} />
    {children || (c?.isMaterial ? <primitive object={c} attach="material" /> : <meshStandardMaterial color={c} roughness={r} metalness={m} />)}
  </mesh>
);
const Cyl = ({ p, rt, rb, h, c, seg = 24, r = 0.6 }) => (
  <mesh position={p} castShadow receiveShadow>
    <cylinderGeometry args={[rt, rb, h, seg]} />
    <meshStandardMaterial color={c} roughness={r} />
  </mesh>
);

function lighten(c, k) { const x = new THREE.Color(c || "#999"); x.offsetHSL(0, 0, k); return `#${x.getHexString()}`; }

function Legs({ W, D, H, c, inset = 0.05, th = 0.04 }) {
  return [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
    <B key={i} p={[sx * (W / 2 - inset), H / 2, sz * (D / 2 - inset)]} s={[th, H, th]} c={c} />
  ));
}

function ProductFace({ url, W, H, D }) {
  const [tex, setTex] = useState(null);
  useEffect(() => {
    if (!url) return undefined;
    let alive = true, loaded = null;
    const l = new THREE.TextureLoader();
    l.setCrossOrigin("anonymous");
    l.load(url, (t) => { t.colorSpace = THREE.SRGBColorSpace; loaded = t; if (alive) setTex(t); }, undefined, () => {});
    return () => { alive = false; loaded?.dispose(); };
  }, [url]);
  if (!tex) return null;
  return (
    <mesh position={[0, H / 2, D / 2 + 0.002]}>
      <planeGeometry args={[W * 0.96, H * 0.96]} />
      <meshStandardMaterial map={tex} roughness={0.8} />
    </mesh>
  );
}

function FurnitureBody({ it, image }) {
  const W = it.w * M, D = it.d * M, H = it.h * M;
  const c = it.color || "#a1a1aa";
  switch (it.kind) {
    case "sofa":
    case "armchair": {
      const arm = Math.min(0.2, W * 0.12), seatH = Math.min(0.45, H * 0.5);
      return (
        <>
          <B p={[0, seatH / 2, 0.05]} s={[W - 2 * arm, seatH, D - 0.1]} c={lighten(c, 0.05)} r={0.95} />
          <B p={[0, H / 2, -D / 2 + 0.1]} s={[W, H, 0.2]} c={c} r={0.95} />
          <B p={[-W / 2 + arm / 2, (H * 0.72) / 2, 0]} s={[arm, H * 0.72, D]} c={c} r={0.95} />
          <B p={[W / 2 - arm / 2, (H * 0.72) / 2, 0]} s={[arm, H * 0.72, D]} c={c} r={0.95} />
        </>
      );
    }
    case "sofa_l": {
      const seatD = Math.min(0.95, D), arm = 0.18;
      return (
        <>
          <B p={[0, 0.21, -D / 2 + seatD / 2]} s={[W, 0.42, seatD]} c={lighten(c, 0.05)} r={0.95} />
          <B p={[W / 2 - 0.475, 0.21, seatD / 2]} s={[0.95, 0.42, D - seatD]} c={lighten(c, 0.05)} r={0.95} />
          <B p={[0, H / 2, -D / 2 + 0.1]} s={[W, H, 0.2]} c={c} r={0.95} />
          <B p={[-W / 2 + arm / 2, 0.31, -D / 2 + seatD / 2]} s={[arm, 0.62, seatD]} c={c} r={0.95} />
        </>
      );
    }
    case "bed":
    case "bed_single":
      return (
        <>
          <B p={[0, 0.15, 0]} s={[W, 0.3, D]} c={lighten(c, -0.35)} />
          <B p={[0, 0.4, 0.02]} s={[W - 0.04, 0.2, D - 0.06]} c="#f8fafc" r={0.95} />
          <B p={[0, 0.505, 0.15]} s={[W - 0.02, 0.03, D * 0.65]} c={c} r={0.95} />
          <B p={[0, 0.5, -D / 2 + 0.04]} s={[W, 1.0, 0.08]} c={lighten(c, -0.3)} />
          {(it.kind === "bed" ? [-W / 4, W / 4] : [0]).map((x) => (
            <B key={x} p={[x, 0.55, -D / 2 + 0.3]} s={[Math.min(0.6, W / 2 - 0.1), 0.12, 0.35]} c="#ffffff" r={1} />
          ))}
        </>
      );
    case "wardrobe":
    case "nightstand": {
      const doors = it.kind === "wardrobe" ? Math.max(2, Math.round(W / 0.5)) : 1;
      return (
        <>
          <B p={[0, H / 2, 0]} s={[W, H, D]} c={c} r={0.55} />
          {Array.from({ length: doors - 1 }, (_, i) => (
            <B key={i} p={[-W / 2 + ((i + 1) * W) / doors, H / 2, D / 2 + 0.002]} s={[0.006, H - 0.04, 0.004]} c="#57534e" />
          ))}
          {it.kind === "nightstand" && <B p={[0, H * 0.7, D / 2 + 0.002]} s={[W - 0.04, 0.006, 0.004]} c="#57534e" />}
          {Array.from({ length: doors }, (_, i) => (
            <B key={`h${i}`} p={[-W / 2 + ((i + 0.5) * W) / doors + (i % 2 ? -0.08 : 0.08) * (doors > 1 ? 1 : 0), it.kind === "wardrobe" ? 1.05 : H * 0.82, D / 2 + 0.012]} s={[0.015, it.kind === "wardrobe" ? 0.25 : 0.015, 0.02]} c="#a8a29e" m={0.7} r={0.3} />
          ))}
          <ProductFace url={image} W={W} H={H} D={D} />
        </>
      );
    }
    case "table":
    case "dining":
    case "desk":
      return (
        <>
          <B p={[0, H - 0.02, 0]} s={[W, 0.04, D]} c={c} r={0.5} />
          <Legs W={W} D={D} H={H - 0.04} c={lighten(c, -0.2)} />
        </>
      );
    case "chair":
      return (
        <>
          <B p={[0, 0.45, 0]} s={[W, 0.05, D]} c={c} />
          <B p={[0, 0.68, -D / 2 + 0.02]} s={[W, 0.45, 0.04]} c={c} />
          <Legs W={W} D={D} H={0.43} c="#27272a" inset={0.03} th={0.025} />
        </>
      );
    case "kitchen":
      return (
        <>
          <B p={[0, 0.44, -D / 2 + 0.3]} s={[W, 0.88, 0.58]} c={c} r={0.4} />
          <B p={[0, 0.9, -D / 2 + 0.31]} s={[W + 0.01, 0.04, 0.62]} c="#3f3f46" r={0.3} />
          <B p={[0, 1.85, -D / 2 + 0.18]} s={[W, 0.72, 0.35]} c={c} r={0.4} />
          {Array.from({ length: Math.max(1, Math.round(W / 0.6)) - 1 }, (_, i) => (
            <B key={i} p={[-W / 2 + ((i + 1) * W) / Math.round(W / 0.6), 0.44, -D / 2 + 0.592]} s={[0.006, 0.84, 0.004]} c="#71717a" />
          ))}
          <B p={[W * 0.15, 0.925, -D / 2 + 0.3]} s={[0.5, 0.01, 0.4]} c="#a1a1aa" m={0.8} r={0.3} />
        </>
      );
    case "island":
      return (
        <>
          <B p={[0, (H - 0.04) / 2, 0]} s={[W - 0.06, H - 0.04, D - 0.06]} c={c} r={0.4} />
          <B p={[0, H - 0.02, 0]} s={[W, 0.04, D]} c="#3f3f46" r={0.3} />
        </>
      );
    case "fridge":
    case "washer":
      return (
        <>
          <B p={[0, H / 2, 0]} s={[W, H, D]} c={c} r={0.3} m={0.2} />
          {it.kind === "fridge"
            ? <B p={[W / 2 - 0.06, H * 0.55, D / 2 + 0.02]} s={[0.02, 0.5, 0.03]} c="#71717a" m={0.8} r={0.3} />
            : (
              <mesh position={[0, H * 0.45, D / 2 + 0.005]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[W * 0.3, W * 0.3, 0.02, 32]} /><meshStandardMaterial color="#cbd5e1" roughness={0.2} />
              </mesh>
            )}
        </>
      );
    case "tv":
      return (
        <>
          <B p={[0, Math.min(H, 0.5) / 2, 0]} s={[W, Math.min(H, 0.5), D]} c={lighten(c, 0.25)} />
          <B p={[0, 0.5 + 0.38, -D / 2 + 0.06]} s={[Math.min(W * 0.8, 1.45), 0.82, 0.04]} c="#0a0a0a" r={0.2} />
        </>
      );
    case "shelf":
      return (
        <>
          <B p={[-W / 2 + 0.01, H / 2, 0]} s={[0.02, H, D]} c={c} />
          <B p={[W / 2 - 0.01, H / 2, 0]} s={[0.02, H, D]} c={c} />
          <B p={[0, H / 2, -D / 2 + 0.005]} s={[W, H, 0.01]} c={lighten(c, -0.1)} />
          {Array.from({ length: 5 }, (_, i) => <B key={i} p={[0, (i * H) / 4 + 0.01, 0]} s={[W, 0.02, D]} c={c} />)}
        </>
      );
    case "rug":
      return <B p={[0, 0.006, 0]} s={[W, 0.012, D]} c={c} r={1} />;
    case "plant":
      return (
        <>
          <Cyl p={[0, 0.17, 0]} rt={W * 0.4} rb={W * 0.3} h={0.34} c="#c2410c" />
          <mesh position={[0, 0.34 + (H - 0.34) / 2, 0]} castShadow>
            <sphereGeometry args={[Math.max(W, (H - 0.34)) * 0.45, 16, 12]} />
            <meshStandardMaterial color={c} roughness={0.9} />
          </mesh>
        </>
      );
    case "lamp":
      return (
        <>
          <Cyl p={[0, 0.015, 0]} rt={0.14} rb={0.15} h={0.03} c="#27272a" />
          <Cyl p={[0, H / 2, 0]} rt={0.012} rb={0.012} h={H} c="#27272a" seg={8} />
          <Cyl p={[0, H - 0.12, 0]} rt={0.12} rb={W / 2} h={0.26} c={c} r={0.9} />
          <pointLight position={[0, H - 0.2, 0]} intensity={0.6} distance={4} color="#ffd9a0" />
        </>
      );
    case "toilet":
      return (
        <>
          <B p={[0, 0.6, -D / 2 + 0.08]} s={[W * 0.95, 0.4, 0.16]} c={c} r={0.2} />
          <Cyl p={[0, 0.2, 0.06]} rt={W * 0.48} rb={W * 0.35} h={0.4} c={c} r={0.2} />
        </>
      );
    case "sink":
      return (
        <>
          <B p={[0, 0.4, 0]} s={[W, 0.6, D]} c={lighten(c, -0.25)} />
          <B p={[0, 0.78, 0]} s={[W, 0.12, D]} c={c} r={0.15} />
          <B p={[0, 0.98, -D / 2 + 0.02]} s={[Math.min(0.6, W), 0.6, 0.02]} c="#dbeafe" r={0.05} m={0.6} />
        </>
      );
    case "bathtub":
      return (
        <>
          <B p={[0, H / 2, 0]} s={[W, H, D]} c={c} r={0.2} />
          <B p={[0, H - 0.005, 0]} s={[W - 0.12, 0.012, D - 0.12]} c="#bfdbfe" r={0.05} />
        </>
      );
    case "shower":
      return (
        <>
          <B p={[0, 0.03, 0]} s={[W, 0.06, D]} c="#f8fafc" r={0.2} />
          <mesh position={[0, H / 2, 0]}>
            <boxGeometry args={[W, H, D]} />
            <meshPhysicalMaterial color="#e0f2fe" transparent opacity={0.18} roughness={0.05} />
          </mesh>
        </>
      );
    case "custom":
      return it.spec ? <ProductBody spec={it.spec} w={it.w} d={it.d} h={it.h} /> : <B p={[0, H / 2, 0]} s={[W, H, D]} c={c} />;
    default:
      return (
        <>
          <B p={[0, H / 2, 0]} s={[W, H, D]} c={c} />
          <ProductFace url={image} W={W} H={H} D={D} />
        </>
      );
  }
}

// Model GLB scalat exact la dimensiunile obiectului (lățime × adâncime × înălțime), cu forma simplă cât se încarcă.
function ModelBody({ url, it, image }) {
  const [obj, setObj] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setObj(null); setFailed(false);
    loadModel(url).then(({ root, box }) => {
      if (!alive) return;
      const s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
      const g = root.clone(true);
      g.position.set(-c.x, -box.min.y, -c.z);
      const holder = new THREE.Group();
      holder.add(g);
      holder.scale.set((it.w * M) / Math.max(s.x, 1e-6), (it.h * M) / Math.max(s.y, 1e-6), (it.d * M) / Math.max(s.z, 1e-6));
      setObj(holder);
    }).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [url, it.w, it.d, it.h]);
  if (!obj || failed) return <FurnitureBody it={it} image={image} />;
  return <primitive object={obj} />;
}

function Item({ it, selected, image, modelUrl, onDown }) {
  return (
    <group
      position={[it.x * M, (it.z || 0) * M, it.y * M]}
      rotation={[0, (-(it.rot || 0) * Math.PI) / 180, 0]}
      onPointerDown={onDown}
    >
      {modelUrl ? <ModelBody url={modelUrl} it={it} image={image} /> : <FurnitureBody it={it} image={image} />}
      {selected && (
        <mesh position={[0, (it.h * M) / 2, 0]}>
          <boxGeometry args={[it.w * M + 0.04, it.h * M + 0.04, it.d * M + 0.04]} />
          <meshBasicMaterial color="#0ea5e9" wireframe />
        </mesh>
      )}
    </group>
  );
}

// ------------------------------------------------------------------ zone de remediat și marcaje
const ZONE_COLOR = { fix: "#dc2626", limit: "#d97706", note: "#0284c7" };
const toScene = (at) => [at[0] * M, (at[2] || 0) * M, at[1] * M];

/** Halou pulsatoriu, vizibil și prin pereți (fără test de adâncime), ca să atragă privirea. */
function Halo({ color, phase }) {
  const ref = useRef(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const k = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 3 + phase);
    ref.current.scale.setScalar(0.85 + 0.35 * k);
    ref.current.material.opacity = 0.18 + 0.22 * k;
  });
  return (
    <mesh ref={ref} renderOrder={20} raycast={noRay}>
      <sphereGeometry args={[0.22, 20, 14]} />
      <meshBasicMaterial color={color} transparent opacity={0.3} depthWrite={false} depthTest={false} />
    </mesh>
  );
}

function Pin({ at, color, halo, phase = 0, onClick, title }) {
  const p = toScene(at);
  const click = (e) => { e.stopPropagation(); onClick?.(); };
  return (
    <group position={p}>
      {halo && <Halo color={color} phase={phase} />}
      <mesh position={[0, 0.25, 0]} raycast={noRay}>
        <cylinderGeometry args={[0.008, 0.008, 0.5, 6]} />
        <meshBasicMaterial color={color} />
      </mesh>
      <mesh position={[0, 0.52, 0]} onClick={click} renderOrder={21} userData={{ title, pin: true }}>
        <sphereGeometry args={[0.06, 16, 12]} />
        <meshBasicMaterial color={color} depthTest={false} transparent opacity={0.95} />
      </mesh>
    </group>
  );
}

/** Pata colorată a unei camere în harta de evaluare (deasupra pardoselii, nu prinde click-uri). */
function HealthTint({ room, level }) {
  const geo = useDisposable(() => new THREE.ShapeGeometry(new THREE.Shape(room.points.map(([x, y]) => new THREE.Vector2(x * M, -y * M)))), [JSON.stringify(room.points)]);
  return (
    <mesh geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]} raycast={noRay} renderOrder={5}>
      <meshBasicMaterial color={HEALTH_COLOR[level]} transparent opacity={level === "none" ? 0.18 : 0.38} depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  );
}

/** Harta pe camere + punctele de măsură ale evaluării arătate. */
function HealthMap({ health, onZone }) {
  return (
    <group>
      {health.rooms.map((x) => <HealthTint key={x.room.id} room={x.room} level={x.level} />)}
      {health.readings.map((r, i) => (
        <Pin key={r.id} at={r.at} color={HEALTH_COLOR[r.level]} halo={r.level !== "ok"} phase={i * 0.8}
          title={`${READING_KINDS[r.kind].label}: ${readingText(r)}`}
          onClick={() => onZone?.({ id: `h:${r.id}`, level: r.level, source: "evaluare", at: r.at, ref: null, reading: r.id })} />
      ))}
    </group>
  );
}

function Zones({ zones, flags, onZone, health }) {
  return (
    <group>
      {(zones || []).filter((z) => z.source !== "marcaj" && z.at && !(health && z.source === "evaluare")).map((z, i) => (
        <Pin key={z.id} at={z.at} color={ZONE_COLOR[z.level]} halo phase={i * 0.7} title={z.msg} onClick={() => onZone?.(z)} />
      ))}
      {(flags || []).map((f, i) => (
        <Pin key={f.id} at={f.at} color={ZONE_COLOR[f.kind] || ZONE_COLOR.note} halo={f.kind !== "note"} phase={i * 0.9} title={f.text}
          onClick={() => onZone?.({ id: `m:${f.id}`, level: f.kind, source: "marcaj", msg: f.text, at: f.at, ref: f.ref, flag: f.id })} />
      ))}
    </group>
  );
}

// ------------------------------------------------------------------ scenă
function Capture({ apiRef, center, rooms, span, model, wallHeight }) {
  const { gl, scene, camera, controls } = useThree();
  useEffect(() => {
    if (!apiRef) return undefined;
    apiRef.current = {
      capture: () => { gl.render(scene, camera); return gl.domElement.toDataURL("image/jpeg", 0.9); },
      // randare foto (path tracing) din poziția curentă a camerei; lămpile din camerele cu tavan/lumini
      pathTrace: async (opts = {}) => {
        const { pathTrace } = await import("./photoRender");
        const lamps = roomLights(model, wallHeight).map((l) => ({ ...l, x: l.x * M, y: l.y * M, z: l.z * M }));
        return pathTrace({ ...opts, scene, camera, lamps, center });
      },
      // cadru de fotograf: în cameră, la 1,6 m, unghi larg pe formatul ales, spre centrul camerei
      photoView: (roomId, hfov = 74, aspect = 16 / 9) => {
        const r = rooms.find((x) => x.id === roomId) || rooms[0];
        if (!r) return false;
        const [cx, cy] = centroid(r.points);
        let far = r.points[0], best = -1;
        r.points.forEach(([x, y]) => { const d = Math.hypot(x - cx, y - cy); if (d > best) { best = d; far = [x, y]; } });
        const px = cx + (far[0] - cx) * 0.85, py = cy + (far[1] - cy) * 0.85;
        camera.position.set(px * M, 1.6, py * M);
        const target = new THREE.Vector3(cx * M, 1.25, cy * M);
        if (camera.isPerspectiveCamera) {
          camera.fov = Math.min(80, (2 * Math.atan(Math.tan((hfov * Math.PI) / 360) / Math.max(aspect, camera.aspect)) * 180) / Math.PI);
          camera.updateProjectionMatrix();
        }
        if (controls) { controls.target.copy(target); controls.update(); } else camera.lookAt(target);
        return true;
      },
      resetFov: () => { if (camera.isPerspectiveCamera && camera.fov !== 50) { camera.fov = 50; camera.updateProjectionMatrix(); } },
      view: (kind, roomId) => {
        const target = new THREE.Vector3(center[0], 0.9, center[1]);
        if (kind === "top") camera.position.set(center[0], span * 1.4 + 3, center[1] + 0.01);
        else if (kind === "room") {
          const r = rooms.find((x) => x.id === roomId) || rooms[0];
          if (r) {
            const [cx, cy] = centroid(r.points);
            // stăm în colțul cel mai îndepărtat de centrul apartamentului, privim spre centrul camerei
            let far = r.points[0], best = -1;
            r.points.forEach(([x, y]) => { const d = Math.hypot(x - cx, y - cy); if (d > best) { best = d; far = [x, y]; } });
            const px = cx + (far[0] - cx) * 0.8, py = cy + (far[1] - cy) * 0.8;
            camera.position.set(px * M, 1.55, py * M);
            target.set(cx * M, 1.1, cy * M);
          }
        } else camera.position.set(center[0] + span * 0.7, span * 0.9 + 2, center[1] + span * 0.9 + 1);
        if (controls) { controls.target.copy(target); controls.update(); } else camera.lookAt(target);
      },
      // aduce camera aproape de un punct din model ([x, y, z] în cm), păstrând direcția din care privești
      focus: (at) => {
        if (!at) return;
        const t = new THREE.Vector3(at[0] * M, (at[2] || 0) * M, at[1] * M);
        const from = controls ? controls.target : t;
        const dir = camera.position.clone().sub(from);
        if (dir.lengthSq() < 1e-6) dir.set(1, 1, 1);
        dir.normalize();
        if (dir.y < 0.35) { dir.y = 0.35; dir.normalize(); }
        camera.position.copy(t).addScaledVector(dir, 3);
        if (controls) { controls.target.copy(t); controls.update(); } else camera.lookAt(t);
      },
    };
    return () => { if (apiRef) apiRef.current = null; };
  }, [apiRef, gl, scene, camera, controls, center, rooms, span, model, wallHeight]);
  return null;
}


// ------------------------------------------------------------------ tur virtual
const poseOfCamera = (camera) => {
  const d = new THREE.Vector3(); camera.getWorldDirection(d);
  return { x: camera.position.x / M, y: camera.position.z / M, z: camera.position.y / M, yaw: Math.atan2(d.z, d.x), pitch: Math.asin(Math.max(-1, Math.min(1, d.y))) };
};
const applyPose = (camera, p) => {
  camera.position.set(p.x * M, p.z * M, p.y * M);
  const c = Math.cos(p.pitch);
  camera.lookAt(camera.position.x + Math.cos(p.yaw) * c, camera.position.y + Math.sin(p.pitch), camera.position.z + Math.sin(p.yaw) * c);
};

/** Pornire plimbare: rămânem unde e camera dacă e deja la nivelul ochilor, altfel în mijlocul celei mai mari camere. */
function startPose(cur, rooms, bl) {
  if (cur.z < 300 && !collides(cur.x, cur.y, bl)) {
    // dacă privim spre un perete apropiat, ne întoarcem spre spațiul liber
    const yaw = freeRun(cur.x, cur.y, cur.yaw, bl, 120) < 120 ? openYaw(cur.x, cur.y, bl) : cur.yaw;
    return { ...cur, yaw, z: EYE, pitch: 0 };
  }
  const area = (pts) => Math.abs(pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
  const r = [...rooms].sort((a, b) => area(b.points) - area(a.points))[0];
  if (!r) return { ...cur, z: EYE, pitch: 0 };
  return { ...roomStart(r.points, bl), z: EYE, pitch: 0 };
}

function Walker({ walk, model, apiRef, moveRef, onPose, controlsOff }) {
  const { gl, camera, scene, controls } = useThree();
  const bl = useMemo(() => blockers(model), [model]);
  const pose = useRef(null);
  const anim = useRef(null);
  const goal = useRef(null);
  const keys = useRef({});
  const last = useRef(0);
  const rooms = model.rooms || [];

  // API comun (orbită și plimbare): poza curentă, mers lin la o poză, zoom
  useEffect(() => {
    if (!apiRef?.current) return;
    Object.assign(apiRef.current, {
      getPose: () => (walk && pose.current ? { ...pose.current } : poseOfCamera(camera)),
      goTo: (p, ms = 900) => { goal.current = null; anim.current = { from: walk && pose.current ? { ...pose.current } : poseOfCamera(camera), to: p, t0: performance.now(), ms }; },
      zoom: (k) => {
        if (walk) { camera.fov = Math.max(25, Math.min(90, camera.fov / k)); camera.updateProjectionMatrix(); return; }
        if (!controls) return;
        const off = camera.position.clone().sub(controls.target).multiplyScalar(1 / k);
        if (off.length() < 0.5) return;
        camera.position.copy(controls.target).add(off); controls.update();
      },
      roomAt: (x, y) => rooms.find((r) => pointInPolygon(x, y, r.points))?.name || "",
    });
  });

  useEffect(() => {
    if (walk) { pose.current = startPose(poseOfCamera(camera), rooms, bl); applyPose(camera, pose.current); }
    else {
      pose.current = null; goal.current = null;
      camera.fov = 50; camera.updateProjectionMatrix();
      if (controls) { const d = new THREE.Vector3(); camera.getWorldDirection(d); controls.target.copy(camera.position).addScaledVector(d, 2); controls.update(); }
    }
    controlsOff(walk);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walk]);

  // tastatură
  useEffect(() => {
    if (!walk) return undefined;
    const typing = (e) => /INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || "") || e.target?.isContentEditable;
    const dn = (e) => { if (typing(e)) return; keys.current[e.key.toLowerCase()] = true; keys.current.shift = e.shiftKey; if (/^arrow/.test(e.key.toLowerCase())) e.preventDefault(); };
    const up = (e) => { keys.current[e.key.toLowerCase()] = false; keys.current.shift = e.shiftKey; };
    window.addEventListener("keydown", dn); window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", dn); window.removeEventListener("keyup", up); keys.current = {}; };
  }, [walk]);

  // privire: tragi cu un deget/mouse-ul („apuci” imaginea); ciupit = zoom; atingere scurtă pe podea = mergi acolo
  useEffect(() => {
    if (!walk) return undefined;
    const el = gl.domElement;
    const pts = new Map();
    let down = null, pinch = 0;
    const onDown = (e) => {
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      el.setPointerCapture?.(e.pointerId);
      down = pts.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now(), moved: false } : null;
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); }
    };
    const onMove = (e) => {
      const prev = pts.get(e.pointerId);
      if (!prev || !pose.current) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) apiRef.current?.zoom(d / pinch);
        pinch = d; return;
      }
      const dx = e.clientX - prev[0], dy = e.clientY - prev[1];
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) down.moved = true;
      const k = (camera.fov / 50) * 0.0045;
      anim.current = null;
      pose.current.yaw -= dx * k;
      pose.current.pitch = Math.max(-1.2, Math.min(1.2, pose.current.pitch + dy * k));
    };
    const onUp = (e) => {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = 0;
      if (!down || down.moved || performance.now() - down.t > 350) { down = null; return; }
      down = null;
      const r = el.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera({ x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 }, camera);
      const hit = ray.intersectObjects(scene.children, true).find((h) => h.object.visible !== false);
      if (hit && hit.point.y < 0.3) { anim.current = null; goal.current = [hit.point.x / M, hit.point.z / M]; }
    };
    const onWheel = (e) => { e.preventDefault(); apiRef.current?.zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1); };
    el.addEventListener("pointerdown", onDown); el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp); el.addEventListener("pointercancel", onUp);
    el.addEventListener("wheel", onWheel, { passive: false });
    const ta = el.style.touchAction; el.style.touchAction = "none";
    return () => {
      el.removeEventListener("pointerdown", onDown); el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp); el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("wheel", onWheel); el.style.touchAction = ta;
    };
  }, [walk, gl, camera, scene, apiRef]);

  useFrame((_, dt0) => {
    const dt = Math.min(dt0, 0.1);
    const now = performance.now();
    if (anim.current) {
      const a = anim.current; const t = Math.min(1, (now - a.t0) / a.ms);
      const p = lerpPose(a.from, a.to, t);
      if (walk) pose.current = p; else applyPose(camera, p);
      if (t >= 1) {
        anim.current = null;
        if (!walk && controls) { const d = new THREE.Vector3(); camera.getWorldDirection(d); controls.target.copy(camera.position).addScaledVector(d, 2); controls.update(); }
      }
      if (!walk) return;
    }
    if (!walk || !pose.current) return;
    const p = pose.current, k = keys.current, mv = moveRef?.current || { x: 0, y: 0 };
    let f = (k.w || k.arrowup ? 1 : 0) - (k.s || k.arrowdown ? 1 : 0) + (-mv.y || 0);
    let sd = (k.d ? 1 : 0) - (k.a ? 1 : 0);
    p.yaw += ((k.arrowright || k.e ? 1 : 0) - (k.arrowleft || k.q ? 1 : 0) + (mv.x || 0)) * 1.8 * dt;
    if (goal.current && (f || sd)) goal.current = null;
    const speed = (k.shift ? 260 : 130) * dt;
    let dx = 0, dy = 0;
    if (goal.current) {
      const [gx, gy] = goal.current; const d = Math.hypot(gx - p.x, gy - p.y);
      if (d < 8) goal.current = null;
      else {
        const want = Math.atan2(gy - p.y, gx - p.x);
        let da = want - p.yaw; da = Math.atan2(Math.sin(da), Math.cos(da));
        p.yaw += da * Math.min(1, dt * 4);
        const s = Math.min(d, speed * 1.4); dx = Math.cos(want) * s; dy = Math.sin(want) * s;
      }
    } else if (f || sd) {
      const n = Math.max(1, Math.hypot(f, sd)); f /= n; sd /= n;
      dx = (Math.cos(p.yaw) * f - Math.sin(p.yaw) * sd) * speed;
      dy = (Math.sin(p.yaw) * f + Math.cos(p.yaw) * sd) * speed;
    }
    if (dx || dy) {
      const [nx, ny] = step(p.x, p.y, dx, dy, bl);
      if (goal.current && Math.hypot(nx - p.x, ny - p.y) < 0.05) goal.current = null; // blocat de un obstacol
      p.x = nx; p.y = ny;
    }
    applyPose(camera, p);
    if (onPose && now - last.current > 100) { last.current = now; onPose({ x: p.x, y: p.y, yaw: p.yaw }); }
  });
  return null;
}

export default function View3D({
  model, setModel, checkpoint, selection, setSelection, lowWalls, paint, onPaint, apiRef, products, readOnly,
  walk = false, moveRef, onPose, xray = false, plan = null, zones = null, flags = null, pinMode = null, onPin, onZone, health = null, autoRotate = false,
  layerMenu = true, hideLayers = null, sectionMenu = true, section: sectionIn = null, realism: realismIn = null,
}) {
  // realism: preferința utilizatorului (ținută local); `realism` o impune din afară (ex. prezentarea)
  const [realismMode, setRealismMode] = useState(() => {
    try { return localStorage.getItem("studio-realism") || "standard"; } catch { return "standard"; }
  });
  const mode = realismIn || realismMode;
  const setMode = (m) => { setRealismMode(m); try { localStorage.setItem("studio-realism", m); } catch { /* fără stocare */ } };
  const preset = realismOf(mode);
  // straturi ascunse doar în vizualizare (nu se salvează în model); hideLayers le impune din afară (ex. prezentarea)
  const [hidden, setHidden] = useState(hideLayers || []);
  const hideKey = JSON.stringify(hideLayers || []);
  useEffect(() => { setHidden(JSON.parse(hideKey)); }, [hideKey]);
  const show = (id) => !hidden.includes(id);
  const viewModel = useMemo(() => {
    const off = VIEW_LAYERS.filter((l) => l.disc && hidden.includes(l.id)).flatMap((l) => l.disc);
    return off.length ? { ...model, layers: { ...(model.layers || {}), ...Object.fromEntries(off.map((d) => [d, false])) } } : model;
  }, [model, hidden]);
  const layerCounts = useMemo(() => {
    const els = [...(model.fixtures || []).map((e) => disciplineOf("fixtures", e)), ...(model.runs || []).map((e) => disciplineOf("runs", e))];
    const c = { walls: (model.walls || []).length, floors: (model.rooms || []).length, levels: (model.levels || []).length };
    for (const l of VIEW_LAYERS) if (l.disc && l.id !== "furniture") c[l.id] = els.filter((d) => l.disc.includes(d)).length;
    c.furniture = (model.items || []).length + els.filter((d) => d === "mobilier").length;
    return c;
  }, [model]);
  // secțiunea: doar în vizualizare; `section` o impune din afară (ex. un pas din prezentare)
  const sectionKey = JSON.stringify(sectionIn || SECTION_OFF);
  const [section, setSection] = useState(sectionIn || SECTION_OFF);
  useEffect(() => { setSection(JSON.parse(sectionKey)); }, [sectionKey]);
  const pinDown = useRef(null);
  const [orbitOff, setOrbitOff] = useState(false);
  const walls = model.walls || [];
  const openings = model.openings || [];
  const rooms = model.rooms || [];
  const items = model.items || [];
  const wallHeight = model.settings?.wall_height || 260;
  // materialele din poză ale proiectului intră în catalog înainte de randarea suprafețelor
  useMemo(() => registerCustom(MATERIALS, model.materials), [model.materials]);
  const b = bounds(model);
  const center = [((b.minX + b.maxX) / 2) * M, ((b.minY + b.maxY) / 2) * M];
  const span = Math.max(4, (b.maxX - b.minX) * M, (b.maxY - b.minY) * M);
  const [dragId, setDragId] = useState(null);
  const dragStart = useRef(null);
  const cutPlane = sectionPlane(section, b, wallHeight, M);
  const cut = !!cutPlane;
  const imageOf = (pid) => (pid ? (products || []).find((p) => p.id === pid)?.image_url : null);
  // modelul curent al produsului are prioritate (partenerul îl poate înlocui), apoi cel salvat pe obiect
  const modelOf = (it) => (it.product_id ? (products || []).find((p) => p.id === it.product_id)?.model_url : null) || it.model || null;
  // umbrele de contact se calculează o dată; se refac când se mută pereți sau mobilier (nu la fiecare cadru)
  const shadowKey = useMemo(() => (preset.contact ? JSON.stringify([walls.length, items.map((i) => [i.x, i.y, i.rotation, i.product_id])]) : ""), [preset, walls, items]);
  const lights = useMemo(() => (preset.roomLights && !walk ? roomLights(model, wallHeight) : []), [preset, model, wallHeight, walk]);

  const pick = (sel) => {
    if (walk || pinMode) return;
    if (paint && sel.type === "wall" && sel.side) { onPaint?.({ wall: sel.id, side: sel.side }); return; }
    if (paint && sel.type === "room") { onPaint?.({ room: sel.id }); return; }
    setSelection({ type: sel.type, id: sel.id });
  };

  const onGroundMove = (e) => {
    if (!dragId) return;
    e.stopPropagation();
    const x = e.point.x / M, y = e.point.z / M;
    const st = dragStart.current;
    if (!st.moved) { checkpoint(st.model); st.moved = true; }
    const it0 = st.model.items.find((i) => i.id === dragId);
    let nx = { ...it0, x: Math.round(it0.x + (x - st.x)), y: Math.round(it0.y + (y - st.y)) };
    if (!e.shiftKey) nx = hugWall(nx, st.model.walls);
    setModel({ ...st.model, items: st.model.items.map((i) => (i.id === dragId ? nx : i)) }, false);
  };
  const endDrag = () => { setDragId(null); dragStart.current = null; };

  return (
    <div className="relative h-full w-full">
    {(layerMenu || sectionMenu) && (
      <div className="absolute right-3 top-3 z-10 flex items-start gap-1.5 text-xs" onPointerDown={(e) => e.stopPropagation()}>
        {!realismIn && <RealismToggle mode={mode} setMode={setMode} />}
        {sectionMenu && <SectionMenu section={section} setSection={setSection} b={b} wallHeight={wallHeight} />}
        {layerMenu && <LayerMenu hidden={hidden} setHidden={setHidden} counts={layerCounts} />}
      </div>
    )}
    <Canvas
      shadows={{ type: THREE.PCFShadowMap }}
      dpr={[1, 2]}
      gl={{ preserveDrawingBuffer: true, antialias: true }}
      camera={{ position: [center[0] + span * 0.7, span * 0.9 + 2, center[1] + span * 0.9 + 1], fov: 50, near: 0.05, far: 500 }}
      onPointerMissed={() => !paint && !walk && !pinMode && setSelection(null)}
      onPointerUp={endDrag}
      data-testid="studio-view3d"
    >
      <color attach="background" args={["#eceae6"]} />
      <fog attach="fog" args={["#eceae6", span * 2.5, span * 6]} />
      {/* lumină de studio generată local (fără fișiere HDR): reflexii moi pe materiale */}
      <RealismGL preset={preset} />
      <PinsFirst />
      <Environment key={preset.envRes} resolution={preset.envRes} frames={1}>
        <Lightformer form="rect" intensity={2.2} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[12, 12, 1]} />
        <Lightformer form="rect" intensity={1.2} color="#fff1dc" position={[-8, 3, 2]} rotation-y={Math.PI / 2} scale={[10, 4, 1]} />
        <Lightformer form="rect" intensity={0.8} color="#dbe7ff" position={[8, 3, -2]} rotation-y={-Math.PI / 2} scale={[10, 4, 1]} />
        {preset.roomLights && <>
          {/* „ferestre” calde și un inel jos: reflexii mai bogate pe lemn, sticlă și metal */}
          <Lightformer form="rect" intensity={1.6} color="#ffe4bf" position={[0, 2.5, 9]} scale={[8, 2.5, 1]} />
          <Lightformer form="ring" intensity={0.6} color="#fff6ea" position={[0, -2, 0]} rotation-x={-Math.PI / 2} scale={6} />
        </>}
      </Environment>
      <hemisphereLight args={["#fffaf2", "#bfb4a6", preset.hemi]} />
      <directionalLight
        key={preset.shadowMap}
        position={[center[0] + 6, 12, center[1] + 4]} intensity={preset.sun} color="#fff4e2" castShadow={!cut}
        shadow-mapSize={[preset.shadowMap, preset.shadowMap]} shadow-camera-left={-span} shadow-camera-right={span}
        shadow-camera-top={span} shadow-camera-bottom={-span} shadow-bias={-0.0005} shadow-normalBias={0.02}
        shadow-radius={preset.shadowRadius} shadow-blurSamples={16}
      />
      {lights.map((l) => (
        <pointLight key={l.id} position={[l.x * M, l.z * M, l.y * M]} color={l.color} intensity={l.intensity} distance={l.distance * M} decay={2} />
      ))}
      {preset.contact && !cut && (
        <ContactShadows position={[center[0], 0.003, center[1]]} scale={span * 1.6} resolution={1024} opacity={0.5} blur={2} far={1.2} frames={1} key={shadowKey} />
      )}
      <OrbitControls makeDefault target={[center[0], 0.8, center[1]]} enabled={!dragId && !orbitOff} autoRotate={autoRotate} autoRotateSpeed={0.5} maxPolarAngle={Math.PI / 2 - 0.02} minDistance={0.5} maxDistance={span * 4} />
      <SectionClip plane={cutPlane} />
      <Capture apiRef={apiRef} center={center} rooms={rooms} span={span} model={model} wallHeight={wallHeight} />
      <Walker walk={walk} model={model} apiRef={apiRef} moveRef={moveRef} onPose={onPose} controlsOff={setOrbitOff} />

      <Zones zones={zones} flags={flags} onZone={pinMode ? null : onZone} health={health} />
      {health && <HealthMap health={health} onZone={pinMode ? null : onZone} />}
      {/* în modul marcaj, primul obiect atins (cel mai apropiat) dă punctul; un click fără tragere îl pune */}
      <group
        onPointerDown={pinMode ? (e) => { e.stopPropagation(); pinDown.current = { p: e.point.clone(), x: e.clientX, y: e.clientY }; } : undefined}
        onPointerUp={pinMode ? (e) => {
          e.stopPropagation();
          const d = pinDown.current; pinDown.current = null;
          if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;
          onPin?.([d.p.x / M, d.p.z / M, Math.max(0, d.p.y / M)]);
        } : undefined}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center[0], -0.05, center[1]]} receiveShadow onPointerMove={onGroundMove}>
        <planeGeometry args={[span * 6, span * 6]} />
        <meshStandardMaterial color="#dcd8d1" roughness={1} />
      </mesh>
      {/* plan invizibil la nivelul podelei, pentru tragere și peste podele */}
      {dragId && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center[0], 0.01, center[1]]} onPointerMove={onGroundMove} visible={false}>
          <planeGeometry args={[span * 6, span * 6]} />
        </mesh>
      )}

      {show("levels") && (model.levels || []).map((l) => {
        const dy = (l.elev || 0) - (model.level?.elev || 0);
        if (walk && dy > 0) return null; // în plimbare nu te uiți prin tavan
        return <GhostLevel key={l.id} data={l} dy={dy} wallHeight={wallHeight} opacity={dy < 0 ? 0.35 : 0.1} />;
      })}
      {show("floors") && rooms.map((r) => <Floor key={r.id} room={r} selected={selection?.type === "room" && selection.id === r.id} onPick={pick} xray={xray} />)}
      {show("floors") && !lowWalls && !xray && rooms.filter((r) => r.ceiling && (r.points || []).length >= 3).map((r) => (
        <Ceiling key={r.id} room={r} height={wallHeight} selected={selection?.type === "room" && selection.id === r.id} onPick={pick} />
      ))}
      {show("walls") && walls.map((w) => (
        <Wall key={w.id} w={w} openings={openings} wallHeight={wallHeight} low={lowWalls} painting={paint}
          selected={selection?.type === "wall" && selection.id === w.id} onPick={pick} xray={xray} cut={cut} />
      ))}
      <Installations model={viewModel} selection={selection} onPick={pick} plan={plan} />
      {show("furniture") && items.map((it) => (
        <Item key={it.id} it={it} image={imageOf(it.product_id)} modelUrl={modelOf(it)} selected={selection?.type === "item" && selection.id === it.id}
          onDown={(e) => {
            if (pinMode) return;
            e.stopPropagation();
            if (paint || walk) return;
            setSelection({ type: "item", id: it.id });
            if (readOnly || it.locked) return;
            dragStart.current = { x: e.point.x / M, y: e.point.z / M, model, moved: false };
            setDragId(it.id);
          }} />
      ))}
      </group>
    </Canvas>
    </div>
  );
}
