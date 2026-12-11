/** Panoul Proprietăți: editorul elementului selectat. Fiecare tip de selecție are editorul lui în EDITORS. */
import { useMemo } from "react";
import { toast } from "sonner";
import { Lock, Unlock } from "lucide-react";
import {
  ROOM_TYPES, MATERIALS, FURNITURE, OPENING_STYLES, OPENING_DEFAULT_STYLE, FRAME_COLORS, LEAF_COLORS,
  materialsFor, wallLen, polygonArea, uid,
} from "../studioLib";
import { DISCIPLINES, ELEMENT_TYPES } from "../model/schema";
import { Num, Select, Swatches } from "../ui";
import { ImagePlus } from "lucide-react";
import { applyMaterial, applyCount, customKey } from "../model/customMaterial";
import ReplaceBox from "./ReplaceBox";

const FromPhoto = ({ ctx, target }) => (
  <button type="button" disabled={!ctx.canEdit} onClick={() => ctx.openPhotoMaterial(target)}
    className="mt-1 flex items-center gap-1 text-xs text-sky-700 hover:underline disabled:opacity-50"><ImagePlus className="h-3.5 w-3.5" /> Din poză</button>
);

/**
 * Finisaj de tâmplărie (toc sau foaie de ușă): culori gata făcute, culoare liberă, materialele din poze
 * și „pune pe toate” (ferestrele sau ușile), într-un singur pas anulabil.
 */
function JoineryFinish({ sel, ctx, target, label, table, def }) {
  const { canEdit, model, modelRef, commit, update } = ctx;
  const cur = sel[target] || def;
  const custom = model.materials || [];
  const isHex = /^#[0-9a-f]{6}$/i.test(cur);
  const set = (v) => update("opening", sel.id, { [target]: v });
  const all = { target, scope: "kind", opening: sel.id };
  const n = applyCount(model, all);
  const allLabel = target === "leaf" || sel.kind === "door" ? "toate ușile" : "toate ferestrele";
  const dot = (on) => `h-6 w-6 rounded-full border-2 bg-cover ${on ? "border-sky-500 ring-1 ring-sky-300" : "border-white shadow-[0_0_0_1px_#cbd5e1]"}`;
  return (
    <div data-testid={`joinery-${target}`}>
      <p className="mb-1 text-xs text-slate-500">{label}</p>
      <div className="flex flex-wrap items-center gap-1">
        {Object.entries(table).map(([k, c]) => (
          <button key={k} type="button" disabled={!canEdit} title={c.label} aria-label={c.label} onClick={() => set(k)}
            className={dot(cur === k)} style={{ background: c.color }} />
        ))}
        {custom.map((m) => {
          const k = customKey(m.id);
          return <button key={k} type="button" disabled={!canEdit} title={m.label} aria-label={m.label} onClick={() => set(k)}
            className={dot(cur === k)} style={{ backgroundImage: m.src ? `url(${m.src})` : undefined, backgroundColor: m.color }} />;
        })}
        <label title="Altă culoare" className={`${dot(isHex)} relative cursor-pointer overflow-hidden`}
          style={{ background: isHex ? cur : "conic-gradient(#ef4444,#f59e0b,#22c55e,#0ea5e9,#8b5cf6,#ef4444)" }}>
          <input type="color" disabled={!canEdit} aria-label="Altă culoare" className="absolute inset-0 cursor-pointer opacity-0"
            value={isHex ? cur : (table[cur]?.color || "#888888")} onChange={(e) => set(e.target.value)} />
        </label>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3">
        <FromPhoto ctx={ctx} target={target} />
        {n > 1 && (
          <button type="button" disabled={!canEdit} data-testid={`joinery-${target}-all`}
            className="mt-1 text-xs text-sky-700 hover:underline disabled:opacity-50"
            onClick={() => { commit(applyMaterial(modelRef.current, { ...all, key: cur })); toast.success(`Pus pe ${allLabel} (${n}). Ctrl+Z anulează.`); }}>
            Pune pe {allLabel} ({n})
          </button>
        )}
      </div>
    </div>
  );
}

const OPENING_LABEL = { door: "Ușă", window: "Fereastră", opening: "Gol" };

