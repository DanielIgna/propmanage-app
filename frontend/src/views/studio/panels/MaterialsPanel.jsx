/** Panoul Materiale: pensula care vopsește pereți, pardoseli și tavane direct în 3D, plus materialele din poză. */
import { useMemo } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { materialsFor } from "../studioLib";
import { removeCustomMaterial, customKey } from "../model/customMaterial";
import { Swatches } from "../ui";

const TARGETS = [["wall", "Pereți", "vopsea_salvie"], ["floor", "Pardoseli", "parchet_stejar"], ["ceiling", "Tavane", "vopsea_alb"]];

export default function MaterialsPanel({ ctx }) {
  const { paint, setPaint, canEdit, model, modelRef, commit, openPhotoMaterial } = ctx;
  const lists = useMemo(() => Object.fromEntries(TARGETS.map(([k]) => [k, materialsFor(k)])), [model.materials]); // eslint-disable-line react-hooks/exhaustive-deps
  const custom = model.materials || [];

  const remove = (m) => {
    if (!window.confirm(`Ștergi „${m.label}”? Suprafețele care îl folosesc revin la finisajul implicit.`)) return;
    commit(removeCustomMaterial(modelRef.current, m.id));
    if (paint?.key === customKey(m.id)) setPaint(null);
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-600">Alege un material, apoi dă click în 3D pe fața unui perete, pe o podea sau pe un tavan.</p>
      <button type="button" disabled={!canEdit} onClick={() => openPhotoMaterial(paint?.target || null)} data-testid="materials-from-photo"
        className="flex w-full items-center justify-center gap-1.5 rounded border border-dashed border-sky-400 bg-sky-50 px-2 py-1.5 text-xs font-medium text-sky-800 hover:bg-sky-100 disabled:opacity-50">
        <ImagePlus className="h-3.5 w-3.5" /> Din poză (gresie, faianță, parchet, tapet…)
      </button>
      <div className="flex gap-1">
        {TARGETS.map(([k, l, def]) => (
          <button key={k} type="button" onClick={() => setPaint((p) => ({ key: p?.target === k ? p.key : (lists[k].some(([x]) => x === p?.key) ? p.key : def), target: k }))}
            className={`flex-1 rounded px-2 py-1 text-xs ${paint?.target === k ? "bg-sky-600 text-white" : "border"}`}>{l}</button>
        ))}
      </div>
      {paint ? (
        <>
          <Swatches list={lists[paint.target] || []} value={paint.key} onPick={(k) => setPaint({ ...paint, key: k })} disabled={!canEdit} />
          <button type="button" className="w-full rounded border px-2 py-1 text-xs" onClick={() => setPaint(null)}>Oprește pensula</button>
        </>
      ) : <p className="text-xs text-slate-400">Alege Pereți, Pardoseli sau Tavane ca să pornești pensula.</p>}
      {custom.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-slate-600">Din pozele tale</p>
          <ul className="space-y-1">
            {custom.map((m) => (
              <li key={m.id} className="flex items-center gap-2 text-xs">
                <span className="h-6 w-6 shrink-0 rounded border bg-cover" style={{ backgroundImage: m.src ? `url(${m.src})` : undefined, backgroundColor: m.color }} />
                <span className="min-w-0 flex-1 truncate" title={m.label}>{m.label}</span>
                {canEdit && <button type="button" aria-label={`Șterge ${m.label}`} onClick={() => remove(m)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
