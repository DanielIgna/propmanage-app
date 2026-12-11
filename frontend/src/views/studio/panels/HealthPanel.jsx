/**
 * Panoul „Evaluare”: sesiuni de evaluare House Health, măsurători puse în 3D (sau în centrul camerei),
 * starea fiecărei camere cu scor și comparație față de evaluarea anterioară. Ce e peste prag
 * apare automat în zonele de remediat.
 */
import { useMemo, useState } from "react";
import { MapPin, Plus, Trash2, ArrowUp, ArrowDown, Map as MapIcon } from "lucide-react";
import {
  READING_KINDS, HEALTH_GROUPS, HEALTH_LABEL, HEALTH_COLOR, evalList, previousEval, addEval, removeEval,
  addReading, removeReading, evalReadings, roomHealth, healthScore, roomAt, roomPoint, readingText,
} from "../model/health";
import { isoDay } from "../model/care";

const inp = "w-full rounded border border-slate-300 px-2 py-1 disabled:bg-slate-50";
const lbl = "mb-0.5 block text-[11px] text-slate-500";
const fmtDate = (d) => (d ? d.split("-").reverse().join(".") : "");

function Dot({ level }) {
  return <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: HEALTH_COLOR[level] }} title={HEALTH_LABEL[level]} />;
}

function Delta({ value }) {
  if (value == null || value === 0) return value === 0 ? <span className="text-[10px] text-slate-400">=</span> : null;
  const up = value > 0;
  const Icon = up ? ArrowUp : ArrowDown;
  return <span className={`inline-flex items-center text-[10px] font-medium ${up ? "text-emerald-600" : "text-red-600"}`} title="Față de evaluarea anterioară"><Icon size={10} />{Math.abs(value)}</span>;
}

function NewEval({ ctx, onDone }) {
  const { modelRef, commit, user, setHealthMap } = ctx;
  const [date, setDate] = useState(isoDay(new Date()));
  const [title, setTitle] = useState("");
  const save = () => {
    const { model, ev } = addEval(modelRef.current, { date, title }, user?.name || user?.email);
    commit(model);
    setHealthMap(ev.id);
    onDone(ev.id);
  };
  return (
    <div className="space-y-2 rounded border border-slate-200 bg-slate-50 p-2">
      <div className="grid grid-cols-2 gap-2">
        <label><span className={lbl}>Data</span><input type="date" className={inp} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label><span className={lbl}>Titlu</span><input className={inp} value={title} placeholder="ex. Iarnă" onChange={(e) => setTitle(e.target.value)} /></label>
      </div>
      <button type="button" onClick={save} className="w-full rounded bg-teal-700 px-2 py-1 text-white hover:bg-teal-800" data-testid="health-save-eval">Creează evaluarea</button>
    </div>
  );
}

