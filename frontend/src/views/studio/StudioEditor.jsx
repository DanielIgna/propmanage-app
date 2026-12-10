import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import axios from "axios";
import {
  ArrowLeft, MousePointer2, PenLine, Square, DoorOpen, AppWindow, RectangleHorizontal, Ruler, Maximize,
  Undo2, Redo2, Sparkles, Users, Trash2, Upload, Wand2, Box, Layers, Paintbrush, Calculator, Image as ImageIcon, Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { API } from "../DashShared";
import { useAuth } from "../../auth";
import Plan2D from "./Plan2D";
import View3D from "./View3D";
import {
  ROOM_TYPES, MATERIALS, FURNITURE, STYLES, wallMaterials, floorMaterials, wallLen, polygonArea, scaleModel, quantities,
} from "./studioLib";
import { swatch } from "./textures";

const TOOLS = [
  { id: "select", icon: MousePointer2, label: "Selectează / mută (V)" },
  { id: "wall", icon: PenLine, label: "Desenează pereți (W)" },
  { id: "room", icon: Square, label: "Cameră / pardoseală (C)" },
  { id: "door", icon: DoorOpen, label: "Ușă (D)" },
  { id: "window", icon: AppWindow, label: "Fereastră (F)" },
  { id: "opening", icon: RectangleHorizontal, label: "Gol în perete" },
  { id: "calibrate", icon: Ruler, label: "Calibrează scara după o cotă cunoscută" },
];
const KEYS = { v: "select", w: "wall", c: "room", d: "door", f: "window" };

const errMsg = (e, d) => e?.response?.data?.detail || d;

function Num({ label, value, onChange, min, max, step = 1, suffix = "cm", disabled }) {
  return (
    <label className="flex items-center justify-between gap-2 text-xs">
      <span className="text-slate-500">{label}</span>
      <span className="flex items-center gap-1">
        <input
          type="number" className="w-20 rounded border border-slate-300 px-1.5 py-1 text-right text-xs" value={Math.round(value * 10) / 10}
          min={min} max={max} step={step} disabled={disabled}
          onChange={(e) => { const v = parseFloat(e.target.value); if (!Number.isNaN(v)) onChange(v); }}
        />
        <span className="w-6 text-slate-400">{suffix}</span>
      </span>
    </label>
  );
}

function Swatches({ list, value, onPick, disabled }) {
  const [imgs, setImgs] = useState({});
  useEffect(() => { const o = {}; list.forEach(([k]) => { o[k] = swatch(k); }); setImgs(o); }, [list]);
  return (
    <div className="grid grid-cols-4 gap-1.5">
      {list.map(([k, m]) => (
        <button
          key={k} type="button" title={m.label} disabled={disabled} onClick={() => onPick(k)}
          className={`group flex flex-col items-center gap-0.5 rounded p-0.5 text-[10px] leading-tight ${value === k ? "ring-2 ring-sky-500" : "hover:ring-1 hover:ring-slate-300"}`}
        >
          <span className="block h-10 w-full rounded bg-cover" style={{ backgroundImage: imgs[k] ? `url(${imgs[k]})` : undefined, backgroundColor: m.color }} />
          <span className="line-clamp-2 text-center text-slate-600">{m.label}</span>
        </button>
      ))}
    </div>
  );
}

function useBlobUrl(pid, name) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!pid || !name) { setUrl(null); return undefined; }
    let alive = true, made = null;
    axios.get(`${API}/studio/projects/${pid}/files/${encodeURIComponent(name)}`, { responseType: "blob" })
      .then((r) => { if (!alive) return; made = URL.createObjectURL(r.data); setUrl(made); })
      .catch(() => alive && setUrl(null));
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [pid, name]);
  return url;
}

function RenderThumb({ pid, r, onDelete, canEdit }) {
  const url = useBlobUrl(pid, r.name);
  return (
    <div className="relative overflow-hidden rounded border border-slate-200">
      {url ? (
        <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={STYLES[r.style] || r.style} className="aspect-video w-full object-cover" /></a>
      ) : <div className="flex aspect-video items-center justify-center bg-slate-100"><Loader2 className="h-4 w-4 animate-spin text-slate-400" /></div>}
      <div className="flex items-center justify-between px-2 py-1 text-[11px] text-slate-600">
        <span>{STYLES[r.style] || r.style}{r.room ? ` · ${r.room}` : ""}</span>
        {canEdit && <button type="button" onClick={onDelete} className="text-slate-400 hover:text-red-600" title="Șterge"><Trash2 className="h-3.5 w-3.5" /></button>}
      </div>
    </div>
  );
}

