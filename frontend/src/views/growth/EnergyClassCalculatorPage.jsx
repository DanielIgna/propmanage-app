// Calculator clasă energetică (P3). Calculul rulează DOAR pe server (/api/public/energy-estimate);
// cât timp metodologia nu e validată (`options.ready === false`) pagina arată formularul + captarea emailului.
import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Building2, ArrowLeft, Loader2, Mail, Leaf, AlertTriangle, CheckCircle2, MapPin, X } from "lucide-react";
import axios from "axios";
import { CALC_FAQ, NOT_READY_TEXT } from "@/data/calculatorEnergetic";
import { BuildingDiscovery } from "@/components/BuildingDiscovery";

const API = process.env.NEXT_PUBLIC_BACKEND_URL;

const FIELDS = [
  { id: "dwelling_type", q: "Tipul locuinței" },
  { id: "apartment_position", q: "Poziția apartamentului în bloc", optional: true },
  { id: "year_band", q: "Anul construcției" },
  { id: "area_m2", q: "Suprafața utilă (m²)", type: "number", min: 10, max: 2000 },
  { id: "county", q: "Județul (pentru zona climatică)", type: "select" },
  { id: "wall_insulation", q: "Izolația pereților" },
  { id: "windows", q: "Ferestrele" },
  { id: "roof", q: "Acoperișul / planșeul de sub pod (casă sau ultimul etaj)" },
  { id: "heating", q: "Sursa de încălzire" },
  { id: "dhw", q: "Apa caldă" },
  { id: "pv_kwp", q: "Panouri fotovoltaice (kWp, 0 dacă nu ai)", type: "number", min: 0, max: 50 },
];

// Întrebări care depind de răspunsuri: poziția doar la apartament; acoperișul doar la casă sau la ultimul etaj.
const visible = (f, a) => {
  if (f.id === "apartment_position") return a.dwelling_type === "apartment";
  if (f.id === "roof") return a.dwelling_type !== "apartment" || !a.apartment_position || a.apartment_position === "top_floor";
  return true;
};

const fmt = (r, d = 0) => `${Number(r[0]).toFixed(d)}–${Number(r[1]).toFixed(d)}`;

