/** Panoul Randare: captură din 3D trimisă la randarea AI, plus galeria randărilor. */
import { useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { Loader2, Sparkles } from "lucide-react";
import { API } from "../../DashShared";
import { MATERIALS, FURNITURE, STYLES } from "../studioLib";
import { errMsg } from "../model/useStudioStore";
import { RenderThumb } from "../ui";

export default function RenderPanel({ ctx }) {
  const { id, proj, setProj, model, modelRef, api3d, view, setView, canEdit, quota, setQuota } = ctx;
  const [opt, setOpt] = useState({ style: "modern", room: "", notes: "" });
  const [busy, setBusy] = useState(false);

  const doRender = async () => {
    if (!api3d.current) { setView("3d"); toast.message("Am deschis vederea 3D. Alege unghiul, apoi apasă din nou Randare."); return; }
    setBusy(true);
    try {
      const image = api3d.current.capture();
      const m = modelRef.current;
      const mats = new Set();
      m.rooms.forEach((r) => r.floor && mats.add(MATERIALS[r.floor]?.label));
      m.walls.forEach((w) => ["a", "b"].forEach((s) => w.finish?.[s] && mats.add(MATERIALS[w.finish[s]]?.label)));
      const items = [...new Set(m.items.map((i) => i.label || FURNITURE[i.kind]?.label || i.kind))].slice(0, 30);
      const r = await axios.post(`${API}/studio/projects/${id}/render`, {
        image, style: opt.style, room: opt.room || null, notes: opt.notes || null,
        materials: [...mats].filter(Boolean).slice(0, 20), items,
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

  return (
    <div className="space-y-2">
      <p className="text-xs text-slate-600">Randarea pornește de la unghiul curent din 3D și păstrează pereții, ușile și mobilierul. Schimbă doar finisajele și lumina, în stilul ales.</p>
      <label className="block text-xs"><span className="text-slate-500">Stil</span>
        <select className="mt-0.5 w-full rounded border border-slate-300 px-1 py-1 text-xs" value={opt.style} onChange={(e) => setOpt({ ...opt, style: e.target.value })}>
          {Object.entries(STYLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <label className="block text-xs"><span className="text-slate-500">Camera (opțional)</span>
        <select className="mt-0.5 w-full rounded border border-slate-300 px-1 py-1 text-xs" value={opt.room}
          onChange={(e) => { setOpt({ ...opt, room: e.target.value }); const r = model.rooms.find((x) => x.name === e.target.value); if (r && api3d.current) api3d.current.view("room", r.id); }}>
          <option value="">Tot apartamentul</option>
          {model.rooms.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
        </select>
      </label>
      <textarea className="w-full rounded border border-slate-300 px-2 py-1 text-xs" rows={2} maxLength={400} placeholder="Note (ex.: lumină caldă de seară, plante multe)"
        value={opt.notes} onChange={(e) => setOpt({ ...opt, notes: e.target.value })} />
      <div className="flex gap-1">
        {[["persp", "Perspectivă"], ["top", "De sus"]].map(([k, l]) => (
          <button key={k} type="button" className="flex-1 rounded border px-2 py-1 text-[11px]" onClick={() => { if (view === "2d") setView("split"); setTimeout(() => api3d.current?.view(k), 50); }}>{l}</button>
        ))}
      </div>
      <button type="button" disabled={!canEdit || busy || (quota && quota.used >= quota.limit)} onClick={doRender}
        className="flex w-full items-center justify-center gap-1.5 rounded bg-violet-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
        Randare AI {quota ? `(${quota.used}/${quota.limit} luna asta)` : ""}
      </button>
      <div className="grid gap-2 pt-1">
        {(proj.renders || []).map((r) => <RenderThumb key={r.name} pid={id} r={r} canEdit={canEdit} onDelete={() => deleteRender(r.name)} />)}
        {!proj.renders?.length && <p className="text-center text-xs text-slate-400">Încă nicio randare.</p>}
      </div>
    </div>
  );
}
