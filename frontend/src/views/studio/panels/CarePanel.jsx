/**
 * Panoul „Fișă”: cartea tehnică a elementelor (montaj, specialist, garanție, revizii, înlocuire,
 * documente, istoric) + biblioteca tuturor fișelor și marcajelor, cu filtre și „arată în 3D”.
 */
import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { BadgeCheck, MapPin, Plus, Trash2, Wrench, History, Link2, X } from "lucide-react";
import { API } from "../../DashShared";
import {
  careKey, careStatus, nextService, updateCare, logService, removeCare, careLibrary, elementName,
  levelFlags, removeFlag, updateFlag, FLAG_KINDS, isoDay,
} from "../model/care";

const CARE_TYPES = new Set(["fixture", "run", "item", "wall", "room"]);
const LEVEL_STYLE = {
  fix: "bg-red-50 text-red-700 border-red-200",
  limit: "bg-amber-50 text-amber-700 border-amber-200",
  ok: "bg-emerald-50 text-emerald-700 border-emerald-200",
};
const LEVEL_LABEL = { fix: "De remediat", limit: "La limită", ok: "În regulă" };
const inp = "w-full rounded border border-slate-300 px-2 py-1 disabled:bg-slate-50";
const lbl = "mb-0.5 block text-[11px] text-slate-500";

function useSpecialists() {
  const [list, setList] = useState([]);
  useEffect(() => {
    let on = true;
    axios.get(`${API}/trusted-specialists`).then((r) => on && setList(r.data?.specialists || [])).catch(() => {});
    return () => { on = false; };
  }, []);
  return list;
}

