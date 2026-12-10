// Admin → moderare contribuții ale locatarilor: poze ale blocurilor + blocuri propuse („Blocul meu lipsește”).
// Folosește /api/admin/building-photos și /api/admin/blocuri/propuneri.
import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { Camera, MapPin, Check, X, Loader2, RefreshCw, ExternalLink } from "lucide-react";
import { API } from "../DashShared";
import { formatApiError } from "../../auth";

const fmtDate = (iso) => {
  if (!iso) return "—";
  try { return new Date(iso).toLocaleString("ro-RO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); }
  catch { return iso; }
};

const PHOTO_STATUS = [["pending", "În verificare"], ["approved", "Aprobate"], ["rejected", "Respinse"]];
const PROP_STATUS = [["propus", "În așteptare"], ["aprobat", "Aprobate"], ["respins", "Respinse"]];

const StatusPills = ({ options, value, onChange, prefix }) => (
  <div className="flex gap-1.5 flex-wrap">
    {options.map(([k, l]) => (
      <button key={k} onClick={() => onChange(k)} data-testid={`${prefix}-status-${k}`}
        className={`px-3 py-1 rounded-full text-xs ${value === k ? "bg-stone-100 text-stone-900 font-semibold" : "border border-stone-800 text-stone-400 hover:bg-stone-900"}`}>{l}</button>
    ))}
  </div>
);

const PhotosPanel = () => {
  const [status, setStatus] = useState("pending");
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const load = useCallback(() => {
    setItems(null); setErr(null);
    axios.get(`${API}/admin/building-photos`, { params: { status } })
      .then((r) => setItems(r.data.photos || [])).catch((e) => { setItems([]); setErr(formatApiError(e)); });
  }, [status]);
  useEffect(() => { load(); }, [load]);

  const decide = async (p, action) => {
    setBusy(p.id); setErr(null);
    try {
      await axios.post(`${API}/admin/building-photos/${p.id}`, { action });
      setItems((xs) => xs.filter((x) => x.id !== p.id));
    } catch (e) { setErr(formatApiError(e)); } finally { setBusy(null); }
  };
  const remove = async (p) => {
    if (!window.confirm("Ștergi definitiv poza (și fișierele)?")) return;
    setBusy(p.id); setErr(null);
    try {
      await axios.delete(`${API}/buildings/${p.building_id}/photos/${p.id}`);
      setItems((xs) => xs.filter((x) => x.id !== p.id));
    } catch (e) { setErr(formatApiError(e)); } finally { setBusy(null); }
  };

  return (
    <section className="rounded-xl border border-stone-800 bg-stone-900/40 p-4" data-testid="mod-photos">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h2 className="font-bold flex items-center gap-2"><Camera className="w-4 h-4 text-amber-400" /> Poze de la locatari</h2>
        <div className="flex items-center gap-2">
          <StatusPills options={PHOTO_STATUS} value={status} onChange={setStatus} prefix="mod-photos" />
          <button onClick={load} className="p-1.5 text-stone-400 hover:text-stone-200" title="Reîncarcă"><RefreshCw className="w-4 h-4" /></button>
        </div>
      </div>
      <p className="text-[11px] text-stone-500 mb-3">Aprobă doar părți comune și exterior; respinge poze cu oameni recognoscibili, numere de mașini sau interioare de apartament. Poza respinsă se șterge din stocare.</p>
      {err && <div className="text-xs text-amber-400 mb-2" data-testid="mod-photos-err">{err}</div>}
      {items === null ? <Loader2 className="w-5 h-5 animate-spin text-stone-500" /> : items.length === 0 ? (
        <div className="text-sm text-stone-500" data-testid="mod-photos-empty">Nimic aici.</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" data-testid="mod-photos-list">
          {items.map((p) => (
            <div key={p.id} className="rounded-lg border border-stone-800 overflow-hidden bg-stone-950">
              <div className="aspect-[4/3] bg-stone-900 flex items-center justify-center">
                {p.preview ? <img src={p.preview} alt={p.kind_label} className="w-full h-full object-cover" />
                  : status === "approved" ? <img src={`${process.env.NEXT_PUBLIC_BACKEND_URL}${p.thumb_url}`} alt={p.kind_label} className="w-full h-full object-cover" />
                  : <span className="text-xs text-stone-600">fără fișier</span>}
              </div>
              <div className="p-3 space-y-1.5">
                <div className="text-sm font-semibold">{p.kind_label}{p.caption ? <span className="font-normal text-stone-400"> · {p.caption}</span> : null}</div>
                <div className="text-[11px] text-stone-500 flex items-center gap-2">
                  {fmtDate(p.created_at)} · {p.width}×{p.height}
                  <a href={`/blocuri/cladire/${p.building_id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline">bloc <ExternalLink className="w-3 h-3" /></a>
                </div>
                <div className="flex gap-2 pt-1">
                  {status === "pending" && <>
                    <button disabled={busy === p.id} onClick={() => decide(p, "approve")} data-testid={`mod-photo-approve-${p.id}`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50"><Check className="w-3.5 h-3.5" /> Aprobă</button>
                    <button disabled={busy === p.id} onClick={() => decide(p, "reject")} data-testid={`mod-photo-reject-${p.id}`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold border border-stone-700 hover:bg-stone-900 disabled:opacity-50"><X className="w-3.5 h-3.5" /> Respinge</button>
                  </>}
                  {status !== "pending" && (
                    <button disabled={busy === p.id} onClick={() => remove(p)} data-testid={`mod-photo-delete-${p.id}`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs border border-stone-700 text-stone-300 hover:bg-stone-900 disabled:opacity-50"><X className="w-3.5 h-3.5" /> Șterge</button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

const FACT_LABELS = { niveluri: "niveluri", scari: "scări", an_finalizare: "an", lift: "lift" };

const ProposalsPanel = () => {
  const [status, setStatus] = useState("propus");
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const load = useCallback(() => {
    setItems(null); setErr(null);
    axios.get(`${API}/admin/blocuri/propuneri`, { params: { status } })
      .then((r) => setItems(r.data.proposals || [])).catch((e) => { setItems([]); setErr(formatApiError(e)); });
  }, [status]);
  useEffect(() => { load(); }, [load]);

  const decide = async (p, action) => {
    let reason;
    if (action === "respinge") {
      reason = window.prompt("Motivul respingerii (opțional, intern):", "");
      if (reason === null) return;
    }
    setBusy(p.id); setErr(null);
    try {
      await axios.post(`${API}/admin/blocuri/propuneri/${p.id}`, { action, reason: reason || null });
      setItems((xs) => xs.filter((x) => x.id !== p.id));
    } catch (e) { setErr(formatApiError(e)); } finally { setBusy(null); }
  };

  return (
    <section className="rounded-xl border border-stone-800 bg-stone-900/40 p-4" data-testid="mod-proposals">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h2 className="font-bold flex items-center gap-2"><MapPin className="w-4 h-4 text-amber-400" /> Blocuri propuse de locatari</h2>
        <div className="flex items-center gap-2">
          <StatusPills options={PROP_STATUS} value={status} onChange={setStatus} prefix="mod-props" />
          <button onClick={load} className="p-1.5 text-stone-400 hover:text-stone-200" title="Reîncarcă"><RefreshCw className="w-4 h-4" /></button>
        </div>
      </div>
      <p className="text-[11px] text-stone-500 mb-3">La al doilea vecin propunerea devine automat bloc. Aprobă aici doar ce e clar un bloc real la pin (verifică în hartă / satelit).</p>
      {err && <div className="text-xs text-amber-400 mb-2" data-testid="mod-props-err">{err}</div>}
      {items === null ? <Loader2 className="w-5 h-5 animate-spin text-stone-500" /> : items.length === 0 ? (
        <div className="text-sm text-stone-500" data-testid="mod-props-empty">Nimic aici.</div>
      ) : (
        <div className="divide-y divide-stone-800" data-testid="mod-props-list">
          {items.map((p) => (
            <div key={p.id} className="py-3 flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-[220px]">
                <div className="text-sm font-semibold">{p.address}, {p.neighborhood ? `${p.neighborhood}, ` : ""}{p.city}</div>
                <div className="text-[11px] text-stone-500">
                  {fmtDate(p.created_at)} · {p.confirmations}/{p.needed} confirmări
                  {Object.entries(p.facts || {}).map(([k, v]) => <span key={k}> · {FACT_LABELS[k] || k}: {String(v)}</span>)}
                  {p.reason ? <span> · motiv: {p.reason}</span> : null}
                </div>
              </div>
              <a href={`https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=19/${p.lat}/${p.lng}`} target="_blank" rel="noreferrer"
                className="text-xs underline text-stone-400 inline-flex items-center gap-0.5">pin pe hartă <ExternalLink className="w-3 h-3" /></a>
              {p.building_url && <a href={p.building_url} target="_blank" rel="noreferrer" className="text-xs underline text-stone-400">bloc</a>}
              {status === "propus" && <div className="flex gap-2">
                <button disabled={busy === p.id} onClick={() => decide(p, "aproba")} data-testid={`mod-prop-approve-${p.id}`}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50"><Check className="w-3.5 h-3.5" /> Aprobă</button>
                <button disabled={busy === p.id} onClick={() => decide(p, "respinge")} data-testid={`mod-prop-reject-${p.id}`}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold border border-stone-700 hover:bg-stone-900 disabled:opacity-50"><X className="w-3.5 h-3.5" /> Respinge</button>
              </div>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

export default function BlocuriModerare() {
  return (
    <div className="space-y-5" data-testid="hb-moderation">
      <PhotosPanel />
      <ProposalsPanel />
    </div>
  );
}
