/**
 * Desfășurata unui perete (fața A, B, C, D… a camerei), cotată și editabilă.
 * Coordonate: u de la colțul stâng (privind peretele din cameră), z de la pardoseală; în SVG y = H − z.
 * Fixture-urile au z = marginea de jos (ca mobilierul). Ce se desenează aici ajunge în același model
 * ca planul: punctele se prind de perete (wall/offset/side), traseele primesc puncte 3D în grosimea peretelui.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DISCIPLINES, ELEMENT_TYPES, makeFixture, makeRun, visible } from "./model/schema";
import { roomFaces, faceContents, faceOffset, faceToWorld, installZones, inZone, placeOnWall } from "./model/geometry";

const M = { l: 110, r: 50, t: 40, b: 90 }; // margini pentru cote, în cm de desen
const fmt = (cm) => (Math.abs(cm) >= 100 ? `${(cm / 100).toFixed(2)} m` : `${Math.round(cm)} cm`);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Camera de pornire: cea selectată, cea a fixture-ului selectat, altfel prima. */
function pickRoom(model, selection) {
  if (selection?.type === "room") return selection.id;
  if (selection?.type === "fixture") {
    const f = (model.fixtures || []).find((x) => x.id === selection.id);
    if (f?.room) return f.room;
  }
  return model.rooms?.[0]?.id || null;
}

