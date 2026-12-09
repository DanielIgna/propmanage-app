// Fișa CPE (certificat de performanță energetică) — clasa OFICIALĂ a locuinței.
// Sursă: documentul CPE încărcat (precompletat, clientul confirmă) sau declarația clientului.
// Estimarea din calculator NU ajunge aici: e doar orientativă.
import React, { useEffect, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { Zap, FileText, Calculator } from "lucide-react";
import { Card, Overline, H2, Primary, Secondary, Chip } from "./ui3";
import { API } from "../DashShared";
import { formatApiError } from "../../auth";

export const CPE_STATUS = {
  valabil: { tone: "emerald", label: "Valabil" },
  expira_curand: { tone: "amber", label: "Expiră curând" },
  expirat: { tone: "rose", label: "Expirat" },
  necunoscut: { tone: "slate", label: "Valabilitate necunoscută" },
};

export const fmtIsoDate = (iso) => {
  if (!iso) return "—";
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  return d && m && y ? `${d}.${m}.${y}` : iso;
};

const CLASSES = ["A+", "A", "B", "C", "D", "E", "F", "G"];
const FIELDS = [
  ["issue_date", "Data emiterii", "date"],
  ["primary_energy_kwh_m2y", "Energie primară (kWh/m²·an)", "text"],
  ["co2_kg_m2y", "Emisii CO₂ (kg/m²·an)", "text"],
  ["unique_code", "Cod unic", "text"],
  ["certificate_number", "Număr certificat", "text"],
  ["auditor_name", "Auditor energetic", "text"],
];

const toForm = (src) => {
  const f = { energy_class: "", source: "declarat", document_id: "" };
  FIELDS.forEach(([k]) => { f[k] = ""; });
  if (!src) return f;
  Object.keys(f).forEach(k => { if (src[k] != null) f[k] = String(src[k]); });
  return f;
};

const inputCls = "w-full min-h-[44px] px-3 rounded-2xl border border-slate-200 text-sm text-slate-900 bg-white";

export const EnergyCertificateCard = ({ propId, onSaved }) => {
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(toForm(null));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    let alive = true;
    axios.get(`${API}/properties/${propId}/energy-certificate`)
      .then(r => { if (alive) setData(r.data); })
      .catch(e => { if (alive) setErr(formatApiError(e)); });
    return () => { alive = false; };
  }, [propId]);

  const cert = data?.certificate;
  const prefill = data?.prefill;
  const status = CPE_STATUS[cert?.status] || CPE_STATUS.necunoscut;

  const startEdit = (fromPrefill) => {
    setErr("");
    setForm(toForm(cert?.present ? cert : fromPrefill ? prefill : null));
    setEditing(true);
  };

  const save = async () => {
    setBusy(true); setErr("");
    const payload = { ...form };
    if (payload.source !== "cpe_document") payload.document_id = "";
    try {
      const r = await axios.put(`${API}/properties/${propId}/energy-certificate`, payload);
      setData({ ...data, certificate: r.data.certificate, prefill: null });
      setEditing(false);
      onSaved && onSaved();
    } catch (e) { setErr(formatApiError(e)); }
    setBusy(false);
  };

  const remove = async () => {
    if (!window.confirm("Ștergi datele certificatului energetic din dosar? Documentul CPE încărcat rămâne.")) return;
    setBusy(true); setErr("");
    try {
      const r = await axios.delete(`${API}/properties/${propId}/energy-certificate`);
      setData({ ...data, certificate: r.data.certificate });
      setEditing(false);
      onSaved && onSaved();
    } catch (e) { setErr(formatApiError(e)); }
    setBusy(false);
  };

  return (
    <Card tid="v3-cpe-card">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <H2>Certificat energetic</H2>
          <p className="text-xs text-slate-500 mt-0.5">Clasa oficială din CPE. Valabil 10 ani de la emitere; obligatoriu la vânzare sau închiriere.</p>
        </div>
        {cert?.present && <Chip tone={status.tone} tid="v3-cpe-status">{status.label}</Chip>}
      </div>

      {!data && !err && <p className="mt-3 text-sm text-slate-400">Se încarcă…</p>}

      {data && !editing && cert?.present && (
        <div className="mt-3" data-testid="v3-cpe-summary">
          <div className="flex items-center gap-3">
            <div className="w-14 h-14 rounded-2xl bg-slate-900 text-[#ccff00] flex items-center justify-center text-2xl font-black" data-testid="v3-cpe-class">{cert.energy_class || "?"}</div>
            <div className="text-sm">
              <div className="font-bold text-slate-900">{cert.energy_class ? `Clasa ${cert.energy_class}` : "Clasă necompletată"}</div>
              <div className="text-slate-500">Emis {fmtIsoDate(cert.issue_date)} · valabil până la <b data-testid="v3-cpe-valid-until">{fmtIsoDate(cert.valid_until)}</b></div>
              <div className="text-[11px] text-slate-400">{cert.source === "cpe_document" ? "Confirmat din documentul CPE" : "Declarat de tine"}</div>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {[["Energie primară", cert.primary_energy_kwh_m2y != null ? `${cert.primary_energy_kwh_m2y} kWh/m²·an` : "—"], ["Emisii CO₂", cert.co2_kg_m2y != null ? `${cert.co2_kg_m2y} kg/m²·an` : "—"], ["Cod unic", cert.unique_code || "—"], ["Auditor", cert.auditor_name || "—"]].map(([k, v]) => (
              <div key={k} className="rounded-2xl bg-slate-50 p-3"><div className="text-[10px] font-black uppercase tracking-wide text-slate-400">{k}</div><div className="mt-1 text-sm font-bold text-slate-900 break-words">{v}</div></div>
            ))}
          </div>
          {(cert.status === "expirat" || cert.status === "expira_curand") && (
            <p className="mt-3 rounded-2xl bg-amber-50 border border-amber-100 p-3 text-sm text-amber-800" data-testid="v3-cpe-warning">
              {cert.status === "expirat" ? "Certificatul a expirat. La vânzare sau închiriere ai nevoie de un CPE nou." : "Certificatul expiră în curând. Programează din timp un audit energetic."}
              {" "}<Link to="/marketplace" className="font-bold underline">Cere audit/CPE</Link>
            </p>
          )}
          <div className="mt-3 flex gap-2 flex-wrap">
            <Secondary onClick={() => startEdit(false)} tid="v3-cpe-edit">Corectează datele</Secondary>
            <Secondary onClick={remove} disabled={busy} tid="v3-cpe-delete">Șterge</Secondary>
          </div>
        </div>
      )}

      {data && !editing && !cert?.present && (
        <div className="mt-3 space-y-3" data-testid="v3-cpe-empty">
          {prefill ? (
            <div className="rounded-2xl bg-[#F6FEE7] border border-[#D2F2DC] p-4" data-testid="v3-cpe-prefill">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900"><FileText className="w-4 h-4" />Am găsit documentul CPE{prefill.document_title ? ` „${prefill.document_title}”` : ""}</div>
              <p className="mt-1 text-sm text-slate-600">
                {prefill.energy_class || prefill.issue_date
                  ? `Am citit: ${[prefill.energy_class && `clasa ${prefill.energy_class}`, prefill.issue_date && `emis ${fmtIsoDate(prefill.issue_date)}`].filter(Boolean).join(", ")}. Verifică și confirmă.`
                  : "Nu am putut citi automat clasa. Completează datele de pe certificat."}
              </p>
              <Primary className="mt-3" onClick={() => startEdit(true)} tid="v3-cpe-confirm">Confirmă datele din CPE</Primary>
            </div>
          ) : (
            <p className="text-sm text-slate-600">Nu ai încă datele certificatului. Dacă ai un CPE, completează-le; dacă nu, un auditor energetic atestat îl poate emite.</p>
          )}
          <div className="flex gap-2 flex-wrap">
            <Secondary onClick={() => startEdit(false)} tid="v3-cpe-add"><Zap className="w-4 h-4" />Completez manual</Secondary>
            <Link to="/marketplace" data-testid="v3-cpe-audit" className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-full border border-slate-200 text-sm font-bold text-slate-700 bg-white">Cere audit/CPE</Link>
          </div>
          <a href="/calculator-clasa-energetica" data-testid="v3-cpe-calc" className="flex items-center gap-2 min-h-[44px] text-sm text-slate-600 underline">
            <Calculator className="w-4 h-4 shrink-0" />Calculator: estimare orientativă, nu clasa oficială
          </a>
        </div>
      )}

      {editing && (
        <div className="mt-3 space-y-3" data-testid="v3-cpe-form">
          <label className="block">
            <Overline>Clasa energetică</Overline>
            <select value={form.energy_class} onChange={e => setForm({ ...form, energy_class: e.target.value })} className={`mt-1 ${inputCls}`} data-testid="v3-cpe-in-class">
              <option value="">— alege —</option>
              {(data?.classes || CLASSES).map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {FIELDS.map(([k, label, type]) => (
              <label key={k} className="block">
                <Overline>{label}</Overline>
                <input type={type} inputMode={k.endsWith("m2y") ? "decimal" : undefined} value={form[k]} maxLength={80}
                  onChange={e => setForm({ ...form, [k]: e.target.value })} className={`mt-1 ${inputCls}`} data-testid={`v3-cpe-in-${k}`} />
              </label>
            ))}
          </div>
          <label className="block">
            <Overline>Sursa datelor</Overline>
            <select value={form.source} onChange={e => setForm({ ...form, source: e.target.value, document_id: form.document_id || prefill?.document_id || cert?.document_id || "" })} className={`mt-1 ${inputCls}`} data-testid="v3-cpe-in-source">
              <option value="declarat">Declarat de mine</option>
              {(form.document_id || prefill?.document_id || cert?.document_id) && <option value="cpe_document">Din documentul CPE încărcat</option>}
            </select>
          </label>
          <div className="flex gap-2 flex-wrap">
            <Primary onClick={save} disabled={busy} tid="v3-cpe-save">{busy ? "Se salvează…" : "Salvează"}</Primary>
            <Secondary onClick={() => { setEditing(false); setErr(""); }} tid="v3-cpe-cancel">Renunță</Secondary>
          </div>
        </div>
      )}

      {err && <p className="mt-3 text-sm text-rose-600" data-testid="v3-cpe-error">{err}</p>}
    </Card>
  );
};
