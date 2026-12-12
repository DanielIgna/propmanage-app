/**
 * Panoul Randare:
 *  - Foto realistă (gratuit, în browser): path tracing pe scena exactă, cadru de fotograf, lumină zi/seară/noapte;
 *  - AI fidel: pornește de la o foto 3D și îmbunătățește doar realismul (nimic adăugat sau mutat), cu înainte/după;
 *  - Randare AI în stil (consumă din cota lunară).
 */
import { useRef, useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { Camera, Download, Loader2, Save, Sparkles, Square } from "lucide-react";
import { API } from "../../DashShared";
import { MATERIALS, FURNITURE, STYLES } from "../studioLib";
import { errMsg } from "../model/useStudioStore";
import { RenderThumb } from "../ui";
import { PHOTO_FORMATS, PHOTO_QUALITY, PHOTO_LIGHT, photoSize } from "../photoRender";

const sel = "mt-0.5 w-full rounded border border-slate-300 px-1 py-1 text-xs";

/** Finisajele și obiectele din model, pentru promptul AI. */
function sceneFacts(m) {
  const mats = new Set();
  m.rooms.forEach((r) => r.floor && mats.add(MATERIALS[r.floor]?.label));
  m.walls.forEach((w) => ["a", "b"].forEach((s) => w.finish?.[s] && mats.add(MATERIALS[w.finish[s]]?.label)));
  const items = [...new Set(m.items.map((i) => i.label || FURNITURE[i.kind]?.label || i.kind))].slice(0, 30);
  return { materials: [...mats].filter(Boolean).slice(0, 20), items };
}

const blobToDataUrl = (b) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(b); });

