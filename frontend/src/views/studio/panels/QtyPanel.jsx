/** Panoul Cantități: suprafețe pe materiale, puncte de instalații, produse. */
import { useMemo } from "react";
import { MATERIALS, polygonArea, quantities } from "../studioLib";
import { ELEMENT_TYPES } from "../model/schema";

export default function QtyPanel({ ctx }) {
  const { model, products } = ctx;
  const q = useMemo(() => quantities(model), [model]);
  const area = model.rooms.reduce((s, r) => s + polygonArea(r.points) / 10000, 0);
  const fixtures = useMemo(() => {
    const o = {};
    (model.fixtures || []).forEach((f) => { o[f.type] = (o[f.type] || 0) + 1; });
    return Object.entries(o);
  }, [model.fixtures]);
  return (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-3 gap-1 text-center">
        <div className="rounded bg-slate-50 p-2"><p className="text-base font-semibold">{area.toFixed(1)}</p><p className="text-slate-500">m² utili</p></div>
        <div className="rounded bg-slate-50 p-2"><p className="text-base font-semibold">{model.rooms.length}</p><p className="text-slate-500">camere</p></div>
        <div className="rounded bg-slate-50 p-2"><p className="text-base font-semibold">{model.items.length}</p><p className="text-slate-500">obiecte</p></div>
      </div>
      <div>
        <p className="mb-1 font-semibold text-slate-600">Pardoseli</p>
        {Object.entries(q.floors).map(([k, v]) => <p key={k} className="flex justify-between"><span>{MATERIALS[k]?.label || k}</span><span>{v.toFixed(1)} m² <span className="text-slate-400">(+10% = {(v * 1.1).toFixed(1)})</span></span></p>)}
      </div>
      <div>
        <p className="mb-1 font-semibold text-slate-600">Pereți (ambele fețe, fără goluri)</p>
        {Object.entries(q.walls).map(([k, v]) => <p key={k} className="flex justify-between"><span>{MATERIALS[k]?.label || k}</span><span>{v.toFixed(1)} m²</span></p>)}
      </div>
      {fixtures.length > 0 && (
        <div>
          <p className="mb-1 font-semibold text-slate-600">Instalații</p>
          {fixtures.map(([k, n]) => <p key={k} className="flex justify-between"><span>{ELEMENT_TYPES[k]?.label || k}</span><span>{n} buc.</span></p>)}
        </div>
      )}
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
}