function WallEditor({ sel, ctx }) {
  const { update, canEdit, model } = ctx;
  const wallMats = useMemo(() => materialsFor("wall"), [model.materials]); // eslint-disable-line react-hooks/exhaustive-deps
  const up = (p) => update("wall", sel.id, p);
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-semibold">Perete · {(wallLen(sel) / 100).toFixed(2)} m</h4>
      <Num label="Lungime" value={wallLen(sel)} min={10} max={5000} disabled={!canEdit} onChange={(v) => {
        const k = v / (wallLen(sel) || 1);
        up({ x2: sel.x1 + (sel.x2 - sel.x1) * k, y2: sel.y1 + (sel.y2 - sel.y1) * k });
      }} />
      <Num label="Grosime" value={sel.thickness} min={5} max={80} disabled={!canEdit} onChange={(v) => up({ thickness: v })} />
      <Num label="Înălțime" value={sel.height} min={50} max={600} disabled={!canEdit} onChange={(v) => up({ height: v })} />
      {["a", "b"].map((s) => (
        <div key={s}>
          <p className="mb-1 mt-2 text-xs font-medium text-slate-600">Finisaj fața {s === "a" ? "1" : "2"}: {MATERIALS[sel.finish?.[s] || "vopsea_alb"]?.label}</p>
          <Swatches list={wallMats} value={sel.finish?.[s] || "vopsea_alb"} disabled={!canEdit}
            onPick={(k) => up({ finish: { ...(sel.finish || {}), [s]: k } })} />
        </div>
      ))}
      <FromPhoto ctx={ctx} target="wall" />
    </div>
  );
}

