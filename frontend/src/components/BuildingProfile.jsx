import React, { useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import { Users, CheckCircle2, HelpCircle, Box, FileImage, Send } from "lucide-react";
import { useAuth, formatApiError } from "../auth";

const API = `${process.env.NEXT_PUBLIC_BACKEND_URL}/api`;

const GROUPS = [
  ["istoric", "Istoric"], ["constructie", "Construcție"], ["apartamente", "Apartamente"],
  ["dotari", "Dotări"], ["energie", "Energie"], ["siguranta", "Siguranță"],
];

const STATUS = {
  sursa: { label: "HartaBlocuri", cls: "bg-white/5 text-stone-400 border-white/10" },
  estimat: { label: "Estimat", cls: "bg-amber-500/10 text-amber-300 border-amber-500/25" },
  partial: { label: "Parțial", cls: "bg-amber-500/10 text-amber-300 border-amber-500/25" },
  de_completat: { label: "De completat", cls: "bg-transparent text-stone-500 border-dashed border-white/15" },
};

const fmt = (v) => (v === true ? "Da" : v === false ? "Nu" : v);

const StatusChip = ({ f }) => {
  const c = f.community;
  if (c?.status === "confirmat_de_vecini")
    return <span className="text-[9px] uppercase px-1.5 py-0.5 rounded-full border bg-emerald-500/10 text-emerald-300 border-emerald-500/25">Confirmat de {c.count} vecini</span>;
  const s = STATUS[f.status] || STATUS.sursa;
  return <span className={`text-[9px] uppercase px-1.5 py-0.5 rounded-full border ${s.cls}`}>{s.label}</span>;
};

const FieldCard = ({ f }) => {
  const c = f.community;
  const shown = c?.status === "confirmat_de_vecini" ? fmt(c.value) : f.display;
  return (
    <div className={`rounded-xl border p-3 ${f.status === "de_completat" && !c ? "border-dashed border-white/10" : "border-white/10 bg-white/[0.03]"}`}
      data-testid={`profile-field-${f.key}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] text-stone-500 uppercase">{f.label}</span>
        <StatusChip f={f} />
      </div>
      {f.key === "planuri" && Array.isArray(f.value) ? (
        <div className="mt-2 flex gap-2 overflow-x-auto">
          {f.value.slice(0, 6).map((u) => (
            <a key={u} href={u} target="_blank" rel="noreferrer nofollow" className="shrink-0">
              <img src={u} alt="Plan bloc (HartaBlocuri)" loading="lazy" referrerPolicy="no-referrer"
                className="h-20 w-28 object-cover rounded-lg border border-white/10 bg-white" />
            </a>
          ))}
        </div>
      ) : (
        <div className={`text-sm font-semibold mt-1 ${shown == null ? "text-stone-600 font-normal" : ""}`}>
          {shown == null ? "—" : String(shown)}
        </div>
      )}
      {f.status === "estimat" && f.raw && typeof f.raw === "string" && f.raw !== shown && (
        <div className="text-[10px] text-stone-500 mt-1">Text sursă: „{f.raw}”</div>
      )}
      {c && c.status === "propus" && (
        <div className="text-[10px] text-sky-300/80 mt-1">Un locatar propune: {String(fmt(c.value))} · mai e nevoie de o confirmare</div>
      )}
      {c?.disagreement && <div className="text-[10px] text-amber-400/80 mt-1">Vecinii au dat răspunsuri diferite</div>}
    </div>
  );
};

// Schiță izometrică: un volum din lungime × adâncime × înălțime, cu etaje și scări marcate.
export const MassingSketch = ({ m }) => {
  if (!m) return null;
  const cos = Math.cos(Math.PI / 6), sin = 0.5;
  const P = (x, y, z) => [(x - y) * cos, (x + y) * sin - z];
  const L = m.length_m, D = m.depth_m, H = m.height_m;
  const corners = [P(0, 0, 0), P(L, 0, 0), P(L, D, 0), P(0, D, 0), P(0, 0, H), P(L, 0, H), P(L, D, H), P(0, D, H)];
  const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const W = 320, Hh = 220, pad = 14;
  const k = Math.min((W - 2 * pad) / (maxX - minX), (Hh - 2 * pad) / (maxY - minY));
  const T = ([x, y]) => [pad + (x - minX) * k, pad + (y - minY) * k];
  const pt = (x, y, z) => T(P(x, y, z)).map((v) => v.toFixed(1)).join(",");
  const poly = (pts) => pts.map((a) => pt(...a)).join(" ");
  const storey = H / m.levels;
  const floorLines = Array.from({ length: m.levels - 1 }, (_, i) => (i + 1) * storey);
  const doors = Array.from({ length: m.entrances }, (_, i) => ((i + 0.5) * L) / m.entrances);
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4" data-testid="profile-massing">
      <div className="flex items-center gap-2 text-sm font-semibold"><Box className="w-4 h-4 text-[#d4ff3a]" /> Volumetria blocului</div>
      <svg viewBox={`0 0 ${W} ${Hh}`} className="w-full max-w-md mx-auto mt-2" role="img"
        aria-label={`Schiță volumetrică: ${m.levels} niveluri, ${m.entrances} scări, aproximativ ${L} × ${D} m`}>
        <polygon points={poly([[L, D, 0], [L, 0, 0], [L, 0, H], [L, D, H]])} fill="rgba(212,255,58,0.10)" stroke="rgba(212,255,58,0.5)" strokeWidth="1" />
        <polygon points={poly([[0, D, 0], [L, D, 0], [L, D, H], [0, D, H]])} fill="rgba(212,255,58,0.18)" stroke="rgba(212,255,58,0.6)" strokeWidth="1" />
        <polygon points={poly([[0, 0, H], [L, 0, H], [L, D, H], [0, D, H]])} fill="rgba(212,255,58,0.30)" stroke="rgba(212,255,58,0.7)" strokeWidth="1" />
        {floorLines.map((z) => (
          <g key={z} stroke="rgba(212,255,58,0.25)" strokeWidth="0.6">
            <polyline points={poly([[0, D, z], [L, D, z], [L, 0, z]])} fill="none" />
          </g>
        ))}
        {doors.map((x) => {
          const w = Math.min(2.4, L / m.entrances / 3), h = Math.min(storey * 0.8, 2.4);
          return <polygon key={x} points={poly([[x - w / 2, D, 0], [x + w / 2, D, 0], [x + w / 2, D, h], [x - w / 2, D, h]])} fill="#d4ff3a" opacity="0.8" />;
        })}
      </svg>
      <div className="grid grid-cols-3 gap-2 text-center text-xs mt-2">
        <div><div className="font-bold">{m.levels}</div><div className="text-stone-500">niveluri</div></div>
        <div><div className="font-bold">{m.entrances}</div><div className="text-stone-500">scări</div></div>
        <div><div className="font-bold">~{Math.round(m.length_m)}×{Math.round(m.depth_m)}×{Math.round(m.height_m)} m</div><div className="text-stone-500">L × l × h</div></div>
      </div>
      <p className="text-[10px] text-stone-500 mt-2">{m.disclaimer} {m.footprint_source === "estimat" ? "Amprenta e estimată după tipul blocului." : "Amprenta vine din dimensiunile proiectului tip."}</p>
    </div>
  );
};

const HelpForm = ({ buildingId, fields, onSaved }) => {
  const { user } = useAuth();
  const [vals, setVals] = useState({});
  const [msg, setMsg] = useState({});
  if (!fields.length) return null;
  const send = async (f) => {
    const v = vals[f.key];
    if (v === undefined || v === "") return;
    try {
      const r = await axios.post(`${API}/buildings/${buildingId}/facts`, { field: f.key, value: v });
      setMsg((m) => ({ ...m, [f.key]: { ok: true, text: r.data.field?.community?.status === "confirmat_de_vecini" ? "Confirmat de vecini. Mulțumim!" : "Mulțumim! Mai e nevoie de un vecin care să confirme." } }));
      onSaved?.();
    } catch (e) {
      setMsg((m) => ({ ...m, [f.key]: { ok: false, text: formatApiError(e), forbidden: e?.response?.status === 403 } }));
    }
  };
  return (
    <div className="rounded-2xl border border-sky-500/20 bg-sky-500/[0.04] p-5" data-testid="profile-help">
      <div className="flex items-center gap-2 font-semibold"><HelpCircle className="w-4 h-4 text-sky-300" /> Locuiești aici? Ajută la completarea blocului</div>
      <p className="text-xs text-stone-400 mt-1">
        Valorile estimate nu se șterg: le confirmi sau le corectezi tu. Când doi vecini spun același lucru, valoarea devine „confirmată de vecini”
        și ajută la estimarea energetică, la modelul 3D și la ofertele de renovare pentru tot blocul.
      </p>
      {!user ? (
        <Link to={`/register?binvite=${buildingId}`} className="btn-accent mt-4 inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-medium" data-testid="profile-help-register">
          Creează cont și conectează-ți locuința
        </Link>
      ) : (
        <div className="mt-4 grid sm:grid-cols-2 gap-3">
          {fields.map((f) => (
            <div key={f.key} className="rounded-xl border border-white/10 bg-black/20 p-3" data-testid={`profile-help-${f.key}`}>
              <div className="text-xs font-semibold">{f.label}</div>
              {f.hint && <div className="text-[10px] text-stone-500 mt-0.5">{f.hint}</div>}
              <div className="flex gap-2 mt-2">
                {f.input?.type === "enum" ? (
                  <select value={vals[f.key] ?? ""} onChange={(e) => setVals((s) => ({ ...s, [f.key]: e.target.value }))}
                    className="flex-1 bg-black/40 border border-white/10 rounded-lg px-2 py-1.5 text-xs">
                    <option value="">Alege…</option>
                    {f.input.values.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : (
                  <input type="number" min={f.input?.min} max={f.input?.max} value={vals[f.key] ?? ""}
                    onChange={(e) => setVals((s) => ({ ...s, [f.key]: e.target.value }))}
                    className="flex-1 min-w-0 bg-black/40 border border-white/10 rounded-lg px-2 py-1.5 text-xs" />
                )}
                <button type="button" onClick={() => send(f)} className="px-2.5 rounded-lg bg-sky-500/20 text-sky-200 hover:bg-sky-500/30" aria-label={`Trimite ${f.label}`}>
                  <Send className="w-3.5 h-3.5" />
                </button>
              </div>
              {msg[f.key] && (
                <div className={`text-[10px] mt-1.5 ${msg[f.key].ok ? "text-emerald-300" : "text-amber-300"}`}>
                  {msg[f.key].text}
                  {msg[f.key].forbidden && <> <Link to="/client" className="underline">Conectează-ți locuința</Link></>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const BuildingProfile = ({ building, onReload }) => {
  const p = building?.profile;
  if (!p) return null;
  const c = p.completeness;
  const helpFields = p.help_wanted.map((k) => p.fields.find((f) => f.key === k)).filter(Boolean);
  return (
    <div className="mt-8 space-y-6" data-testid="building-profile">
      <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-xs text-stone-500 uppercase">Profilul blocului</div>
            <div className="text-2xl font-bold" data-testid="profile-completeness">{c.percent}% completat</div>
            <div className="text-[11px] text-stone-500">{c.filled} din {c.total} date cunoscute · {c.certain} sigure, restul estimate</div>
          </div>
          <div className="inline-flex items-center gap-1.5 text-sm text-stone-300" data-testid="profile-residents">
            <Users className="w-4 h-4 text-[#d4ff3a]" />
            {building.residents_count > 0 ? `${building.residents_count} ${building.residents_count === 1 ? "vecin conectat" : "vecini conectați"}` : "Fii primul vecin conectat"}
          </div>
        </div>
        <div className="mt-3 h-2 rounded-full bg-white/5 overflow-hidden">
          <div className="h-full bg-[#d4ff3a]/40" style={{ width: `${c.percent}%` }}>
            <div className="h-full bg-[#d4ff3a]" style={{ width: c.filled ? `${(100 * c.certain) / c.filled}%` : 0 }} />
          </div>
        </div>
      </div>

      <MassingSketch m={p.massing} />

      {GROUPS.map(([g, label]) => {
        const fs = p.fields.filter((f) => f.group === g);
        if (!fs.length) return null;
        return (
          <section key={g}>
            <h3 className="text-xs uppercase tracking-wide text-stone-500 mb-2">{label}</h3>
            <div className="grid sm:grid-cols-2 gap-3">{fs.map((f) => <FieldCard key={f.key} f={f} />)}</div>
          </section>
        );
      })}

      <HelpForm buildingId={building.id} fields={helpFields} onSaved={onReload} />

      <p className="text-[10px] text-stone-600 flex items-center gap-1"><FileImage className="w-3 h-3" /> {p.attribution}
        {building.hartablocuri?.reference_url && <> · <a href={building.hartablocuri.reference_url} target="_blank" rel="noreferrer nofollow" className="underline">HartaBlocuri</a></>}
        <CheckCircle2 className="w-3 h-3 ml-1 text-emerald-500/60" /> Fără coordonate exacte publice.
      </p>
    </div>
  );
};

export default BuildingProfile;
