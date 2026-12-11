/**
 * Meniurile din antetul editorului: etajele proiectului (comutare, + deasupra / + dedesubt,
 * redenumire, ștergere) și variantele (clone ale proiectului lucrate în paralel, una „aleasă”).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { Layers, ChevronDown, Plus, Pencil, Trash2, Copy, Check, Star, Loader2, FileStack, Printer } from "lucide-react";
import { PLANS, planCounts } from "./model/schema";
import { toast } from "sonner";
import { API } from "../DashShared";
import { listLevels, switchLevel, addLevel, renameLevel, deleteLevel, MAX_LEVELS } from "./model/levels";
import { errMsg } from "./model/useStudioStore";

function useDropdown() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  return { open, setOpen, ref };
}

const pill = "flex h-8 items-center gap-1 rounded-full border bg-white px-2.5 text-xs font-medium hover:bg-slate-50";
const menu = "absolute top-full z-50 mt-1 w-64 overflow-hidden rounded-lg border bg-white py-1 text-sm shadow-lg";
const row = "flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-50 disabled:opacity-40";

export function LevelMenu({ model, modelRef, commit, canEdit, onSwitch }) {
  const { open, setOpen, ref } = useDropdown();
  const levels = listLevels(model).reverse(); // de sus în jos, ca într-o clădire
  const cur = model.level || { name: "Parter" };
  const full = levels.length >= MAX_LEVELS;
  const apply = (m) => { commit(m); onSwitch?.(); };

  const add = (dir) => {
    const copy = (modelRef.current.walls || []).length > 0
      && window.confirm("Copiez pereții etajului curent ca punct de plecare? (Ușile, ferestrele și mobilierul nu se copiază.)");
    apply(addLevel(modelRef.current, dir, { copyWalls: copy }));
    setOpen(false);
  };
  const rename = (l) => {
    const n = window.prompt("Numele etajului", l.name);
    if (n?.trim()) commit(renameLevel(modelRef.current, l.id, n));
  };
  const del = (l) => {
    if (!window.confirm(`Ștergi „${l.name}” cu tot ce e desenat pe el? Poți anula cu Ctrl+Z.`)) return;
    apply(deleteLevel(modelRef.current, l.id));
  };

  return (
    <div ref={ref} className="relative" data-testid="studio-levels">
      <button type="button" className={pill} onClick={() => setOpen((o) => !o)} title="Etaje">
        <Layers className="h-3.5 w-3.5 text-slate-500" /><span className="max-w-[7rem] truncate">{cur.name}</span><ChevronDown className="h-3 w-3" />
      </button>
      {open && (
        <div className={`${menu} right-0`}>
          {canEdit && (
            <button type="button" className={row} disabled={full} onClick={() => add(1)} data-testid="level-add-up">
              <Plus className="h-4 w-4 text-sky-600" />Etaj deasupra
            </button>
          )}
          {levels.map((l) => (
            <div key={l.id} className={`flex items-center ${l.active ? "bg-sky-50" : ""}`}>
              <button type="button" className={`${row} flex-1`} onClick={() => { if (!l.active) apply(switchLevel(modelRef.current, l.id)); setOpen(false); }} data-testid="level-item">
                <span className="w-4">{l.active && <Check className="h-4 w-4 text-sky-600" />}</span>
                <span className="flex-1 truncate">{l.name}</span>
                <span className="text-[11px] text-slate-400">{l.elev > 0 ? "+" : ""}{(l.elev / 100).toFixed(2)} m</span>
              </button>
              {canEdit && (
                <>
                  <button type="button" aria-label={`Redenumește ${l.name}`} onClick={() => rename(l)} className="p-2 text-slate-400 hover:text-slate-700"><Pencil className="h-3.5 w-3.5" /></button>
                  {levels.length > 1 && <button type="button" aria-label={`Șterge ${l.name}`} onClick={() => del(l)} className="p-2 pr-3 text-slate-400 hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>}
                </>
              )}
            </div>
          ))}
          {canEdit && (
            <button type="button" className={row} disabled={full} onClick={() => add(-1)} data-testid="level-add-down">
              <Plus className="h-4 w-4 text-sky-600" />Etaj dedesubt (subsol)
            </button>
          )}
          {full && <p className="px-3 pb-1 text-[11px] text-slate-400">Maxim {MAX_LEVELS} niveluri.</p>}
        </div>
      )}
    </div>
  );
}

/**
 * „Planuri”: arată doar instalațiile unui plan (electric, iluminat, apă...), în 2D și 3D.
 * Alegerea unui plan pornește Raze X, ca traseele din pereți și podea să se vadă.
 */
