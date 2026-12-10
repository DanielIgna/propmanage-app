import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import { Camera, Upload, X, Trash2, Clock } from "lucide-react";
import { useAuth, formatApiError } from "../auth";

const BASE = process.env.NEXT_PUBLIC_BACKEND_URL;
const API = `${BASE}/api`;

/** Poze ale blocului de la locatari: galerie publică (aprobate) + trimitere pentru locatarii conectați. */
export default function BuildingPhotos({ buildingId }) {
  const { user } = useAuth();
  const [photos, setPhotos] = useState([]);
  const [kinds, setKinds] = useState({});
  const [mine, setMine] = useState([]);
  const [open, setOpen] = useState(null);
  const [form, setForm] = useState(false);
  const [kind, setKind] = useState("fatada");
  const [caption, setCaption] = useState("");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const load = useCallback(() => {
    axios.get(`${API}/public/buildings/${buildingId}/photos`)
      .then((r) => { setPhotos(r.data.photos || []); setKinds(r.data.kinds || {}); }).catch(() => {});
    if (user) axios.get(`${API}/buildings/${buildingId}/photos/mine`)
      .then((r) => setMine((r.data.photos || []).filter((p) => p.status === "pending"))).catch(() => {});
  }, [buildingId, user]);
  useEffect(() => { load(); }, [load]);

  const send = async (e) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true); setMsg(null);
    const fd = new FormData();
    fd.append("file", file); fd.append("kind", kind); fd.append("caption", caption);
    try {
      const r = await axios.post(`${API}/buildings/${buildingId}/photos`, fd);
      setMine((m) => [r.data.photo, ...m]);
      setMsg({ ok: true, text: "Mulțumim! Poza apare public după o verificare rapidă." });
      setFile(null); setCaption(""); e.target.reset();
    } catch (err) {
      setMsg({ ok: false, text: formatApiError(err), forbidden: err?.response?.status === 403 });
    } finally { setBusy(false); }
  };
  const remove = async (pid) => {
    try {
      await axios.delete(`${API}/buildings/${buildingId}/photos/${pid}`);
      setMine((m) => m.filter((p) => p.id !== pid));
    } catch (err) { setMsg({ ok: false, text: formatApiError(err) }); }
  };

  return (
    <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.02] p-5" data-testid="building-photos">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-semibold"><Camera className="w-4 h-4 text-[#d4ff3a]" /> Poze de la locatari</div>
        {user ? (
          <button onClick={() => setForm(!form)} data-testid="building-photos-add"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium border border-white/15 hover:border-[#d4ff3a]/50">
            <Upload className="w-3.5 h-3.5" /> Adaugă o poză
          </button>
        ) : (
          <Link to={`/register?binvite=${encodeURIComponent(buildingId)}`} className="text-xs underline text-stone-400" data-testid="building-photos-register">
            Locuiești aici? Adaugă poze
          </Link>
        )}
      </div>

      {photos.length ? (
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2" data-testid="building-photos-grid">
          {photos.map((p) => (
            <button key={p.id} onClick={() => setOpen(p)} className="group relative aspect-[4/3] rounded-xl overflow-hidden bg-white/5 text-left">
              <img src={`${BASE}${p.thumb_url}`} alt={p.caption || p.kind_label} loading="lazy" className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform" />
              <span className="absolute left-1.5 bottom-1.5 text-[10px] px-1.5 py-0.5 rounded-full bg-black/60 text-stone-200">{p.kind_label}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-sm text-stone-500" data-testid="building-photos-empty">
          Încă nu are poze. Fațada, intrarea, liftul sau lucrările recente ajută vecinii, cumpărătorii și firmele care fac oferte de renovare.
        </p>
      )}

      {form && user && (
        <form onSubmit={send} className="mt-4 rounded-xl border border-white/10 p-4 space-y-3" data-testid="building-photos-form">
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="text-xs text-stone-400">Ce arată poza
              <select value={kind} onChange={(e) => setKind(e.target.value)} data-testid="building-photos-kind"
                className="mt-1 w-full rounded-lg bg-black/40 border border-white/10 px-3 py-2 text-sm text-stone-200">
                {Object.entries(kinds).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <label className="text-xs text-stone-400">Descriere (opțional)
              <input value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={140} data-testid="building-photos-caption"
                placeholder="ex. fațada izolată în 2023" className="mt-1 w-full rounded-lg bg-black/40 border border-white/10 px-3 py-2 text-sm text-stone-200" />
            </label>
          </div>
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] || null)}
            data-testid="building-photos-file" className="block w-full text-xs text-stone-400 file:mr-3 file:px-3 file:py-1.5 file:rounded-full file:border-0 file:bg-white/10 file:text-stone-200" />
          <p className="text-[11px] text-stone-500">
            Doar părțile comune și exteriorul. Evită oamenii, numerele de mașini și interioarele apartamentelor.
            Ștergem automat locația GPS și datele telefonului din poză. Numele tău nu apare lângă poză.
          </p>
          <button disabled={!file || busy} data-testid="building-photos-submit"
            className="btn-accent px-5 py-2 rounded-full text-sm font-medium disabled:opacity-50">{busy ? "Se trimite…" : "Trimite poza"}</button>
        </form>
      )}
      {msg && (
        <div className={`mt-3 text-xs ${msg.ok ? "text-emerald-400" : "text-amber-400"}`} data-testid="building-photos-msg">
          {msg.text}
          {msg.forbidden && <> — <Link to={`/client?binvite=${encodeURIComponent(buildingId)}`} className="underline">leagă-ți locuința („Locuiesc aici”)</Link></>}
        </div>
      )}

      {mine.length > 0 && (
        <div className="mt-4" data-testid="building-photos-mine">
          <div className="text-[11px] uppercase text-stone-500 flex items-center gap-1"><Clock className="w-3 h-3" /> Pozele tale în verificare</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {mine.map((p) => (
              <div key={p.id} className="relative w-24 h-[72px] rounded-lg overflow-hidden bg-white/5">
                {p.preview && <img src={p.preview} alt={p.kind_label} className="w-full h-full object-cover opacity-70" />}
                <button onClick={() => remove(p.id)} title="Șterge" className="absolute top-1 right-1 p-1 rounded-full bg-black/70">
                  <Trash2 className="w-3 h-3 text-stone-200" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4" onClick={() => setOpen(null)} data-testid="building-photos-lightbox">
          <div className="max-w-4xl w-full" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-end"><button onClick={() => setOpen(null)} className="p-2 text-stone-300"><X className="w-5 h-5" /></button></div>
            <img src={`${BASE}${open.url}`} alt={open.caption || open.kind_label} className="w-full max-h-[78vh] object-contain rounded-xl" />
            <div className="mt-2 text-sm text-stone-300">{open.kind_label}{open.caption ? ` · ${open.caption}` : ""}{open.month ? <span className="text-stone-500"> · {open.month}</span> : null}</div>
          </div>
        </div>
      )}
    </div>
  );
}
