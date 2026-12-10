import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  uid, wallLen, wallAngle, pointOnWall, projectOnWall, nearestWall, polygonArea, centroid,
  pointInPolygon, bounds, FURNITURE, OPENING_DEFAULT_STYLE,
} from "./studioLib";

const ROOM_FILL = {
  living: "#fde68a", sufragerie: "#fde68a", dormitor: "#bfdbfe", camera_copii: "#c7d2fe", bucatarie: "#fecaca",
  baie: "#a5f3fc", hol: "#e5e7eb", birou: "#ddd6fe", dressing: "#f5d0fe", balcon: "#bbf7d0", debara: "#e7e5e4", alta: "#f3f4f6",
};
// Obiecte care se lipesc cu spatele de perete când sunt aduse aproape.
const WALL_HUG = new Set(["sofa", "bed", "bed_single", "wardrobe", "kitchen", "tv", "shelf", "fridge", "toilet", "sink",
  "bathtub", "desk", "washer", "nightstand", "box"]);
const OPENING_DEFAULTS = {
  door: { width: 90, height: 210, sill: 0 },
  window: { width: 120, height: 140, sill: 90 },
  opening: { width: 100, height: 210, sill: 0 },
};
const GRID = 5;
const r1 = (v) => Math.round(v * 10) / 10;

export function hugWall(item, walls) {
  if (!WALL_HUG.has(item.kind) && !item.product_id) return item;
  const near = nearestWall(item.x, item.y, walls, item.d / 2 + 30);
  if (!near) return item;
  const { w, p } = near;
  let nx = item.x - p.x, ny = item.y - p.y;
  const nl = Math.hypot(nx, ny);
  if (nl < 0.01) { const a = wallAngle(w); nx = -Math.sin(a); ny = Math.cos(a); } else { nx /= nl; ny /= nl; }
  const off = (w.thickness || 15) / 2 + item.d / 2 + 0.5;
  // păstrăm poziția în lungul peretelui, în limitele lui
  const L = wallLen(w);
  const along = Math.max(item.w / 2, Math.min(L - item.w / 2, p.offset));
  const base = L > item.w ? pointOnWall(w, along) : p;
  const rot = Math.round((Math.atan2(-nx, ny) * 180) / Math.PI);
  return { ...item, x: r1(base.x + nx * off), y: r1(base.y + ny * off), rot: ((rot % 360) + 360) % 360 };
}

