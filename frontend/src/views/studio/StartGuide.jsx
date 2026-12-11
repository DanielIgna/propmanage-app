/** Ghidul de start (F2): pașii de la planul încărcat la casa completă, cu acțiunea fiecăruia. */
import { CheckCircle2, Circle, X, Wand2 } from "lucide-react";
import { guideSteps } from "./model/startGuide";

export default function StartGuide({ model, onClose, onRun, onTool, onTab }) {
  const g = guideSteps(model);
  const act = (s) => {
    if (s.action.auto) onRun();
    else if (s.action.tool) onTool(s.action.tool);
    else if (s.action.tab) onTab(s.action.tab);
  };
  return (
    <div className="absolute left-2 top-2 z-10 w-64 rounded-lg border border-slate-200 bg-white/95 p-3 text-xs shadow-lg" data-testid="studio-start-guide">
      <div className="mb-1 flex items-center gap-2">
        <span className="font-semibold">Ghid de start</span>
        <span className="text-slate-400">{g.done}/{g.total}</span>
        <button type="button" onClick={onClose} className="ml-auto rounded p-0.5 hover:bg-slate-100" title="Ascunde ghidul"><X className="h-3.5 w-3.5" /></button>
      </div>
      <div className="mb-2 h-1 overflow-hidden rounded bg-slate-100"><div className="h-full bg-emerald-500" style={{ width: `${(g.done / g.total) * 100}%` }} /></div>
      {g.next === null && <p className="mb-2 text-emerald-700">Casa e completă. Poți trece la materiale și randare.</p>}
      <ol className="space-y-1">
        {g.steps.map((s) => {
          const cur = s.id === g.next;
          return (
            <li key={s.id} className={`rounded px-1.5 py-1 ${cur ? "bg-sky-50" : ""}`} data-testid={`guide-step-${s.id}`}>
              <div className="flex items-center gap-1.5">
                {s.done ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" /> : <Circle className="h-3.5 w-3.5 shrink-0 text-slate-300" />}
                <span className={s.done ? "text-slate-400 line-through" : "font-medium"}>{s.label}</span>
                {!s.done && (
                  <button type="button" onClick={() => act(s)} className={`ml-auto rounded px-1.5 py-0.5 text-[11px] ${cur ? "bg-sky-600 text-white" : "border hover:bg-slate-50"}`}>
                    {s.action.auto ? <span className="flex items-center gap-1"><Wand2 className="h-3 w-3" />Automat</span> : "Fă asta"}
                  </button>
                )}
              </div>
              {cur && <p className="ml-5 mt-0.5 text-[11px] text-slate-500">{s.hint}</p>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
