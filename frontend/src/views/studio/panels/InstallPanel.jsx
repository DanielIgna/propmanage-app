/** Panoul Instalații: puncte și trasee pe discipline. Click pe un tip → plasare pe plan. */
import { DISCIPLINES, ELEMENT_TYPES } from "../model/schema";

const GROUPS = Object.entries(DISCIPLINES).filter(([d]) => d !== "arhitectura" && d !== "mobilier");

export default function InstallPanel({ ctx }) {
  const { startPlace, canEdit, placing } = ctx;
  return (
    <div className="space-y-3">
      <p className="text-[11px] text-slate-500">
        Punctele de perete se lipesc singure de fața cea mai apropiată (Shift = liber). Traseele: click pe puncte, Enter termină.
      </p>
      {GROUPS.map(([d, disc]) => {
        const types = Object.entries(ELEMENT_TYPES).filter(([, t]) => t.discipline === d && (t.collection === "fixtures" || t.collection === "runs"));
        if (!types.length) return null;
        return (
          <div key={d}>
            <h4 className="mb-1 text-xs font-semibold" style={{ color: disc.color }}>{disc.label}</h4>
            <div className="grid grid-cols-2 gap-1">
              {types.map(([k, t]) => {
                const run = t.collection === "runs";
                const on = placing && (placing.fixture === k || placing.run === k);
                return (
                  <button key={k} type="button" disabled={!canEdit} title={t.label}
                    className={`flex items-center gap-1.5 rounded border px-1.5 py-1 text-left text-[11px] disabled:opacity-50 ${on ? "border-sky-500 bg-sky-50" : "border-slate-200 hover:bg-slate-50"}`}
                    onClick={() => startPlace(run
                      ? { run: k, label: t.label, hint: `${t.label}: click pe puncte, Enter termină` }
                      : { fixture: k, label: t.label, hint: `${t.label}: click pe plan (Esc iese)` })}>
                    {run
                      ? <span className="h-0.5 w-4 shrink-0 rounded" style={{ background: disc.color }} />
                      : <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[8px] font-bold" style={{ borderColor: disc.color, color: disc.color }}>{t.sym}</span>}
                    <span className="truncate">{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