export default function Plan2D({
  model, setModel, checkpoint, tool, setTool, selection, setSelection, planUrl, placing, onCalibrate,
  readOnly, fitSignal, products,
}) {
  const svgRef = useRef(null);
  const [vb, setVb] = useState(null);
  const [hover, setHover] = useState(null); // punctul de sub cursor (după snap)
  const [draft, setDraft] = useState(null); // {pts: [...]} pentru pereți/camere/calibrare
  const drag = useRef(null);
  const pan = useRef(null);
  const [size, setSize] = useState({ w: 800, h: 600 });

  const walls = model.walls || [];
  const openings = model.openings || [];
  const rooms = model.rooms || [];
  const items = model.items || [];

  // --------------------------------------------------------------- viewport
  const fit = useCallback(() => {
    const b = bounds(model);
    const pad = 120;
    const w = Math.max(400, b.maxX - b.minX + pad * 2), h = Math.max(300, b.maxY - b.minY + pad * 2);
    const el = svgRef.current;
    const ar = el ? el.clientWidth / Math.max(1, el.clientHeight) : 4 / 3;
    let W = w, H = h;
    if (W / H < ar) W = H * ar; else H = W / ar;
    setVb({ x: (b.minX + b.maxX) / 2 - W / 2, y: (b.minY + b.maxY) / 2 - H / 2, w: W, h: H });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model.walls?.length, model.rooms?.length, model.underlay?.path]);

  useEffect(() => { if (!vb) fit(); }, [vb, fit]);
  useEffect(() => { if (fitSignal) fit(); }, [fitSignal]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => {
      setSize({ w: el.clientWidth, h: el.clientHeight });
      setVb((v) => (v ? { ...v, h: v.w * (el.clientHeight / Math.max(1, el.clientWidth)) } : v));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const toModel = useCallback((e) => {
    const el = svgRef.current;
    const pt = el.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(el.getScreenCTM().inverse());
    return { x: p.x, y: p.y };
  }, []);

  const cmPerPx = vb ? vb.w / Math.max(1, size.w) : 1;
  const tol = 12 * cmPerPx;

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const p = toModel(e);
      const k = Math.exp(e.deltaY * 0.0015);
      setVb((v) => {
        if (!v) return v;
        const w = Math.min(20000, Math.max(80, v.w * k));
        const s = w / v.w;
        return { x: p.x - (p.x - v.x) * s, y: p.y - (p.y - v.y) * s, w, h: v.h * s };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [toModel]);

  // --------------------------------------------------------------- snap
  const vertices = useMemo(() => {
    const v = [];
    walls.forEach((w) => { v.push({ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }); });
    rooms.forEach((r) => r.points.forEach(([x, y]) => v.push({ x, y })));
    return v;
  }, [walls, rooms]);

  const snapPoint = useCallback((p, from, opts = {}) => {
    let best = null;
    for (const v of vertices) {
      const d = Math.hypot(v.x - p.x, v.y - p.y);
      if (d < tol * 1.2 && (!best || d < best.d)) best = { ...v, d };
    }
    if (best) return { x: best.x, y: best.y, snapped: "vertex" };
    if (!opts.noWall) {
      const nw = nearestWall(p.x, p.y, walls, tol * 0.8);
      if (nw) return { x: r1(nw.p.x), y: r1(nw.p.y), snapped: "wall" };
    }
    let x = Math.round(p.x / GRID) * GRID, y = Math.round(p.y / GRID) * GRID;
    if (from) {
      const dx = x - from.x, dy = y - from.y;
      const a = Math.abs((Math.atan2(dy, dx) * 180) / Math.PI);
      if (a < 8 || a > 172) y = from.y;
      else if (Math.abs(a - 90) < 8) x = from.x;
    }
    return { x, y };
  }, [vertices, walls, tol]);

  // --------------------------------------------------------------- acțiuni
  const finishDraft = useCallback(() => {
    if (draft && tool === "room" && draft.pts.length >= 3) {
      checkpoint();
      const room = { id: uid(), name: "Cameră nouă", type: "alta", points: draft.pts.map((p) => [r1(p.x), r1(p.y)]), floor: "parchet_stejar" };
      setModel({ ...model, rooms: [...rooms, room] }, false);
      setSelection({ type: "room", id: room.id });
    }
    setDraft(null);
  }, [draft, tool, model, rooms, setModel, checkpoint, setSelection]);

  useEffect(() => { setDraft(null); }, [tool]);

  useEffect(() => {
    const onKey = (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
      if (e.key === "Escape") { if (draft) finishDraft(); else if (tool !== "select") setTool("select"); else setSelection(null); }
      if (e.key === "Enter" && draft) finishDraft();
      if (readOnly) return;
      if ((e.key === "r" || e.key === "R") && selection?.type === "item") {
        checkpoint();
        setModel({ ...model, items: items.map((i) => (i.id === selection.id ? { ...i, rot: ((i.rot || 0) + (e.shiftKey ? 15 : 90)) % 360 } : i)) }, false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [draft, finishDraft, tool, setTool, setSelection, selection, model, items, setModel, checkpoint, readOnly]);

  const addOpening = (p, kind) => {
    const nw = nearestWall(p.x, p.y, walls, 80);
    if (!nw) return;
    const d = OPENING_DEFAULTS[kind];
    const L = wallLen(nw.w);
    const width = Math.min(d.width, Math.max(30, L - 10));
    const offset = Math.max(width / 2, Math.min(L - width / 2, nw.p.offset));
    checkpoint();
    const o = { id: uid(), wall: nw.w.id, kind, offset: r1(offset), ...d, width, flip: false, ...(OPENING_DEFAULT_STYLE[kind] ? { style: OPENING_DEFAULT_STYLE[kind] } : {}) };
    setModel({ ...model, openings: [...openings, o] }, false);
    setSelection({ type: "opening", id: o.id });
  };

  const placeItem = (p) => {
    if (!placing) return;
    let it = {
      id: uid(), kind: placing.kind, x: r1(p.x), y: r1(p.y), z: 0, rot: 0, w: placing.w, d: placing.d, h: placing.h,
      color: placing.color, material: null, label: placing.label || null, product_id: placing.product_id || null, model: placing.model || null,
    };
    it = hugWall(it, walls);
    checkpoint();
    setModel({ ...model, items: [...items, it] }, false);
    setSelection({ type: "item", id: it.id });
    setTool("select");
  };

  // --------------------------------------------------------------- pointer
  const onDown = (e) => {
    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.altKey)) {
      pan.current = { sx: e.clientX, sy: e.clientY, vb };
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    const raw = toModel(e);
    if (readOnly || tool === "select") {
      // click pe gol → deselectare + pan
      if (!drag.current) { setSelection(null); pan.current = { sx: e.clientX, sy: e.clientY, vb }; }
      return;
    }
    if (tool === "wall") {
      const p = snapPoint(raw, draft?.pts?.at(-1));
      if (!draft) { setDraft({ pts: [p] }); return; }
      const last = draft.pts.at(-1);
      if (Math.hypot(p.x - last.x, p.y - last.y) < 5) { finishDraft(); return; }
      checkpoint();
      const w = {
        id: uid(), x1: r1(last.x), y1: r1(last.y), x2: r1(p.x), y2: r1(p.y), thickness: 15,
        height: model.settings?.wall_height || 260, finish: { a: null, b: null },
      };
      setModel({ ...model, walls: [...walls, w] }, false);
      const first = draft.pts[0];
      if (draft.pts.length > 1 && Math.hypot(p.x - first.x, p.y - first.y) < 1) { setDraft(null); return; }
      setDraft({ pts: [...draft.pts, p] });
      return;
    }
    if (tool === "room") {
      const p = snapPoint(raw, draft?.pts?.at(-1), { noWall: false });
      if (draft && draft.pts.length >= 3 && Math.hypot(p.x - draft.pts[0].x, p.y - draft.pts[0].y) < tol * 1.2) { finishDraft(); return; }
      setDraft({ pts: [...(draft?.pts || []), p] });
      return;
    }
    if (tool === "door" || tool === "window" || tool === "opening") { addOpening(raw, tool); return; }
    if (tool === "place") { placeItem(raw); return; }
    if (tool === "calibrate") {
      const p = snapPoint(raw, draft?.pts?.at(-1), { noWall: true });
      if (!draft) { setDraft({ pts: [p] }); return; }
      const a = draft.pts[0];
      const dist = Math.hypot(p.x - a.x, p.y - a.y);
      setDraft(null);
      if (dist > 5) onCalibrate?.(dist);
    }
  };

  const startDrag = (e, sel, extra = {}) => {
    if (readOnly || tool !== "select" || e.button !== 0) return;
    e.stopPropagation();
    setSelection(sel);
    const p = toModel(e);
    drag.current = { sel, start: p, model, moved: false, ...extra };
    svgRef.current.setPointerCapture?.(e.pointerId);
  };

  const onMove = (e) => {
    const raw = toModel(e);
    if (pan.current) {
      const { sx, sy, vb: v0 } = pan.current;
      const k = v0.w / Math.max(1, size.w);
      setVb({ ...v0, x: v0.x - (e.clientX - sx) * k, y: v0.y - (e.clientY - sy) * k });
      return;
    }
    const d = drag.current;
    if (d) {
      const dx = raw.x - d.start.x, dy = raw.y - d.start.y;
      if (!d.moved && Math.hypot(dx, dy) < 2 * cmPerPx) return;
      if (!d.moved) { checkpoint(d.model); d.moved = true; }
      const m0 = d.model;
      const { sel } = d;
      if (sel.type === "item") {
        let next = m0.items.map((i) => (i.id === sel.id ? { ...i, x: r1(i.x + dx), y: r1(i.y + dy) } : i));
        if (!e.shiftKey) next = next.map((i) => (i.id === sel.id ? hugWall(i, m0.walls) : i));
        setModel({ ...m0, items: next }, false);
      } else if (sel.type === "opening") {
        const o = m0.openings.find((x) => x.id === sel.id);
        const w = m0.walls.find((x) => x.id === o?.wall);
        if (!o || !w) return;
        const pr = projectOnWall(raw.x, raw.y, w);
        const L = wallLen(w);
        const off = Math.max(o.width / 2, Math.min(L - o.width / 2, Math.round(pr.offset)));
        setModel({ ...m0, openings: m0.openings.map((x) => (x.id === sel.id ? { ...x, offset: off } : x)) }, false);
      } else if (sel.type === "wall" && d.end) {
        const w0 = m0.walls.find((x) => x.id === sel.id);
        const fixed = d.end === 1 ? { x: w0.x2, y: w0.y2 } : { x: w0.x1, y: w0.y1 };
        const moving = d.end === 1 ? { x: w0.x1, y: w0.y1 } : { x: w0.x2, y: w0.y2 };
        const p = snapPoint(raw, fixed);
        const same = (x, y) => Math.abs(x - moving.x) < 1 && Math.abs(y - moving.y) < 1;
        const nextWalls = m0.walls.map((w) => {
          const nw = { ...w };
          if (same(w.x1, w.y1)) { nw.x1 = r1(p.x); nw.y1 = r1(p.y); }
          if (same(w.x2, w.y2)) { nw.x2 = r1(p.x); nw.y2 = r1(p.y); }
          return nw;
        });
        setModel({ ...m0, walls: nextWalls }, false);
      } else if (sel.type === "wall") {
        const sx = Math.round(dx / GRID) * GRID, sy = Math.round(dy / GRID) * GRID;
        setModel({ ...m0, walls: m0.walls.map((w) => (w.id === sel.id ? { ...w, x1: w.x1 + sx, y1: w.y1 + sy, x2: w.x2 + sx, y2: w.y2 + sy } : w)) }, false);
      } else if (sel.type === "room" && d.vertex != null) {
        const p = snapPoint(raw);
        setModel({ ...m0, rooms: m0.rooms.map((r) => (r.id === sel.id ? { ...r, points: r.points.map((q, i) => (i === d.vertex ? [r1(p.x), r1(p.y)] : q)) } : r)) }, false);
      } else if (sel.type === "room") {
        const sx = Math.round(dx / GRID) * GRID, sy = Math.round(dy / GRID) * GRID;
        setModel({ ...m0, rooms: m0.rooms.map((r) => (r.id === sel.id ? { ...r, points: r.points.map(([x, y]) => [x + sx, y + sy]) } : r)) }, false);
      } else if (sel.type === "underlay" && m0.underlay) {
        setModel({ ...m0, underlay: { ...m0.underlay, x: r1(m0.underlay.x + dx), y: r1(m0.underlay.y + dy) } }, false);
      }
      return;
    }
    if (tool === "wall" || tool === "room" || tool === "calibrate") setHover(snapPoint(raw, draft?.pts?.at(-1), { noWall: tool === "calibrate" }));
    else if (tool === "place" || tool === "door" || tool === "window" || tool === "opening") setHover(raw);
    else if (hover) setHover(null);
  };

  const onUp = () => { drag.current = null; pan.current = null; };

  // --------------------------------------------------------------- randare
  if (!vb) return <svg ref={svgRef} className="w-full h-full bg-white" />;

  const sel = selection || {};
  const fontPx = (px) => px * cmPerPx;
  const u = model.underlay;
  const productImg = (pid) => (products || []).find((p) => p.id === pid)?.image_url;

  let ghost = null;
  if (tool === "place" && placing && hover) {
    const g = hugWall({ kind: placing.kind, x: hover.x, y: hover.y, w: placing.w, d: placing.d, rot: 0, product_id: placing.product_id }, walls);
    ghost = (
      <g transform={`rotate(${g.rot} ${g.x} ${g.y})`} pointerEvents="none">
        <rect x={g.x - g.w / 2} y={g.y - g.d / 2} width={g.w} height={g.d} fill={placing.color || "#94a3b8"} opacity="0.5" stroke="#0ea5e9" strokeWidth={fontPx(1.5)} strokeDasharray={`${fontPx(4)} ${fontPx(3)}`} />
      </g>
    );
  }
  let openingGhost = null;
  if ((tool === "door" || tool === "window" || tool === "opening") && hover) {
    const nw = nearestWall(hover.x, hover.y, walls, 80);
    if (nw) {
      const d = OPENING_DEFAULTS[tool];
      const a = pointOnWall(nw.w, nw.p.offset - d.width / 2), b = pointOnWall(nw.w, nw.p.offset + d.width / 2);
      openingGhost = <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#0ea5e9" strokeWidth={(nw.w.thickness || 15) + 4} opacity="0.5" pointerEvents="none" />;
    }
  }

  const cursor = pan.current ? "grabbing" : tool === "select" ? "default" : "crosshair";

  return (
    <svg
      ref={svgRef}
      data-testid="studio-plan2d"
      className="w-full h-full select-none touch-none bg-white"
      viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
      style={{ cursor }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerLeave={() => setHover(null)}
      onDoubleClick={() => draft && finishDraft()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <defs>
        <pattern id="pm-grid-s" width="50" height="50" patternUnits="userSpaceOnUse">
          <path d="M 50 0 L 0 0 0 50" fill="none" stroke="#eef2f7" strokeWidth={fontPx(1)} />
        </pattern>
        <pattern id="pm-grid" width="100" height="100" patternUnits="userSpaceOnUse">
          <rect width="100" height="100" fill="url(#pm-grid-s)" />
          <path d="M 100 0 L 0 0 0 100" fill="none" stroke="#dde3ec" strokeWidth={fontPx(1)} />
        </pattern>
      </defs>
      <rect x={vb.x} y={vb.y} width={vb.w} height={vb.h} fill="url(#pm-grid)" />

      {u && planUrl && (
        <image
          href={planUrl} x={u.x} y={u.y} width={u.w * u.scale} height={u.h * u.scale} opacity={u.opacity ?? 0.5}
          preserveAspectRatio="none"
          onPointerDown={(e) => sel.type === "underlay" && startDrag(e, { type: "underlay" })}
          style={{ pointerEvents: sel.type === "underlay" ? "auto" : "none" }}
        />
      )}

      {/* camere */}
      {rooms.map((r) => {
        const pts = r.points.map((p) => p.join(",")).join(" ");
        const on = sel.type === "room" && sel.id === r.id;
        return (
          <g key={r.id}>
            <polygon
              points={pts} fill={ROOM_FILL[r.type] || "#f3f4f6"} fillOpacity={on ? 0.75 : 0.45}
              stroke={on ? "#0ea5e9" : "none"} strokeWidth={fontPx(2)}
              onPointerDown={(e) => startDrag(e, { type: "room", id: r.id })}
            />
            {on && !readOnly && r.points.map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r={fontPx(6)} fill="#fff" stroke="#0ea5e9" strokeWidth={fontPx(2)}
                style={{ cursor: "move" }} onPointerDown={(e) => startDrag(e, { type: "room", id: r.id }, { vertex: i })} />
            ))}
          </g>
        );
      })}

      {/* pereți */}
      {walls.map((w) => {
        const on = sel.type === "wall" && sel.id === w.id;
        return (
          <line key={w.id} x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2}
            stroke={on ? "#0369a1" : "#334155"} strokeWidth={w.thickness || 15} strokeLinecap="square"
            onPointerDown={(e) => startDrag(e, { type: "wall", id: w.id })} style={{ cursor: tool === "select" ? "move" : undefined }} />
        );
      })}

      {/* goluri */}
      {openings.map((o) => {
        const w = walls.find((x) => x.id === o.wall);
        if (!w) return null;
        const a = pointOnWall(w, o.offset - o.width / 2), b = pointOnWall(w, o.offset + o.width / 2);
        const ang = wallAngle(w);
        const nx = -Math.sin(ang), ny = Math.cos(ang);
        const t = (w.thickness || 15);
        const on = sel.type === "opening" && sel.id === o.id;
        const flip = o.flip ? -1 : 1;
        return (
          <g key={o.id} onPointerDown={(e) => startDrag(e, { type: "opening", id: o.id })} style={{ cursor: tool === "select" ? "ew-resize" : undefined }}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#fff" strokeWidth={t + 1} />
            {o.kind === "window" && (
              <>
                <line x1={a.x + nx * t * 0.2} y1={a.y + ny * t * 0.2} x2={b.x + nx * t * 0.2} y2={b.y + ny * t * 0.2} stroke="#0ea5e9" strokeWidth={fontPx(2)} />
                <line x1={a.x - nx * t * 0.2} y1={a.y - ny * t * 0.2} x2={b.x - nx * t * 0.2} y2={b.y - ny * t * 0.2} stroke="#0ea5e9" strokeWidth={fontPx(2)} />
              </>
            )}
            {o.kind === "door" && o.style === "glisanta" && (
              <>
                <line x1={a.x + nx * t * 0.15} y1={a.y + ny * t * 0.15} x2={(a.x + b.x) / 2 + (b.x - a.x) * 0.05 + nx * t * 0.15} y2={(a.y + b.y) / 2 + (b.y - a.y) * 0.05 + ny * t * 0.15} stroke="#475569" strokeWidth={fontPx(2)} />
                <line x1={(a.x + b.x) / 2 - (b.x - a.x) * 0.05 - nx * t * 0.15} y1={(a.y + b.y) / 2 - (b.y - a.y) * 0.05 - ny * t * 0.15} x2={b.x - nx * t * 0.15} y2={b.y - ny * t * 0.15} stroke="#475569" strokeWidth={fontPx(2)} />
              </>
            )}
            {o.kind === "door" && o.style === "dubla" && (() => {
              const r = o.width / 2;
              const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
              const ea = { x: a.x + nx * r * flip, y: a.y + ny * r * flip }, eb = { x: b.x + nx * r * flip, y: b.y + ny * r * flip };
              return (
                <>
                  <line x1={a.x} y1={a.y} x2={ea.x} y2={ea.y} stroke="#475569" strokeWidth={fontPx(2)} />
                  <line x1={b.x} y1={b.y} x2={eb.x} y2={eb.y} stroke="#475569" strokeWidth={fontPx(2)} />
                  <path d={`M ${ea.x} ${ea.y} A ${r} ${r} 0 0 ${flip > 0 ? 1 : 0} ${m.x} ${m.y} A ${r} ${r} 0 0 ${flip > 0 ? 1 : 0} ${eb.x} ${eb.y}`} fill="none" stroke="#94a3b8" strokeWidth={fontPx(1.2)} strokeDasharray={`${fontPx(4)} ${fontPx(3)}`} />
                </>
              );
            })()}
            {o.kind === "door" && o.style !== "glisanta" && o.style !== "dubla" && (() => {
              const r = o.width;
              const ex = a.x + nx * r * flip, ey = a.y + ny * r * flip;
              const sweep = flip > 0 ? 1 : 0;
              return (
                <>
                  <line x1={a.x} y1={a.y} x2={ex} y2={ey} stroke="#475569" strokeWidth={fontPx(2)} />
                  <path d={`M ${ex} ${ey} A ${r} ${r} 0 0 ${sweep} ${b.x} ${b.y}`} fill="none" stroke="#94a3b8" strokeWidth={fontPx(1.2)} strokeDasharray={`${fontPx(4)} ${fontPx(3)}`} />
                </>
              );
            })()}
            {on && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#0ea5e9" strokeWidth={t + 6} opacity="0.35" />}
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={t + 10} />
          </g>
        );
      })}

      {/* cote pentru peretele selectat */}
      {walls.filter((w) => sel.type === "wall" && sel.id === w.id).map((w) => {
        const ang = wallAngle(w);
        const nx = -Math.sin(ang), ny = Math.cos(ang);
        const off = (w.thickness || 15) / 2 + fontPx(16);
        const mx = (w.x1 + w.x2) / 2 + nx * off, my = (w.y1 + w.y2) / 2 + ny * off;
        let deg = (ang * 180) / Math.PI;
        if (deg > 90 || deg < -90) deg += 180;
        return (
          <g key={`dim-${w.id}`} pointerEvents="none">
            <text x={mx} y={my} transform={`rotate(${deg} ${mx} ${my})`} textAnchor="middle" fontSize={fontPx(12)} fill="#0369a1" fontWeight="700">
              {(wallLen(w) / 100).toFixed(2)} m
            </text>
          </g>
        );
      })}

      {/* mobilier */}
      {items.map((it) => {
        const on = sel.type === "item" && sel.id === it.id;
        const img = it.product_id ? productImg(it.product_id) : null;
        const label = it.label || FURNITURE[it.kind]?.label || it.kind;
        return (
          <g key={it.id} transform={`rotate(${it.rot || 0} ${it.x} ${it.y})`}
            onPointerDown={(e) => startDrag(e, { type: "item", id: it.id })} style={{ cursor: tool === "select" ? "move" : undefined }}>
            <rect x={it.x - it.w / 2} y={it.y - it.d / 2} width={it.w} height={it.d} rx={Math.min(6, it.w / 10)}
              fill={it.color || "#cbd5e1"} fillOpacity={it.kind === "rug" ? 0.5 : 0.85}
              stroke={on ? "#0ea5e9" : "#475569"} strokeWidth={fontPx(on ? 2.5 : 1)} />
            {img && <image href={img} x={it.x - it.w / 2 + 2} y={it.y - it.d / 2 + 2} width={it.w - 4} height={it.d - 4} preserveAspectRatio="xMidYMid slice" opacity="0.9" pointerEvents="none" />}
            {/* linia spatelui */}
            <line x1={it.x - it.w / 2} y1={it.y - it.d / 2} x2={it.x + it.w / 2} y2={it.y - it.d / 2} stroke="#1e293b" strokeWidth={fontPx(2.5)} pointerEvents="none" />
            {(() => {
              // eticheta: încape în obiect, nu stă niciodată cu susul în jos, covorul nu acoperă numele camerei
              if (it.kind === "rug") return null;
              const fs = fontPx(10), maxCh = Math.floor((it.w * 0.9) / (fs * 0.58));
              if (maxCh < 4 || it.d < fs * 1.4) return null;
              const txt = label.length > maxCh ? `${label.slice(0, maxCh - 1)}…` : label;
              const r = (((it.rot || 0) % 360) + 360) % 360;
              const flip = r > 90 && r <= 270;
              return (
                <text x={it.x} y={it.y + fs * 0.35} textAnchor="middle" fontSize={fs} fill="#0f172a" pointerEvents="none"
                  transform={flip ? `rotate(180 ${it.x} ${it.y})` : undefined}>{txt}</text>
              );
            })()}
          </g>
        );
      })}

      {/* numele camerelor — peste mobilier, cu contur alb ca să rămână lizibile */}
      {rooms.map((r) => {
        const [cx, cy] = centroid(r.points);
        const area = polygonArea(r.points) / 10000;
        const halo = { stroke: "#fff", strokeWidth: fontPx(3), paintOrder: "stroke", strokeLinejoin: "round" };
        return (
          <g key={`lbl-${r.id}`} pointerEvents="none" opacity="0.92">
            <text x={cx} y={cy} textAnchor="middle" fontSize={fontPx(13)} fill="#334155" fontWeight="600" style={halo}>{r.name}</text>
            <text x={cx} y={cy + fontPx(15)} textAnchor="middle" fontSize={fontPx(11)} fill="#64748b" style={halo}>{area.toFixed(2)} m²</text>
          </g>
        );
      })}

      {/* mânere capete perete */}
      {!readOnly && walls.filter((w) => sel.type === "wall" && sel.id === w.id).map((w) => (
        <g key={`h-${w.id}`}>
          {[1, 2].map((end) => (
            <circle key={end} cx={end === 1 ? w.x1 : w.x2} cy={end === 1 ? w.y1 : w.y2} r={fontPx(7)} fill="#fff" stroke="#0369a1" strokeWidth={fontPx(2)}
              style={{ cursor: "move" }} onPointerDown={(e) => startDrag(e, { type: "wall", id: w.id }, { end })} />
          ))}
        </g>
      ))}

      {/* schiță în lucru */}
      {draft && hover && (() => {
        const pts = [...draft.pts, hover];
        const last = draft.pts.at(-1);
        const len = Math.hypot(hover.x - last.x, hover.y - last.y);
        const color = tool === "calibrate" ? "#dc2626" : "#0ea5e9";
        return (
          <g pointerEvents="none">
            {tool === "room"
              ? <polygon points={pts.map((p) => `${p.x},${p.y}`).join(" ")} fill="#0ea5e9" fillOpacity="0.15" stroke={color} strokeWidth={fontPx(2)} />
              : <polyline points={pts.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke={color} strokeWidth={tool === "wall" ? 15 : fontPx(2)} strokeOpacity={tool === "wall" ? 0.5 : 1} />}
            <text x={(last.x + hover.x) / 2} y={(last.y + hover.y) / 2 - fontPx(10)} textAnchor="middle" fontSize={fontPx(13)} fill={color} fontWeight="700"
              stroke="#fff" strokeWidth={fontPx(3)} paintOrder="stroke">{(len / 100).toFixed(2)} m</text>
          </g>
        );
      })()}
      {hover && (tool === "wall" || tool === "room" || tool === "calibrate") && (
        <circle cx={hover.x} cy={hover.y} r={fontPx(hover.snapped ? 6 : 4)} fill={hover.snapped ? "#f59e0b" : "#0ea5e9"} pointerEvents="none" />
      )}
      {ghost}
      {openingGhost}
    </svg>
  );
}

export { pointInPolygon };
