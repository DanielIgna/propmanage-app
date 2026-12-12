/**
 * „Design ghidat”: alegi stilul, bugetul, apoi vezi propunerea cameră cu cameră (finisaje, mobilier lipsă,
 * produse de la parteneri, cost estimat). Camerele bifate se aplică într-un singur pas (Ctrl+Z anulează).
 */
import { useMemo, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { MATERIALS, ROOM_TYPES, STYLES, FURNITURE, uid } from "./studioLib";
import { STYLE_PALETTES, LEVELS, proposeDesign, applyDesign, levelForBudget } from "./model/guided";

const fmt = (n) => `${Math.round(n).toLocaleString("ro-RO")} lei`;
const Swatch = ({ k, title }) => <span title={title || MATERIALS[k]?.label} className="inline-block h-4 w-4 rounded-sm border border-slate-300" style={{ background: MATERIALS[k]?.color || "#ddd" }} />;

export default function GuidedDesignDialog({ modelRef, commit, products = [], onClose, onDone }) {
  const [step, setStep] = useState(0);
  const [style, setStyle] = useState("modern");
  const [budget, setBudget] = useState("");
  const [level, setLevel] = useState(null);
  const [finishes, setFinishes] = useState(true);
  const [furniture, setFurniture] = useState(true);
  const [skip, setSkip] = useState(() => new Set());
  const [open, setOpen] = useState(null);

  const model = modelRef.current;
  const suggested = useMemo(() => levelForBudget(model, +budget), [model, budget]);
  const lv = level || suggested;
  const design = useMemo(() => (step === 2 ? proposeDesign(model, { style, level: lv, products, budget: +budget, finishes, furniture }) : null),
    [step, model, style, lv, products, budget, finishes, furniture]);
  const rooms = design?.rooms || [];
  const chosen = rooms.filter((r) => !skip.has(r.room));
  const total = chosen.reduce((s, r) => s + r.cost.total, 0);
  const over = +budget > 0 && total > +budget;

  const apply = () => {
    const ids = new Set(chosen.map((r) => r.room));
    commit(applyDesign(modelRef.current, rooms, ids, uid));
    onDone?.({ rooms: ids.size, items: chosen.reduce((s, r) => s + r.add.length, 0), total });
    onClose();
  };
  const toggle = (id) => setSkip((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3" role="dialog" aria-label="Design ghidat" data-testid="guided-dialog">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-lg bg-white shadow-xl">
        <div className="flex items-center gap-2 border-b px-4 py-2">
          <Sparkles className="h-4 w-4 text-violet-600" />
          <h2 className="flex-1 text-sm font-semibold">Design ghidat</h2>
          <span className="text-[11px] text-slate-500">Pasul {step + 1} din 3 · {["Stil", "Buget", "Cameră cu cameră"][step]}</span>
          <button type="button" onClick={onClose} aria-label="Închide" className="rounded p-1 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 text-xs">
          {step === 0 && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {Object.entries(STYLES).map(([k, l]) => {
                const p = STYLE_PALETTES[k];
                return (
                  <button key={k} type="button" onClick={() => setStyle(k)} data-testid={`guided-style-${k}`}
                    className={`rounded-lg border p-2 text-left ${style === k ? "border-violet-500 bg-violet-50 ring-1 ring-violet-400" : "border-slate-200 hover:border-violet-300"}`}>
                    <div className="mb-1 flex gap-1">
                      <Swatch k={p.wall} /><Swatch k={p.floor} /><Swatch k={p.tiles} />
                      <span className="inline-block h-4 w-4 rounded-full border" style={{ background: p.soft }} />
                      <span className="inline-block h-4 w-4 rounded-full border" style={{ background: p.wood }} />
                    </div>
                    <p className="font-semibold">{l}</p>
                    <p className="text-[10px] text-slate-500">{p.hint}</p>
                  </button>
                );
              })}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-3">
              <label className="block">
                <span className="mb-1 block font-medium">Bugetul total pentru amenajare (lei, opțional)</span>
                <input type="number" min="0" step="1000" value={budget} onChange={(e) => setBudget(e.target.value)} data-testid="guided-budget"
                  placeholder="ex. 60000" className="w-48 rounded border border-slate-300 px-2 py-1" />
              </label>
              <div>
                <span className="mb-1 block font-medium">Nivel</span>
                <div className="flex gap-2">
                  {Object.entries(LEVELS).map(([k, v]) => (
                    <button key={k} type="button" onClick={() => setLevel(k)} data-testid={`guided-level-${k}`}
                      className={`rounded-full border px-3 py-1 ${lv === k ? "border-violet-500 bg-violet-100 text-violet-800" : "border-slate-200"}`}>
                      {v.label}{!level && suggested === k && +budget > 0 ? " (după buget)" : ""}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-[10px] text-slate-500">Nivelul alege produsele partenerilor (cele mai accesibile, de mijloc sau cele mai bune) și estimarea pentru finisaje.</p>
              </div>
              <div className="space-y-1">
                <label className="flex items-center gap-2"><input type="checkbox" checked={finishes} onChange={(e) => setFinishes(e.target.checked)} /> Propune finisaje (pardoseală, pereți)</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={furniture} onChange={(e) => setFurniture(e.target.checked)} /> Propune mobilierul care lipsește și recolorează ce există în stil</label>
              </div>
            </div>
          )}

          {step === 2 && (rooms.length ? (
            <div className="space-y-2">
              {rooms.map((r) => {
                const on = !skip.has(r.room);
                return (
                  <div key={r.room} className={`rounded border p-2 ${on ? "border-violet-200 bg-violet-50/30" : "border-slate-200 opacity-60"}`} data-testid="guided-room">
                    <div className="flex items-center gap-2">
                      <input type="checkbox" checked={on} onChange={() => toggle(r.room)} aria-label={`Aplică în ${r.name}`} />
                      <span className="flex-1 font-semibold">{r.name || ROOM_TYPES[r.type]} <span className="font-normal text-slate-500">· {ROOM_TYPES[r.type]}</span></span>
                      {r.floor && <Swatch k={r.floor} />}{r.wall && <Swatch k={r.wall} />}
                      <span className="w-24 text-right font-medium">{fmt(r.cost.total)}</span>
                    </div>
                    <p className="ml-6 text-[11px] text-slate-600">
                      {[r.add.length && `${r.add.length} obiecte noi`, r.recolor.length && `${r.recolor.length} recolorate`, r.skipped.length && `${r.skipped.length} nu încap (${r.skipped.map((k) => FURNITURE[k]?.label || k).join(", ")})`].filter(Boolean).join(" · ") || "Doar finisaje"}
                      {" "}<button type="button" className="text-violet-700 underline" onClick={() => setOpen(open === r.room ? null : r.room)}>{open === r.room ? "Ascunde" : "Detalii"}</button>
                    </p>
                    {open === r.room && (
                      <ul className="ml-6 mt-1 space-y-0.5">
                        {r.lines.map((l, i) => (
                          <li key={i} className="flex justify-between gap-2 text-[11px]">
                            <span className={l.partner ? "text-sky-800" : ""}>{l.label}{l.url && <> · <a href={l.url} target="_blank" rel="noreferrer" className="underline">vezi</a></>}</span>
                            <span>{fmt(l.cost)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          ) : <p className="text-slate-600">Proiectul nu are încă camere. Desenează pereții și camerele, apoi revino.</p>)}
        </div>

        <div className="flex items-center gap-2 border-t px-4 py-2 text-xs">
          {step === 2 && rooms.length > 0 && (
            <span className={`flex-1 ${over ? "text-amber-700" : "text-slate-600"}`} data-testid="guided-total">
              Total estimat: <b>{fmt(total)}</b>{+budget > 0 && (over ? ` · peste buget cu ${fmt(total - +budget)} (debifează camere sau alege alt nivel)` : ` · în buget (${fmt(+budget)})`)}
            </span>
          )}
          {step < 2 && <span className="flex-1 text-[10px] text-slate-500">Prețurile sunt estimări orientative, nu oferte.</span>}
          {step > 0 && <button type="button" onClick={() => setStep(step - 1)} className="rounded border px-3 py-1">Înapoi</button>}
          {step < 2
            ? <button type="button" onClick={() => setStep(step + 1)} data-testid="guided-next" className="rounded bg-violet-600 px-3 py-1 text-white">Mai departe</button>
            : <button type="button" disabled={!chosen.length} onClick={apply} data-testid="guided-apply" className="rounded bg-violet-600 px-3 py-1 text-white disabled:opacity-50">Aplică în {chosen.length === 1 ? "o cameră" : `${chosen.length} camere`}</button>}
        </div>
      </div>
    </div>
  );
}