function ReadingForm({ ctx, evalId }) {
  const { model, modelRef, commit, user, setPinMode, setHealthMap } = ctx;
  const [kind, setKind] = useState("rh");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [room, setRoom] = useState("");
  const k = READING_KINDS[kind];
  const rooms = (model.rooms || []).filter((r) => (r.points || []).length >= 3);
  const val = k.options ? (value || "ok") : value;
  const valid = k.options ? true : value !== "" && Number.isFinite(Number(value));
  const reading = { eval: evalId, kind, value: val, note };
  const reset = () => { setValue(""); setNote(""); };

  const addInRoom = () => {
    const r = rooms.find((x) => x.id === room);
    if (!r) return;
    const res = addReading(modelRef.current, { ...reading, at: roomPoint(r, kind === "wall" || kind === "socket" ? 40 : 120) }, user?.name || user?.email);
    if (!res.reading) return;
    commit(res.model);
    setHealthMap(evalId);
    reset();
  };

  return (
    <div className="space-y-2 rounded border border-slate-200 p-2">
      <p className="font-medium text-slate-700">Măsurătoare nouă</p>
      <label className="block"><span className={lbl}>Ce se măsoară</span>
        <select className={inp} value={kind} onChange={(e) => { setKind(e.target.value); setValue(""); }} data-testid="health-kind">
          {Object.entries(HEALTH_GROUPS).map(([g, gl]) => (
            <optgroup key={g} label={gl}>
              {Object.entries(READING_KINDS).filter(([, v]) => v.group === g).map(([id, v]) => <option key={id} value={id}>{v.label}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="block"><span className={lbl}>Valoare{k.unit ? ` (${k.unit})` : ""}</span>
        {k.options
          ? <select className={inp} value={val} onChange={(e) => setValue(e.target.value)}>{Object.entries(k.options).map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select>
          : <input type="number" step="any" className={inp} value={value} onChange={(e) => setValue(e.target.value)} data-testid="health-value" />}
      </label>
      <p className="text-[11px] text-slate-500">{k.hint} Aparat: {k.device}.</p>
      <label className="block"><span className={lbl}>Notă (opțional)</span><input className={inp} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <button type="button" disabled={!valid} onClick={() => { setPinMode({ kind: "reading", reading }); reset(); }}
        className="flex w-full items-center justify-center gap-1 rounded bg-teal-700 px-2 py-1 text-white hover:bg-teal-800 disabled:opacity-50" data-testid="health-pin">
        <MapPin size={13} /> Pune punctul în 3D
      </button>
      <div className="flex gap-1">
        <select className={inp} value={room} onChange={(e) => setRoom(e.target.value)} data-testid="health-room">
          <option value="">Alege camera…</option>
          {rooms.map((r) => <option key={r.id} value={r.id}>{r.name || "Cameră"}</option>)}
        </select>
        <button type="button" disabled={!valid || !room} onClick={addInRoom}
          className="shrink-0 rounded border border-teal-700 px-2 py-1 text-teal-800 hover:bg-teal-50 disabled:opacity-50" data-testid="health-add-room">
          Adaugă
        </button>
      </div>
    </div>
  );
}

export default function HealthPanel({ ctx }) {
  const { model, modelRef, commit, canEdit, healthMap, setHealthMap, setMark, focus3d } = ctx;
  const evals = useMemo(() => evalList(model), [model]);
  const [picked, setPicked] = useState(null);
  const [adding, setAdding] = useState(false);
  const cur = evals.find((e) => e.id === (picked || healthMap)) || evals[0] || null;
  const prev = cur ? previousEval(model, cur.id) : null;
  const rooms = useMemo(() => (cur ? roomHealth(model, cur.id) : []), [model, cur]);
  const readings = useMemo(() => (cur ? evalReadings(model, cur.id) : []), [model, cur]);
  const score = healthScore(rooms);
  const prevScore = prev ? healthScore(roomHealth(model, prev.id)) : null;
  const scoreOf = (id) => healthScore(roomHealth(model, id));

  const pick = (id) => { setPicked(id); if (healthMap) setHealthMap(id); };
  const show = (at) => { setHealthMap(cur.id); setMark(at); focus3d(at); };
  const delEval = () => {
    if (!window.confirm("Ștergi evaluarea și toate măsurătorile ei?")) return;
    commit(removeEval(modelRef.current, cur.id));
    setPicked(null);
    if (healthMap === cur.id) setHealthMap(null);
  };

  return (
    <div className="space-y-3 p-3 text-xs" data-testid="health-panel">
      <div className="flex items-center gap-2">
        <p className="flex-1 font-semibold text-slate-800">Evaluări House Health</p>
        {canEdit && <button type="button" onClick={() => setAdding((v) => !v)} className="flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 hover:bg-slate-50" data-testid="health-new-eval"><Plus size={12} /> Evaluare nouă</button>}
      </div>
      {adding && <NewEval ctx={ctx} onDone={(id) => { setPicked(id); setAdding(false); }} />}

      {!cur ? (
        <p className="text-slate-500">Nicio evaluare încă. Creează una și adaugă măsurătorile (umiditate, CO₂, temperatura pereților, radon, prize). Camerele se colorează în 3D după rezultat.</p>
      ) : (
        <>
          <div className="flex items-center gap-1">
            <select className={inp} value={cur.id} onChange={(e) => pick(e.target.value)} data-testid="health-eval">
              {evals.map((e) => { const s = scoreOf(e.id); return <option key={e.id} value={e.id}>{fmtDate(e.date)}{e.title ? ` · ${e.title}` : ""}{s != null ? ` · ${s}/100` : ""}</option>; })}
            </select>
            {canEdit && <button type="button" onClick={delEval} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" title="Șterge evaluarea"><Trash2 size={14} /></button>}
          </div>
          <div className="flex items-center gap-3 rounded bg-slate-50 p-2">
            <div>
              <p className="text-[11px] text-slate-500">Scor general</p>
              <p className="text-lg font-semibold text-slate-800">{score ?? "—"}<span className="text-xs font-normal text-slate-400">/100</span></p>
            </div>
            {prev && <p className="text-[11px] text-slate-500">Anterior ({fmtDate(prev.date)}): <b>{prevScore ?? "—"}</b> {score != null && prevScore != null && <Delta value={score - prevScore} />}</p>}
          </div>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={healthMap === cur.id} onChange={(e) => setHealthMap(e.target.checked ? cur.id : null)} data-testid="health-map" />
            <MapIcon size={13} /> Hartă pe camere în 3D
          </label>

          {canEdit && <ReadingForm ctx={ctx} evalId={cur.id} />}

          <div data-testid="health-rooms">
            <p className="mb-1 font-medium text-slate-700">Camere</p>
            {rooms.length === 0 && <p className="text-slate-500">Planul nu are camere desenate.</p>}
            {rooms.map((x) => (
              <button type="button" key={x.room.id} onClick={() => show(roomPoint(x.room))}
                className="flex w-full items-center gap-2 rounded px-1 py-1 text-left hover:bg-slate-50">
                <Dot level={x.level} />
                <span className="flex-1 truncate">{x.room.name || "Cameră"}</span>
                <span className="text-slate-500">{x.score != null ? `${x.score}` : HEALTH_LABEL.none}</span>
                <Delta value={x.delta} />
              </button>
            ))}
          </div>

          <div data-testid="health-readings">
            <p className="mb-1 font-medium text-slate-700">Măsurători ({readings.length})</p>
            {readings.map((r) => {
              const room = roomAt(model, r.at);
              return (
                <div key={r.id} className="flex items-start gap-2 border-t border-slate-100 py-1">
                  <Dot level={r.level} />
                  <button type="button" onClick={() => show(r.at)} className="flex-1 text-left">
                    <span className="font-medium">{READING_KINDS[r.kind].label}</span>: {readingText(r)}
                    <span className="block text-[11px] text-slate-500">{room?.name || "în afara camerelor"}{r.note ? ` · ${r.note}` : ""}</span>
                  </button>
                  {canEdit && <button type="button" onClick={() => commit(removeReading(modelRef.current, r.id))} className="rounded p-0.5 text-slate-400 hover:text-red-600" title="Șterge"><Trash2 size={12} /></button>}
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-400">Pragurile sunt orientative și nu înlocuiesc raportul specialistului. Valorile de remediat din ultima evaluare apar și în zonele de remediat.</p>
        </>
      )}
    </div>
  );
}
