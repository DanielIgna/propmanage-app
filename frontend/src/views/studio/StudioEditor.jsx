/**
 * Editorul studio: compune store-ul modelului (model/useStudioStore), uneltele (tools.js),
 * vederile (Plan2D, View3D) și panourile din dreapta (panels/). Logica de domeniu stă în model/schema.js.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import axios from "axios";
import {
  ArrowLeft, MousePointer2, Maximize,
  Undo2, Redo2, Sparkles, Trash2, Upload, Wand2, Image as ImageIcon, Loader2, ListChecks,
} from "lucide-react";
import { toast } from "sonner";
import { API } from "../DashShared";
import { useAuth } from "../../auth";
import Plan2D from "./Plan2D";
import View3D from "./View3D";
import TourBar from "./TourBar";
import Elevation from "./Elevation";
import { MATERIALS, scaleModel } from "./studioLib";
import { registerCustom } from "./model/customMaterial";
import { findElement, isLocked } from "./model/schema";
import { remediation, remediationSummary, levelFlags, addFlag, isoDay } from "./model/care";
import { roomHealth, evalReadings, addReading, healthScore, HEALTH_COLOR, HEALTH_LABEL } from "./model/health";
import { technicalSheets, printSheets } from "./model/techplan";
import useStudioStore, { errMsg } from "./model/useStudioStore";
import { TOOLS, TOOL_BY_KEY, toolTitle } from "./tools";
import { PANELS } from "./panels";
import { LevelMenu, PlanMenu, VariantMenu } from "./ProjectMenus";
import { useBlobUrl } from "./ui";
import QuoteDialog from "./QuoteDialog";
import PhotoMaterialDialog from "./PhotoMaterialDialog";
import RoomPhotoDialog from "./RoomPhotoDialog";
import GuidedDesignDialog from "./GuidedDesignDialog";
import LidarImportDialog from "./LidarImportDialog";
import { quoteOf } from "./model/quote";
import { autoPipeline } from "./model/autoPoints";
import StartGuide from "./StartGuide";
import { useEntitlements } from "../../hooks/useEntitlements";

const SAVE_LABEL = { saved: "Salvat", saving: "Se salvează…", dirty: "Modificări nesalvate", error: "Salvare eșuată" };

/** Cheie pe id: la trecerea pe altă variantă, editorul pornește curat (istoric, selecție, salvare). */
export default function StudioEditor() {
  const { id } = useParams();
  return <Editor key={id} />;
}

