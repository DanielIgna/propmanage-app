/** Panoul Instalații: puncte și trasee pe discipline. Click pe un tip → plasare pe plan. */
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Zap, Route, Eraser, AlertTriangle, CheckCircle2, Wand2 } from "lucide-react";
import { findClashes } from "../model/clashes";
import { DISCIPLINES, ELEMENT_TYPES } from "../model/schema";
import { floorHeating, ventilation, autoMep } from "../model/autoMep";
import { circuitsOf, autoAssign, routeAll, routeCircuit, clearAutoRuns } from "../model/circuits";

const GROUPS = Object.entries(DISCIPLINES).filter(([d]) => d !== "arhitectura" && d !== "mobilier");

/** Generează instalațiile complete: încălzire în pardoseală din distribuitor, ventilație cu recuperare, cablurile din tablou. */
function AutoMep({ ctx }) {
  const { modelRef, commit, canEdit } = ctx;
  const run = (fn, ok) => {
    const r = fn(modelRef.current);
    if (r.error) { toast.error(r.error); return; }
    if (r.errors?.length) r.errors.forEach((e) => toast.error(e));
    commit(r.model);
    toast.success(ok);
  };
  const btn = "flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] hover:bg-slate-50 disabled:opacity-40";
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-2" data-testid="studio-automep">
      <h4 className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-700"><Wand2 className="h-3.5 w-3.5" />Instalații complete</h4>
      <p className="mb-1.5 text-[11px] text-slate-500">Pune întâi tabloul, distribuitorul de pardoseală și recuperatorul; restul se trasează singur.</p>
      <div className="flex flex-wrap gap-1">
        <button type="button" className={btn} disabled={!canEdit} onClick={() => run((m) => floorHeating(m), "Încălzirea în pardoseală a fost trasată")} data-testid="automep-heating">Încălzire în pardoseală</button>
        <button type="button" className={btn} disabled={!canEdit} onClick={() => run(ventilation, "Ventilația a fost trasată")} data-testid="automep-hvac">Ventilație cu recuperare</button>
        <button type="button" className={btn} disabled={!canEdit} onClick={() => run((m) => autoMep(m), "Instalațiile au fost generate")} data-testid="automep-all">Toate</button>
        <button type="button" className={`${btn} border-emerald-300 text-emerald-700`} disabled={!canEdit} onClick={ctx.runPipeline} data-testid="automep-pipeline"
          title="Pune prize, lumini, întrerupătoare și echipamentele care lipsesc, apoi trasează tot">Cu puncte standard</button>
      </div>
    </div>
  );
}

/** Circuitele electrice: împărțire automată, traseu automat al cablurilor din tablou, verificări. */
function Circuits({ ctx }) {
  const { model, modelRef, commit, canEdit, setSelection } = ctx;
  const { list, unassigned } = useMemo(() => circuitsOf(model), [model.fixtures, model.runs]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list.length && !unassigned.length) return null;
  const hasAuto = (model.runs || []).some((r) => r.auto);
  const route = (fn) => {
    const r = fn(modelRef.current);
    if (r.error) toast.error(r.error); else commit(r.model);
  };
  const btn = "flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] hover:bg-slate-50 disabled:opacity-40";
  return (
    <div className="rounded-lg border border-red-100 bg-red-50/40 p-2" data-testid="studio-circuits">
      <h4 className="mb-1 flex items-center gap-1 text-xs font-semibold text-red-700"><Zap className="h-3.5 w-3.5" />Circuite electrice</h4>
      {unassigned.length > 0 && <p className="mb-1 text-[11px] text-slate-600">{unassigned.length === 1 ? "Un punct" : `${unassigned.length} puncte`} fără circuit.</p>}
      <div className="mb-2 flex flex-wrap gap-1">
        <button type="button" className={btn} disabled={!canEdit || !unassigned.length} onClick={() => commit(autoAssign(modelRef.current))} data-testid="circuits-assign">
          <Zap className="h-3 w-3" />Împarte pe circuite
        </button>
        <button type="button" className={btn} disabled={!canEdit || !list.length} onClick={() => route(routeAll)} data-testid="circuits-route">
          <Route className="h-3 w-3" />Trasează cablurile
        </button>
        {hasAuto && (
          <button type="button" className={btn} disabled={!canEdit} onClick={() => commit(clearAutoRuns(modelRef.current))} title="Cablurile desenate de mână rămân">
            <Eraser className="h-3 w-3" />Șterge traseele automate
          </button>
        )}
      </div>
      <div className="space-y-1">
        {list.map((c) => (
          <div key={c.id} className="rounded bg-white px-2 py-1 text-[11px]" data-testid="circuit-row">
            <div className="flex items-center gap-1">
              <button type="button" className="font-semibold hover:underline" title="Selectează primul punct"
                onClick={() => setSelection({ type: "fixture", id: c.points[0].id })}>{c.id}</button>
              <span className="text-slate-600">{c.spec.label} · {c.points.length === 1 ? "1 punct" : `${c.points.length} puncte`}</span>
              <span className="ml-auto text-slate-500">{c.spec.breaker} A · {c.spec.section} mm²</span>
              {canEdit && (
                <button type="button" aria-label={`Trasează ${c.id}`} title="Retrasează circuitul" className="p-0.5 text-slate-400 hover:text-sky-600"
                  onClick={() => route((m) => routeCircuit(m, c.id))}><Route className="h-3 w-3" /></button>
              )}
            </div>
            {c.length > 0 && <p className="text-slate-500">Cablu {c.length.toFixed(1)} m · cădere de tensiune {c.drop.toFixed(1)}%</p>}
            {c.warnings.map((w) => <p key={w} className="flex items-start gap-1 text-amber-700"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />{w}</p>)}
          </div>
        ))}
      </div>
      <p className="mt-1 text-[10px] text-slate-400">Valori orientative. Proiectul de execuție îl semnează un electrician autorizat.</p>
    </div>
  );
}

