/** Panoul Mobilier: produse de la parteneri, biblioteca 3D și obiectele generice. */
import { useMemo, useState } from "react";
import { Camera, Lock, Ruler, ScanLine, Sparkles } from "lucide-react";
import { FURNITURE } from "../studioLib";
import { useEntitlements } from "../../../hooks/useEntitlements";
import ProductModeler from "../ProductModeler";
import PhotoModeler from "../PhotoModeler";
import { useAuth } from "../../../auth";

const match = (txt, f) => !f || txt.toLowerCase().includes(f.toLowerCase());

export default function CatalogPanel({ ctx }) {
  const { products, library, canEdit, startPlace, placing, openRoomPhoto, openGuided, openLidar } = ctx;
  const [filter, setFilter] = useState("");
  const [modeler, setModeler] = useState(false);
  const [photo, setPhoto] = useState(false);
  const { user } = useAuth();
  const { hasFeature } = useEntitlements();
  const isPro = hasFeature("house_health_advanced") || hasFeature("digital_twin_advanced");
  const furnByCat = useMemo(() => {
    const o = {};
    Object.entries(FURNITURE).forEach(([k, f]) => { (o[f.cat] = o[f.cat] || []).push([k, f]); });
    return o;
  }, []);
  return (
    <div className="space-y-3">
      <button type="button" disabled={!canEdit} onClick={openGuided} data-testid="studio-guided-open"
        className="flex w-full items-center gap-2 rounded-lg border border-violet-200 bg-gradient-to-r from-violet-50 to-white px-3 py-2 text-left hover:ring-1 hover:ring-violet-400 disabled:opacity-50">
        <Sparkles className="h-4 w-4 text-violet-600" />
        <span><span className="block text-xs font-semibold text-violet-800">Design ghidat</span>
          <span className="block text-[10px] text-slate-500">Alegi stilul și bugetul, îți propunem camera cu cameră</span></span>
      </button>
      <button type="button" disabled={!canEdit} onClick={openRoomPhoto} data-testid="studio-room-photo-open"
        className="flex w-full items-center gap-2 rounded-lg border border-emerald-200 bg-gradient-to-r from-emerald-50 to-white px-3 py-2 text-left hover:ring-1 hover:ring-emerald-400 disabled:opacity-50">
        <Camera className="h-4 w-4 text-emerald-600" />
        <span><span className="block text-xs font-semibold text-emerald-800">Camera ta din poze</span>
          <span className="block text-[10px] text-slate-500">Pozezi camera reală și îți punem mobilierul în 3D</span></span>
      </button>
      <button type="button" disabled={!canEdit} onClick={openLidar} data-testid="studio-lidar-open"
        className="flex w-full items-center gap-2 rounded-lg border border-indigo-200 bg-gradient-to-r from-indigo-50 to-white px-3 py-2 text-left hover:ring-1 hover:ring-indigo-400 disabled:opacity-50">
        <ScanLine className="h-4 w-4 text-indigo-600" />
        <span><span className="block text-xs font-semibold text-indigo-800">Importă scanare LiDAR</span>
          <span className="block text-[10px] text-slate-500">Planul exact al casei, scanat cu iPhone sau iPad Pro</span></span>
      </button>
      {isPro && (
        <button type="button" disabled={!canEdit} onClick={() => setModeler(true)}
          className="flex w-full items-center gap-2 rounded-lg border border-sky-200 bg-gradient-to-r from-sky-50 to-white px-3 py-2 text-left hover:ring-1 hover:ring-sky-400 disabled:opacity-50">
          <Ruler className="h-4 w-4 text-sky-600" />
          <span><span className="block text-xs font-semibold text-sky-800">Modelează un produs pe dimensiuni</span>
            <span className="block text-[10px] text-slate-500">Dulapuri, corpuri de bucătărie, mese, canapele, paturi</span></span>
        </button>
      )}
      {isPro && (
        <button type="button" disabled={!canEdit} onClick={() => setPhoto(true)}
          className="flex w-full items-center gap-2 rounded-lg border border-violet-200 bg-gradient-to-r from-violet-50 to-white px-3 py-2 text-left hover:ring-1 hover:ring-violet-400 disabled:opacity-50">
          <Camera className="h-4 w-4 text-violet-600" />
          <span><span className="block text-xs font-semibold text-violet-800">Produs 3D din poză</span>
            <span className="block text-[10px] text-slate-500">Încarci poza produsului și îl pui în plan la dimensiunile reale</span></span>
        </button>
      )}
      {!isPro && (
        <a href="/pricing" className="flex w-full items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-left hover:bg-slate-50">
          <Lock className="h-4 w-4 text-slate-400" />
          <span><span className="block text-xs font-semibold text-slate-700">Modelator de produse · Pro</span>
            <span className="block text-[10px] text-slate-500">Mobilier pe dimensiuni, cu finisaje și previzualizare 3D</span></span>
        </a>
      )}
      {photo && <PhotoModeler onClose={() => setPhoto(false)} onPlace={startPlace} online={user?.role === "admin" ? {} : null} />}
      {modeler && <ProductModeler onClose={() => setModeler(false)} onPlace={startPlace} />}
      <input className="w-full rounded border border-slate-300 px-2 py-1 text-xs" placeholder="Caută mobilier sau produse…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      {products.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-semibold text-amber-700">Produse de la parteneri</p>
          <div className="grid grid-cols-2 gap-1.5">
            {products.filter((p) => match(`${p.name} ${p.partner_name} ${p.category}`, filter)).map((p) => (
              <button key={p.id} type="button" disabled={!canEdit} title={`${p.name} · ${p.w}×${p.d}×${p.h} cm`}
                onClick={() => startPlace({ kind: FURNITURE[p.kind] ? p.kind : "box", w: p.w, d: p.d, h: p.h, color: FURNITURE[p.kind]?.color || "#d4d4d8", label: p.name, product_id: p.id, model: p.model_url || null })}
                className="overflow-hidden rounded border border-amber-200 text-left text-[10px] hover:ring-1 hover:ring-amber-400">
                {p.image_url ? <img src={p.image_url} alt="" className="h-16 w-full object-cover" /> : <div className="h-16 bg-amber-50" />}
                <div className="p-1"><p className="line-clamp-1 font-medium">{p.name}</p><p className="text-slate-500">{p.w}×{p.d}×{p.h} cm{p.price_min ? ` · ${p.price_min} ${p.currency}` : ""}</p></div>
              </button>
            ))}
          </div>
        </div>
      )}
      {library.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-semibold text-sky-700">Bibliotecă 3D</p>
          <div className="grid grid-cols-2 gap-1.5">
            {library.filter((m) => match(`${m.label} ${m.category || ""}`, filter)).map((m) => (
              <button key={m.id} type="button" disabled={!canEdit} title={`${m.label} · ${m.w}×${m.d}×${m.h} cm`}
                onClick={() => startPlace({ kind: FURNITURE[m.kind] ? m.kind : "box", w: m.w, d: m.d, h: m.h, color: FURNITURE[m.kind]?.color || "#d4d4d8", label: m.label, model: m.url })}
                className={`overflow-hidden rounded border border-sky-200 text-left text-[10px] hover:ring-1 hover:ring-sky-400 ${placing?.model === m.url ? "ring-2 ring-sky-500" : ""}`}>
                {m.thumb ? <img src={m.thumb} alt="" className="h-14 w-full bg-slate-50 object-contain" /> : <div className="h-14 bg-sky-50" />}
                <div className="p-1"><p className="line-clamp-1 font-medium">{m.label}</p><p className="text-slate-500">{m.w}×{m.d}×{m.h} cm</p></div>
              </button>
            ))}
          </div>
        </div>
      )}
      {Object.entries(furnByCat).map(([cat, list]) => {
        const l = list.filter(([, f]) => match(f.label, filter));
        if (!l.length) return null;
        return (
          <div key={cat}>
            <p className="mb-1 text-xs font-semibold text-slate-600">{cat}</p>
            <div className="grid grid-cols-2 gap-1.5">
              {l.map(([k, f]) => (
                <button key={k} type="button" disabled={!canEdit} onClick={() => startPlace({ kind: k, ...f })}
                  className={`flex items-center gap-1.5 rounded border px-1.5 py-1 text-left text-[11px] hover:bg-slate-50 ${placing?.kind === k && !placing.product_id ? "ring-2 ring-sky-500" : ""}`}>
                  <span className="h-4 w-4 shrink-0 rounded" style={{ background: f.color }} />
                  <span className="line-clamp-2">{f.label}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
