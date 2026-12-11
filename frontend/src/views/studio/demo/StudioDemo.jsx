/**
 * Prezentarea publică: același motor 3D ca în Studio, pe un apartament demo, cu pași ghidați.
 * La fiecare pas: ce vezi în 3D, în ce pachet e inclus și ce primește clientul.
 * Doar citire, fără cont. Se încarcă numai în browser (Three.js), prin lazy din pagină.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, Check, Lock } from "lucide-react";
import { stepAccess } from "./upsell";
import View3D from "../View3D";
import { MountOnce } from "../../../components/MountOnce";
import { demoModel } from "./demoModel";
import { remediation, remediationSummary, levelFlags, careLibrary, isoDay } from "../model/care";
import { latestEval, previousEval, roomHealth, evalReadings, healthScore, HEALTH_COLOR, HEALTH_LABEL } from "../model/health";

export const PACKS = {
  free: { label: "Free", cls: "bg-slate-200 text-slate-800" },
  basic: { label: "Basic", cls: "bg-teal-200 text-teal-900" },
  pro: { label: "Pro", cls: "bg-amber-200 text-amber-900" },
  premium: { label: "Premium", cls: "bg-violet-200 text-violet-900" },
};

const PLAN_CHIPS = [["electric", "Electric"], ["apa", "Apă"], ["incalzire", "Încălzire"], ["gaz", "Gaz"]];

const STEPS = [
  {
    id: "plan", title: "Planul casei, la scară", packs: ["free"], cam: "top",
    lead: "Casa ta desenată exact: camere, suprafețe, uși și ferestre.",
    gets: ["Plan cu suprafețele fiecărei camere", "Dosarul tehnic al casei, într-un singur loc", "Documentele legate de casă, nu de un sertar"],
  },
  {
    id: "xray", title: "Raze X: instalațiile din pereți", packs: ["basic"], cam: "persp", xray: true, rotate: true,
    lead: "Pereții devin transparenți și vezi pe unde trec cablurile, țevile de apă, gaz și încălzire.",
    gets: ["Digital Twin al casei tale", "Știi unde poți găuri fără grijă", "Trasee verificate: fără țevi prin uși, cabluri lângă gaz sau prize lângă apă"],
  },
  {
    id: "mep", title: "Instalațiile complete, cap-coadă", packs: ["basic"], cam: "persp", xray: true, rotate: true, hide: ["furniture"],
    lead: "Cablurile pleacă din tablou prin tavan la fiecare priză și lampă, încălzirea în pardoseală e pusă la 15 cm, iar ventilația cu recuperare duce aer proaspăt în fiecare cameră.",
    gets: ["Trasee reale, pe care le poți arăta oricărui meseriaș", "Straturi: ascunzi mobila sau pereții și vezi doar instalația care te interesează", "Circuite de încălzire și ventilație calculate pe fiecare cameră"],
  },
  {
    id: "plans", title: "Planuri pe fiecare instalație", packs: ["basic"], cam: "top", xray: true, plan: "electric",
    lead: "Fiecare instalație separat: electric, apă, încălzire, gaz. Le poți descărca și ca planșe PDF.",
    gets: ["Planșe tehnice pentru meseriași", "Circuite electrice împărțite corect", "Toate punctele de apă, gaz și încălzire marcate"],
  },
  {
    id: "care", title: "Fișa fiecărui echipament", packs: ["basic"], cam: "focus", focus: [886, 340, 150], xray: true, select: "f_centrala",
    lead: "Centrala, tabloul electric, contoarele: cine le-a montat, garanția, ultima revizie și când trebuie înlocuite.",
    gets: ["Amintiri pentru revizii și garanții", "Istoricul lucrărilor pe fiecare echipament", "Facturi și certificate atașate"],
  },
  {
    id: "zones", title: "Ce trebuie remediat, direct pe casă", packs: ["pro"], cam: "persp", xray: true, zones: true, rotate: true,
    lead: "Problemele apar ca puncte colorate în 3D: roșu e de remediat, portocaliu e la limită.",
    gets: ["Recomandări urgente, înainte să devină costisitoare", "Ofertă de la specialiști verificați pentru fiecare problemă", "Comision redus în marketplace"],
  },
  {
    id: "health", title: "Sănătatea casei, cameră cu cameră", packs: ["basic", "pro"], cam: "top", health: true,
    lead: "La fiecare evaluare măsurăm umiditatea, CO₂, temperatura pereților, radonul și prizele. Camerele se colorează după rezultat.",
    gets: ["Basic: o evaluare pe an, cu scor și istoric", "Pro: patru evaluări pe an, una în fiecare sezon", "Comparație cu evaluarea anterioară"],
  },
  {
    id: "premium", title: "Portofoliu și planificare pe termen lung", packs: ["premium"], cam: "persp", rotate: true,
    lead: "Pentru mai multe proprietăți: toate casele într-un loc, cu bugetul de întreținere și înlocuiri pe ani.",
    gets: ["Digital Twin pentru toate proprietățile", "Asistent care urmărește reviziile și riscurile pentru tine", "Rapoarte despre valoarea și starea portofoliului"],
  },
];

const fmt = (d) => (d ? d.split("-").reverse().join(".") : "—");
const noop = () => {};

function Badge({ pack }) {
  const p = PACKS[pack];
  return <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${p.cls}`}>{p.label}</span>;
}

/** Ce se vede peste 3D la anumiți pași (rezumat, fișă, scor). */
function StepInfo({ step, data, plan, setPlan }) {
  if (step.id === "plans") {
    return (
      <div className="flex flex-wrap gap-1.5">
        {PLAN_CHIPS.map(([id, l]) => (
          <button key={id} type="button" onClick={() => setPlan(id)}
            className={`rounded-full px-2.5 py-1 text-xs ${plan === id ? "bg-white text-slate-900" : "bg-white/10 text-white/80 hover:bg-white/20"}`}>{l}</button>
        ))}
      </div>
    );
  }
  if (step.id === "care" && data.boiler) {
    const e = data.boiler.entry;
    return (
      <div className="rounded-lg bg-white/5 p-2.5 text-xs text-white/80">
        <p className="mb-1 font-semibold text-white">{data.boiler.name}</p>
        <p>Montată: {fmt(e.installed)} · {e.installer}</p>
        <p>Garanție până la: {fmt(e.warranty_until)}</p>
        <p>Ultima revizie: {fmt(e.last_service)} · la {e.service_months} luni</p>
        {data.boiler.status.issues.map((i) => <p key={i.kind} className={i.level === "fix" ? "text-red-300" : "text-amber-300"}>• {i.msg}</p>)}
      </div>
    );
  }
  if (step.id === "zones") {
    const s = data.summary;
    return (
      <div className="flex gap-2 text-xs">
        <span className="rounded bg-red-500/20 px-2 py-1 text-red-200">{s.fix} de remediat</span>
        <span className="rounded bg-amber-500/20 px-2 py-1 text-amber-200">{s.limit} la limită</span>
      </div>
    );
  }
  if (step.id === "health") {
    const d = data.score != null && data.prevScore != null ? data.score - data.prevScore : null;
    return (
      <div className="rounded-lg bg-white/5 p-2.5 text-xs text-white/80">
        <p className="text-white">Scor: <b className="text-lg">{data.score}</b>/100 {d != null && d !== 0 && <span className={d > 0 ? "text-emerald-300" : "text-red-300"}>({d > 0 ? "+" : ""}{d} față de vară)</span>}</p>
        <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5">
          {data.rooms.map((x) => (
            <span key={x.room.id} className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: HEALTH_COLOR[x.level] }} />{x.room.name}
              <span className="text-white/50">{HEALTH_LABEL[x.level]}</span>
            </span>
          ))}
        </div>
      </div>
    );
  }
  return null;
}