export default function RenderPanel({ ctx }) {
  const { id, proj, setProj, model, modelRef, api3d, view, setView, canEdit, quota, setQuota } = ctx;
  const [opt, setOpt] = useState({ style: "modern", room: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState({ room: model.rooms[0]?.id || "", format: "16:9", light: "zi", quality: "buna", mep: false });
  const [run, setRun] = useState(null); // { progress, samples } în timpul randării
  const [shot, setShot] = useState(null); // ultima foto randată, încă nesalvată
  const [saving, setSaving] = useState(false);
  const [faithful, setFaithful] = useState("");
  const abortRef = useRef(null);
  const noQuota = quota && quota.used >= quota.limit;

  const need3d = () => {
    if (api3d.current) return false;
    setView("3d");
    toast.message("Am deschis vederea 3D. Apasă din nou.");
    return true;
  };

  const frame = (p = photo) => {
    if (!api3d.current?.photoView) return;
    const f = PHOTO_FORMATS[p.format];
    if (p.room) api3d.current.photoView(p.room, f.hfov, f.aspect);
  };
  const setP = (patch) => { const p = { ...photo, ...patch }; setPhoto(p); if ("room" in patch || "format" in patch) frame(p); };

  const doPhoto = async () => {
    if (need3d()) return;
    if (!api3d.current.pathTrace) { toast.error("Randarea foto nu e disponibilă aici."); return; }
    frame();
    const ctl = new AbortController();
    abortRef.current = ctl;
    setShot(null); setRun({ progress: 0, samples: 0 });
    try {
      const res = await api3d.current.pathTrace({
        format: photo.format, quality: photo.quality, light: photo.light, wide: !!photo.room, showMep: photo.mep, signal: ctl.signal,
        onProgress: (progress, samples) => setRun({ progress, samples }),
      });
      setShot({ ...res, room: model.rooms.find((r) => r.id === photo.room)?.name || null, light: photo.light, quality: photo.quality, mep: photo.mep });
      toast.success(`Fotografia e gata (${Math.round(res.ms / 1000)} s).`);
    } catch (e) {
      if (e.name !== "AbortError") toast.error(e.message || "Randarea foto a eșuat.");
    }
    abortRef.current = null;
    setRun(null);
  };

  const saveShot = async () => {
    if (!shot) return;
    setSaving(true);
    try {
      const r = await axios.post(`${API}/studio/projects/${id}/renders/local`, { image: shot.url, room: shot.room, light: shot.light, quality: shot.quality });
      setProj((p) => ({ ...p, renders: [r.data.render, ...(p.renders || [])] }));
      setShot(null);
      toast.success("Salvată în galerie.");
    } catch (e) { toast.error(errMsg(e, "Nu am putut salva fotografia.")); }
    setSaving(false);
  };

  const doFaithful = async (r) => {
    setFaithful(r.name);
    try {
      const blob = (await axios.get(`${API}/studio/projects/${id}/files/${encodeURIComponent(r.name)}`, { responseType: "blob" })).data;
      const image = await blobToDataUrl(blob);
      const res = await axios.post(`${API}/studio/projects/${id}/render`, {
        image, mode: "faithful", source: r.name, style: opt.style, room: r.room || null, notes: opt.notes || null, ...sceneFacts(modelRef.current),
      });
      setProj((p) => ({ ...p, renders: [res.data.render, ...(p.renders || [])] }));
      setQuota({ used: res.data.renders_used, limit: res.data.render_limit });
      toast.success("Varianta AI fidelă e gata. Trage cursorul pe imagine ca să compari.");
    } catch (e) { toast.error(errMsg(e, "Randarea AI a eșuat.")); }
    setFaithful("");
  };

  const doRender = async () => {
    if (need3d()) return;
    setBusy(true);
    try {
      const image = api3d.current.capture();
      const r = await axios.post(`${API}/studio/projects/${id}/render`, {
        image, style: opt.style, room: opt.room || null, notes: opt.notes || null, ...sceneFacts(modelRef.current),
      });
      setProj((p) => ({ ...p, renders: [r.data.render, ...(p.renders || [])] }));
      setQuota({ used: r.data.renders_used, limit: r.data.render_limit });
      toast.success("Randarea e gata.");
    } catch (e) { toast.error(errMsg(e, "Randarea a eșuat.")); }
    setBusy(false);
  };

  const deleteRender = async (name) => {
    try {
      await axios.delete(`${API}/studio/projects/${id}/renders/${encodeURIComponent(name)}`);
      setProj((p) => ({ ...p, renders: p.renders.filter((r) => r.name !== name) }));
    } catch (e) { toast.error(errMsg(e, "Nu am putut șterge.")); }
  };

  const size = photoSize(photo.format, photo.quality);

  return (
    <div className="space-y-2">
      <div className="space-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50/40 p-2" data-testid="photo-render">
        <p className="flex items-center gap-1 text-xs font-semibold text-emerald-800"><Camera className="h-3.5 w-3.5" /> Foto realistă · gratuit</p>
        <p className="text-[11px] text-slate-600">Calculată în browser, cu lumină reală, pe finisajele și produsele exacte din proiect.</p>
        <label className="block text-xs"><span className="text-slate-500">Cadru</span>
          <select className={sel} value={photo.room} onChange={(e) => setP({ room: e.target.value })} data-testid="photo-room">
            <option value="">Unghiul curent din 3D</option>
            {model.rooms.map((r) => <option key={r.id} value={r.id}>{r.name} · la 1,6 m, unghi larg</option>)}
          </select>
        </label>
        <div className="grid grid-cols-3 gap-1">
          <label className="block text-xs"><span className="text-slate-500">Format</span>
            <select className={sel} value={photo.format} onChange={(e) => setP({ format: e.target.value })} data-testid="photo-format">
              {Object.entries(PHOTO_FORMATS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </label>
          <label className="block text-xs"><span className="text-slate-500">Lumină</span>
            <select className={sel} value={photo.light} onChange={(e) => setP({ light: e.target.value })} data-testid="photo-light">
              {Object.entries(PHOTO_LIGHT).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </label>
          <label className="block text-xs"><span className="text-slate-500">Calitate</span>
            <select className={sel} value={photo.quality} onChange={(e) => setP({ quality: e.target.value })} data-testid="photo-quality">
              {Object.entries(PHOTO_QUALITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </label>
        </div>
        <div className="flex gap-1 text-[11px]" role="group" aria-label="Instalații în foto" data-testid="photo-mep">
          {[[false, "Fără instalații"], [true, "Cu instalații"]].map(([v, l]) => (
            <button key={l} type="button" aria-pressed={photo.mep === v} onClick={() => setP({ mep: v })} data-testid={v ? "photo-mep-on" : "photo-mep-off"}
              className={`flex-1 rounded border px-2 py-1 ${photo.mep === v ? "border-emerald-600 bg-emerald-600 text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}>{l}</button>
          ))}
        </div>
        {photo.mep && <p className="text-[10px] text-slate-500">Se văd țevile, cablurile și aparatele din straturile vizibile: util ca să știi pe unde trec înainte să dai o gaură în perete.</p>}
        <p className="text-[10px] text-slate-500">{size.width}×{size.height} px{photo.quality === "rapid" ? " · pentru calculatoare mai slabe" : photo.quality === "maxima" ? " · durează câteva minute" : ""}{photo.light !== "zi" ? " · lămpile din camere sunt aprinse" : ""}</p>
        {run ? (
          <div className="space-y-1" data-testid="photo-progress">
            <div className="h-2 overflow-hidden rounded bg-slate-200"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${Math.round(run.progress * 100)}%` }} /></div>
            <div className="flex items-center justify-between text-[11px] text-slate-600">
              <span>{Math.round(run.progress * 100)}% · {run.samples} treceri</span>
              <button type="button" onClick={() => abortRef.current?.abort()} className="flex items-center gap-1 rounded border px-2 py-0.5 hover:bg-white" data-testid="photo-cancel"><Square className="h-3 w-3" /> Oprește</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={doPhoto} data-testid="photo-start"
            className="flex w-full items-center justify-center gap-1.5 rounded bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700">
            <Camera className="h-4 w-4" /> Randare foto
          </button>
        )}
        {shot && (
          <div className="space-y-1" data-testid="photo-result">
            <a href={shot.url} target="_blank" rel="noreferrer"><img src={shot.url} alt="Foto realistă" className="w-full rounded border" /></a>
            <div className="flex gap-1">
              <a href={shot.url} download={`foto-${shot.room || "cadru"}-${shot.light}${shot.mep ? "-instalatii" : ""}.jpg`} className="flex flex-1 items-center justify-center gap-1 rounded border bg-white px-2 py-1 text-[11px]"><Download className="h-3 w-3" /> Descarcă</a>
              {canEdit && <button type="button" disabled={saving} onClick={saveShot} data-testid="photo-save" className="flex flex-1 items-center justify-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-white disabled:opacity-50"><Save className="h-3 w-3" /> {saving ? "Salvez…" : "În galerie"}</button>}
            </div>
          </div>
        )}
      </div>

      <div className="space-y-1.5 rounded-lg border border-violet-200 p-2">
        <p className="flex items-center gap-1 text-xs font-semibold text-violet-800"><Sparkles className="h-3.5 w-3.5" /> Randare AI</p>
        <p className="text-[11px] text-slate-600">Pornește de la unghiul curent din 3D și păstrează pereții, ușile și mobilierul; schimbă finisajele și lumina în stilul ales. Pentru o foto 3D din galerie, „AI fidel” doar crește realismul, fără să schimbe nimic.</p>
        <label className="block text-xs"><span className="text-slate-500">Stil</span>
          <select className={sel} value={opt.style} onChange={(e) => setOpt({ ...opt, style: e.target.value })}>
            {Object.entries(STYLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="block text-xs"><span className="text-slate-500">Camera (opțional)</span>
          <select className={sel} value={opt.room}
            onChange={(e) => { setOpt({ ...opt, room: e.target.value }); const r = model.rooms.find((x) => x.name === e.target.value); if (r && api3d.current) { api3d.current.resetFov?.(); api3d.current.view("room", r.id); } }}>
            <option value="">Tot apartamentul</option>
            {model.rooms.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
          </select>
        </label>
        <textarea className="w-full rounded border border-slate-300 px-2 py-1 text-xs" rows={2} maxLength={400} placeholder="Note (ex.: lumină caldă de seară, plante multe)"
          value={opt.notes} onChange={(e) => setOpt({ ...opt, notes: e.target.value })} />
        <div className="flex gap-1">
          {[["persp", "Perspectivă"], ["top", "De sus"]].map(([k, l]) => (
            <button key={k} type="button" className="flex-1 rounded border px-2 py-1 text-[11px]" onClick={() => { if (view === "2d") setView("split"); setTimeout(() => { api3d.current?.resetFov?.(); api3d.current?.view(k); }, 50); }}>{l}</button>
          ))}
        </div>
        <button type="button" disabled={!canEdit || busy || noQuota} onClick={doRender}
          className="flex w-full items-center justify-center gap-1.5 rounded bg-violet-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          Randare AI {quota ? `(${quota.used}/${quota.limit} luna asta)` : ""}
        </button>
      </div>

      <div className="grid gap-2 pt-1">
        {(proj.renders || []).map((r) => (
          <RenderThumb key={r.name} pid={id} r={r} canEdit={canEdit} onDelete={() => deleteRender(r.name)}
            onFaithful={noQuota ? null : () => doFaithful(r)} faithfulBusy={faithful === r.name} />
        ))}
        {!proj.renders?.length && <p className="text-center text-xs text-slate-400">Încă nicio randare.</p>}
      </div>
    </div>
  );
}