function OpeningEditor({ sel, ctx }) {
  const { update, canEdit } = ctx;
  const up = (p) => update("opening", sel.id, p);
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-semibold">{OPENING_LABEL[sel.kind]}</h4>
      <Select label="Tip" value={sel.kind} disabled={!canEdit} options={Object.entries(OPENING_LABEL)}
        onChange={(k) => up({ kind: k, sill: k === "window" ? 90 : 0, height: k === "window" ? 140 : 210, style: OPENING_DEFAULT_STYLE[k] || null })} />
      {OPENING_STYLES[sel.kind] && (
        <div>
          <p className="mb-1 text-xs text-slate-500">Model</p>
          <div className="grid grid-cols-2 gap-1">
            {Object.entries(OPENING_STYLES[sel.kind]).map(([k, s]) => {
              const cur = (sel.style || OPENING_DEFAULT_STYLE[sel.kind]) === k;
              return (
                <button key={k} type="button" disabled={!canEdit}
                  className={`rounded border px-1.5 py-1 text-left text-[11px] ${cur ? "border-sky-500 bg-sky-50 text-sky-800" : "border-slate-200 hover:bg-slate-50"}`}
                  onClick={() => up({ style: k, width: s.width, height: s.height, ...(s.sill != null ? { sill: s.sill } : {}) })}>
                  {s.label}<span className="block text-[10px] text-slate-400">{s.width}×{s.height} cm</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      {sel.kind !== "opening" && <JoineryFinish sel={sel} ctx={ctx} target="frame" label="Toc" table={FRAME_COLORS} def="alb" />}
      {sel.kind === "door" && sel.style !== "glisanta" && (
        <JoineryFinish sel={sel} ctx={ctx} target="leaf" label="Foaia ușii" table={LEAF_COLORS} def={sel.style === "intrare" ? "antracit" : "stejar"} />
      )}
      <Num label="Lățime" value={sel.width} min={30} max={600} disabled={!canEdit} onChange={(v) => up({ width: v })} />
      <Num label="Înălțime" value={sel.height} min={30} max={400} disabled={!canEdit} onChange={(v) => up({ height: v })} />
      {sel.kind === "window" && <Num label="Parapet" value={sel.sill} min={0} max={250} disabled={!canEdit} onChange={(v) => up({ sill: v })} />}
      {sel.kind === "door" && (
        <button type="button" disabled={!canEdit} className="rounded border px-2 py-1 text-xs" onClick={() => up({ flip: !sel.flip })}>Schimbă sensul de deschidere</button>
      )}
    </div>
  );
}

function RoomEditor({ sel, ctx }) {
  const { update, canEdit, model } = ctx;
  const floorMats = useMemo(() => materialsFor("floor"), [model.materials]); // eslint-disable-line react-hooks/exhaustive-deps
  const ceilMats = useMemo(() => materialsFor("ceiling"), [model.materials]); // eslint-disable-line react-hooks/exhaustive-deps
  const up = (p) => update("room", sel.id, p);
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-semibold">Cameră · {(polygonArea(sel.points) / 10000).toFixed(1)} m²</h4>
      <input className="w-full rounded border border-slate-300 px-2 py-1 text-xs" value={sel.name} disabled={!canEdit} onChange={(e) => up({ name: e.target.value })} />
      <select className="w-full rounded border border-slate-300 px-1 py-1 text-xs" value={sel.type} disabled={!canEdit}
        onChange={(e) => up({ type: e.target.value, name: sel.name === "Cameră nouă" || Object.values(ROOM_TYPES).includes(sel.name) ? ROOM_TYPES[e.target.value] : sel.name })}>
        {Object.entries(ROOM_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <p className="mt-2 text-xs font-medium text-slate-600">Pardoseală: {MATERIALS[sel.floor || "parchet_stejar"]?.label}</p>
      <Swatches list={floorMats} value={sel.floor || "parchet_stejar"} disabled={!canEdit} onPick={(k) => up({ floor: k })} />
      <p className="mt-2 text-xs font-medium text-slate-600">Tavan: {sel.ceiling ? MATERIALS[sel.ceiling]?.label : "alb (implicit, nu se desenează)"}</p>
      <Swatches list={ceilMats} value={sel.ceiling || ""} disabled={!canEdit} onPick={(k) => up({ ceiling: k })} />
      {sel.ceiling && <button type="button" disabled={!canEdit} className="text-xs text-slate-500 hover:underline" onClick={() => up({ ceiling: null })}>Fără tavan desenat</button>}
      <FromPhoto ctx={ctx} />
      <button type="button" disabled={!canEdit} onClick={ctx.openRoomPhoto} data-testid="room-photo-from-props"
        className="mt-2 w-full rounded border border-emerald-300 bg-emerald-50 px-2 py-1 text-xs text-emerald-800">Mobilează din poze ale camerei</button>
      <button type="button" disabled={!canEdit} className="mt-2 w-full rounded border px-2 py-1 text-xs"
        onClick={() => {
          const n = model.walls.filter((w) => sel.points.some(([x, y]) => Math.hypot(w.x1 - x, w.y1 - y) < 30 || Math.hypot(w.x2 - x, w.y2 - y) < 30)).length;
          toast.message(`${n} pereți ating camera. Folosește pensula din tabul Materiale ca să vopsești fiecare față.`);
        }}>Ce pereți are camera?</button>
    </div>
  );
}

function ItemEditor({ sel, ctx }) {
  const { update, canEdit, products, commit, model, setSelection, removeSelection } = ctx;
  const prod = sel.product_id ? products.find((p) => p.id === sel.product_id) : null;
  const up = (p) => update("item", sel.id, p);
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-semibold">{sel.label || FURNITURE[sel.kind]?.label || "Obiect"}</h4>
      {prod && (
        <div className="flex gap-2 rounded border border-amber-200 bg-amber-50 p-2 text-[11px]">
          {prod.image_url && <img src={prod.image_url} alt="" className="h-12 w-12 rounded object-cover" />}
          <div>
            <p className="font-medium">{prod.partner_name}{prod.brand ? ` · ${prod.brand}` : ""}</p>
            {prod.price_min ? <p>de la {prod.price_min} {prod.currency}</p> : null}
            {prod.url && <a className="text-sky-600 underline" href={prod.url} target="_blank" rel="noreferrer">Vezi produsul</a>}
          </div>
        </div>
      )}
      <Num label="Lățime" value={sel.w} min={5} max={1000} disabled={!canEdit} onChange={(v) => up({ w: v })} />
      <Num label="Adâncime" value={sel.d} min={5} max={1000} disabled={!canEdit} onChange={(v) => up({ d: v })} />
      <Num label="Înălțime" value={sel.h} min={1} max={400} disabled={!canEdit} onChange={(v) => up({ h: v })} />
      <Num label="Ridicare" value={sel.z || 0} min={0} max={300} disabled={!canEdit} onChange={(v) => up({ z: v })} />
      <Num label="Rotație" value={sel.rot || 0} min={-360} max={360} step={15} suffix="°" disabled={!canEdit} onChange={(v) => up({ rot: ((v % 360) + 360) % 360 })} />
      <label className="flex items-center justify-between text-xs"><span className="text-slate-500">Culoare</span>
        <input type="color" value={sel.color || "#a1a1aa"} disabled={!canEdit} onChange={(e) => up({ color: e.target.value })} />
      </label>
      <div className="flex gap-2 pt-1">
        <button type="button" disabled={!canEdit} className="flex-1 rounded border px-2 py-1 text-xs"
          onClick={() => { const c = { ...sel, id: uid(), x: sel.x + 30, y: sel.y + 30 }; commit({ ...model, items: [...model.items, c] }); setSelection({ type: "item", id: c.id }); }}>Duplică</button>
        <button type="button" disabled={!canEdit} className="flex-1 rounded border border-red-200 px-2 py-1 text-xs text-red-600" onClick={removeSelection}>Șterge</button>
      </div>
      {!sel.locked && <ReplaceBox sel={sel} ctx={ctx} />}
    </div>
  );
}

function FixtureEditor({ sel, ctx }) {
  const { update, canEdit, removeSelection } = ctx;
  const t = ELEMENT_TYPES[sel.type];
  const up = (p) => update("fixture", sel.id, p);
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-semibold">{t?.label || sel.type}</h4>
      <p className="text-[11px]" style={{ color: DISCIPLINES[t?.discipline]?.color }}>{DISCIPLINES[t?.discipline]?.label}</p>
      <Num label="Înălțime de montaj" value={sel.z || 0} min={0} max={600} disabled={!canEdit} onChange={(v) => up({ z: v })} />
      {sel.wall ? (
        <>
          <Num label="Poziție pe perete" value={sel.offset || 0} min={0} max={5000} disabled={!canEdit} onChange={(v) => up({ offset: v })} />
          <div className="flex gap-1">
            <button type="button" disabled={!canEdit} className="flex-1 rounded border border-slate-200 px-2 py-1 text-xs" onClick={() => up({ side: (sel.side || 1) === 1 ? -1 : 1 })}>Cealaltă față</button>
            <button type="button" disabled={!canEdit} className="flex-1 rounded border border-slate-200 px-2 py-1 text-xs" onClick={() => up({ wall: null, offset: null })}>Desprinde</button>
          </div>
        </>
      ) : (
        <Num label="Rotație" value={sel.rot || 0} min={-360} max={360} step={15} suffix="°" disabled={!canEdit} onChange={(v) => up({ rot: ((v % 360) + 360) % 360 })} />
      )}
      {"circuit" in (t?.defaults || {}) && (
        <label className="flex items-center justify-between text-xs"><span className="text-slate-500">Circuit</span>
          <input className="w-24 rounded border border-slate-300 px-1 py-1 text-xs" value={sel.circuit || ""} disabled={!canEdit} placeholder="ex. C3"
            onChange={(e) => up({ circuit: e.target.value.slice(0, 20) || null })} />
        </label>
      )}
      <button type="button" disabled={!canEdit} className="w-full rounded border border-red-200 px-2 py-1 text-xs text-red-600" onClick={removeSelection}>Șterge</button>
    </div>
  );
}

function RunEditor({ sel, ctx }) {
  const { update, canEdit, removeSelection } = ctx;
  const t = ELEMENT_TYPES[sel.type];
  const pts = sel.points || [];
  const len = pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1], (p[2] || 0) - (pts[i - 1][2] || 0)) : 0), 0);
  const same = Object.entries(ELEMENT_TYPES).filter(([, x]) => x.collection === "runs" && x.discipline === t?.discipline);
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-semibold">{t?.label || sel.type} · {(len / 100).toFixed(2)} m</h4>
      <p className="text-[11px]" style={{ color: DISCIPLINES[t?.discipline]?.color }}>{DISCIPLINES[t?.discipline]?.label}{sel.wall ? " · în perete" : ""}</p>
      {same.length > 1 && <Select label="Tip" value={sel.type} options={same.map(([k, x]) => [k, x.label])} disabled={!canEdit} onChange={(v) => update("run", sel.id, { type: v })} />}
      <Num label="Înălțime traseu" value={pts[0]?.[2] || 0} min={0} max={600} disabled={!canEdit}
        onChange={(v) => update("run", sel.id, { points: pts.map(([x, y]) => [x, y, v]) })} />
      <Num label="Diametru" value={sel.diameter || 0} min={0.5} max={60} step={0.5} disabled={!canEdit} onChange={(v) => update("run", sel.id, { diameter: v })} />
      <button type="button" disabled={!canEdit} className="w-full rounded border border-red-200 px-2 py-1 text-xs text-red-600" onClick={removeSelection}>Șterge</button>
    </div>
  );
}

