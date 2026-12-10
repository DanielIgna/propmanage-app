/** Panoul Materiale: pensula care vopsește pereți și pardoseli direct în 3D. */
import { useMemo } from "react";
import { wallMaterials, floorMaterials } from "../studioLib";
import { Swatches } from "../ui";

export default function MaterialsPanel({ ctx }) {
  const { paint, setPaint, canEdit } = ctx;
  const wallMats = useMemo(() => wallMaterials(), []);
  const floorMats = useMemo(() => floorMaterials(), []);
  return (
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
}