/**
 * @param {object} props
 * @param {boolean} [props.autoplay] avansează singur la fiecare ~9 s până la prima interacțiune
 * @param {string} [props.height] clasa de înălțime pentru zona 3D
 * @param {React.ReactNode} [props.cta] buton/link afișat sub pași (ex. „Vezi pachetele”)
 */
/**
 * userPack: pachetul clientului ("free" | "basic" | …) sau null pentru vizitatori; cu userPack, pașii din afara
 * pachetului arată lacăt și „Deblochează cu X” (onUnlock(pack)). startStep: id-ul pasului de pornire.
 */
export default function StudioDemo({ autoplay = true, height = "h-[420px] lg:h-[560px]", cta = null, userPack = null, onUnlock = null, startStep = null }) {
  const today = isoDay(new Date());
  const model = useMemo(() => demoModel(today), [today]);
  const data = useMemo(() => {
    const ev = latestEval(model);
    const prev = ev ? previousEval(model, ev.id) : null;
    const rooms = ev ? roomHealth(model, ev.id) : [];
    const zones = remediation(model, today);
    const boiler = careLibrary(model, today).find((x) => x.ref?.id === "f_centrala") || null;
    return {
      zones, flags: levelFlags(model), summary: remediationSummary(zones), boiler, rooms,
      score: healthScore(rooms), prevScore: prev ? healthScore(roomHealth(model, prev.id)) : null,
      health: ev ? { ev, rooms, readings: evalReadings(model, ev.id) } : null,
    };
  }, [model, today]);

  const [i, setI] = useState(() => Math.max(0, STEPS.findIndex((s) => s.id === startStep)));
  const [playing, setPlaying] = useState(autoplay);
  const [plan, setPlan] = useState("electric");
  const [selection, setSelection] = useState(null);
  const api = useRef(null);
  const step = STEPS[i];
  const access = stepAccess(step, userPack);

  // camera și selecția pentru pasul curent (apiRef apare după montarea Canvas-ului)
  useEffect(() => {
    setSelection(step.select ? { type: "fixture", id: step.select } : null);
    if (step.plan) setPlan(step.plan);
    let tries = 0, t;
    const apply = () => {
      const a = api.current;
      if (!a) { if (tries++ < 40) t = setTimeout(apply, 100); return; }
      if (step.cam === "top") a.view("top");
      else if (step.cam === "focus") { a.view(); a.focus(step.focus); }
      else a.view();
    };
    apply();
    return () => clearTimeout(t);
  }, [step]);

  useEffect(() => {
    if (!playing) return undefined;
    const t = setTimeout(() => setI((n) => (n + 1) % STEPS.length), 9000);
    return () => clearTimeout(t);
  }, [playing, i]);

  const go = (n) => { setPlaying(false); setI((n + STEPS.length) % STEPS.length); };

  return (
    <div className="grid overflow-hidden rounded-2xl border border-white/10 bg-slate-950 text-white lg:grid-cols-[1fr_340px]" data-testid="studio-demo">
      <div className={`relative ${height}`} onPointerDown={() => setPlaying(false)}>
        <MountOnce fallback={<div className="flex h-full items-center justify-center text-sm text-white/50">Se încarcă modelul 3D…</div>}>
          <View3D model={model} setModel={noop} checkpoint={noop} selection={selection} setSelection={setSelection}
            apiRef={api} readOnly xray={!!step.xray} plan={step.id === "plans" ? plan : null}
            zones={step.zones ? data.zones : null} flags={step.zones ? data.flags : null}
            health={step.health ? data.health : null} autoRotate={playing && !!step.rotate} hideLayers={step.hide || null} />
        </MountOnce>
        <div className="pointer-events-none absolute left-3 top-3 rounded-full bg-slate-900/70 px-2.5 py-1 text-[11px] text-white/80">
          Apartament demo · 2 camere · 52 m²
        </div>
      </div>

      <div className="flex flex-col gap-3 p-4" data-testid="studio-demo-panel">
        <div className="flex gap-1" role="tablist" aria-label="Pașii prezentării">
          {STEPS.map((s, n) => (
            <button key={s.id} type="button" onClick={() => go(n)} aria-label={s.title} aria-selected={n === i} role="tab"
              className={`h-1.5 flex-1 rounded-full transition-colors ${n === i ? "bg-[#d4ff3a]" : n < i ? "bg-white/40" : "bg-white/15"}`} />
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-white/50">Pasul {i + 1} din {STEPS.length}</span>
          <span className="flex-1" />
          {access && !access.included && <Lock className="h-3.5 w-3.5 text-white/60" aria-label="Nu e inclus în pachetul tău" />}
          {step.packs.map((p) => <Badge key={p} pack={p} />)}
        </div>
        <h3 className="text-xl font-semibold leading-tight" data-testid="studio-demo-title">{step.title}</h3>
        <p className="text-sm text-white/70">{step.lead}</p>
        <StepInfo step={step} data={data} plan={plan} setPlan={setPlan} />
        <div>
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-white/50">Ce primești</p>
          <ul className="space-y-1 text-sm">
            {step.gets.map((g) => <li key={g} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-[#d4ff3a]" />{g}</li>)}
          </ul>
        </div>
        {access && (access.included ? (
          <p className="flex items-center gap-1.5 text-xs font-semibold text-[#d4ff3a]" data-testid="studio-demo-included"><Check className="h-3.5 w-3.5" />Inclus în pachetul tău</p>
        ) : (
          <button type="button" onClick={() => { setPlaying(false); onUnlock?.(access.unlock); }} data-testid="studio-demo-unlock"
            className="flex items-center justify-center gap-1.5 rounded-full border border-[#d4ff3a]/60 px-3 py-2 text-sm font-semibold text-[#d4ff3a] hover:bg-[#d4ff3a]/10">
            <Lock className="h-3.5 w-3.5" />Deblochează cu {PACKS[access.unlock]?.label || access.unlock}
          </button>
        ))}
        <div className="mt-auto flex items-center gap-2 pt-2">
          <button type="button" onClick={() => go(i - 1)} className="rounded-full bg-white/10 p-2 hover:bg-white/20" aria-label="Pasul anterior"><ChevronLeft className="h-4 w-4" /></button>
          <button type="button" onClick={() => setPlaying((v) => !v)} className="rounded-full bg-white/10 p-2 hover:bg-white/20" aria-label={playing ? "Pauză" : "Redă"} data-testid="studio-demo-play">
            {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>
          <button type="button" onClick={() => go(i + 1)} className="flex flex-1 items-center justify-center gap-1 rounded-full bg-[#d4ff3a] px-3 py-2 text-sm font-semibold text-slate-900 hover:brightness-95" data-testid="studio-demo-next">
            {i === STEPS.length - 1 ? "De la început" : "Mai departe"} <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        {cta}
        <p className="text-[10px] text-white/40">Rotește cu mouse-ul sau cu degetul. Datele sunt exemple.</p>
      </div>
    </div>
  );
}