function UnderlayEditor({ sel, ctx }) {
  const { canEdit, setModel, model, removeSelection } = ctx;
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-semibold">Planul încărcat</h4>
      <p className="text-xs text-slate-500">Trage de imagine ca s-o aliniezi cu pereții. Pentru scară, folosește calibrarea (rigla).</p>
      <label className="flex items-center justify-between text-xs"><span className="text-slate-500">Transparență</span>
        <input type="range" min={0.05} max={1} step={0.05} value={sel.opacity ?? 0.5} disabled={!canEdit}
          onChange={(e) => setModel({ ...model, underlay: { ...model.underlay, opacity: parseFloat(e.target.value) } })} />
      </label>
      <button type="button" disabled={!canEdit} className="w-full rounded border border-red-200 px-2 py-1 text-xs text-red-600" onClick={removeSelection}>Ascunde planul</button>
    </div>
  );
}

function Nothing({ ctx }) {
  const { model, commit, canEdit } = ctx;
  const layers = model.layers || {};
  return (
    <div className="space-y-3 text-xs text-slate-600">
      <p>Selectează un perete, o cameră, o ușă sau un obiect ca să îi schimbi dimensiunile și finisajele.</p>
      <ul className="list-disc space-y-1 pl-4">
        <li><b>Pereți:</b> click pentru fiecare colț; dublu-click sau Esc termină.</li>
        <li><b>Cameră:</b> click pe colțuri; închide la primul punct.</li>
        <li><b>Uși și ferestre:</b> click pe un perete.</li>
        <li><b>Navigare:</b> rotița = zoom, trage pe gol = deplasare.</li>
        <li><b>R</b> rotește obiectul selectat, <b>Delete</b> îl șterge, <b>Ctrl+Z</b> anulează.</li>
      </ul>
      <Num label="Înălțime pereți (implicit)" value={model.settings?.wall_height || 260} min={200} max={600} disabled={!canEdit}
        onChange={(v) => commit({ ...model, settings: { ...(model.settings || {}), wall_height: v }, walls: model.walls.map((w) => ({ ...w, height: v })) })} />
      <div>
        <p className="mb-1 font-medium text-slate-600">Straturi vizibile</p>
        <div className="flex flex-wrap gap-1">
          {Object.entries(DISCIPLINES).map(([k, d]) => (
            <button key={k} type="button" data-testid={`studio-layer-${k}`}
              onClick={() => commit({ ...model, layers: { ...layers, [k]: layers[k] === false } })}
              className={`rounded-full border px-2 py-0.5 text-[11px] ${layers[k] === false ? "text-slate-400 line-through" : ""}`}
              style={layers[k] === false ? undefined : { borderColor: d.color, color: d.color }}>{d.label}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

const EDITORS = { wall: WallEditor, opening: OpeningEditor, room: RoomEditor, item: ItemEditor, fixture: FixtureEditor, run: RunEditor, underlay: UnderlayEditor };

export default function PropsPanel({ ctx }) {
  const { sel, selection } = ctx;
  const E = sel && EDITORS[selection?.type];
  if (!E) return <Nothing ctx={ctx} />;
  const locked = !!sel.locked;
  return (
    <div>
      {ctx.canEdit && (
        <label className={`mx-3 mt-3 flex cursor-pointer items-center gap-2 rounded border px-2 py-1.5 text-xs ${locked ? "border-amber-300 bg-amber-50 text-amber-900" : "text-slate-600"}`} data-testid="studio-lock">
          <input type="checkbox" checked={locked} onChange={(e) => ctx.update(selection.type, selection.id, { locked: e.target.checked })} />
          {locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
          {locked ? "Blocat: nu se mută și nu se editează" : "Blochează pe loc"}
        </label>
      )}
      <fieldset disabled={locked} className={locked ? "opacity-60" : ""}>
        <E sel={sel} ctx={ctx} />
      </fieldset>
    </div>
  );
}