export default function EnergyClassCalculatorPage({ initialData = null }) {
  const options = initialData;
  const ready = !!options?.ready;
  const [answers, setAnswers] = useState({ roof: "not_applicable", dhw: "same_as_heating", pv_kwp: 0 });
  const [result, setResult] = useState(null);
  const [calcError, setCalcError] = useState("");
  const [calculating, setCalculating] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", consent: false });
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  const [building, setBuilding] = useState(null);
  const [prefilled, setPrefilled] = useState([]);
  const [prefillSource, setPrefillSource] = useState("");
  const [prefillError, setPrefillError] = useState("");

  const set = (id, v) => {
    setAnswers((a) => ({ ...a, [id]: v }));
    setPrefilled((p) => p.filter((k) => k !== id)); // modificat de utilizator → nu mai e „din hartă”
    setResult(null);
  };

  const loadPrefill = async (buildingId) => {
    setPrefillError("");
    try {
      const { data } = await axios.get(`${API}/api/public/energy-estimate/prefill`, { params: { building_id: buildingId } });
      setBuilding(data.building);
      setPrefilled(data.prefilled || []);
      setPrefillSource(data.source || "");
      setAnswers((a) => ({ ...a, ...data.answers }));
      setResult(null);
    } catch {
      setPrefillError("Nu am găsit datele blocului. Completează răspunsurile manual.");
    }
  };

  const clearBuilding = () => {
    setAnswers((a) => {
      const next = { ...a };
      prefilled.forEach((k) => { delete next[k]; });
      delete next.typology;
      return next;
    });
    setBuilding(null); setPrefilled([]); setResult(null);
  };

  // ?bloc=<id> (din pagina publică a blocului) — citit doar în browser, după hidratare.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("bloc");
    if (id && options) loadPrefill(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const calculate = async (e) => {
    e.preventDefault();
    setCalcError("");
    setCalculating(true);
    try {
      const { data } = await axios.post(`${API}/api/public/energy-estimate`, answers);
      setResult(data);
    } catch (err) {
      setCalcError(err?.response?.data?.detail || "A apărut o eroare. Încearcă din nou.");
    } finally {
      setCalculating(false);
    }
  };

  const submitLead = async (e) => {
    e.preventDefault();
    setError("");
    if (!form.name.trim() || !form.email.trim()) { setError("Completează numele și emailul."); return; }
    if (!form.consent) { setError("Bifează consimțământul GDPR."); return; }
    setSending(true);
    try {
      await axios.post(`${API}/api/public/lead-magnet`, {
        magnet: "energy_class", name: form.name, email: form.email, consent: form.consent, answers,
      });
      setSent(true);
    } catch (err) {
      setError(err?.response?.data?.detail || "A apărut o eroare. Încearcă din nou.");
    } finally {
      setSending(false);
    }
  };

  const input = "w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[#d4ff3a]/60";

  return (
    <div className="min-h-screen bg-[#0a0a0b] text-stone-100">
      <header className="border-b border-white/5 sticky top-0 z-30 bg-[#0a0a0b]/80 backdrop-blur-xl">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#d4ff3a] to-[#a8e028] flex items-center justify-center">
              <Building2 className="w-3.5 h-3.5 text-black" strokeWidth={2.5} />
            </div>
            <span className="font-serif text-lg font-semibold">PropManage</span>
          </Link>
          <Link to="/ghiduri" className="text-xs text-stone-400 hover:text-white flex items-center gap-1">
            <ArrowLeft className="w-3 h-3" /> Ghiduri
          </Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex items-center gap-2 text-[#d4ff3a] text-xs uppercase tracking-wider mb-3">
          <Leaf className="w-4 h-4" /> Estimare gratuită · 2 minute
        </div>
        <h1 className="font-serif text-3xl sm:text-4xl font-semibold mb-3">Calculator clasă energetică pentru locuința ta</h1>
        <p className="text-stone-400 mb-6">
          Pornește de la blocul tău sau răspunde la câteva întrebări și afli clasa energetică estimată (A–G), consumul de energie primară, emisiile CO2
          și măsurile cu cel mai mare efect. Estimarea e orientativă și nu înlocuiește certificatul energetic.
        </p>

        {!ready && (
          <div className="glass-strong rounded-2xl p-4 mb-6 flex gap-3 border border-amber-500/30" data-testid="ec-not-ready">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <p className="text-sm text-stone-300">{NOT_READY_TEXT}</p>
          </div>
        )}

        {!options ? (
          <p className="text-stone-400">Calculatorul nu e disponibil momentan. Încearcă din nou mai târziu.</p>
        ) : (
          <>
          <section className="glass-strong rounded-2xl p-5 mb-4" data-testid="ec-building">
            <p className="text-sm font-semibold mb-1 flex items-center gap-2"><MapPin className="w-4 h-4 text-[#d4ff3a]" /> Locuiești la bloc? Găsește-ți blocul</p>
            {building ? (
              <div className="flex items-start justify-between gap-3" data-testid="ec-building-selected">
                <div className="text-sm">
                  <div className="font-semibold text-stone-100">{building.name}</div>
                  <div className="text-xs text-stone-400">
                    {[building.address, building.construction_year && `construit ${building.construction_year}`,
                      building.regime || (building.floors_above_ground && `${building.floors_above_ground} etaje`), building.structure]
                      .filter(Boolean).join(" · ")}
                  </div>
                  {building.typology_label && <div className="text-xs text-stone-400">{building.typology_label}</div>}
                  <div className="text-[11px] text-amber-300/80 mt-1">{prefillSource}. Verifică și corectează răspunsurile marcate.</div>
                </div>
                <button type="button" onClick={clearBuilding} className="text-xs text-stone-400 hover:text-white flex items-center gap-1 shrink-0" data-testid="ec-building-clear">
                  <X className="w-3 h-3" /> Schimbă
                </button>
              </div>
            ) : (
              <>
                <p className="text-xs text-stone-500 mb-3">Completăm din harta blocurilor anul construcției și județul; tu confirmi.</p>
                <BuildingDiscovery onSelect={(b) => loadPrefill(b.id)} />
              </>
            )}
            {prefillError && <p className="text-xs text-red-400 mt-2" data-testid="ec-prefill-error">{prefillError}</p>}
          </section>
          <form onSubmit={calculate} className="glass-strong rounded-2xl p-5 space-y-4" data-testid="ec-form">
            {FIELDS.filter((f) => visible(f, answers)).map((f, i) => (
              <label key={f.id} className="block">
                <span className="block text-sm mb-1.5">
                  <span className="text-stone-500 mr-1">{i + 1}.</span>{f.q}
                  {prefilled.includes(f.id) && (
                    <span className="ml-2 text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-300" data-testid={`ec-prefilled-${f.id}`}>
                      din harta blocurilor, neverificat
                    </span>
                  )}
                </span>
                {f.type === "number" ? (
                  <input type="number" min={f.min} max={f.max} step="any" className={input}
                    value={answers[f.id] ?? ""} onChange={(e) => set(f.id, e.target.value)} required={f.id === "area_m2"} />
                ) : (
                  <select className={input} value={answers[f.id] ?? ""} onChange={(e) => set(f.id, e.target.value)} required={!f.optional}>
                    <option value="" disabled={!f.optional}>{f.optional ? "Nu știu" : "Alege…"}</option>
                    {(options[f.id] || []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                )}
                {f.id === "apartment_position" && (
                  <span className="flex items-center gap-2 mt-2 text-xs text-stone-400">
                    <input type="checkbox" checked={!!answers.corner} onChange={(e) => set("corner", e.target.checked)} data-testid="ec-corner" />
                    Apartament de colț (doi pereți spre exterior)
                  </span>
                )}
              </label>
            ))}
            {ready && (
              <button type="submit" disabled={calculating}
                className="bg-[#d4ff3a] text-black rounded-full px-6 py-2.5 font-semibold text-sm flex items-center gap-2 disabled:opacity-60">
                {calculating && <Loader2 className="w-4 h-4 animate-spin" />} Calculează estimarea
              </button>
            )}
            {calcError && <p className="text-sm text-red-400">{calcError}</p>}
          </form>
          </>
        )}

        {result && (
          <section className="glass-strong rounded-2xl p-5 mt-6" data-testid="ec-result">
            <p className="text-xs uppercase tracking-wider text-stone-500 mb-2">Rezultat estimat</p>
            <div className="text-5xl font-bold text-[#d4ff3a] mb-1">{result.class_estimated}</div>
            <p className="text-sm text-stone-300 mb-4">
              {fmt(result.primary_kwh_m2_range)} kWh/m²·an energie primară · {fmt(result.co2_t_year_range, 2)} t CO2/an
            </p>
            <p className="text-sm text-stone-300 mb-1">
              Cost anual estimat al energiei: {fmt(result.heating_cost_eur_year_range)} €
            </p>
            <p className="text-xs text-stone-500 mb-4">
              Cu un preț al carbonului de {result.carbon_price_scenario_eur_per_t} €/t (scenariu ETS2):{" "}
              {fmt(result.heating_cost_with_carbon_eur_year_range)} €/an.
            </p>
            {result.top_measures?.length > 0 && (
              <>
                <p className="text-sm font-semibold mb-2">Măsurile cu cel mai mare efect</p>
                <ul className="space-y-1.5 mb-4">
                  {result.top_measures.map((m) => (
                    <li key={m.id} className="text-sm text-stone-300 flex gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[#d4ff3a] shrink-0 mt-0.5" />
                      {m.label} → clasa estimată {m.class_after}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className="text-xs text-stone-500 mb-4">{result.disclaimer}</p>
            <Link to="/marketplace" className="inline-block bg-[#d4ff3a] text-black rounded-full px-6 py-2.5 font-semibold text-sm">
              Cere un audit energetic →
            </Link>
          </section>
        )}

        {options && (ready ? result : true) && (
          <section className="glass-strong rounded-2xl p-5 mt-6" data-testid="ec-lead">
            {sent ? (
              <p className="text-sm text-stone-300 flex gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#d4ff3a] shrink-0 mt-0.5" />
                {ready ? "Ți-am trimis rezultatul pe email." : "Mulțumim! Te anunțăm pe email când calculatorul e validat."}
              </p>
            ) : (
              <form onSubmit={submitLead} className="space-y-3">
                <p className="text-sm font-semibold flex items-center gap-2">
                  <Mail className="w-4 h-4" /> {ready ? "Primește rezultatul pe email" : "Anunță-mă când calculatorul e gata"}
                </p>
                <div className="grid sm:grid-cols-2 gap-3">
                  <input className={input} placeholder="Nume" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                  <input className={input} type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                </div>
                <label className="flex gap-2 text-xs text-stone-400">
                  <input type="checkbox" checked={form.consent} onChange={(e) => setForm({ ...form, consent: e.target.checked })} className="mt-0.5" data-testid="ec-consent-checkbox" />
                  Sunt de acord ca PropManage să îmi trimită pe email {ready ? "rezultatul" : "anunțul de lansare"} și să îmi
                  prelucreze datele conform politicii de confidențialitate.
                </label>
                <button type="submit" disabled={sending}
                  className="bg-[#d4ff3a] text-black rounded-full px-6 py-2.5 font-semibold text-sm flex items-center gap-2 disabled:opacity-60">
                  {sending && <Loader2 className="w-4 h-4 animate-spin" />} Trimite
                </button>
                {error && <p className="text-sm text-red-400">{error}</p>}
              </form>
            )}
          </section>
        )}

        <section className="mt-10">
          <h2 className="font-serif text-2xl font-semibold mb-4">Întrebări frecvente</h2>
          <div className="space-y-4">
            {CALC_FAQ.map((f) => (
              <div key={f.q}>
                <h3 className="font-semibold text-sm mb-1">{f.q}</h3>
                <p className="text-sm text-stone-400">{f.a}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
