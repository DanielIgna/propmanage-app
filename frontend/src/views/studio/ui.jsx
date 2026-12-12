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

/** Comparație înainte/după: imaginea „după” peste „înainte”, tăiată de un cursor. */
export function BeforeAfter({ before, after, alt }) {
  const [pos, setPos] = useState(50);
  return (
    <div className="relative select-none overflow-hidden bg-slate-100" data-testid="before-after">
      <img src={before} alt={`${alt} – înainte`} className="block w-full" />
      <img src={after} alt={`${alt} – după`} className="absolute inset-0 h-full w-full object-cover" style={{ clipPath: `inset(0 0 0 ${pos}%)` }} />
      <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow" style={{ left: `${pos}%` }} />
      <span className="pointer-events-none absolute left-1 top-1 rounded bg-black/50 px-1 text-[10px] text-white">Foto 3D</span>
      <span className="pointer-events-none absolute right-1 top-1 rounded bg-black/50 px-1 text-[10px] text-white">AI fidel</span>
      <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(+e.target.value)} aria-label="Compară înainte și după"
        className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0" />
    </div>
  );
}

const LIGHT_LABEL = { zi: "zi", seara: "seară", noapte: "noapte" };

export function RenderThumb({ pid, r, onDelete, canEdit, onFaithful, faithfulBusy }) {
  const url = useBlobUrl(pid, r.name);
  const src = useBlobUrl(pid, r.source || null);
  const title = r.kind === "photo" ? `Foto 3D${r.light ? ` · ${LIGHT_LABEL[r.light] || r.light}` : ""}`
    : r.mode === "faithful" ? "AI fidel" : (STYLES[r.style] || r.style);
  return (
    <div className="relative overflow-hidden rounded border border-slate-200" data-testid={`render-${r.kind || "ai"}`}>
      {url && r.source && src ? <BeforeAfter before={src} after={url} alt={title} />
        : url ? (
          <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={title} className="w-full object-cover" /></a>
        ) : <div className="flex aspect-video items-center justify-center bg-slate-100"><Loader2 className="h-4 w-4 animate-spin text-slate-400" /></div>}
      <div className="flex items-center justify-between gap-1 px-2 py-1 text-[11px] text-slate-600">
        <span className="min-w-0 flex-1 truncate">{title}{r.room ? ` · ${r.room}` : ""}</span>
        {url && <a href={url} download={r.name} className="text-sky-700 hover:underline">Descarcă</a>}
        {onFaithful && r.kind === "photo" && canEdit && (
          <button type="button" disabled={faithfulBusy} onClick={onFaithful} data-testid="render-faithful"
            className="rounded bg-violet-50 px-1.5 text-violet-700 hover:bg-violet-100 disabled:opacity-50" title="Îmbunătățește realismul fără să schimbe nimic din cameră">
            {faithfulBusy ? "…" : "AI fidel"}
          </button>
        )}
        {canEdit && <button type="button" onClick={onDelete} className="text-slate-400 hover:text-red-600" title="Șterge"><Trash2 className="h-3.5 w-3.5" /></button>}
      </div>
    </div>
  );
}