function Clashes({ ctx }) {
  const { model, setSelection, mark, setMark } = ctx;
  const list = useMemo(() => findClashes(model), [model.fixtures, model.runs, model.openings, model.walls]); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState(false);
  if (!(model.fixtures || []).length && !(model.runs || []).length) return null;
  const errors = list.filter((c) => c.level === "error").length;
  const warns = list.length - errors;
  const shown = open ? list : list.slice(0, 6);
  const show = (c) => { setSelection(c.a); setMark(c.at); };
  return (
    <div className={`rounded-lg border p-2 ${errors ? "border-red-200 bg-red-50/50" : warns ? "border-amber-200 bg-amber-50/50" : "border-emerald-200 bg-emerald-50/50"}`} data-testid="studio-clashes">
      <h4 className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-700">
        {list.length ? <AlertTriangle className="h-3.5 w-3.5 text-red-600" /> : <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />}
        Conflicte între instalații
        {mark && <button type="button" className="ml-auto text-[10px] font-normal text-slate-500 hover:underline" onClick={() => setMark(null)}>Ascunde marcajul</button>}
      </h4>
      {!list.length ? (
        <p className="text-[11px] text-emerald-700">Niciun conflict găsit.</p>
      ) : (
        <>
          <p className="mb-1 text-[11px] text-slate-600">
            {errors > 0 && <span className="font-semibold text-red-700">{errors === 1 ? "o eroare" : `${errors} erori`}</span>}
            {errors > 0 && warns > 0 && " · "}
            {warns > 0 && <span className="font-semibold text-amber-700">{warns === 1 ? "un avertisment" : `${warns} avertismente`}</span>}
          </p>
          <ul className="space-y-0.5">
            {shown.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => show(c)} data-testid="clash-row"
                  className={`flex w-full items-start gap-1 rounded bg-white px-1.5 py-1 text-left text-[11px] hover:bg-slate-50 ${c.level === "error" ? "text-red-700" : "text-amber-700"}`}>
                  <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${c.level === "error" ? "bg-red-600" : "bg-amber-500"}`} />{c.msg}
                </button>
              </li>
            ))}
          </ul>
          {list.length > 6 && (
            <button type="button" className="mt-1 text-[11px] text-sky-700 hover:underline" onClick={() => setOpen((v) => !v)}>
              {open ? "Arată mai puține" : `Arată toate (${list.length})`}
            </button>
          )}
        </>
      )}
      <p className="mt-1 text-[10px] text-slate-400">Distanțe orientative; click pe un rând ca să vezi locul pe plan.</p>
    </div>
  );
}

export default function InstallPanel({ ctx }) {
  const { startPlace, canEdit, placing } = ctx;
  return (
    <div className="space-y-3">
      <Clashes ctx={ctx} />
      <AutoMep ctx={ctx} />
      <Circuits ctx={ctx} />
      <p className="text-[11px] text-slate-500">
        Punctele de perete se lipesc singure de fața cea mai apropiată (Shift = liber). Traseele: click pe puncte, Enter termină.
      </p>
      {GROUPS.map(([d, disc]) => {
        const types = Object.entries(ELEMENT_TYPES).filter(([, t]) => t.discipline === d && (t.collection === "fixtures" || t.collection === "runs"));
        if (!types.length) return null;
        return (
          <div key={d}>
            <h4 className="mb-1 text-xs font-semibold" style={{ color: disc.color }}>{disc.label}</h4>
            <div className="grid grid-cols-2 gap-1">
              {types.map(([k, t]) => {
                const run = t.collection === "runs";
                const on = placing && (placing.fixture === k || placing.run === k);
                return (
                  <button key={k} type="button" disabled={!canEdit} title={t.label}
                    className={`flex items-center gap-1.5 rounded border px-1.5 py-1 text-left text-[11px] disabled:opacity-50 ${on ? "border-sky-500 bg-sky-50" : "border-slate-200 hover:bg-slate-50"}`}
                    onClick={() => startPlace(run
                      ? { run: k, label: t.label, hint: `${t.label}: click pe puncte, Enter termină` }
                      : { fixture: k, label: t.label, hint: `${t.label}: click pe plan (Esc iese)` })}>
                    {run
                      ? <span className="h-0.5 w-4 shrink-0 rounded" style={{ background: disc.color }} />
                      : <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[8px] font-bold" style={{ borderColor: disc.color, color: disc.color }}>{t.sym}</span>}
                    <span className="truncate">{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