export function PlanMenu({ model, plan, setPlan, onPick, onPrint }) {
  const { open, setOpen, ref } = useDropdown();
  const counts = useMemo(() => planCounts(model), [model.fixtures, model.runs]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = plan && PLANS[plan];
  const choose = (k) => { setPlan(k); setOpen(false); if (k) onPick?.(k); };
  return (
    <div ref={ref} className="relative" data-testid="studio-plans">
      <button type="button" className={pill} onClick={() => setOpen((o) => !o)} title="Planuri de instalații"
        style={cur ? { borderColor: cur.color, color: cur.color } : undefined}>
        <FileStack className="h-3.5 w-3.5" /><span className="max-w-[9rem] truncate">{cur ? cur.label : "Planuri"}</span><ChevronDown className="h-3 w-3" />
      </button>
      {open && (
        <div className={`${menu} right-0`}>
          <button type="button" className={`${row} ${!plan ? "bg-sky-50" : ""}`} onClick={() => choose(null)} data-testid="plan-item">
            <span className="w-4">{!plan && <Check className="h-4 w-4 text-sky-600" />}</span>Toate instalațiile
          </button>
          {Object.entries(PLANS).map(([k, p]) => (
            <button key={k} type="button" className={`${row} ${plan === k ? "bg-sky-50" : ""}`} onClick={() => choose(k)} data-testid="plan-item">
              <span className="w-4">{plan === k && <Check className="h-4 w-4 text-sky-600" />}</span>
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />
              <span className="flex-1 truncate">{p.label}</span>
              <span className="text-[11px] text-slate-400">{counts[k] || ""}</span>
            </button>
          ))}
          {onPrint && (
            <div className="mt-1 border-t border-slate-100 pt-1">
              <button type="button" className={row} onClick={() => { setOpen(false); onPrint(null); }} data-testid="plan-print-all">
                <Printer className="h-4 w-4 text-slate-500" />Planșe tehnice (PDF)
              </button>
              {cur && (
                <button type="button" className={row} onClick={() => { setOpen(false); onPrint(plan); }} data-testid="plan-print-one">
                  <Printer className="h-4 w-4" style={{ color: cur.color }} /><span className="truncate">Doar planul acesta (PDF)</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function VariantMenu({ proj, setProj, canEdit, flush, pending, nav }) {
  const { open, setOpen, ref } = useDropdown();
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(false);
  const isOwner = proj.role === "owner" || proj.role === "admin";

  useEffect(() => {
    if (!open) return;
    axios.get(`${API}/studio/projects/${proj.id}/variants`).then((r) => setList(r.data.variants)).catch(() => setList([]));
  }, [open, proj.id]);

  const goTo = async (id) => {
    setOpen(false);
    if (id === proj.id) return;
    if (pending()) await flush();
    nav(`/studio/${id}`);
  };
  const duplicate = async () => {
    const label = window.prompt("Numele variantei noi", "");
    if (label === null) return;
    setBusy(true);
    try {
      if (pending()) await flush(); // clona pornește din ultima stare salvată
      const r = await axios.post(`${API}/studio/projects/${proj.id}/duplicate`, { variant: label.trim().slice(0, 40) });
      toast.success("Variantă creată. Lucrezi acum pe ea.");
      setOpen(false);
      nav(`/studio/${r.data.id}`);
    } catch (e) { toast.error(errMsg(e, "Operația nu a reușit")); } finally { setBusy(false); }
  };
  const choose = async (v) => {
    try {
      await axios.put(`${API}/studio/projects/${v.id}`, { chosen: !v.chosen });
      setList((l) => l.map((x) => ({ ...x, chosen: x.id === v.id ? !v.chosen : false })));
      if (v.id === proj.id) setProj((p) => ({ ...p, chosen: !v.chosen }));
      else if (!v.chosen) setProj((p) => ({ ...p, chosen: false }));
    } catch (e) { toast.error(errMsg(e, "Operația nu a reușit")); }
  };
  const renameVariant = async () => {
    const n = window.prompt("Numele variantei", proj.variant || "");
    if (n === null) return;
    try {
      await axios.put(`${API}/studio/projects/${proj.id}`, { variant: n.trim().slice(0, 40) });
      setProj((p) => ({ ...p, variant: n.trim().slice(0, 40) }));
      setList(null); setOpen(false);
    } catch (e) { toast.error(errMsg(e, "Operația nu a reușit")); }
  };

  return (
    <div ref={ref} className="relative" data-testid="studio-variants">
      <button type="button" className={pill} onClick={() => setOpen((o) => !o)} title="Variante ale proiectului">
        {proj.chosen ? <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" /> : <Copy className="h-3.5 w-3.5 text-slate-500" />}
        <span className="max-w-[8rem] truncate">{proj.variant || "Variante"}</span><ChevronDown className="h-3 w-3" />
      </button>
      {open && (
        <div className={`${menu} left-0`}>
          <p className="px-3 pb-1 pt-1.5 text-[11px] text-slate-500">Lucrează pe mai multe variante în paralel, apoi marchează cu steluță pe cea aleasă.</p>
          {list === null && <div className="flex justify-center py-3"><Loader2 className="h-4 w-4 animate-spin text-slate-400" /></div>}
          {(list || []).map((v) => (
            <div key={v.id} className={`flex items-center ${v.id === proj.id ? "bg-sky-50" : ""}`}>
              <button type="button" className={`${row} flex-1`} onClick={() => goTo(v.id)} data-testid="variant-item">
                <span className="w-4">{v.id === proj.id && <Check className="h-4 w-4 text-sky-600" />}</span>
                <span className="flex-1 truncate">{v.variant || v.name}</span>
              </button>
              {isOwner ? (
                <button type="button" aria-label={v.chosen ? "Anulează alegerea" : "Marchează ca aleasă"} title={v.chosen ? "Varianta aleasă" : "Alege varianta asta"}
                  onClick={() => choose(v)} className="p-2 pr-3" data-testid="variant-choose">
                  <Star className={`h-4 w-4 ${v.chosen ? "fill-amber-400 text-amber-500" : "text-slate-300 hover:text-amber-500"}`} />
                </button>
              ) : v.chosen && <Star className="mr-3 h-4 w-4 fill-amber-400 text-amber-500" />}
            </div>
          ))}
          {canEdit && (
            <div className="mt-1 border-t pt-1">
              <button type="button" className={row} disabled={busy} onClick={duplicate} data-testid="variant-duplicate">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4 text-sky-600" />}Duplică ca variantă nouă
              </button>
              <button type="button" className={row} onClick={renameVariant}><Pencil className="h-4 w-4 text-slate-400" />Redenumește varianta</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
