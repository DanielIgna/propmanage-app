import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import { MapPinPlus, X, CheckCircle2, Users } from "lucide-react";
import { useAuth, formatApiError } from "../auth";
import { MAP_STYLE_URL } from "./BlocksMap3D";

const API = `${process.env.NEXT_PUBLIC_BACKEND_URL}/api`;
const CLUJ = [23.5899, 46.7712];
const OPTIONAL = [
  { key: "niveluri", label: "Niveluri (cu parterul)", type: "int", min: 1, max: 40 },
  { key: "scari", label: "Scări", type: "int", min: 1, max: 30 },
  { key: "an_finalizare", label: "Anul construcției", type: "int", min: 1850, max: 2030 },
  { key: "lift", label: "Lift", type: "enum", values: ["nu", "da"] },
];

const RESULT_TEXT = {
  propus: "Propunere trimisă. Blocul apare pe hartă când îl confirmă încă un vecin.",
  sustinut: "Mulțumim! Ai susținut propunerea; mai e nevoie de o confirmare.",
  confirmat: "Confirmat de vecini — blocul e acum pe hartă.",
  deja_propus: "Ai propus deja acest bloc. E nevoie de un alt vecin care să-l confirme.",
  exista: "Blocul există deja pe hartă — îl poți completa de pe pagina lui.",
  aprobat: "Blocul a fost deja adăugat pe hartă.",
};

