import React, { useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { Tag, ChevronDown, CheckCircle2, AlertTriangle, Circle, Copy, Check, ArrowRight } from "lucide-react";
import { API } from "../DashShared";
import { formatApiError } from "../../auth";

export const SELL_PREFILL_KEY = "pm_sell_prefill";

const STATE_ICON = {
  ok: <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />,
  warn: <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />,
  todo: <Circle className="w-4 h-4 text-slate-300 shrink-0" />,
};

/** Pachetul de vânzare din Pașaportul digital PropManage al locuinței (doar proprietarul îl vede). */
export const SalePackSection = ({ propId }) => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [pack, setPack] = useState(null);
  const [err, setErr] = useState(null);
  const [copied, setCopied] = useState(false);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !pack) {
      setErr(null);
      axios.get(`${API}/properties/${propId}/passport/sale-pack`)
        .then(r => setPack(r.data)).catch(e => setErr(formatApiError(e)));
    }
  };
  const copyAd = () => {
    navigator.clipboard?.writeText(pack.ad_text);
    setCopied(true); setTimeout(() => setCopied(false), 1500);
  };
  const prepareSale = () => {
    try { sessionStorage.setItem(SELL_PREFILL_KEY, JSON.stringify(pack.prefill)); } catch { /* fără stocare: formular gol */ }
    navigate(pack.sell_url);
  };

  return (
    <div className="mt-3 rounded-2xl border border-slate-100 bg-slate-50/60" data-testid="sale-pack">
      <button onClick={toggle} data-testid="sale-pack-toggle" className="w-full flex items-center gap-2 px-3 py-2.5 text-left">
        <Tag className="w-4 h-4 text-slate-500" />
        <span className="flex-1 text-xs font-black text-slate-800">Pachet de vânzare · vreau să vând</span>
        {pack && <span className="text-[10px] font-bold text-slate-400" data-testid="sale-pack-progress">{pack.done}/{pack.checklist.length}</span>}
        <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="px-3 pb-3">
          {err && <p className="text-xs text-red-500">{err}</p>}
          {!pack && !err && <p className="text-xs text-slate-400">Se încarcă…</p>}
          {pack && (
            <>
              <p className="text-[11px] text-slate-500">
                Ce îți cere legea și ce vrea să vadă cumpărătorul, adunat din dosarul casei. Nimic de aici nu devine public fără acordul tău.
              </p>

              <div className="mt-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Înainte de vânzare</div>
              <ul className="mt-1 space-y-1.5" data-testid="sale-pack-checklist">
                {pack.checklist.map(i => (
                  <li key={i.id} className="flex gap-2" data-testid={`sale-check-${i.id}`} data-state={i.state}>
                    {STATE_ICON[i.state]}
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-700">
                        {i.label}{i.detail ? <span className="font-normal text-slate-400"> · {i.detail}</span> : null}
                      </div>
                      {i.hint && (
                        <div className="text-[11px] text-slate-500">
                          {i.hint} {i.link && <a href={i.link} className="underline font-bold text-slate-600">Ghid</a>}
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ul>

              {pack.ad_text && (
                <div className="mt-3 rounded-xl bg-white border border-slate-100 p-2.5" data-testid="sale-pack-ad">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">De pus în anunț (obligatoriu)</div>
                  <div className="mt-0.5 text-xs font-bold text-slate-800">{pack.ad_text}</div>
                  <button onClick={copyAd} className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-slate-600" data-testid="sale-pack-ad-copy">
                    {copied ? <Check className="w-3 h-3 text-green-600" /> : <Copy className="w-3 h-3" />} {copied ? "Copiat" : "Copiază textul"}
                  </button>
                </div>
              )}

              {pack.building && (
                <div className="mt-3 text-xs text-slate-600" data-testid="sale-pack-building">
                  <span className="font-bold">Blocul: </span>
                  <a href={pack.building.url} className="underline">{pack.building.name}</a>
                  {[pack.building.years, pack.building.form].filter(Boolean).length > 0 &&
                    <span className="text-slate-400"> · {[pack.building.years, pack.building.form].filter(Boolean).join(" · ")}</span>}
                </div>
              )}

              <div className="mt-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">Documente în dosar</div>
              <div className="mt-1 flex flex-wrap gap-1.5" data-testid="sale-pack-docs">
                {pack.documents.map(d => (
                  <span key={d.category} className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${d.count ? "bg-green-50 text-green-700" : "bg-white text-slate-400 border border-slate-100"}`}>
                    {d.label}{d.count ? ` · ${d.count}` : ""}
                  </span>
                ))}
              </div>
              <a href={pack.guides.documents} className="mt-1 inline-block text-[11px] underline text-slate-500">Ce documente verifică un cumpărător</a>

              {pack.works?.length > 0 && (
                <>
                  <div className="mt-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">Istoricul lucrărilor</div>
                  <ul className="mt-1 space-y-0.5" data-testid="sale-pack-works">
                    {pack.works.slice(0, 5).map((w, k) => (
                      <li key={k} className="text-[11px] text-slate-600">{String(w.date).slice(0, 10)} · {w.title}</li>
                    ))}
                  </ul>
                </>
              )}

              <button onClick={prepareSale} data-testid="sale-pack-prepare"
                className="mt-3 w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-full text-xs font-black text-black active:scale-[0.98] transition-transform" style={{ background: "#d4ff3a" }}>
                Pregătește vânzarea <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <p className="mt-1 text-[10px] text-slate-400 text-center">Formularul „Vinde-ți imobilul” se deschide cu adresa și datele de mai sus. Le poți modifica.</p>
            </>
          )}
        </div>
      )}
    </div>
  );
};
