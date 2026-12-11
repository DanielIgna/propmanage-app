/** Componente mici refolosite de panourile studioului. */
import { useEffect, useState } from "react";
import axios from "axios";
import { Loader2, Trash2 } from "lucide-react";
import { API } from "../DashShared";
import { STYLES } from "./studioLib";
import { swatch } from "./textures";

export function Num({ label, value, onChange, min, max, step = 1, suffix = "cm", disabled }) {
  return (
    <label className="flex items-center justify-between gap-2 text-xs">
      <span className="text-slate-500">{label}</span>
      <span className="flex items-center gap-1">
        <input
          type="number" className="w-20 rounded border border-slate-300 px-1.5 py-1 text-right text-xs" value={Math.round(value * 10) / 10}
          min={min} max={max} step={step} disabled={disabled}
          onChange={(e) => { const v = parseFloat(e.target.value); if (!Number.isNaN(v)) onChange(v); }}
        />
        <span className="w-6 text-slate-400">{suffix}</span>
      </span>
    </label>
  );
}

export function Select({ label, value, options, onChange, disabled }) {
  return (
    <label className="flex items-center justify-between text-xs"><span className="text-slate-500">{label}</span>
      <select className="rounded border border-slate-300 px-1 py-1 text-xs" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
    </label>
  );
}

/** Paleta de finisaje; materialele din pozele utilizatorului apar primele, în grupul „Ale mele”. */
export function Swatches({ list, value, onPick, disabled }) {
  const [imgs, setImgs] = useState({});
  useEffect(() => { const o = {}; list.forEach(([k]) => { o[k] = swatch(k); }); setImgs(o); }, [list]);
  const mine = list.filter(([, m]) => m.custom), rest = list.filter(([, m]) => !m.custom);
  const grid = (items) => (
    <div className="grid grid-cols-4 gap-1.5">
      {items.map(([k, m]) => (
        <button
          key={k} type="button" title={m.label} disabled={disabled} onClick={() => onPick(k)}
          className={`group flex flex-col items-center gap-0.5 rounded p-0.5 text-[10px] leading-tight ${value === k ? "ring-2 ring-sky-500" : "hover:ring-1 hover:ring-slate-300"}`}
        >
          <span className="block h-10 w-full rounded bg-cover" style={{ backgroundImage: imgs[k] ? `url(${imgs[k]})` : undefined, backgroundColor: m.color }} />
          <span className="line-clamp-2 text-center text-slate-600">{m.label}</span>
        </button>
      ))}
    </div>
  );
  if (!mine.length) return grid(rest);
  return (
    <div className="space-y-1.5" data-testid="swatches-mine">
      <p className="text-[11px] font-medium text-slate-500">Ale mele</p>
      {grid(mine)}
      <p className="pt-1 text-[11px] font-medium text-slate-500">Catalog</p>
      {grid(rest)}
    </div>
  );
}

export function useBlobUrl(pid, name) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!pid || !name) { setUrl(null); return undefined; }
    let alive = true, made = null;
    axios.get(`${API}/studio/projects/${pid}/files/${encodeURIComponent(name)}`, { responseType: "blob" })
      .then((r) => { if (!alive) return; made = URL.createObjectURL(r.data); setUrl(made); })
      .catch(() => alive && setUrl(null));
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [pid, name]);
  return url;
}

export function RenderThumb({ pid, r, onDelete, canEdit }) {
  const url = useBlobUrl(pid, r.name);
  return (
    <div className="relative overflow-hidden rounded border border-slate-200">
      {url ? (
        <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={STYLES[r.style] || r.style} className="aspect-video w-full object-cover" /></a>
      ) : <div className="flex aspect-video items-center justify-center bg-slate-100"><Loader2 className="h-4 w-4 animate-spin text-slate-400" /></div>}
      <div className="flex items-center justify-between px-2 py-1 text-[11px] text-slate-600">
        <span>{STYLES[r.style] || r.style}{r.room ? ` · ${r.room}` : ""}</span>
        {canEdit && <button type="button" onClick={onDelete} className="text-slate-400 hover:text-red-600" title="Șterge"><Trash2 className="h-3.5 w-3.5" /></button>}
      </div>
    </div>
  );
}
