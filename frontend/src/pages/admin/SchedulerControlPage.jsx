import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { ArrowLeft, Pause, Play, Loader2, RefreshCcw, Clock, Shield, Power } from "lucide-react";

const API = process.env.REACT_APP_BACKEND_URL;
const ax = axios.create({ baseURL: API, withCredentials: true });

export default function SchedulerControlPage() {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);
  const [cronEdit, setCronEdit] = useState({});
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try { const { data } = await ax.get("/api/admin/scheduler/state"); setState(data); }
    catch (e) { setErr(e.response?.data?.detail || e.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const call = async (fn, key) => {
    setBusy(key); setErr("");
    try { const { data } = await fn(); setState(data); }
    catch (e) { setErr(e.response?.data?.detail || e.message); }
    finally { setBusy(null); }
  };

  const pauseAll = () => call(() => ax.post("/api/admin/scheduler/pause-all"), "all");
  const resumeAll = () => call(() => ax.post("/api/admin/scheduler/resume-all"), "all");
  const toggleJob = (j) => call(() => ax.post(`/api/admin/scheduler/job/${j.id}`, { paused: !j.paused }), j.id);
  const saveCron = (j) => call(() => ax.post(`/api/admin/scheduler/job/${j.id}`, { cron: cronEdit[j.id] || "" }), j.id);

  const running = (state?.jobs || []).filter(j => !j.paused).length;
  const total = (state?.jobs || []).length;

  return (
    <div className="min-h-screen bg-[#0a0a0b] text-stone-100 px-4 sm:px-8 py-6" data-testid="scheduler-control-page">
      <div className="max-w-5xl mx-auto">
        <Link to="/admin" className="inline-flex items-center gap-1.5 text-sm text-stone-400 hover:text-white mb-4" data-testid="scheduler-back">
          <ArrowLeft className="w-4 h-4" /> Admin
        </Link>
        <div className="flex items-center justify-between flex-wrap gap-3 mb-5">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2"><Clock className="w-6 h-6 text-[#d4ff3a]" /> Control rulări automate</h1>
            <p className="text-sm text-stone-400 mt-1">{running} active / {total} total · joburile esențiale (backup, monitor) rulează mereu.</p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={load} className="p-2 rounded-lg border border-stone-700 text-stone-400 hover:text-white" data-testid="scheduler-refresh"><RefreshCcw className="w-4 h-4" /></button>
            {state?.paused_all
              ? <button onClick={resumeAll} disabled={busy === "all"} data-testid="scheduler-resume-all"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-bold bg-[#d4ff3a] text-black">
                  {busy === "all" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />} Pornește toate
                </button>
              : <button onClick={pauseAll} disabled={busy === "all"} data-testid="scheduler-pause-all"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-bold bg-rose-500/90 text-white">
                  {busy === "all" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Power className="w-4 h-4" />} Oprește toate
                </button>}
          </div>
        </div>

        {state?.paused_all && (
          <div className="mb-4 px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-sm" data-testid="scheduler-paused-banner">
            Toate rulările automate sunt OPRITE acum. Apasă „Pornește toate" când vrei să le reactivezi.
          </div>
        )}
        {err && <div className="mb-4 px-4 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm" data-testid="scheduler-error">{err}</div>}

        <div className="bg-stone-900/40 border border-stone-800 rounded-2xl overflow-hidden" data-testid="scheduler-jobs">
          {loading ? <div className="p-12 text-center"><Loader2 className="w-6 h-6 animate-spin mx-auto text-stone-500" /></div>
            : (state?.jobs || []).map(j => (
              <div key={j.id} className="flex items-center gap-3 px-4 py-3 border-b border-stone-800/60 last:border-0 flex-wrap" data-testid={`scheduler-job-${j.id}`}>
                <div className="flex-1 min-w-[220px]">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-sm">{j.label}</span>
                    {j.essential && <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300"><Shield className="w-3 h-3" /> esențial</span>}
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${j.paused ? "bg-stone-700 text-stone-300" : "bg-[#d4ff3a]/15 text-[#d4ff3a]"}`}>{j.paused ? "oprit" : "activ"}</span>
                  </div>
                  <div className="text-[11px] text-stone-500 mt-0.5 font-mono">{j.trigger}</div>
                  {j.next_run && <div className="text-[11px] text-stone-500">următoarea: {new Date(j.next_run).toLocaleString("ro-RO")}</div>}
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    placeholder={j.cron_override || "m h zi lună zi-săpt"}
                    value={cronEdit[j.id] ?? ""}
                    onChange={e => setCronEdit(s => ({ ...s, [j.id]: e.target.value }))}
                    className="w-40 px-2 py-1.5 text-xs rounded-lg bg-stone-800 border border-stone-700 text-stone-200 font-mono" data-testid={`scheduler-cron-${j.id}`} />
                  <button onClick={() => saveCron(j)} disabled={busy === j.id} className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-stone-600 text-stone-200 hover:bg-stone-800" data-testid={`scheduler-cron-save-${j.id}`}>Salvează</button>
                  {!j.essential && (
                    <button onClick={() => toggleJob(j)} disabled={busy === j.id} data-testid={`scheduler-toggle-${j.id}`}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg ${j.paused ? "bg-[#d4ff3a] text-black" : "border border-rose-500/40 text-rose-300 hover:bg-rose-500/10"}`}>
                      {busy === j.id ? <Loader2 className="w-3 h-3 animate-spin" /> : (j.paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />)}
                      {j.paused ? "Pornește" : "Oprește"}
                    </button>
                  )}
                </div>
              </div>
            ))}
        </div>
        <p className="text-[11px] text-stone-500 mt-3">Format cron: <code className="font-mono">minut oră zi-lună lună zi-săptămână</code> (ex: <code className="font-mono">*/30 * * * *</code> = la 30 min, <code className="font-mono">0 4 * * *</code> = zilnic 04:00). Golește câmpul + repornire pentru a reveni la frecvența implicită.</p>
      </div>
    </div>
  );
}