function Editor() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const [proj, setProj] = useState(null);
  const [err, setErr] = useState(null);
  const [view, setView] = useState("split");
  const [tool, setTool] = useState("select");
  const [selection, setSelection] = useState(null);
  const [placing, setPlacing] = useState(null);
  const [tab, setTab] = useState("props");
  const [fitSignal, setFitSignal] = useState(0);
  const [lowWalls, setLowWalls] = useState(false);
  const [xray, setXray] = useState(false);
  const [mark, setMark] = useState(null); // punctul unui conflict arătat pe plan: [x, y, z]
  const [planKey, setPlanKey] = useState(null); // planul de instalații evidențiat (cheie din PLANS) sau null = toate
  const [zones, setZones] = useState(false); // zonele de remediat și notițele în 3D
  const [pinMode, setPinMode] = useState(null); // {kind} cât timp se pune un marcaj în 3D ({kind:"reading", reading} = o măsurătoare)
  const [activeZone, setActiveZone] = useState(null); // semnul pe care s-a dat click: cardul cu „Cere ofertă”
  const [quoteZone, setQuoteZone] = useState(null);
  const [guided, setGuided] = useState(false); // dialogul „Design ghidat”
  const [roomPhoto, setRoomPhoto] = useState(false); // dialogul „Camera ta din poze”
  const [lidar, setLidar] = useState(false); // dialogul „Importă scanare LiDAR”
  const [photoMat, setPhotoMat] = useState(null); // {target} → dialogul „Material din poză”
  const { hasFeature } = useEntitlements();
  const [healthMap, setHealthMap] = useState(null); // id-ul evaluării arătate ca hartă pe camere, sau null
  const [paint, setPaint] = useState(null); // {key, target:'wall'|'floor'}
  const [products, setProducts] = useState([]);
  const [library, setLibrary] = useState([]); // modele 3D libere găzduite în /studio-models
  const [busy, setBusy] = useState(null);
  const [guide, setGuideRaw] = useState(() => { try { return localStorage.getItem("studio-guide-hidden") !== "1"; } catch { return true; } });
  const setGuide = (v) => setGuideRaw((g) => {
    const n = typeof v === "function" ? v(g) : v;
    try { localStorage.setItem("studio-guide-hidden", n ? "0" : "1"); } catch { /* fără stocare */ }
    return n;
  });
  const [quota, setQuota] = useState(null);
  const api3d = useRef(null);
  const moveRef = useRef({ x: 0, y: 0 });
  const [walk, setWalk] = useState(false);
  const [eye, setEye] = useState(null);
  const fileRef = useRef(null);

  const canEdit = !!proj?.can_edit;
  const store = useStudioStore(id, canEdit);
  const { model, modelRef, setModel, load, checkpoint, commit, undo, redo, update, remove, flush, pending, canUndo, canRedo, saveState } = store;
  const planUrl = useBlobUrl(id, proj?.plan_image?.name);
  const zoneList = useMemo(() => (zones && model ? remediation(model, isoDay(new Date())) : null), [zones, model]);
  const flagList = useMemo(() => (zones && model ? levelFlags(model) : null), [zones, model]);
  const health = useMemo(() => {
    const ev = healthMap && model ? (model.evals || []).find((e) => e.id === healthMap) : null;
    return ev ? { ev, rooms: roomHealth(model, ev.id), readings: evalReadings(model, ev.id) } : null;
  }, [healthMap, model]);
  useEffect(() => {
    if (!paint) return undefined;
    const esc = (e) => { if (e.key === "Escape" && !photoMat) setPaint(null); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [paint, photoMat]);
  useEffect(() => {
    if (!pinMode) return undefined;
    const esc = (e) => { if (e.key === "Escape") setPinMode(null); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [pinMode]);
  const onPin = useCallback((at) => {
    if (pinMode?.kind === "reading") {
      const { model: m, reading } = addReading(modelRef.current, { ...pinMode.reading, at }, user?.name || user?.email);
      setPinMode(null);
      if (reading) { commit(m); setHealthMap(reading.eval); }
      return;
    }
    const kind = pinMode?.kind || "note";
    const text = window.prompt(kind === "note" ? "Textul notiței" : "Ce trebuie remediat aici?", "");
    setPinMode(null);
    if (text === null) return;
    const { model: m } = addFlag(modelRef.current, { kind, text, at }, user?.name || user?.email);
    commit(m);
    setZones(true);
  }, [pinMode, modelRef, commit, user]);

  // ------------------------------------------------------------ încărcare
  useEffect(() => {
    let alive = true;
    axios.get(`${API}/studio/projects/${id}`)
      .then((r) => { if (!alive) return; setProj(r.data); load(r.data.model); setFitSignal((s) => s + 1); })
      .catch((e) => alive && setErr(errMsg(e, "Nu am putut deschide proiectul.")));
    axios.get(`${API}/studio/catalog`).then((r) => alive && setProducts(r.data.products || [])).catch(() => {});
    fetch("/studio-models/manifest.json").then((r) => (r.ok ? r.json() : { models: [] }))
      .then((j) => alive && setLibrary((j.models || []).filter((m) => /^\/studio-models\/[a-z0-9_\-/]+\.glb$/.test(m.url || ""))))
      .catch(() => {});
    axios.get(`${API}/studio/projects`).then((r) => alive && setQuota({ used: r.data.renders_used, limit: r.data.render_limit })).catch(() => {});
    return () => { alive = false; };
  }, [id, load]);

  const removeSelection = useCallback(() => {
    if (!selection || !canEdit) return;
    if (isLocked(modelRef.current, selection)) { toast.message("Elementul e blocat. Deblochează-l din Proprietăți ca să-l ștergi."); return; }
    remove(selection.type, selection.id);
    setSelection(null);
  }, [selection, canEdit, remove]);

  useEffect(() => {
    const h = (e) => {
      const tag = (e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && k === "y") { e.preventDefault(); redo(); return; }
      if (mod && k === "s") { e.preventDefault(); flush(); return; }
      if ((e.key === "Delete" || e.key === "Backspace") && selection) { e.preventDefault(); removeSelection(); return; }
      if (!mod && !e.altKey && TOOL_BY_KEY[k] && (canEdit || TOOLS.find((t) => t.id === TOOL_BY_KEY[k])?.readOnlyOk)) { setTool(TOOL_BY_KEY[k]); setPlacing(null); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [undo, redo, flush, removeSelection, selection, canEdit]);

  // ------------------------------------------------------------ acțiuni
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
      load(r.data.model, { record: true });
      setFitSignal((s) => s + 1);
      toast.success("Planul a fost încărcat. Îl poți citi automat sau poți desena peste el.");
    } catch (e) { toast.error(errMsg(e, "Nu am putut încărca imaginea.")); }
    setBusy(null);
  };

  const recognize = async () => {
    if (pending()) await flush();
    setBusy("recognize");
    try {
      const r = await axios.post(`${API}/studio/projects/${id}/recognize`);
      load(r.data.model, { record: true });
      setProj((p) => ({ ...p, recognize_info: r.data.info }));
      setFitSignal((s) => s + 1);
      const i = r.data.info || {};
      toast.success(`Am găsit ${i.walls ?? r.data.model.walls.length} pereți și ${i.rooms ?? r.data.model.rooms.length} camere. Verifică și corectează unde e nevoie.`);
      if (i.scale_note) toast.message(i.scale_note);
      if (modelRef.current?.rooms?.length) runPipeline();
    } catch (e) { toast.error(errMsg(e, "Nu am putut citi planul.")); }
    setBusy(null);
  };

  // F2: puncte electrice standard + instalațiile complete, ca un singur pas de anulare
  const runPipeline = () => {
    const r = autoPipeline(modelRef.current);
    commit(r.model);
    if (r.errors.length) toast.error(r.errors[0]);
    else toast.success(r.added ? `Am pus ${r.added} puncte standard și am generat instalațiile. Le poți muta sau șterge oricând.` : "Instalațiile au fost generate.");
  };

  const rename = async (name) => {
    if (!name.trim() || name === proj.name) return;
    try { await axios.put(`${API}/studio/projects/${id}`, { name }); setProj((p) => ({ ...p, name })); } catch (e) { toast.error(errMsg(e, "Nu am putut redenumi.")); }
  };

  const startPlace = (spec) => {
    setPlacing(spec);
    setTool("place");
    if (view === "3d") setView("split");
    toast.message(spec.hint || "Click pe plan unde vrei să pui obiectul. Se lipește singur de perete.");
  };

  const onPaint = ({ wall, side, room }) => {
    if (!paint || !canEdit) return;
    const m = modelRef.current;
    if (wall && paint.target === "wall") {
      const w = m.walls.find((x) => x.id === wall);
      if (w) update("wall", wall, { finish: { ...(w.finish || {}), [side]: paint.key } });
    } else if (room && paint.target === "floor") {
      update("room", room, { floor: paint.key });
    } else if (room && paint.target === "ceiling") {
      update("room", room, { ceiling: paint.key });
    }
  };

  // materialele din poză ale proiectului intră în catalog înainte de randare
  useMemo(() => registerCustom(MATERIALS, model?.materials), [model?.materials]);

  const sel = useMemo(() => (selection && model ? findElement(model, selection.type, selection.id) : null), [selection, model]);

  if (err) {
    return (
      <div className="mx-auto max-w-lg p-10 text-center">
        <p className="mb-4 text-slate-700">{err}</p>
        <Link to="/studio" className="text-sky-600 underline">Înapoi la designurile mele</Link>
      </div>
    );
  }
  if (!proj || !model) return <div className="flex h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>;

  // contextul comun pentru panouri: tot ce le trebuie, fără prop drilling individual
  const ctx = {
    id, user, proj, setProj, model, modelRef, setModel, commit, update, canEdit,
    sel, selection, setSelection, removeSelection, products, library, placing, startPlace,
    paint, setPaint, api3d, view, setView, quota, setQuota, mark, setMark,
    openPhotoMaterial: (target = null) => setPhotoMat({ target }),
    openRoomPhoto: () => setRoomPhoto(true),
    openGuided: () => setGuided(true),
    openLidar: () => setLidar(true),
    zones, setZones, pinMode, setPinMode: (p) => { setPinMode(p); if (p) setZones(true); },
    focus3d: (at) => api3d.current?.focus?.(at),
    healthMap, setHealthMap, runPipeline,
  };
  const Panel = PANELS.find((p) => p.id === tab)?.Component;

  const plan = (
    <Plan2D model={model} setModel={setModel} checkpoint={checkpoint} tool={canEdit ? tool : "select"} setTool={setTool}
      selection={selection} setSelection={setSelection} planUrl={planUrl} placing={placing} onCalibrate={onCalibrate}
      readOnly={!canEdit} fitSignal={fitSignal} products={products} eye={walk ? eye : null}
      onGoView={(view === "split" || view === "3d") ? (v) => api3d.current?.goTo(v, 1100) : undefined} plan={planKey} mark={mark} />
  );
  const printPlans = (only) => {
    const m = modelRef.current;
    if (!(m.walls || []).length && !(m.fixtures || []).length) { toast.error("Planul e gol: desenează întâi pereții."); return; }
    const sheets = technicalSheets(m, { project: proj.name, author: user?.name || "" }, only ? ["arhitectura", only] : null);
    printSheets(sheets, `${proj.name || "Proiect"} - planse`);
    toast.success(`${sheets.length === 1 ? "O planșă" : `${sheets.length} planșe`} A3: alege „Salvează ca PDF” în fereastra de printare.`);
  };
  const three = (
    <div className="relative h-full w-full">
      <View3D model={model} setModel={setModel} checkpoint={checkpoint} selection={selection} setSelection={setSelection}
        lowWalls={lowWalls} paint={paint} onPaint={onPaint} apiRef={api3d} products={products} readOnly={!canEdit}
        walk={walk} moveRef={moveRef} onPose={setEye} xray={xray} plan={planKey}
        zones={zoneList} flags={flagList} pinMode={pinMode} onPin={onPin} health={health}
        onZone={(z) => { if (z.ref) setSelection(z.ref); setMark(z.at); setTab(z.source === "evaluare" ? "health" : "care"); setActiveZone(z); }} />
      <TourBar model={model} modelRef={modelRef} commit={commit} canEdit={canEdit} api3d={api3d} walk={walk} setWalk={(f) => { setWalk(f); setEye(null); }} moveRef={moveRef} />
      {/* sub pastilele Realist / Secțiune / Straturi (dreapta sus), ca să nu se suprapună pe ecrane înguste */}
      <div className="absolute left-2 top-14 flex max-w-[calc(100%-1rem)] flex-wrap gap-1">
        <button type="button" onClick={() => setLowWalls((v) => !v)} className="rounded bg-white/90 px-2 py-1 text-[11px] shadow">{lowWalls ? "Pereți întregi" : "Pereți joși"}</button>
        <button type="button" onClick={() => setXray((v) => !v)} aria-pressed={xray} data-testid="studio-xray"
          title="Pereți și podele transparente, ca să vezi țevile și cablurile din ele"
          className={`rounded px-2 py-1 text-[11px] shadow ${xray ? "bg-sky-600 text-white" : "bg-white/90"}`}>Raze X</button>
        <button type="button" onClick={() => api3d.current?.view("persp")} className="rounded bg-white/90 px-2 py-1 text-[11px] shadow">Resetează vederea</button>
        <button type="button" onClick={() => setZones((v) => !v)} aria-pressed={zones} data-testid="studio-zones"
          title="Arată ce trebuie remediat și ce e la limită"
          className={`rounded px-2 py-1 text-[11px] shadow ${zones ? "bg-red-600 text-white" : "bg-white/90"}`}>Remedieri</button>
      </div>
      {zones && zoneList && !health && <ZoneLegend list={zoneList} />}
      {activeZone && (zones || health) && <ZoneCard zone={activeZone} quote={quoteOf(model, activeZone.id)} canQuote={hasFeature("house_health_advanced")}
        onQuote={() => setQuoteZone(activeZone)} onClose={() => setActiveZone(null)} />}
      {quoteZone && <QuoteDialog zone={quoteZone} modelRef={modelRef} commit={commit} api3d={api3d} user={user} onClose={() => setQuoteZone(null)} />}
      {photoMat && <PhotoMaterialDialog modelRef={modelRef} commit={commit} selection={selection} initialTarget={photoMat.target}
        onClose={() => setPhotoMat(null)}
        onDone={({ key, target, count, brush }) => {
          if (brush && target) setPaint({ key, target });
          toast.success(count ? `Materialul e pus pe ${count === 1 ? "un element" : `${count} elemente`}. Ctrl+Z anulează.` : brush ? "Materialul e în paletă. Dă click pe suprafețe." : "Materialul e salvat în paletă.");
        }} />}
      {guided && <GuidedDesignDialog modelRef={modelRef} commit={commit} products={products} onClose={() => setGuided(false)}
        onDone={({ rooms, items }) => toast.success(`Design aplicat în ${rooms === 1 ? "o cameră" : `${rooms} camere`}${items ? `, ${items} obiecte noi` : ""}. Ctrl+Z anulează.`)} />}
      {roomPhoto && <RoomPhotoDialog projectId={id} modelRef={modelRef} commit={commit} selection={selection}
        onClose={() => setRoomPhoto(false)}
        onDone={({ placed, skipped }) => toast.success(`Am pus ${placed === 1 ? "un obiect" : `${placed} obiecte`} în cameră${skipped ? ` (${skipped} nu au încăput)` : ""}. Ctrl+Z anulează.`)} />}
      {lidar && <LidarImportDialog modelRef={modelRef} commit={commit} onClose={() => setLidar(false)}
        onDone={(st) => toast.success(`Scanare importată: ${st.rooms} ${st.rooms === 1 ? "cameră" : "camere"}, ${st.walls} pereți, ${st.items} obiecte. Ctrl+Z anulează.`)} />}
      {health && <HealthLegend health={health} onClose={() => setHealthMap(null)} />}
      {pinMode && <div className="pointer-events-none absolute left-1/2 top-10 -translate-x-1/2 rounded px-3 py-1 text-xs text-white shadow" style={{ background: PIN_BG[pinMode.kind] || PIN_BG.note }}>Click pe locul {pinMode.kind === "reading" ? "măsurătorii" : "marcajului"}. Esc anulează.</div>}
      {paint && <div className="absolute bottom-14 left-1/2 -translate-x-1/2 rounded bg-sky-600 px-3 py-1 text-xs text-white shadow">Pensulă: {MATERIALS[paint.key]?.label}. Click pe {paint.target === "wall" ? "un perete" : paint.target === "ceiling" ? "o cameră (în 3D, tavanul se vede de jos)" : "o podea"}. Esc oprește.</div>}
    </div>
  );

  return (
    <div className="flex h-screen flex-col bg-slate-100 text-slate-800" data-testid="studio-editor">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b bg-white px-3 py-2">
        <button type="button" onClick={async () => { if (pending()) await flush(); nav("/studio"); }} className="rounded p-1 hover:bg-slate-100" title="Înapoi"><ArrowLeft className="h-4 w-4" /></button>
        <input defaultValue={proj.name} disabled={!canEdit} onBlur={(e) => rename(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className="min-w-[8rem] max-w-xs flex-1 rounded px-1.5 py-0.5 text-sm font-semibold hover:bg-slate-50 focus:bg-white focus:outline-sky-500" />
        <VariantMenu proj={proj} setProj={setProj} canEdit={canEdit} flush={flush} pending={pending} nav={nav} />
        <LevelMenu model={model} modelRef={modelRef} commit={commit} canEdit={canEdit} onSwitch={() => { setSelection(null); setPlacing(null); setWalk(false); setFitSignal((s) => s + 1); }} />
        <PlanMenu model={model} plan={planKey} setPlan={setPlanKey} onPick={() => setXray(true)} onPrint={printPlans} />
        <span className={`hidden text-[11px] sm:inline ${saveState === "error" ? "text-red-600" : "text-slate-400"}`} data-testid="studio-save-state">
          {!canEdit ? "doar vizualizare" : SAVE_LABEL[saveState]}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <div className="hidden overflow-hidden rounded border sm:flex">
            {[["2d", "2D"], ["split", "2D + 3D"], ["elev", "Pereți"], ["3d", "3D"]].map(([k, l]) => (
              <button key={k} type="button" onClick={() => setView(k)} className={`px-2.5 py-1 text-xs ${view === k ? "bg-slate-800 text-white" : "hover:bg-slate-50"}`}>{l}</button>
            ))}
          </div>
          <button type="button" onClick={undo} disabled={!canUndo || !canEdit} className="rounded p-1.5 hover:bg-slate-100 disabled:opacity-30" title="Anulează (Ctrl+Z)"><Undo2 className="h-4 w-4" /></button>
          <button type="button" onClick={redo} disabled={!canRedo || !canEdit} className="rounded p-1.5 hover:bg-slate-100 disabled:opacity-30" title="Refă (Ctrl+Shift+Z)"><Redo2 className="h-4 w-4" /></button>
          <button type="button" onClick={() => setTab("render")} className="flex items-center gap-1 rounded bg-violet-600 px-2.5 py-1 text-xs font-medium text-white"><Sparkles className="h-3.5 w-3.5" /> Randare AI</button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-11 flex-col items-center gap-1 border-r bg-white py-2">
          {TOOLS.map((t) => {
            const Icon = t.icon || MousePointer2;
            return (
              <button key={t.id} type="button" title={toolTitle(t)} disabled={!canEdit && !t.readOnlyOk}
                onClick={() => { setTool(t.id); setPlacing(null); }}
                className={`rounded p-2 disabled:opacity-30 ${tool === t.id ? "bg-sky-100 text-sky-700" : "hover:bg-slate-100"}`} data-testid={`studio-tool-${t.id}`}>
                <Icon className="h-4 w-4" />
              </button>
            );
          })}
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
          {canEdit && (
            <button type="button" title="Ghid de start" onClick={() => setGuide((g) => !g)} data-testid="studio-guide-toggle"
              className={`rounded p-2 ${guide ? "bg-emerald-100 text-emerald-700" : "hover:bg-slate-100"}`}><ListChecks className="h-4 w-4" /></button>
          )}
          {selection && canEdit && (
            <button type="button" title="Șterge selecția (Delete)" onClick={removeSelection} className="mt-auto rounded p-2 text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
          )}
        </aside>

        <main className={`grid min-w-0 flex-1 ${view === "split" || view === "elev" ? "grid-cols-1 grid-rows-2 lg:grid-cols-2 lg:grid-rows-1" : "grid-cols-1"}`}>
          {view !== "3d" && <section className="relative min-h-0 border-r bg-white">{plan}
            {tool === "place" && placing && <div className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 rounded bg-sky-600 px-3 py-1 text-xs text-white shadow">Plasezi: {placing.label}. {placing.run ? "Click pe puncte, Enter sau dublu-click termină." : ""} Esc anulează.</div>}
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
            {canEdit && guide && (model.walls.length > 0 || proj.plan_image) && (
              <StartGuide model={model} onClose={() => setGuide(false)} onRun={runPipeline}
                onTool={(t) => { setTool(t); setPlacing(null); }} onTab={setTab} />
            )}
          </section>}
          {view === "elev" && <section className="relative min-h-0">
            <Elevation model={model} setModel={setModel} checkpoint={checkpoint} selection={selection} setSelection={setSelection}
              readOnly={!canEdit} tool={canEdit ? tool : "select"} setTool={setTool} placing={placing} />
          </section>}
          {(view === "split" || view === "3d") && <section className="relative min-h-0">{three}</section>}
        </main>

        <aside className="flex w-72 shrink-0 flex-col border-l bg-white">
          <nav className="grid grid-cols-9 border-b">
            {PANELS.map((t) => (
              <button key={t.id} type="button" title={t.label} onClick={() => setTab(t.id)}
                className={`flex flex-col items-center gap-0.5 py-1.5 text-[9px] ${tab === t.id ? "border-b-2 border-sky-600 text-sky-700" : "text-slate-500 hover:bg-slate-50"}`}>
                <t.icon className="h-4 w-4" />{t.label}
              </button>
            ))}
          </nav>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">{Panel && <Panel ctx={ctx} />}</div>
        </aside>
      </div>
    </div>
  );
}

const PIN_BG = { fix: "#dc2626", limit: "#d97706", note: "#0284c7", reading: "#0f766e" };

/** Legenda hărții pe camere: scorul evaluării și ce înseamnă fiecare culoare. */
function HealthLegend({ health, onClose }) {
  const { ev, rooms } = health;
  const score = healthScore(rooms);
  const count = (lv) => rooms.filter((r) => r.level === lv).length;
  const d = ev.date ? ev.date.split("-").reverse().join(".") : "";
  return (
    <div className="absolute bottom-14 left-2 max-w-[15rem] rounded-lg bg-white/95 p-2.5 text-[11px] shadow" data-testid="studio-health-legend">
      <div className="mb-1 flex items-start gap-2">
        <p className="flex-1 font-semibold text-slate-800">Starea camerelor · {d}{ev.title ? ` · ${ev.title}` : ""}</p>
        <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700" title="Ascunde harta">×</button>
      </div>
      {score != null && <p className="mb-1">Scor general: <b data-testid="studio-health-score">{score}</b>/100</p>}
      {["ok", "limit", "fix", "none"].map((lv) => (
        <p key={lv} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: HEALTH_COLOR[lv] }} /><b>{count(lv)}</b> {HEALTH_LABEL[lv].toLowerCase()}
        </p>
      ))}
      <p className="mt-1 text-slate-500">Culoarea camerei = cea mai slabă măsurătoare din ea. Click pe un punct pentru detalii.</p>
    </div>
  );
}

const ZONE_LEVEL = { fix: ["De remediat", "bg-red-600"], limit: ["La limită", "bg-amber-500"], note: ["Notiță", "bg-sky-600"] };
const fmtDay = (iso) => (iso ? new Date(iso).toLocaleDateString("ro-RO") : "");

/** Cardul semnului selectat în 3D: problema și „Cere ofertă” (Pro și Premium). */
function ZoneCard({ zone, quote, canQuote, onQuote, onClose }) {
  const [label, dot] = ZONE_LEVEL[zone.level] || ZONE_LEVEL.note;
  const actionable = zone.level === "fix" || zone.level === "limit";
  return (
    <div className="absolute right-2 top-24 z-10 w-72 max-w-[calc(100%-1rem)] rounded-lg bg-white/95 p-3 text-xs shadow-lg" data-testid="studio-zone-card">
      <div className="mb-1 flex items-center justify-between">
        <span className="flex items-center gap-1.5 font-semibold text-slate-800"><span className={`h-2.5 w-2.5 rounded-full ${dot}`} />{label}</span>
        <button type="button" onClick={onClose} aria-label="Închide" className="rounded px-1 text-slate-400 hover:bg-slate-100">✕</button>
      </div>
      <p className="text-slate-700">{zone.msg}</p>
      {actionable && (quote ? (
        <p className="mt-2 rounded bg-emerald-50 px-2 py-1 text-emerald-800" data-testid="studio-zone-quoted">
          Ofertă cerută pe {fmtDay(quote.date)}.{" "}
          {quote.request_id && <Link to={`/client/requests/${quote.request_id}/offers`} className="underline">Vezi ofertele</Link>}
        </p>
      ) : canQuote ? (
        <button type="button" onClick={onQuote} data-testid="studio-zone-quote"
          className="mt-2 w-full rounded bg-red-600 px-2 py-1.5 font-medium text-white hover:bg-red-700">Cere ofertă</button>
      ) : (
        <p className="mt-2 rounded bg-slate-50 px-2 py-1 text-slate-600">Cererea de ofertă direct din 3D e inclusă în pachetele Pro și Premium. <Link to="/pricing" className="underline">Vezi pachetele</Link></p>
      ))}
    </div>
  );
}

/** Legenda pentru client: ce înseamnă culorile din 3D și câte probleme sunt. */
function ZoneLegend({ list }) {
  const s = remediationSummary(list);
  return (
    <div className="absolute bottom-14 left-2 max-w-[15rem] rounded-lg bg-white/95 p-2.5 text-[11px] shadow" data-testid="studio-zone-legend">
      <p className="mb-1 font-semibold text-slate-800">{s.fix || s.limit ? "Ce trebuie rezolvat" : "Nicio problemă găsită"}</p>
      <p className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-red-600" /><b>{s.fix}</b> de remediat: conflicte, măsurători peste prag, garanții expirate, revizii întârziate</p>
      <p className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" /><b>{s.limit}</b> la limită: merg acum, dar trebuie urmărite</p>
      <p className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-sky-600" />notițe puse în 3D</p>
      <p className="mt-1 text-slate-500">Click pe un semn ca să vezi detalii în tabul Fișă.</p>
    </div>
  );
}
