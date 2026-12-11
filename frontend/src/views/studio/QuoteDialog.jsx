/**
 * „Cere ofertă” dintr-o zonă de remediat: trimite în marketplace elementul, o captură 3D,
 * cantitățile și locul din plan (POST /requests). La succes cererea se notează în model.
 */
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import { X, Loader2, Camera } from "lucide-react";
import { toast } from "sonner";
import { API } from "../DashShared";
import { quoteDraft, addQuote, QUOTE_CATEGORIES } from "./model/quote";

const MAX_SIDE = 1600;

/** Micșorează captura ca să intre sub limita de poze a cererii (~2 MB). */
function shrink(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export default function QuoteDialog({ zone, modelRef, commit, api3d, user, onClose }) {
  const draft = useMemo(() => quoteDraft(modelRef.current, zone), [modelRef, zone]);
  const [props, setProps] = useState(null);
  const [propertyId, setPropertyId] = useState("");
  const [title, setTitle] = useState(draft.title);
  const [description, setDescription] = useState(draft.description);
  const [category, setCategory] = useState(draft.category);
  const [budget, setBudget] = useState("");
  const [withShot, setWithShot] = useState(true);
  const [shot, setShot] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const isClient = user?.role === "client";

  useEffect(() => {
    if (!isClient) return;
    axios.get(`${API}/properties`).then((r) => {
      const list = Array.isArray(r.data) ? r.data : [];
      setProps(list);
      if (list.length === 1) setPropertyId(list[0].id);
    }).catch(() => setProps([]));
  }, [isClient]);

  // captura: camera vine la semn, apoi se face poza după ce s-a așezat
  useEffect(() => {
    if (!withShot || shot !== null) return undefined;
    api3d.current?.focus?.(zone.at);
    const t = setTimeout(async () => {
      const raw = api3d.current?.capture?.();
      setShot((raw && await shrink(raw)) || false);
    }, 1300);
    return () => clearTimeout(t);
  }, [withShot, shot, api3d, zone.at]);

  const send = async () => {
    if (!propertyId) { toast.error("Alege proprietatea."); return; }
    if (title.trim().length < 3) { toast.error("Titlul e prea scurt."); return; }
    setBusy(true);
    try {
      const body = {
        property_id: propertyId, category, title: title.trim(), description: description.trim(), priority: draft.priority,
        budget_estimate: budget ? Number(budget) : null, photos: withShot && shot ? [shot] : [],
      };
      const { data } = await axios.post(`${API}/requests`, body);
      const rid = data?.id || data?.request?.id || null;
      commit(addQuote(modelRef.current, { zone: zone.id, request_id: rid, title: body.title, category }, user?.name).model);
      setDone(rid);
      toast.success("Cererea a plecat la specialiști. Ofertele apar în cererile tale.");
    } catch (e) {
      toast.error(e?.response?.data?.detail && typeof e.response.data.detail === "string" ? e.response.data.detail : "Cererea nu a putut fi trimisă.");
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" data-testid="studio-quote-dialog">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-4 shadow-xl">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Cere ofertă</h2>
            <p className="text-xs text-slate-500">Specialiștii verificați primesc problema, captura 3D, cantitățile și locul din plan.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Închide" className="rounded p-1 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>

        {done !== null ? (
          <div className="space-y-3 text-sm">
            <p className="rounded bg-emerald-50 p-3 text-emerald-800">Cererea a fost trimisă. Primești notificare când vin ofertele.</p>
            <div className="flex justify-end gap-2">
              {done && <Link to={`/client/requests/${done}/offers`} className="rounded bg-slate-900 px-3 py-1.5 text-xs text-white">Vezi ofertele</Link>}
              <button type="button" onClick={onClose} className="rounded border px-3 py-1.5 text-xs">Închide</button>
            </div>
          </div>
        ) : !isClient ? (
          <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">Ofertele se cer din contul proprietarului. Intră cu un cont de client ca să trimiți cererea.</p>
        ) : (
          <div className="space-y-3 text-sm">
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Proprietatea</span>
              {props === null ? <p className="text-xs text-slate-400">Se încarcă…</p>
                : props.length === 0 ? <p className="text-xs text-amber-700">Nu ai nicio proprietate. <Link to="/client" className="underline">Adaugă una</Link> ca să ceri oferte.</p>
                : (
                  <select value={propertyId} onChange={(e) => setPropertyId(e.target.value)} className="mt-1 w-full rounded border px-2 py-1.5" data-testid="quote-property">
                    <option value="">Alege…</option>
                    {props.map((p) => <option key={p.id} value={p.id}>{p.name || p.address || p.id}</option>)}
                  </select>
                )}
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Categorie</span>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="mt-1 w-full rounded border px-2 py-1.5" data-testid="quote-category">
                {Object.entries(QUOTE_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Titlu</span>
              <input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded border px-2 py-1.5" data-testid="quote-title" />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Descriere</span>
              <textarea value={description} rows={7} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full rounded border px-2 py-1.5 font-mono text-[11px]" data-testid="quote-description" />
            </label>
            {draft.lines.length > 0 && (
              <div className="rounded bg-slate-50 p-2 text-xs">
                <p className="mb-1 font-medium text-slate-700">Cantități</p>
                {draft.lines.map((l) => <p key={l.label} className="flex justify-between"><span>{l.label}</span><b>{l.value}</b></p>)}
              </div>
            )}
            <div className="flex items-start gap-3">
              <label className="flex items-center gap-1.5 text-xs">
                <input type="checkbox" checked={withShot} onChange={(e) => { setWithShot(e.target.checked); if (!e.target.checked) setShot(null); }} />
                <Camera className="h-3.5 w-3.5" /> Atașează captura 3D
              </label>
              {withShot && (shot === false ? <span className="text-xs text-amber-700">Captura nu a reușit; cererea pleacă fără ea.</span> : shot ? <img src={shot} alt="Captură 3D a zonei" className="h-16 rounded border" data-testid="quote-shot" />
                : <span className="flex items-center gap-1 text-xs text-slate-400"><Loader2 className="h-3 w-3 animate-spin" /> Se face captura…</span>)}
            </div>
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Buget estimat (lei, opțional)</span>
              <input type="number" min="0" value={budget} onChange={(e) => setBudget(e.target.value)} className="mt-1 w-40 rounded border px-2 py-1.5" />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={onClose} className="rounded border px-3 py-1.5 text-xs">Renunță</button>
              <button type="button" onClick={send} disabled={busy || !propertyId || (withShot && shot === null)} data-testid="quote-send"
                className="flex items-center gap-1 rounded bg-red-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">
                {busy && <Loader2 className="h-3 w-3 animate-spin" />} Trimite cererea
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
