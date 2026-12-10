import { useEffect, useRef, useState } from "react";
import { Footprints, Camera, Play, Square, Plus, Minus, X, Pencil, Info } from "lucide-react";
import { makeView, MAX_VIEWS } from "./model/tour";
import { switchLevel, listLevels } from "./model/levels";

const btn = "flex h-9 min-w-9 items-center justify-center gap-1 rounded-full bg-white/95 px-3 text-xs font-medium text-slate-700 shadow active:scale-95";

/** Joystick pe ecran (deget sau mouse): scrie în moveRef {x,y} ∈ [-1,1]; y negativ = înainte. */
function Joystick({ moveRef }) {
  const base = useRef(null);
  const [knob, setKnob] = useState([0, 0]);
  const R = 44;
  const set = (e) => {
    const r = base.current.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > R) { dx = (dx / d) * R; dy = (dy / d) * R; }
    setKnob([dx, dy]);
    moveRef.current = { x: dx / R, y: dy / R };
  };
  const end = () => { setKnob([0, 0]); moveRef.current = { x: 0, y: 0 }; };
  useEffect(() => end, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={base} role="application" aria-label="Joystick deplasare" data-testid="tour-joystick"
      className="relative h-28 w-28 touch-none select-none rounded-full border-2 border-white/80 bg-slate-900/25 shadow-inner backdrop-blur-sm"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); set(e); }}
      onPointerMove={(e) => e.buttons && set(e)} onPointerUp={end} onPointerCancel={end}>
      <div className="pointer-events-none absolute left-1/2 top-1/2 h-12 w-12 rounded-full bg-white shadow-md"
        style={{ transform: `translate(calc(-50% + ${knob[0]}px), calc(-50% + ${knob[1]}px))` }} />
    </div>
  );
}

/** Bara turului virtual peste vederea 3D: plimbare, zoom, vederi salvate, tur automat. */
export default function TourBar({ model, modelRef, commit, canEdit, api3d, walk, setWalk, moveRef }) {
  const views = model.views || [];
  const [playing, setPlaying] = useState(false);
  const [active, setActive] = useState(null);
  const [hint, setHint] = useState(true);
  const timer = useRef(null);

  const cur = model.level?.id || "L0";
  const levelName = Object.fromEntries(listLevels(model).map((l) => [l.id, l.name]));
  const go = (v) => {
    setActive(v.id);
    const m = modelRef.current;
    if ((v.level || "L0") !== (m.level?.id || "L0") && (m.levels || []).some((l) => l.id === v.level)) {
      commit(switchLevel(m, v.level));
      setTimeout(() => api3d.current?.goTo(v, 500), 60); // după ce se redesenează etajul
      return;
    }
    api3d.current?.goTo(v, 1100);
  };
  const stop = () => { clearTimeout(timer.current); setPlaying(false); };
  const play = () => {
    if (!views.length) return;
    setPlaying(true);
    let i = Math.max(0, views.findIndex((v) => v.id === active));
    const next = () => {
      const list = modelRef.current.views || [];
      if (!list.length) { stop(); return; }
      go(list[i % list.length]); i += 1;
      timer.current = setTimeout(next, 3800);
    };
    next();
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const save = () => {
    const p = api3d.current?.getPose?.();
    if (!p) return;
    const room = api3d.current.roomAt?.(p.x, p.y) || "Vedere";
    const n = views.filter((v) => v.name.startsWith(room)).length + 1;
    const v = makeView({ ...p, level: cur }, `${room} ${n}`);
    commit({ ...modelRef.current, views: [...(modelRef.current.views || []), v] });
    setActive(v.id);
  };
  const rename = (v) => {
    const name = window.prompt("Numele vederii", v.name);
    if (name?.trim()) commit({ ...modelRef.current, views: modelRef.current.views.map((x) => (x.id === v.id ? { ...x, name: name.trim().slice(0, 60) } : x)) });
  };
  const del = (v) => commit({ ...modelRef.current, views: modelRef.current.views.filter((x) => x.id !== v.id) });

  return (
    <>
      {/* dreapta sus: plimbare + zoom */}
      <div className="absolute right-2 top-2 flex flex-col items-end gap-1.5">
        <button type="button" onClick={() => { stop(); setWalk((w) => !w); }} data-testid="tour-walk"
          className={`${btn} ${walk ? "!bg-sky-600 !text-white" : ""}`}>
          <Footprints className="h-4 w-4" />{walk ? "Ieși din plimbare" : "Plimbare"}
        </button>
        <div className="flex flex-col overflow-hidden rounded-full bg-white/95 shadow">
          <button type="button" aria-label="Apropie" onClick={() => api3d.current?.zoom(1.25)} className="flex h-9 w-9 items-center justify-center active:bg-slate-100" data-testid="tour-zoom-in"><Plus className="h-4 w-4" /></button>
          <button type="button" aria-label="Depărtează" onClick={() => api3d.current?.zoom(0.8)} className="flex h-9 w-9 items-center justify-center border-t active:bg-slate-100" data-testid="tour-zoom-out"><Minus className="h-4 w-4" /></button>
        </div>
      </div>

      {walk && hint && (
        <div className="absolute left-1/2 top-12 flex max-w-[92%] -translate-x-1/2 items-start gap-2 rounded-lg bg-slate-900/80 px-3 py-2 text-[11px] leading-snug text-white shadow">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>Trage pe imagine ca să te uiți în jur. Atinge podeaua ca să mergi acolo. Joystick-ul: sus/jos mergi, stânga/dreapta te întorci (sau W A S D, Q E). Ciupește sau rotița pentru zoom.</span>
          <button type="button" aria-label="Închide" onClick={() => setHint(false)}><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      {walk && <div className="absolute bottom-16 left-3"><Joystick moveRef={moveRef} /></div>}

      {/* jos: vederi salvate */}
      <div className="absolute inset-x-2 bottom-2 flex items-center gap-1.5 overflow-x-auto pb-0.5" data-testid="tour-views">
        {views.length > 0 && (
          <button type="button" onClick={playing ? stop : play} className={`${btn} shrink-0 ${playing ? "!bg-sky-600 !text-white" : ""}`} data-testid="tour-play">
            {playing ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}{playing ? "Oprește" : "Tur"}
          </button>
        )}
        {views.map((v) => (
          <div key={v.id} className={`flex shrink-0 items-center rounded-full shadow ${active === v.id ? "bg-sky-100 ring-2 ring-sky-500" : "bg-white/95"}`}>
            <button type="button" onClick={() => { stop(); go(v); }} className="h-9 pl-3 pr-2 text-xs">{v.name}{(v.level || "L0") !== cur && levelName[v.level || "L0"] ? <span className="ml-1 text-slate-400">· {levelName[v.level || "L0"]}</span> : null}</button>
            {canEdit && (
              <>
                <button type="button" aria-label={`Redenumește ${v.name}`} onClick={() => rename(v)} className="flex h-9 w-7 items-center justify-center text-slate-400"><Pencil className="h-3 w-3" /></button>
                <button type="button" aria-label={`Șterge ${v.name}`} onClick={() => del(v)} className="flex h-9 w-7 items-center justify-center pr-1 text-slate-400"><X className="h-3.5 w-3.5" /></button>
              </>
            )}
          </div>
        ))}
        {canEdit && views.length < MAX_VIEWS && (
          <button type="button" onClick={save} className={`${btn} shrink-0`} data-testid="tour-save">
            <Camera className="h-4 w-4" />Salvează vederea
          </button>
        )}
      </div>
    </>
  );
}