export default function StudioEditor() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const [proj, setProj] = useState(null);
  const [model, setModelRaw] = useState(null);
  const [err, setErr] = useState(null);
  const [saveState, setSaveState] = useState("saved");
  const [view, setView] = useState("split");
  const [tool, setTool] = useState("select");
  const [selection, setSelection] = useState(null);
  const [placing, setPlacing] = useState(null);
  const [tab, setTab] = useState("props");
  const [fitSignal, setFitSignal] = useState(0);
  const [lowWalls, setLowWalls] = useState(false);
  const [paint, setPaint] = useState(null); // {key, target:'wall'|'floor'}
  const [products, setProducts] = useState([]);
  const [busy, setBusy] = useState(null);
  const [renderOpt, setRenderOpt] = useState({ style: "modern", room: "", notes: "" });
  const [quota, setQuota] = useState(null);
  const [invite, setInvite] = useState({ email: "", role: "designer" });
  const [catFilter, setCatFilter] = useState("");
  const past = useRef([]), future = useRef([]);
  const saveTimer = useRef(null);
  const modelRef = useRef(null);
  const api3d = useRef(null);
  const fileRef = useRef(null);
  const [, bump] = useState(0);

  const canEdit = !!proj?.can_edit;
  const planUrl = useBlobUrl(id, proj?.plan_image?.name);

  // ------------------------------------------------------------ încărcare
  useEffect(() => {
    let alive = true;
    axios.get(`${API}/studio/projects/${id}`)
      .then((r) => { if (!alive) return; setProj(r.data); setModelRaw(r.data.model); modelRef.current = r.data.model; setFitSignal((s) => s + 1); })
      .catch((e) => alive && setErr(errMsg(e, "Nu am putut deschide proiectul.")));
    axios.get(`${API}/studio/catalog`).then((r) => alive && setProducts(r.data.products || [])).catch(() => {});
    axios.get(`${API}/studio/projects`).then((r) => alive && setQuota({ used: r.data.renders_used, limit: r.data.render_limit })).catch(() => {});
    return () => { alive = false; };
  }, [id]);

  // ------------------------------------------------------------ salvare
  const flush = useCallback(async () => {
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
    if (!modelRef.current) return;
    setSaveState("saving");
    try {
      await axios.put(`${API}/studio/projects/${id}`, { model: modelRef.current });
      setSaveState("saved");
    } catch (e) {
      setSaveState("error");
      toast.error(errMsg(e, "Salvarea a eșuat."));
    }
  }, [id]);

  const setModel = useCallback((m, _record) => {
    modelRef.current = m;
    setModelRaw(m);
    if (!canEdit) return;
    setSaveState("dirty");
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flush, 1500);
  }, [canEdit, flush]);

  useEffect(() => () => { if (saveTimer.current) flush(); }, [flush]);
  useEffect(() => {
    const h = (e) => { if (saveTimer.current) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, []);

  const checkpoint = useCallback((prev) => {
    past.current.push(prev || modelRef.current);
    if (past.current.length > 80) past.current.shift();
    future.current = [];
    bump((x) => x + 1);
  }, []);
  const commit = useCallback((m) => { checkpoint(); setModel(m); }, [checkpoint, setModel]);

  const undo = useCallback(() => {
    if (!past.current.length) return;
    future.current.push(modelRef.current);
    setModel(past.current.pop());
    bump((x) => x + 1);
  }, [setModel]);
  const redo = useCallback(() => {
    if (!future.current.length) return;
    past.current.push(modelRef.current);
    setModel(future.current.pop());
    bump((x) => x + 1);
  }, [setModel]);

  const deleteSelection = useCallback(() => {
    const m = modelRef.current;
    if (!selection || !m || !canEdit) return;
    const { type, id: sid } = selection;
    if (type === "wall") commit({ ...m, walls: m.walls.filter((w) => w.id !== sid), openings: m.openings.filter((o) => o.wall !== sid) });
    else if (type === "opening") commit({ ...m, openings: m.openings.filter((o) => o.id !== sid) });
    else if (type === "room") commit({ ...m, rooms: m.rooms.filter((r) => r.id !== sid) });
    else if (type === "item") commit({ ...m, items: m.items.filter((i) => i.id !== sid) });
    else if (type === "underlay") commit({ ...m, underlay: null });
    setSelection(null);
  }, [selection, canEdit, commit]);

  useEffect(() => {
    const h = (e) => {
      const tag = (e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
      if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); flush(); return; }
      if ((e.key === "Delete" || e.key === "Backspace") && selection) { e.preventDefault(); deleteSelection(); return; }
      if (!mod && !e.altKey && KEYS[e.key.toLowerCase()] && canEdit) { setTool(KEYS[e.key.toLowerCase()]); setPlacing(null); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [undo, redo, flush, deleteSelection, selection, canEdit]);

  // ------------------------------------------------------------ acțiuni
  const update = (kind, sid, patch) => {
    const m = modelRef.current;
    commit({ ...m, [kind]: m[kind].map((x) => (x.id === sid ? { ...x, ...patch } : x)) });
  };

  const onCalibrate = (distCm) => {
    setTool("select");
    const real = window.prompt(`Ai măsurat ${Math.round(distCm)} cm pe plan. Care e lungimea reală, în cm?`, String(Math.round(distCm)));
    const v = parseFloat(String(real || "").replace(",", "."));
    if (!v || v <= 0) return;
    commit(scaleModel(modelRef.current, v / distCm));
    setFitSignal((s) => s + 1);
    toast.success("Scara a fost recalibrată.");
  };

  const uploadPlan = async (file) => {
    if (!file) return;
    setBusy("upload");
    try {
      const fd = new FormData(); fd.append("file", file);
      const r = await axios.post(`${API}/studio/projects/${id}/plan-image`, fd);
      setProj((p) => ({ ...p, plan_image: r.data.plan_image, has_plan_image: true }));
      checkpoint(); modelRef.current = r.data.model; setModelRaw(r.data.model);
      setFitSignal((s) => s + 1);
      toast.success("Planul a fost încărcat. Îl poți citi automat sau poți desena peste el.");
    } catch (e) { toast.error(errMsg(e, "Nu am putut încărca imaginea.")); }
    setBusy(null);
  };

  const recognize = async () => {
    if (saveTimer.current) await flush();
    setBusy("recognize");
    try {
      const r = await axios.post(`${API}/studio/projects/${id}/recognize`);
      checkpoint(); modelRef.current = r.data.model; setModelRaw(r.data.model);
      setProj((p) => ({ ...p, recognize_info: r.data.info }));
      setFitSignal((s) => s + 1);
      const i = r.data.info || {};
      toast.success(`Am găsit ${i.walls ?? r.data.model.walls.length} pereți și ${i.rooms ?? r.data.model.rooms.length} camere. Verifică și corectează unde e nevoie.`);
      if (i.scale_note) toast.message(i.scale_note);
    } catch (e) { toast.error(errMsg(e, "Nu am putut citi planul.")); }
    setBusy(null);
  };

  const doRender = async () => {
    if (!api3d.current) { setView("3d"); toast.message("Am deschis vederea 3D. Alege unghiul, apoi apasă din nou Randare."); return; }
    setBusy("render");
    try {
      const image = api3d.current.capture();
      const m = modelRef.current;
      const mats = new Set();
      m.rooms.forEach((r) => r.floor && mats.add(MATERIALS[r.floor]?.label));
      m.walls.forEach((w) => ["a", "b"].forEach((s) => w.finish?.[s] && mats.add(MATERIALS[w.finish[s]]?.label)));
      const items = [...new Set(m.items.map((i) => i.label || FURNITURE[i.kind]?.label || i.kind))].slice(0, 30);
      const r = await axios.post(`${API}/studio/projects/${id}/render`, {
        image, style: renderOpt.style, room: renderOpt.room || null, notes: renderOpt.notes || null,
        materials: [...mats].filter(Boolean).slice(0, 20), items,
      });
      setProj((p) => ({ ...p, renders: [r.data.render, ...(p.renders || [])] }));
      setQuota({ used: r.data.renders_used, limit: r.data.render_limit });
      setTab("render");
      toast.success("Randarea e gata.");
    } catch (e) { toast.error(errMsg(e, "Randarea a eșuat.")); }
    setBusy(null);
  };

  const deleteRender = async (name) => {
    try {
      await axios.delete(`${API}/studio/projects/${id}/renders/${encodeURIComponent(name)}`);
      setProj((p) => ({ ...p, renders: p.renders.filter((r) => r.name !== name) }));
    } catch (e) { toast.error(errMsg(e, "Nu am putut șterge.")); }
  };

  const addMember = async () => {
    if (!invite.email.trim()) return;
    try {
      const r = await axios.post(`${API}/studio/projects/${id}/members`, invite);
      setProj((p) => ({ ...p, members: r.data.members }));
      setInvite({ email: "", role: "designer" });
      toast.success("Colaborator adăugat.");
    } catch (e) { toast.error(errMsg(e, "Nu am putut adăuga colaboratorul.")); }
  };
  const removeMember = async (mid) => {
    try {
      const r = await axios.delete(`${API}/studio/projects/${id}/members/${mid}`);
      setProj((p) => ({ ...p, members: r.data.members }));
    } catch (e) { toast.error(errMsg(e, "Nu am putut scoate colaboratorul.")); }
  };

  const rename = async (name) => {
    if (!name.trim() || name === proj.name) return;
    try { await axios.put(`${API}/studio/projects/${id}`, { name }); setProj((p) => ({ ...p, name })); } catch (e) { toast.error(errMsg(e, "Nu am putut redenumi.")); }
  };

  const startPlace = (spec) => {
    setPlacing(spec);
    setTool("place");
    if (view === "3d") setView("split");
    toast.message("Click pe plan unde vrei să pui obiectul. Se lipește singur de perete.");
  };

  const onPaint = ({ wall, side, room }) => {
    if (!paint || !canEdit) return;
    const m = modelRef.current;
    if (wall && paint.target === "wall") {
      commit({ ...m, walls: m.walls.map((w) => (w.id === wall ? { ...w, finish: { ...(w.finish || {}), [side]: paint.key } } : w)) });
    } else if (room && paint.target === "floor") {
      commit({ ...m, rooms: m.rooms.map((r) => (r.id === room ? { ...r, floor: paint.key } : r)) });
    }
  };

  // ------------------------------------------------------------ derivate
  const sel = useMemo(() => {
    if (!selection || !model) return null;
    const list = { wall: model.walls, opening: model.openings, room: model.rooms, item: model.items }[selection.type];
    return list ? list.find((x) => x.id === selection.id) || null : selection.type === "underlay" ? model.underlay : null;
  }, [selection, model]);

  const q = useMemo(() => (model ? quantities(model) : null), [model]);
  const wallMats = useMemo(() => wallMaterials(), []);
  const floorMats = useMemo(() => floorMaterials(), []);
  const furnByCat = useMemo(() => {
    const o = {};
    Object.entries(FURNITURE).forEach(([k, f]) => { (o[f.cat] = o[f.cat] || []).push([k, f]); });
    return o;
  }, []);

  if (err) {
    return (
      <div className="mx-auto max-w-lg p-10 text-center">
        <p className="mb-4 text-slate-700">{err}</p>
        <Link to="/studio" className="text-sky-600 underline">Înapoi la designurile mele</Link>
      </div>
    );
  }
  if (!proj || !model) return <div className="flex h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>;

  const stats = {
    area: model.rooms.reduce((s, r) => s + polygonArea(r.points) / 10000, 0),
    walls: model.walls.length, items: model.items.length,
  };

  // ------------------------------------------------------------ panouri
  const propsPanel = (() => {
    if (!sel) {
      return (
        <div className="space-y-3 text-xs text-slate-600">
          <p>Selectează un perete, o cameră, o ușă sau un obiect ca să îi schimbi dimensiunile și finisajele.</p>
          <ul className="list-disc space-y-1 pl-4">
            <li><b>Pereți:</b> click pentru fiecare colț; dublu-click sau Esc termină.</li>
            <li><b>Cameră:</b> click pe colțuri; închide la primul punct.</li>
            <li><b>Uși și ferestre:</b> click pe un perete.</li>
            <li><b>Navigare:</b> rotița = zoom, trage pe gol = deplasare.</li>
            <li><b>R</b> rotește obiectul selectat, <b>Delete</b> îl șterge, <b>Ctrl+Z</b> anulează.</li>
          </ul>
          <Num label="Înălțime pereți (implicit)" value={model.settings?.wall_height || 260} min={200} max={600} disabled={!canEdit}
            onChange={(v) => commit({ ...model, settings: { ...(model.settings || {}), wall_height: v }, walls: model.walls.map((w) => ({ ...w, height: v })) })} />
        </div>
      );
    }
    const t = selection.type;
    if (t === "wall") {
      return (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold">Perete · {(wallLen(sel) / 100).toFixed(2)} m</h4>
          <Num label="Lungime" value={wallLen(sel)} min={10} max={5000} disabled={!canEdit} onChange={(v) => {
            const L = wallLen(sel) || 1, k = v / L;
            update("walls", sel.id, { x2: sel.x1 + (sel.x2 - sel.x1) * k, y2: sel.y1 + (sel.y2 - sel.y1) * k });
          }} />
          <Num label="Grosime" value={sel.thickness} min={5} max={80} disabled={!canEdit} onChange={(v) => update("walls", sel.id, { thickness: v })} />
          <Num label="Înălțime" value={sel.height} min={50} max={600} disabled={!canEdit} onChange={(v) => update("walls", sel.id, { height: v })} />
          {["a", "b"].map((s) => (
            <div key={s}>
              <p className="mb-1 mt-2 text-xs font-medium text-slate-600">Finisaj fața {s === "a" ? "1" : "2"}: {MATERIALS[sel.finish?.[s] || "vopsea_alb"]?.label}</p>
              <Swatches list={wallMats} value={sel.finish?.[s] || "vopsea_alb"} disabled={!canEdit}
                onPick={(k) => update("walls", sel.id, { finish: { ...(sel.finish || {}), [s]: k } })} />
            </div>
          ))}
        </div>
      );
    }
    if (t === "opening") {
      return (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold">{{ door: "Ușă", window: "Fereastră", opening: "Gol" }[sel.kind]}</h4>
          <label className="flex items-center justify-between text-xs"><span className="text-slate-500">Tip</span>
            <select className="rounded border border-slate-300 px-1 py-1 text-xs" value={sel.kind} disabled={!canEdit}
              onChange={(e) => update("openings", sel.id, { kind: e.target.value, sill: e.target.value === "window" ? 90 : 0, height: e.target.value === "window" ? 140 : 210 })}>
              <option value="door">Ușă</option><option value="window">Fereastră</option><option value="opening">Gol</option>
            </select>
          </label>
          <Num label="Lățime" value={sel.width} min={30} max={600} disabled={!canEdit} onChange={(v) => update("openings", sel.id, { width: v })} />
          <Num label="Înălțime" value={sel.height} min={30} max={400} disabled={!canEdit} onChange={(v) => update("openings", sel.id, { height: v })} />
          {sel.kind === "window" && <Num label="Parapet" value={sel.sill} min={0} max={250} disabled={!canEdit} onChange={(v) => update("openings", sel.id, { sill: v })} />}
          {sel.kind === "door" && (
            <button type="button" disabled={!canEdit} className="rounded border px-2 py-1 text-xs" onClick={() => update("openings", sel.id, { flip: !sel.flip })}>Schimbă sensul de deschidere</button>
          )}
        </div>
      );
    }
    if (t === "room") {
      return (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold">Cameră · {(polygonArea(sel.points) / 10000).toFixed(1)} m²</h4>
          <input className="w-full rounded border border-slate-300 px-2 py-1 text-xs" value={sel.name} disabled={!canEdit}
            onChange={(e) => update("rooms", sel.id, { name: e.target.value })} />
          <select className="w-full rounded border border-slate-300 px-1 py-1 text-xs" value={sel.type} disabled={!canEdit}
            onChange={(e) => update("rooms", sel.id, { type: e.target.value, name: sel.name === "Cameră nouă" || Object.values(ROOM_TYPES).includes(sel.name) ? ROOM_TYPES[e.target.value] : sel.name })}>
            {Object.entries(ROOM_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <p className="mt-2 text-xs font-medium text-slate-600">Pardoseală: {MATERIALS[sel.floor || "parchet_stejar"]?.label}</p>
          <Swatches list={floorMats} value={sel.floor || "parchet_stejar"} disabled={!canEdit} onPick={(k) => update("rooms", sel.id, { floor: k })} />
          <button type="button" disabled={!canEdit} className="mt-2 w-full rounded border px-2 py-1 text-xs"
            onClick={() => {
              const ids = new Set(model.walls.filter((w) => sel.points.some(([x, y]) => (Math.hypot(w.x1 - x, w.y1 - y) < 30) || Math.hypot(w.x2 - x, w.y2 - y) < 30)).map((w) => w.id));
              toast.message(`${ids.size} pereți ating camera. Folosește pensula din tabul Materiale ca să vopsești fiecare față.`);
            }}>Ce pereți are camera?</button>
        </div>
      );
    }
    if (t === "item") {
      const prod = sel.product_id ? products.find((p) => p.id === sel.product_id) : null;
      return (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold">{sel.label || FURNITURE[sel.kind]?.label || "Obiect"}</h4>
          {prod && (
            <div className="flex gap-2 rounded border border-amber-200 bg-amber-50 p-2 text-[11px]">
              {prod.image_url && <img src={prod.image_url} alt="" className="h-12 w-12 rounded object-cover" />}
              <div>
                <p className="font-medium">{prod.partner_name}{prod.brand ? ` · ${prod.brand}` : ""}</p>
                {prod.price_min ? <p>de la {prod.price_min} {prod.currency}</p> : null}
                {prod.url && <a className="text-sky-600 underline" href={prod.url} target="_blank" rel="noreferrer">Vezi produsul</a>}
              </div>
            </div>
          )}
          <Num label="Lățime" value={sel.w} min={5} max={1000} disabled={!canEdit} onChange={(v) => update("items", sel.id, { w: v })} />
          <Num label="Adâncime" value={sel.d} min={5} max={1000} disabled={!canEdit} onChange={(v) => update("items", sel.id, { d: v })} />
          <Num label="Înălțime" value={sel.h} min={1} max={400} disabled={!canEdit} onChange={(v) => update("items", sel.id, { h: v })} />
          <Num label="Ridicare" value={sel.z || 0} min={0} max={300} disabled={!canEdit} onChange={(v) => update("items", sel.id, { z: v })} />
          <Num label="Rotație" value={sel.rot || 0} min={-360} max={360} step={15} suffix="°" disabled={!canEdit} onChange={(v) => update("items", sel.id, { rot: ((v % 360) + 360) % 360 })} />
          <label className="flex items-center justify-between text-xs"><span className="text-slate-500">Culoare</span>
            <input type="color" value={sel.color || "#a1a1aa"} disabled={!canEdit} onChange={(e) => update("items", sel.id, { color: e.target.value })} />
          </label>
          <div className="flex gap-2 pt-1">
            <button type="button" disabled={!canEdit} className="flex-1 rounded border px-2 py-1 text-xs"
              onClick={() => { const c = { ...sel, id: Math.random().toString(36).slice(2, 12), x: sel.x + 30, y: sel.y + 30 }; commit({ ...model, items: [...model.items, c] }); setSelection({ type: "item", id: c.id }); }}>Duplică</button>
            <button type="button" disabled={!canEdit} className="flex-1 rounded border border-red-200 px-2 py-1 text-xs text-red-600" onClick={deleteSelection}>Șterge</button>
          </div>
        </div>
      );
    }
    if (t === "underlay") {
      return (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold">Planul încărcat</h4>
          <p className="text-xs text-slate-500">Trage de imagine ca s-o aliniezi cu pereții. Pentru scară, folosește calibrarea (rigla).</p>
          <label className="flex items-center justify-between text-xs"><span className="text-slate-500">Transparență</span>
            <input type="range" min={0.05} max={1} step={0.05} value={sel.opacity ?? 0.5} disabled={!canEdit}
              onChange={(e) => setModel({ ...model, underlay: { ...model.underlay, opacity: parseFloat(e.target.value) } })} />
          </label>
          <button type="button" disabled={!canEdit} className="w-full rounded border border-red-200 px-2 py-1 text-xs text-red-600" onClick={deleteSelection}>Ascunde planul</button>
        </div>
      );
    }
    return null;
  })();

  const materialsPanel = (
    <div className="space-y-3">
      <p className="text-xs text-slate-600">Alege un material, apoi dă click în 3D pe fața unui perete sau pe o podea. Vopsești direct pe model.</p>
      <div className="flex gap-1">
        {[["wall", "Pereți"], ["floor", "Pardoseli"]].map(([k, l]) => (
          <button key={k} type="button" onClick={() => setPaint((p) => ({ key: p?.target === k ? p.key : (k === "wall" ? "vopsea_salvie" : "parchet_stejar"), target: k }))}
            className={`flex-1 rounded px-2 py-1 text-xs ${paint?.target === k ? "bg-sky-600 text-white" : "border"}`}>{l}</button>
        ))}
      </div>
      {paint ? (
        <>
          <Swatches list={paint.target === "wall" ? wallMats : floorMats} value={paint.key} onPick={(k) => setPaint({ ...paint, key: k })} disabled={!canEdit} />
          <button type="button" className="w-full rounded border px-2 py-1 text-xs" onClick={() => setPaint(null)}>Oprește pensula</button>
        </>
      ) : <p className="text-xs text-slate-400">Alege Pereți sau Pardoseli ca să pornești pensula.</p>}
    </div>
  );

  const catalogPanel = (
    <div className="space-y-3">
      <input className="w-full rounded border border-slate-300 px-2 py-1 text-xs" placeholder="Caută mobilier sau produse…" value={catFilter} onChange={(e) => setCatFilter(e.target.value)} />
      {products.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-semibold text-amber-700">Produse de la parteneri</p>
          <div className="grid grid-cols-2 gap-1.5">
            {products.filter((p) => !catFilter || `${p.name} ${p.partner_name} ${p.category}`.toLowerCase().includes(catFilter.toLowerCase())).map((p) => (
              <button key={p.id} type="button" disabled={!canEdit} title={`${p.name} · ${p.w}×${p.d}×${p.h} cm`}
                onClick={() => startPlace({ kind: FURNITURE[p.kind] ? p.kind : "box", w: p.w, d: p.d, h: p.h, color: FURNITURE[p.kind]?.color || "#d4d4d8", label: p.name, product_id: p.id })}
                className="overflow-hidden rounded border border-amber-200 text-left text-[10px] hover:ring-1 hover:ring-amber-400">
                {p.image_url ? <img src={p.image_url} alt="" className="h-16 w-full object-cover" /> : <div className="h-16 bg-amber-50" />}
                <div className="p-1"><p className="line-clamp-1 font-medium">{p.name}</p><p className="text-slate-500">{p.w}×{p.d}×{p.h} cm{p.price_min ? ` · ${p.price_min} ${p.currency}` : ""}</p></div>
              </button>
            ))}
          </div>
        </div>
      )}
      {Object.entries(furnByCat).map(([cat, list]) => {
        const l = list.filter(([, f]) => !catFilter || f.label.toLowerCase().includes(catFilter.toLowerCase()));
        if (!l.length) return null;
        return (
          <div key={cat}>
            <p className="mb-1 text-xs font-semibold text-slate-600">{cat}</p>
            <div className="grid grid-cols-2 gap-1.5">
              {l.map(([k, f]) => (
                <button key={k} type="button" disabled={!canEdit} onClick={() => startPlace({ kind: k, ...f })}
                  className={`flex items-center gap-1.5 rounded border px-1.5 py-1 text-left text-[11px] hover:bg-slate-50 ${placing?.kind === k && !placing.product_id ? "ring-2 ring-sky-500" : ""}`}>
                  <span className="h-4 w-4 shrink-0 rounded" style={{ background: f.color }} />
                  <span className="line-clamp-2">{f.label}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );

  const renderPanel = (
    <div className="space-y-2">
      <p className="text-xs text-slate-600">Randarea pornește de la unghiul curent din 3D și păstrează pereții, ușile și mobilierul. Schimbă doar finisajele și lumina, în stilul ales.</p>
      <label className="block text-xs"><span className="text-slate-500">Stil</span>
        <select className="mt-0.5 w-full rounded border border-slate-300 px-1 py-1 text-xs" value={renderOpt.style} onChange={(e) => setRenderOpt({ ...renderOpt, style: e.target.value })}>
          {Object.entries(STYLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <label className="block text-xs"><span className="text-slate-500">Camera (opțional)</span>
        <select className="mt-0.5 w-full rounded border border-slate-300 px-1 py-1 text-xs" value={renderOpt.room}
          onChange={(e) => { setRenderOpt({ ...renderOpt, room: e.target.value }); const r = model.rooms.find((x) => x.name === e.target.value); if (r && api3d.current) api3d.current.view("room", r.id); }}>
          <option value="">Tot apartamentul</option>
          {model.rooms.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
        </select>
      </label>
      <textarea className="w-full rounded border border-slate-300 px-2 py-1 text-xs" rows={2} maxLength={400} placeholder="Note (ex.: lumină caldă de seară, plante multe)"
        value={renderOpt.notes} onChange={(e) => setRenderOpt({ ...renderOpt, notes: e.target.value })} />
      <div className="flex gap-1">
        {[["persp", "Perspectivă"], ["top", "De sus"]].map(([k, l]) => (
          <button key={k} type="button" className="flex-1 rounded border px-2 py-1 text-[11px]" onClick={() => { if (view === "2d") setView("split"); setTimeout(() => api3d.current?.view(k), 50); }}>{l}</button>
        ))}
      </div>
      <button type="button" disabled={!canEdit || busy === "render" || (quota && quota.used >= quota.limit)} onClick={doRender}
        className="flex w-full items-center justify-center gap-1.5 rounded bg-violet-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
        {busy === "render" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
        Randare AI {quota ? `(${quota.used}/${quota.limit} luna asta)` : ""}
      </button>
      <div className="grid gap-2 pt-1">
        {(proj.renders || []).map((r) => <RenderThumb key={r.name} pid={id} r={r} canEdit={canEdit} onDelete={() => deleteRender(r.name)} />)}
        {!proj.renders?.length && <p className="text-center text-xs text-slate-400">Încă nicio randare.</p>}
      </div>
    </div>
  );

  const teamPanel = (
    <div className="space-y-3 text-xs">
      <p className="text-slate-600">Invită un designer să lucreze pe același proiect, sau pe cineva care doar să vadă. Persoana are nevoie de cont PropManage.</p>
      {proj.is_owner && (
        <div className="space-y-1.5">
          <input className="w-full rounded border border-slate-300 px-2 py-1" type="email" placeholder="email@exemplu.ro" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} />
          <div className="flex gap-1">
            <select className="flex-1 rounded border border-slate-300 px-1 py-1" value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value })}>
              <option value="designer">Designer (editează)</option><option value="viewer">Doar vizualizare</option>
            </select>
            <button type="button" onClick={addMember} className="rounded bg-sky-600 px-3 py-1 text-white">Invită</button>
          </div>
        </div>
      )}
      <ul className="divide-y rounded border">
        <li className="flex items-center justify-between px-2 py-1.5"><span>{proj.owner_email || "Proprietar"}</span><span className="text-slate-400">proprietar</span></li>
        {(proj.members || []).map((m) => (
          <li key={m.user_id} className="flex items-center justify-between px-2 py-1.5">
            <span>{m.name || m.email}</span>
            <span className="flex items-center gap-2 text-slate-400">{m.role === "designer" ? "designer" : "vizualizare"}
              {(proj.is_owner || m.user_id === (user?.id || user?._id)) && <button type="button" onClick={() => removeMember(m.user_id)} className="hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );

  const qtyPanel = (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-3 gap-1 text-center">
        <div className="rounded bg-slate-50 p-2"><p className="text-base font-semibold">{stats.area.toFixed(1)}</p><p className="text-slate-500">m² utili</p></div>
        <div className="rounded bg-slate-50 p-2"><p className="text-base font-semibold">{model.rooms.length}</p><p className="text-slate-500">camere</p></div>
        <div className="rounded bg-slate-50 p-2"><p className="text-base font-semibold">{stats.items}</p><p className="text-slate-500">obiecte</p></div>
      </div>
      <div>
        <p className="mb-1 font-semibold text-slate-600">Pardoseli</p>
        {Object.entries(q.floors).map(([k, v]) => <p key={k} className="flex justify-between"><span>{MATERIALS[k]?.label || k}</span><span>{v.toFixed(1)} m² <span className="text-slate-400">(+10% = {(v * 1.1).toFixed(1)})</span></span></p>)}
      </div>
      <div>
        <p className="mb-1 font-semibold text-slate-600">Pereți (ambele fețe, fără goluri)</p>
        {Object.entries(q.walls).map(([k, v]) => <p key={k} className="flex justify-between"><span>{MATERIALS[k]?.label || k}</span><span>{v.toFixed(1)} m²</span></p>)}
      </div>
      {model.items.some((i) => i.product_id) && (
        <div>
          <p className="mb-1 font-semibold text-slate-600">Produse de la parteneri</p>
          {model.items.filter((i) => i.product_id).map((i) => {
            const p = products.find((x) => x.id === i.product_id);
            return <p key={i.id} className="flex justify-between"><span className="line-clamp-1">{i.label}</span><span>{p?.price_min ? `${p.price_min} ${p.currency}` : "—"}</span></p>;
          })}
        </div>
      )}
      <p className="text-[11px] text-slate-400">Cantitățile sunt orientative. Verifică-le cu firma care execută lucrarea.</p>
    </div>
  );

  const TABS = [
    { id: "props", icon: Layers, label: "Proprietăți", body: propsPanel },
    { id: "catalog", icon: Box, label: "Mobilier", body: catalogPanel },
    { id: "materials", icon: Paintbrush, label: "Materiale", body: materialsPanel },
    { id: "render", icon: Sparkles, label: "Randare", body: renderPanel },
    { id: "team", icon: Users, label: "Echipă", body: teamPanel },
    { id: "qty", icon: Calculator, label: "Cantități", body: qtyPanel },
  ];

  const plan = (
    <Plan2D model={model} setModel={setModel} checkpoint={checkpoint} tool={canEdit ? tool : "select"} setTool={setTool}
      selection={selection} setSelection={setSelection} planUrl={planUrl} placing={placing} onCalibrate={onCalibrate}
      readOnly={!canEdit} fitSignal={fitSignal} products={products} />
  );
  const three = (
    <div className="relative h-full w-full">
      <View3D model={model} setModel={setModel} checkpoint={checkpoint} selection={selection} setSelection={setSelection}
        lowWalls={lowWalls} paint={paint} onPaint={onPaint} apiRef={api3d} products={products} readOnly={!canEdit} />
      <div className="absolute left-2 top-2 flex gap-1">
        <button type="button" onClick={() => setLowWalls((v) => !v)} className="rounded bg-white/90 px-2 py-1 text-[11px] shadow">{lowWalls ? "Pereți întregi" : "Pereți joși"}</button>
        <button type="button" onClick={() => api3d.current?.view("persp")} className="rounded bg-white/90 px-2 py-1 text-[11px] shadow">Resetează vederea</button>
      </div>
      {paint && <div className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded bg-sky-600 px-3 py-1 text-xs text-white shadow">Pensulă: {MATERIALS[paint.key]?.label}. Click pe {paint.target === "wall" ? "un perete" : "o podea"}.</div>}
    </div>
  );

  return (
    <div className="flex h-screen flex-col bg-slate-100 text-slate-800" data-testid="studio-editor">
      {/* bara de sus */}
      <header className="flex items-center gap-2 border-b bg-white px-3 py-2">
        <button type="button" onClick={async () => { if (saveTimer.current) await flush(); nav("/studio"); }} className="rounded p-1 hover:bg-slate-100" title="Înapoi"><ArrowLeft className="h-4 w-4" /></button>
        <input defaultValue={proj.name} disabled={!canEdit} onBlur={(e) => rename(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className="min-w-0 max-w-xs flex-1 rounded px-1.5 py-0.5 text-sm font-semibold hover:bg-slate-50 focus:bg-white focus:outline-sky-500" />
        <span className={`text-[11px] ${saveState === "error" ? "text-red-600" : "text-slate-400"}`} data-testid="studio-save-state">
          {!canEdit ? "doar vizualizare" : { saved: "Salvat", saving: "Se salvează…", dirty: "Modificări nesalvate", error: "Salvare eșuată" }[saveState]}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <div className="hidden overflow-hidden rounded border sm:flex">
            {[["2d", "2D"], ["split", "2D + 3D"], ["3d", "3D"]].map(([k, l]) => (
              <button key={k} type="button" onClick={() => setView(k)} className={`px-2.5 py-1 text-xs ${view === k ? "bg-slate-800 text-white" : "hover:bg-slate-50"}`}>{l}</button>
            ))}
          </div>
          <button type="button" onClick={undo} disabled={!past.current.length || !canEdit} className="rounded p-1.5 hover:bg-slate-100 disabled:opacity-30" title="Anulează (Ctrl+Z)"><Undo2 className="h-4 w-4" /></button>
          <button type="button" onClick={redo} disabled={!future.current.length || !canEdit} className="rounded p-1.5 hover:bg-slate-100 disabled:opacity-30" title="Refă (Ctrl+Shift+Z)"><Redo2 className="h-4 w-4" /></button>
          <button type="button" onClick={() => { setTab("render"); }} className="flex items-center gap-1 rounded bg-violet-600 px-2.5 py-1 text-xs font-medium text-white"><Sparkles className="h-3.5 w-3.5" /> Randare AI</button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* unelte */}
        <aside className="flex w-11 flex-col items-center gap-1 border-r bg-white py-2">
          {TOOLS.map((t) => (
            <button key={t.id} type="button" title={t.label} disabled={!canEdit && t.id !== "select"}
              onClick={() => { setTool(t.id); setPlacing(null); }}
              className={`rounded p-2 disabled:opacity-30 ${tool === t.id ? "bg-sky-100 text-sky-700" : "hover:bg-slate-100"}`} data-testid={`studio-tool-${t.id}`}>
              <t.icon className="h-4 w-4" />
            </button>
          ))}
          <div className="my-1 h-px w-6 bg-slate-200" />
          <button type="button" title="Încadrează tot" onClick={() => setFitSignal((s) => s + 1)} className="rounded p-2 hover:bg-slate-100"><Maximize className="h-4 w-4" /></button>
          {canEdit && (
            <>
              <button type="button" title="Încarcă poza planului" onClick={() => fileRef.current?.click()} className="rounded p-2 hover:bg-slate-100">
                {busy === "upload" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              </button>
              <button type="button" title="Citește planul cu AI (pereți, uși, camere)" disabled={!proj.plan_image || !!busy} onClick={recognize}
                className="rounded p-2 text-violet-600 hover:bg-violet-50 disabled:opacity-30" data-testid="studio-recognize">
                {busy === "recognize" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              </button>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { uploadPlan(e.target.files?.[0]); e.target.value = ""; }} />
            </>
          )}
          {selection && canEdit && (
            <button type="button" title="Șterge selecția (Delete)" onClick={deleteSelection} className="mt-auto rounded p-2 text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
          )}
        </aside>

        {/* zona de lucru */}
        <main className={`grid min-w-0 flex-1 ${view === "split" ? "grid-cols-1 grid-rows-2 lg:grid-cols-2 lg:grid-rows-1" : "grid-cols-1"}`}>
          {view !== "3d" && <section className="relative min-h-0 border-r bg-white">{plan}
            {tool === "place" && placing && <div className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 rounded bg-sky-600 px-3 py-1 text-xs text-white shadow">Plasezi: {placing.label}. Esc anulează.</div>}
            {!model.walls.length && !proj.plan_image && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="pointer-events-auto max-w-sm rounded-lg bg-white/95 p-5 text-center text-sm shadow-lg">
                  <ImageIcon className="mx-auto mb-2 h-8 w-8 text-slate-400" />
                  <p className="mb-3 font-medium">Începe cu planul locuinței</p>
                  <p className="mb-4 text-xs text-slate-500">Încarcă o poză sau o scanare a planului și îl transformăm automat în pereți, uși și camere. Sau desenează pereții cu unealta creion.</p>
                  {canEdit && <button type="button" onClick={() => fileRef.current?.click()} className="rounded bg-sky-600 px-4 py-2 text-xs font-medium text-white">Încarcă planul</button>}
                </div>
              </div>
            )}
            {proj.plan_image && !model.walls.length && canEdit && (
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2">
                <button type="button" onClick={recognize} disabled={!!busy} className="flex items-center gap-1.5 rounded-full bg-violet-600 px-4 py-2 text-xs font-medium text-white shadow-lg disabled:opacity-60">
                  {busy === "recognize" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />} Transformă planul în 3D cu AI
                </button>
              </div>
            )}
          </section>}
          {view !== "2d" && <section className="relative min-h-0">{three}</section>}
        </main>

        {/* panou dreapta */}
        <aside className="flex w-72 shrink-0 flex-col border-l bg-white">
          <nav className="grid grid-cols-6 border-b">
            {TABS.map((t) => (
              <button key={t.id} type="button" title={t.label} onClick={() => setTab(t.id)}
                className={`flex flex-col items-center gap-0.5 py-1.5 text-[9px] ${tab === t.id ? "border-b-2 border-sky-600 text-sky-700" : "text-slate-500 hover:bg-slate-50"}`}>
                <t.icon className="h-4 w-4" />{t.label}
              </button>
            ))}
          </nav>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">{TABS.find((t) => t.id === tab)?.body}</div>
        </aside>
      </div>
    </div>
  );
}