export default function Elevation({ model, setModel, checkpoint, selection, setSelection, readOnly, tool, setTool, placing }) {
  const [roomId, setRoomId] = useState(() => pickRoom(model, selection));
  const [idx, setIdx] = useState(0);
  const [draft, setDraft] = useState(null); // traseu în desen: [[u,z], ...]
  const [hover, setHover] = useState(null);
  const [box, setBox] = useState({ w: 800, h: 500 });
  const wrapRef = useRef(null);
  const svgRef = useRef(null);
  const drag = useRef(null);

  // selecția unei camere în plan schimbă camera desfășurată
  useEffect(() => {
    if (selection?.type === "room" && selection.id !== roomId) { setRoomId(selection.id); setIdx(0); }
  }, [selection, roomId]);
  useEffect(() => {
    if (!model.rooms?.some((r) => r.id === roomId)) setRoomId(model.rooms?.[0]?.id || null);
  }, [model.rooms, roomId]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width || 800, h: e.contentRect.height || 500 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const room = (model.rooms || []).find((r) => r.id === roomId);
  const faces = useMemo(() => (room ? roomFaces(model, room) : []), [model, room]);
  const face = faces[Math.min(idx, faces.length - 1)] || null;
  const wall = face?.wall ? model.walls.find((w) => w.id === face.wall) : null;
  const H = +wall?.height || +model.settings?.wall_height || 260;
  const len = face?.len || 0;
  const contents = useMemo(() => {
    if (!face) return null;
    const vis = { ...model, fixtures: visible(model, "fixtures"), runs: visible(model, "runs"), items: visible(model, "items") };
    return faceContents(vis, face);
  }, [model, face]);
  const zones = useMemo(() => (face && contents ? installZones(face, H, contents) : []), [face, H, contents]);

  const vbW = len + M.l + M.r, vbH = H + M.t + M.b;
  const k = Math.max(vbW / Math.max(1, box.w), vbH / Math.max(1, box.h)); // cm de desen pe pixel
  const fs = 11 * k;
  const Y = (z) => H - z;

  const toFace = useCallback((e) => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!ctm) return { u: 0, z: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    return { u: p.x, z: H - p.y };
  }, [H]);

  const placingFixture = !readOnly && tool === "place" && placing?.fixture;
  const placingRun = !readOnly && tool === "place" && placing?.run;
  const fixtureDef = placingFixture ? ELEMENT_TYPES[placing.fixture] : null;

  /** Punct de traseu: ortogonal față de punctul anterior (Shift = liber), rotunjit la 1 cm, în perete. */
  const snapRun = (p, prev, free) => {
    let u = clamp(Math.round(p.u), 0, len), z = clamp(Math.round(p.z), 0, H);
    if (prev && !free) { if (Math.abs(u - prev[0]) > Math.abs(z - prev[1])) z = prev[1]; else u = prev[0]; }
    return [u, z];
  };

  const finishRun = useCallback(() => {
    if (draft && draft.length >= 2 && placing?.run && face?.wall) {
      const pts = draft.map(([u, z]) => faceToWorld(model, face, u, z, 3));
      const r = makeRun(placing.run, pts, { wall: face.wall });
      checkpoint();
      setModel({ ...model, runs: [...(model.runs || []), r] }, false);
      setSelection({ type: "run", id: r.id });
    }
    setDraft(null);
  }, [draft, placing, face, model, checkpoint, setModel, setSelection]);

  useEffect(() => { setDraft(null); }, [placing, tool, idx, roomId]);
  useEffect(() => {
    const onKey = (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
      if (draft && (e.key === "Enter" || e.key === "Escape")) { e.stopPropagation(); finishRun(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [draft, finishRun]);

  const onDown = (e) => {
    if (e.button !== 0 || !face?.wall) return;
    const p = toFace(e);
    if (placingFixture) {
      if (fixtureDef.mount !== "wall") return;
      const d = fixtureDef.defaults || {};
      const u = clamp(Math.round(p.u), 0, len);
      const z = clamp(Math.round(p.z - (d.h || 8) / 2), 0, H - (d.h || 8));
      const f = placeOnWall(makeFixture(placing.fixture, 0, 0, { wall: face.wall, offset: Math.round(faceOffset(face, u)), side: face.side, z, room: room.id }), wall);
      checkpoint();
      setModel({ ...model, fixtures: [...(model.fixtures || []), f] }, false);
      setSelection({ type: "fixture", id: f.id });
      return;
    }
    if (placingRun) {
      const q = snapRun(p, draft?.at(-1), e.shiftKey);
      const last = draft?.at(-1);
      if (last && Math.hypot(q[0] - last[0], q[1] - last[1]) < 2) { finishRun(); return; }
      setDraft([...(draft || []), q]);
      return;
    }
    setSelection(null);
  };

  const startDrag = (e, f) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setSelection({ type: "fixture", id: f.el.id });
    if (readOnly || tool !== "select" || f.el.locked) return;
    const p = toFace(e);
    drag.current = { id: f.el.id, du: p.u - f.u, dz: p.z - f.z, model, moved: false, h: +f.el.h || 8 };
    svgRef.current?.setPointerCapture?.(e.pointerId);
  };

  const onMove = (e) => {
    const p = toFace(e);
    const d = drag.current;
    if (d) {
      const u = clamp(Math.round(p.u - d.du), 0, len);
      const z = clamp(Math.round(p.z - d.dz), 0, H - d.h);
      if (!d.moved) { checkpoint(d.model); d.moved = true; }
      const m0 = d.model;
      setModel({ ...m0, fixtures: m0.fixtures.map((x) => (x.id === d.id ? { ...x, offset: Math.round(faceOffset(face, u)), z } : x)) }, false);
      return;
    }
    if (placingFixture || placingRun) setHover(p); else if (hover) setHover(null);
  };
  const onUp = () => { drag.current = null; };

  if (!model.rooms?.length) {
    return <div className="flex h-full items-center justify-center p-6 text-center text-sm text-slate-500">Desenează întâi o cameră în plan. Desfășuratele se fac pe pereții fiecărei camere.</div>;
  }

  // ---------------------------------------------------------------- cote
  const dimH = (u0, u1, y, txt, color = "#475569") => (
    <g key={`h${u0}-${u1}-${y}`} stroke={color} strokeWidth={k}>
      <line x1={u0} y1={y} x2={u1} y2={y} />
      <line x1={u0} y1={y - fs * 0.4} x2={u0} y2={y + fs * 0.4} />
      <line x1={u1} y1={y - fs * 0.4} x2={u1} y2={y + fs * 0.4} />
      {Math.abs(u1 - u0) > fs * 2.2 && <text x={(u0 + u1) / 2} y={y - fs * 0.35} textAnchor="middle" fontSize={fs} fill={color} stroke="#fff" strokeWidth={fs * 0.25} paintOrder="stroke">{txt ?? fmt(Math.abs(u1 - u0))}</text>}
    </g>
  );
  const dimV = (x, z0, z1, txt, color = "#475569", left = true) => (
    <g key={`v${x}-${z0}-${z1}`} stroke={color} strokeWidth={k}>
      <line x1={x} y1={Y(z0)} x2={x} y2={Y(z1)} />
      <line x1={x - fs * 0.4} y1={Y(z0)} x2={x + fs * 0.4} y2={Y(z0)} />
      <line x1={x - fs * 0.4} y1={Y(z1)} x2={x + fs * 0.4} y2={Y(z1)} />
      {Math.abs(z1 - z0) > fs * 1.2 && <text x={x + (left ? -fs * 0.4 : fs * 0.4)} y={Y((z0 + z1) / 2) + fs * 0.35} textAnchor={left ? "end" : "start"} fontSize={fs} fill={color} stroke="#fff" strokeWidth={fs * 0.25} paintOrder="stroke">{txt ?? fmt(Math.abs(z1 - z0))}</text>}
    </g>
  );

  const c = contents || { openings: [], fixtures: [], runs: [], items: [] };
  // lanțul de cote de jos: colțuri, marginile golurilor, axele punctelor
  const stops = [...new Set([0, len, ...c.openings.flatMap((o) => [o.u - o.w / 2, o.u + o.w / 2]), ...c.fixtures.map((f) => f.u)]
    .map((v) => Math.round(clamp(v, 0, len))))].sort((a, b) => a - b);
  const chain = stops.slice(1).map((v, i) => dimH(stops[i], v, H + 30));

  const outOfZone = (f) => ELEMENT_TYPES[f.el.type]?.recessed && !inZone(zones, f.u, f.z + (+f.el.h || 8) / 2);
  const runOut = (r) => r.pts.slice(1).some((p, i) => !inZone(zones, (p[0] + r.pts[i][0]) / 2, (p[1] + r.pts[i][1]) / 2));
  const warnings = c.fixtures.filter(outOfZone).length + c.runs.filter(runOut).length;

  // repere pentru punctul selectat: până la cel mai apropiat colț/gol pe orizontală, pardoseală și tavan pe verticală
  const selF = selection?.type === "fixture" ? c.fixtures.find((f) => f.el.id === selection.id) : null;
  let refs = null;
  if (selF) {
    const edges = [0, len, ...c.openings.flatMap((o) => [o.u - o.w / 2, o.u + o.w / 2])];
    const w2 = (+selF.el.w || 8) / 2, h = +selF.el.h || 8;
    const left = Math.max(...edges.filter((v) => v <= selF.u - w2 + 0.5));
    const right = Math.min(...edges.filter((v) => v >= selF.u + w2 - 0.5));
    const zc = selF.z + h / 2;
    refs = (
      <g pointerEvents="none">
        {selF.u - w2 - left > 1 && dimH(left, selF.u - w2, Y(zc), null, "#ea580c")}
        {right - selF.u - w2 > 1 && dimH(selF.u + w2, right, Y(zc), null, "#ea580c")}
        {selF.z > 1 && dimV(selF.u, 0, selF.z, `${Math.round(selF.z)} cm`, "#ea580c", false)}
        {H - selF.z - h > 1 && dimV(selF.u, selF.z + h, H, null, "#ea580c", false)}
      </g>
    );
  }

  // previzualizare la plasare
  let ghost = null;
  if (hover && placingFixture && fixtureDef?.mount === "wall") {
    const d = fixtureDef.defaults || {};
    const w = Math.max(+d.w || 8, 6), h = Math.max(+d.h || 8, 6);
    const u = clamp(Math.round(hover.u), 0, len), z = clamp(Math.round(hover.z - h / 2), 0, H - h);
    ghost = <rect x={u - w / 2} y={Y(z + h)} width={w} height={h} fill="#0ea5e9" fillOpacity="0.3" stroke="#0ea5e9" strokeWidth={k} pointerEvents="none" />;
  }
  if (placingRun && (draft || hover)) {
    const pts = [...(draft || [])];
    if (hover) pts.push(snapRun(hover, draft?.at(-1), false));
    const color = DISCIPLINES[ELEMENT_TYPES[placing.run]?.discipline]?.color || "#0ea5e9";
    ghost = <polyline points={pts.map(([u, z]) => `${u},${Y(z)}`).join(" ")} fill="none" stroke={color} strokeWidth={2.5 * k} strokeDasharray={`${4 * k} ${3 * k}`} pointerEvents="none" />;
  }

  return (
    <div className="flex h-full flex-col bg-white" data-testid="studio-elevation">
      <div className="flex flex-wrap items-center gap-2 border-b px-2 py-1.5 text-xs">
        <select value={roomId || ""} onChange={(e) => { setRoomId(e.target.value); setIdx(0); }} className="rounded border px-1.5 py-1 text-xs">
          {model.rooms.map((r) => <option key={r.id} value={r.id}>{r.name || "Cameră"}</option>)}
        </select>
        <div className="flex items-center overflow-hidden rounded border">
          <button type="button" className="px-1 py-1 hover:bg-slate-50" onClick={() => setIdx((i) => (i - 1 + faces.length) % Math.max(1, faces.length))} title="Peretele anterior"><ChevronLeft className="h-3.5 w-3.5" /></button>
          {faces.map((f, i) => (
            <button key={f.label} type="button" onClick={() => setIdx(i)} title={f.wall ? `Peretele ${f.label}, ${fmt(f.len)}` : `Latura ${f.label} nu are perete desenat`}
              className={`px-2 py-1 font-semibold ${i === idx ? "bg-slate-800 text-white" : f.wall ? "hover:bg-slate-50" : "text-slate-300"}`}>{f.label}</button>
          ))}
          <button type="button" className="px-1 py-1 hover:bg-slate-50" onClick={() => setIdx((i) => (i + 1) % Math.max(1, faces.length))} title="Peretele următor"><ChevronRight className="h-3.5 w-3.5" /></button>
        </div>
        {face && <span className="text-slate-500">{fmt(len)} × {fmt(H)}</span>}
        {warnings > 0 && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800" title="Puncte sau trasee îngropate în afara zonelor de instalare: greu de ghicit la găurit.">{warnings} în afara zonelor</span>}
        <MiniKey room={room} faces={faces} idx={idx} onPick={setIdx} />
      </div>
      <div ref={wrapRef} className="relative min-h-0 flex-1">
        {!face?.wall ? (
          <div className="flex h-full items-center justify-center p-6 text-center text-sm text-slate-500">Latura {face?.label} a camerei nu are un perete desenat dedesubt.</div>
        ) : (
          <svg ref={svgRef} data-testid="elevation-svg" className={`h-full w-full ${placingFixture || placingRun ? "cursor-crosshair" : ""}`} viewBox={`${-M.l} ${-M.t} ${vbW} ${vbH}`}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={() => setHover(null)} onDoubleClick={() => draft && finishRun()}>
            <rect x={0} y={0} width={len} height={H} fill="#f8fafc" stroke="#334155" strokeWidth={2 * k} />
            {zones.map((z, i) => <rect key={i} x={z.u0} y={Y(z.z1)} width={z.u1 - z.u0} height={z.z1 - z.z0} fill="#16a34a" fillOpacity="0.07" pointerEvents="none" />)}
            <line x1={-20} y1={H} x2={len + 20} y2={H} stroke="#334155" strokeWidth={4 * k} />
            {c.items.map((it) => (
              <g key={it.el.id} pointerEvents="none">
                <rect x={it.u - it.w / 2} y={Y(it.z1)} width={it.w} height={it.z1 - it.z0} fill="#e2e8f0" fillOpacity="0.6" stroke="#94a3b8" strokeWidth={k} strokeDasharray={`${4 * k} ${3 * k}`} />
                <text x={it.u} y={Y(it.z1) + fs * 1.2} textAnchor="middle" fontSize={fs * 0.9} fill="#64748b">{it.el.label || ""}</text>
              </g>
            ))}
            {c.openings.map((o) => (
              <g key={o.el.id} pointerEvents="none">
                <rect x={o.u - o.w / 2} y={Y(o.z1)} width={o.w} height={o.z1 - o.z0} fill="#fff" stroke="#334155" strokeWidth={1.5 * k} />
                {o.el.kind === "window"
                  ? <line x1={o.u} y1={Y(o.z1)} x2={o.u} y2={Y(o.z0)} stroke="#94a3b8" strokeWidth={k} />
                  : <polyline points={`${o.u - o.w / 2},${Y(0)} ${o.u + o.w / 2},${Y(o.z1 / 2)} ${o.u - o.w / 2},${Y(o.z1)}`} fill="none" stroke="#94a3b8" strokeWidth={k} strokeDasharray={`${4 * k} ${3 * k}`} />}
                {dimV(o.u + o.w / 2 - 4, o.z0, o.z1, null, "#64748b", true)}
                {o.z0 > 0 && dimV(o.u - o.w / 2 + 4, 0, o.z0, `parapet ${Math.round(o.z0)}`, "#64748b", false)}
              </g>
            ))}
            {c.runs.map((r) => {
              const t = ELEMENT_TYPES[r.el.type];
              const color = DISCIPLINES[t?.discipline]?.color || "#64748b";
              const on = selection?.type === "run" && selection.id === r.el.id;
              return (
                <polyline key={r.el.id} points={r.pts.map(([u, z]) => `${u},${Y(z)}`).join(" ")} fill="none" stroke={on ? "#0ea5e9" : color}
                  strokeWidth={Math.max(+r.el.diameter || 2, 2.5 * k)} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={runOut(r) ? `${6 * k} ${3 * k}` : undefined}
                  onPointerDown={(e) => { e.stopPropagation(); setSelection({ type: "run", id: r.el.id }); }} className="cursor-pointer" />
              );
            })}
            {c.fixtures.map((f) => {
              const t = ELEMENT_TYPES[f.el.type];
              const color = DISCIPLINES[t?.discipline]?.color || "#64748b";
              const on = selection?.type === "fixture" && selection.id === f.el.id;
              const w = Math.max(+f.el.w || 8, 6), h = Math.max(+f.el.h || 8, 6);
              const bad = outOfZone(f);
              return (
                <g key={f.el.id} onPointerDown={(e) => startDrag(e, f)} className={readOnly ? "cursor-pointer" : "cursor-move"}>
                  <rect x={f.u - w / 2} y={Y(f.z + h)} width={w} height={h} fill="#fff" stroke={on ? "#0ea5e9" : color} strokeWidth={(on ? 2.5 : 1.5) * k} />
                  <text x={f.u} y={Y(f.z + h / 2) + fs * 0.35} textAnchor="middle" fontSize={fs * 0.9} fontWeight="700" fill={color} pointerEvents="none">{t?.sym || "?"}</text>
                  {bad && <text x={f.u + w / 2 + fs * 0.2} y={Y(f.z + h)} fontSize={fs} fontWeight="700" fill="#d97706" pointerEvents="none">!</text>}
                </g>
              );
            })}
            {refs}
            {ghost}
            {chain}
            {dimH(0, len, H + 60, fmt(len))}
            {dimV(-25, 0, H, fmt(H))}
            <text x={len / 2} y={-fs * 1.2} textAnchor="middle" fontSize={fs * 1.2} fontWeight="700" fill="#0f172a">Peretele {face.label}</text>
          </svg>
        )}
        {placingFixture && fixtureDef?.mount !== "wall" && (
          <div className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 rounded bg-amber-500 px-3 py-1 text-xs text-white shadow">{fixtureDef?.label} se pune pe plan (tavan sau pardoseală), nu pe perete.</div>
        )}
        {placingRun && <div className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 rounded bg-sky-600 px-3 py-1 text-xs text-white shadow">Traseu în perete: click pe puncte (drept, Shift = oblic), Enter sau dublu-click termină.</div>}
        <div className="pointer-events-none absolute bottom-1 left-2 text-[10px] text-slate-400">Verde: zone de instalare. Trage punctele ca să le muți; cotele portocalii sunt reperele punctului selectat.</div>
      </div>
    </div>
  );
}

/** Cheia: conturul camerei cu literele pereților; peretele curent evidențiat. */
function MiniKey({ room, faces, idx, onPick }) {
  const pts = room?.points || [];
  if (pts.length < 3) return null;
  const xs = pts.map((p) => +p[0]), ys = pts.map((p) => +p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 || 1, h = Math.max(...ys) - y0 || 1;
  const pad = Math.max(w, h) * 0.18;
  return (
    <svg viewBox={`${x0 - pad} ${y0 - pad} ${w + 2 * pad} ${h + 2 * pad}`} className="ml-auto h-9 w-12" aria-label="Cheia pereților">
      <polygon points={pts.map((p) => p.join(",")).join(" ")} fill="#f1f5f9" stroke="#94a3b8" strokeWidth={Math.max(w, h) * 0.02} />
      {faces.map((f, i) => (
        <g key={f.label} onClick={() => onPick(i)} className="cursor-pointer">
          <line x1={f.p1[0]} y1={f.p1[1]} x2={f.p2[0]} y2={f.p2[1]} stroke={i === idx ? "#0ea5e9" : "transparent"} strokeWidth={Math.max(w, h) * 0.08} />
          <text x={(f.p1[0] + f.p2[0]) / 2} y={(f.p1[1] + f.p2[1]) / 2} textAnchor="middle" dominantBaseline="middle" fontSize={Math.max(w, h) * 0.22} fontWeight="700" fill={i === idx ? "#0369a1" : "#64748b"}>{f.label}</text>
        </g>
      ))}
    </svg>
  );
}