/** „Blocul meu lipsește”: pin pe hartă + adresă (+ ce știi) → propunere; al doilea vecin o confirmă. */
export default function AddBlockPanel({ city = "Cluj-Napoca", onAdded }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState(null);
  const [form, setForm] = useState({ address: "", city, neighborhood: "" });
  const [facts, setFacts] = useState({});
  const [proposals, setProposals] = useState([]);
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [mapReady, setMapReady] = useState(false);
  const box = useRef(null);
  const markerRef = useRef(null);

  useEffect(() => { setForm((f) => ({ ...f, city })); }, [city]);

  useEffect(() => {
    if (!open) return;
    axios.get(`${API}/public/blocuri/propuneri`, { params: { city } })
      .then((r) => setProposals(r.data.proposals || [])).catch(() => setProposals([]));
  }, [open, city, res]);

  useEffect(() => {
    if (!open || !box.current) return undefined;
    let map, cancelled = false;
    import("maplibre-gl").then(({ default: maplibregl }) => {
      if (cancelled || !box.current) return;
      map = new maplibregl.Map({ container: box.current, style: MAP_STYLE_URL, center: CLUJ, zoom: 15, attributionControl: { compact: true } });
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      map.on("click", (e) => {
        const { lng, lat } = e.lngLat;
        setPicked(null);
        setPin({ lat: +lat.toFixed(6), lng: +lng.toFixed(6) });
        if (!markerRef.current) markerRef.current = new maplibregl.Marker({ color: "#d4ff3a" });
        markerRef.current.setLngLat([lng, lat]).addTo(map);
      });
      box.current.__map = map;
      box.current.__ml = maplibregl;
      setMapReady(true);
    });
    return () => { cancelled = true; markerRef.current = null; setMapReady(false); map?.remove(); };
  }, [open]);

  // propunerile vecinilor: pinuri portocalii, click → „Confirmă — e blocul meu”
  useEffect(() => {
    const map = box.current?.__map, ml = box.current?.__ml;
    if (!map || !ml) return undefined;
    const ms = proposals.map((p) => {
      const el = document.createElement("button");
      el.type = "button";
      el.title = p.address;
      el.className = "w-4 h-4 rounded-full bg-amber-500 border-2 border-white shadow";
      el.addEventListener("click", (ev) => { ev.stopPropagation(); setPicked(p); });
      return new ml.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(map);
    });
    return () => ms.forEach((m) => m.remove());
  }, [proposals, mapReady]);

  const done = (data) => {
    setRes({ ok: true, ...data });
    if (data.building_id && data.result !== "exista") onAdded?.(data.building_id);
  };
  const submit = async () => {
    setBusy(true); setRes(null);
    try {
      const r = await axios.post(`${API}/blocuri/propuneri`, { ...pin, ...form, facts });
      done(r.data);
    } catch (e) { setRes({ ok: false, text: formatApiError(e) }); } finally { setBusy(false); }
  };
  const confirm = async () => {
    setBusy(true); setRes(null);
    try {
      const r = await axios.post(`${API}/blocuri/propuneri/${picked.id}/confirm`, { facts });
      done(r.data); setPicked(null);
    } catch (e) { setRes({ ok: false, text: formatApiError(e) }); } finally { setBusy(false); }
  };

  const input = "w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm";
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} data-testid="add-block-open"
        className="inline-flex items-center gap-2 rounded-full border border-[#d4ff3a]/40 px-4 py-2 text-sm text-[#d4ff3a] hover:bg-[#d4ff3a]/10">
        <MapPinPlus className="w-4 h-4" /> Blocul meu lipsește
      </button>
    );
  }
  return (
    <div className="rounded-2xl border border-[#d4ff3a]/25 bg-[#d4ff3a]/[0.03] p-5" data-testid="add-block-panel">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-semibold flex items-center gap-2"><MapPinPlus className="w-4 h-4 text-[#d4ff3a]" /> Blocul meu lipsește</div>
          <p className="text-xs text-stone-400 mt-1 max-w-2xl">
            Pune pinul pe acoperișul blocului și scrie adresa. Blocul apare pe hartă când îl confirmă încă un vecin (sau un administrator).
            Pinurile portocalii sunt blocuri propuse de alți vecini — dacă e al tău, confirmă-l. Nu publicăm cine a propus.
          </p>
        </div>
        <button type="button" onClick={() => setOpen(false)} aria-label="Închide" className="text-stone-500 hover:text-stone-200"><X className="w-4 h-4" /></button>
      </div>

      <div className="mt-4 grid lg:grid-cols-[1.4fr_1fr] gap-4">
        <div ref={box} className="rounded-xl overflow-hidden border border-white/10" style={{ height: "clamp(260px, 45vh, 420px)" }} data-testid="add-block-map" />
        <div className="space-y-3">
          {picked ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-4" data-testid="add-block-picked">
              <div className="text-sm font-semibold">{picked.address}</div>
              <div className="text-xs text-stone-400 mt-1 flex items-center gap-1.5"><Users className="w-3.5 h-3.5" /> {picked.confirmations}/{picked.needed} confirmări</div>
            </div>
          ) : (
            <>
              <div className={`text-xs ${pin ? "text-emerald-300" : "text-stone-500"}`}>{pin ? `Pin: ${pin.lat}, ${pin.lng}` : "Click pe hartă pentru a pune pinul."}</div>
              <input className={input} placeholder="Adresa (stradă, număr, bloc)" value={form.address} maxLength={160}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} data-testid="add-block-address" />
              <div className="grid grid-cols-2 gap-2">
                <input className={input} placeholder="Localitate" value={form.city} maxLength={80} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} />
                <input className={input} placeholder="Cartier (opțional)" value={form.neighborhood} maxLength={80} onChange={(e) => setForm((f) => ({ ...f, neighborhood: e.target.value }))} />
              </div>
            </>
          )}
          <div className="text-[11px] text-stone-500">Ce știi despre bloc (opțional — ajută la modelul 3D):</div>
          <div className="grid grid-cols-2 gap-2">
            {OPTIONAL.map((o) => o.type === "enum" ? (
              <select key={o.key} className={input} value={facts[o.key] ?? ""} onChange={(e) => setFacts((s) => ({ ...s, [o.key]: e.target.value }))} aria-label={o.label}>
                <option value="">{o.label}…</option>
                {o.values.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            ) : (
              <input key={o.key} type="number" min={o.min} max={o.max} className={input} placeholder={o.label} aria-label={o.label}
                value={facts[o.key] ?? ""} onChange={(e) => setFacts((s) => ({ ...s, [o.key]: e.target.value }))} />
            ))}
          </div>
          {!user ? (
            <Link to="/login" className="btn-accent inline-flex px-5 py-2.5 rounded-full text-sm font-medium" data-testid="add-block-login">Intră în cont ca să propui</Link>
          ) : picked ? (
            <div className="flex gap-2">
              <button type="button" disabled={busy} onClick={confirm} className="btn-accent px-5 py-2.5 rounded-full text-sm font-medium disabled:opacity-50" data-testid="add-block-confirm">Confirmă — e blocul meu</button>
              <button type="button" onClick={() => setPicked(null)} className="px-4 py-2.5 rounded-full text-sm border border-white/15">Alt bloc</button>
            </div>
          ) : (
            <button type="button" disabled={busy || !pin || form.address.trim().length < 3 || form.city.trim().length < 2} onClick={submit}
              className="btn-accent px-5 py-2.5 rounded-full text-sm font-medium disabled:opacity-50" data-testid="add-block-submit">Propune blocul</button>
          )}
          {res && (
            <div className={`text-xs ${res.ok ? "text-emerald-300" : "text-amber-300"}`} data-testid="add-block-result">
              {res.ok ? <><CheckCircle2 className="inline w-3.5 h-3.5 mr-1" />{RESULT_TEXT[res.result] || "Gata."}</> : res.text}
              {res.ok && res.building_id && <> <Link to={res.building_url || `/blocuri/cladire/${res.building_id}`} className="underline">Vezi blocul</Link></>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