function Badge({ level, children }) {
  return <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${LEVEL_STYLE[level]}`}>{children || LEVEL_LABEL[level]}</span>;
}

function CareForm({ ctx, sel, today, specialists }) {
  const { model, modelRef, commit, canEdit, user } = ctx;
  const ref = { type: sel.type, id: sel.id };
  const entry = (model.care || {})[careKey(ref)] || {};
  const status = careStatus(entry, today);
  const by = user?.name || user?.email || "—";
  const set = (patch) => commit(updateCare(modelRef.current, ref, patch, by));
  const [doc, setDoc] = useState({ name: "", url: "" });
  const [svc, setSvc] = useState("");
  const [showHist, setShowHist] = useState(false);
  const next = nextService(entry);
  const inst = entry.installer || {};

  // câmpurile text se salvează la ieșirea din câmp, ca istoricul să nu aibă o intrare pe literă
  const txt = (k, type = "date", ph) => (
    <input key={`${careKey(ref)}:${k}:${entry[k] ?? ""}`} type={type} className={inp} disabled={!canEdit} placeholder={ph}
      defaultValue={entry[k] ?? ""} onBlur={(e) => { const v = type === "number" ? (e.target.value ? +e.target.value : null) : e.target.value || null; if (v !== (entry[k] ?? null)) set({ [k]: v }); }} />
  );

  const pickSpecialist = (sid) => {
    if (!sid) return;
    const s = specialists.find((x) => x.specialist_id === sid);
    if (s) set({ installer: { name: s.name, specialist_id: s.specialist_id, verified: !!s.verified, specialty: s.specialty || null } });
  };
  const addDoc = () => {
    if (!doc.name.trim() || !/^https?:\/\//i.test(doc.url.trim())) return;
    set({ docs: [...(entry.docs || []), { name: doc.name.trim().slice(0, 80), url: doc.url.trim() }] });
    setDoc({ name: "", url: "" });
  };

  return (
    <div className="space-y-2" data-testid="care-form">
      <div className="flex items-center justify-between">
        <p className="font-semibold text-slate-800">{elementName(model, ref)}</p>
        {Object.keys(entry).length > 0 && <Badge level={status.level} />}
      </div>
      {status.issues.map((i) => <p key={i.kind} className={`rounded border px-2 py-1 ${LEVEL_STYLE[i.level]}`}>{i.msg}</p>)}

      <div className="grid grid-cols-2 gap-1.5">
        <div><span className={lbl}>Montat la</span>{txt("installed")}</div>
        <div><span className={lbl}>Garanție până la</span>{txt("warranty_until")}</div>
        <div><span className={lbl}>Revizie la (luni)</span>{txt("service_months", "number", "ex. 12")}</div>
        <div><span className={lbl}>Ultima revizie</span>{txt("last_service")}</div>
        <div><span className={lbl}>Înlocuire recomandată</span>{txt("replace_by")}</div>
        <div><span className={lbl}>Următoarea revizie</span><p className="py-1 font-medium text-slate-700">{next || "—"}</p></div>
      </div>

      <div>
        <span className={lbl}>Montat / întreținut de</span>
        {inst.name ? (
          <div className="flex items-center gap-1.5 rounded border border-slate-200 px-2 py-1">
            {inst.verified && <BadgeCheck className="h-4 w-4 text-emerald-600" aria-label="Specialist verificat PropManage" />}
            <span className="flex-1 truncate">{inst.name}{inst.specialty ? <span className="text-slate-400"> · {inst.specialty}</span> : null}</span>
            {inst.verified && <span className="text-[10px] text-emerald-700">verificat PropManage</span>}
            {canEdit && <button type="button" aria-label="Scoate specialistul" onClick={() => set({ installer: null })} className="text-slate-400 hover:text-red-600"><X className="h-3.5 w-3.5" /></button>}
          </div>
        ) : canEdit && (
          <div className="space-y-1">
            {specialists.length > 0 && (
              <select className={inp} value="" onChange={(e) => pickSpecialist(e.target.value)} data-testid="care-specialist">
                <option value="">Alege un specialist cu care ai lucrat…</option>
                {specialists.map((s) => <option key={s.specialist_id} value={s.specialist_id}>{s.name}{s.verified ? " ✓" : ""}{s.specialty ? ` · ${s.specialty}` : ""}</option>)}
              </select>
            )}
            <input className={inp} placeholder="sau scrie numele firmei / meseriașului" onKeyDown={(e) => { if (e.key === "Enter" && e.target.value.trim()) set({ installer: { name: e.target.value.trim().slice(0, 80), verified: false } }); }}
              onBlur={(e) => { if (e.target.value.trim()) set({ installer: { name: e.target.value.trim().slice(0, 80), verified: false } }); }} />
          </div>
        )}
      </div>

      <div>
        <span className={lbl}>Observații</span>
        <textarea key={`${careKey(ref)}:notes:${entry.notes ?? ""}`} rows={2} className={inp} disabled={!canEdit} defaultValue={entry.notes || ""}
          placeholder="Model, serie, setări, ce s-a schimbat…" onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== (entry.notes ?? null)) set({ notes: v }); }} />
      </div>

      <div>
        <span className={lbl}>Documente (garanție, factură, manual)</span>
        <ul className="space-y-0.5">
          {(entry.docs || []).map((d, i) => (
            <li key={i} className="flex items-center gap-1">
              <Link2 className="h-3 w-3 text-slate-400" />
              <a href={d.url} target="_blank" rel="noreferrer noopener" className="flex-1 truncate text-sky-700 hover:underline">{d.name}</a>
              {canEdit && <button type="button" aria-label={`Scoate ${d.name}`} onClick={() => set({ docs: entry.docs.filter((_, j) => j !== i) })} className="text-slate-400 hover:text-red-600"><Trash2 className="h-3 w-3" /></button>}
            </li>
          ))}
        </ul>
        {canEdit && (
          <div className="mt-1 flex gap-1">
            <input className={`${inp} w-1/3`} placeholder="Nume" value={doc.name} onChange={(e) => setDoc({ ...doc, name: e.target.value })} />
            <input className={inp} placeholder="https://…" value={doc.url} onChange={(e) => setDoc({ ...doc, url: e.target.value })} />
            <button type="button" onClick={addDoc} aria-label="Adaugă document" className="rounded border px-1.5 hover:bg-slate-50"><Plus className="h-3.5 w-3.5" /></button>
          </div>
        )}
      </div>

      {canEdit && (
        <div className="flex gap-1">
          <input className={inp} placeholder="Intervenție (ex. revizie anuală, filtru schimbat)" value={svc} onChange={(e) => setSvc(e.target.value)} />
          <button type="button" data-testid="care-log-service" onClick={() => { commit(logService(modelRef.current, ref, svc.trim() || "Revizie efectuată", by)); setSvc(""); }}
            className="flex shrink-0 items-center gap-1 rounded bg-sky-600 px-2 py-1 text-white"><Wrench className="h-3.5 w-3.5" />Revizie azi</button>
        </div>
      )}

      {(entry.history || []).length > 0 && (
        <div>
          <button type="button" onClick={() => setShowHist((v) => !v)} className="flex items-center gap-1 text-[11px] text-slate-600 hover:underline">
            <History className="h-3.5 w-3.5" />Istoric ({entry.history.length})
          </button>
          {showHist && (
            <ol className="mt-1 max-h-48 space-y-1 overflow-auto border-l-2 border-slate-200 pl-2" data-testid="care-history">
              {entry.history.map((h, i) => (
                <li key={i}><span className="text-[10px] text-slate-400">{new Date(h.at).toLocaleString("ro-RO")} · {h.by}</span><p className="text-slate-700">{h.text}</p></li>
              ))}
            </ol>
          )}
        </div>
      )}
      {canEdit && Object.keys(entry).length > 0 && (
        <button type="button" className="text-[11px] text-slate-400 hover:text-red-600" onClick={() => { if (window.confirm("Ștergi fișa acestui element, cu tot istoricul? Poți anula cu Ctrl+Z.")) commit(removeCare(modelRef.current, ref)); }}>
          Șterge fișa
        </button>
      )}
    </div>
  );
}

const FILTERS = [
  { id: "all", label: "Toate" },
  { id: "fix", label: "De remediat" },
  { id: "warranty", label: "Garanție expirată" },
  { id: "service", label: "Revizie depășită" },
  { id: "notes", label: "Notițe 3D" },
];

export default function CarePanel({ ctx }) {
  const { model, modelRef, commit, canEdit, sel, selection, setSelection, setMark, focus3d, pinMode, setPinMode, zones, setZones } = ctx;
  const today = isoDay(new Date());
  const specialists = useSpecialists();
  const [filter, setFilter] = useState("all");
  const lib = useMemo(() => careLibrary(model, today), [model, today]);
  const flags = levelFlags(model);

  const shown = lib.filter((x) => {
    if (filter === "notes") return false;
    if (filter === "fix") return x.status.level !== "ok";
    if (filter === "warranty" || filter === "service") return x.status.issues.some((i) => i.kind === filter && i.level === "fix");
    return true;
  });
  const shownFlags = filter === "all" || filter === "notes" ? flags : filter === "fix" ? flags.filter((f) => f.kind !== "note") : [];
  const go = (ref, at) => { if (ref) setSelection(ref); if (at) { setMark(at); focus3d?.(at); } };
  const canCare = sel && selection && CARE_TYPES.has(selection.type);

  return (
    <div className="space-y-3 text-xs">
      <label className="flex items-center gap-2 rounded border border-slate-200 px-2 py-1.5">
        <input type="checkbox" checked={zones} onChange={(e) => setZones(e.target.checked)} data-testid="care-zones" />
        <span>Arată în 3D zonele de remediat și notițele</span>
      </label>

      {canCare ? <CareForm key={careKey(selection)} ctx={ctx} sel={selection} today={today} specialists={specialists} />
        : <p className="text-slate-500">Selectează un element (priză, calorifer, țeavă, mobilă, perete) ca să-i completezi fișa: montaj, garanție, revizii, cine a lucrat.</p>}

      {canEdit && (
        <div className="space-y-1 border-t pt-2">
          <p className="font-semibold text-slate-700">Pune un marcaj în 3D</p>
          <div className="flex gap-1">
            {Object.entries(FLAG_KINDS).map(([k, f]) => (
              <button key={k} type="button" onClick={() => setPinMode(pinMode?.kind === k ? null : { kind: k })} data-testid={`care-pin-${k}`}
                className={`flex flex-1 items-center justify-center gap-1 rounded border px-1 py-1 ${pinMode?.kind === k ? "text-white" : "bg-white"}`}
                style={pinMode?.kind === k ? { background: f.color, borderColor: f.color } : { borderColor: f.color, color: f.color }}>
                <MapPin className="h-3.5 w-3.5" />{f.label}
              </button>
            ))}
          </div>
          {pinMode && <p className="text-[11px] text-slate-500">Click în vederea 3D pe locul unde pui marcajul. Esc anulează.</p>}
        </div>
      )}

      <div className="space-y-1.5 border-t pt-2">
        <p className="font-semibold text-slate-700">Biblioteca proiectului</p>
        <div className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" onClick={() => setFilter(f.id)} data-testid="care-filter"
              className={`rounded-full border px-2 py-0.5 ${filter === f.id ? "border-sky-600 bg-sky-600 text-white" : "bg-white text-slate-600"}`}>{f.label}</button>
          ))}
        </div>
        {!shown.length && !shownFlags.length && <p className="text-slate-400">Nimic aici încă.</p>}
        <ul className="divide-y rounded border" data-testid="care-library">
          {shown.map((x) => (
            <li key={x.key}>
              <button type="button" disabled={x.missing} onClick={() => go(x.ref, x.at)} className="flex w-full items-start gap-2 px-2 py-1.5 text-left hover:bg-slate-50 disabled:opacity-50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-slate-800">{x.name}</span>
                  <span className="block truncate text-[10px] text-slate-500">
                    {x.status.issues[0]?.msg || (x.next ? `Revizie: ${x.next}` : x.entry.warranty_until ? `Garanție până la ${x.entry.warranty_until}` : x.entry.installer?.name || "Fișă completată")}
                  </span>
                </span>
                <Badge level={x.status.level} />
              </button>
            </li>
          ))}
          {shownFlags.map((f) => (
            <li key={f.id} className="flex items-start gap-2 px-2 py-1.5">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: FLAG_KINDS[f.kind].color }} />
              <button type="button" onClick={() => go(f.ref, f.at)} className="min-w-0 flex-1 text-left">
                <span className="block truncate font-medium text-slate-800">{f.text || FLAG_KINDS[f.kind].label}</span>
                <span className="block text-[10px] text-slate-400">{FLAG_KINDS[f.kind].label} · {f.by} · {new Date(f.created).toLocaleDateString("ro-RO")}</span>
              </button>
              {canEdit && (
                <span className="flex shrink-0 gap-1">
                  <button type="button" title="Editează textul" className="text-slate-400 hover:text-slate-700"
                    onClick={() => { const t = window.prompt("Textul marcajului", f.text); if (t !== null) commit(updateFlag(modelRef.current, f.id, { text: t.slice(0, 500) })); }}>✎</button>
                  <button type="button" aria-label="Șterge marcajul" className="text-slate-400 hover:text-red-600" onClick={() => commit(removeFlag(modelRef.current, f.id))}><Trash2 className="h-3 w-3" /></button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
