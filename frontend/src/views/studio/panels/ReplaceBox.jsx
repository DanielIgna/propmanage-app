/**
 * „Înlocuiește”: pentru obiectul selectat, produse potrivite (tip + gabarit) de la parteneri, din biblioteca de modele,
 * produsele mele din proiect sau un model propriu (GLB, modelat pe dimensiuni, din poză). Un click = un pas anulabil.
 */
import { useMemo, useRef, useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { Loader2, Upload } from "lucide-react";
import { API } from "../../DashShared";
import { FURNITURE } from "../studioLib";
import { errMsg } from "../model/useStudioStore";
import { suggestReplacements, fitCheck } from "../model/replace";
import ProductModeler from "../ProductModeler";
import PhotoModeler from "../PhotoModeler";

const TABS = [["partner", "Parteneri"], ["library", "Bibliotecă"], ["mine", "Ale mele"], ["own", "Modelul meu"]];

const names = (clash) => clash.slice(0, 2).map((k) => FURNITURE[k]?.label || k).join(", ");

function Fit({ f }) {
  if (f.clash.length) return <span className="text-amber-700">Atinge {names(f.clash)}</span>;
  const sg = (v) => `${v > 0 ? "+" : ""}${v} cm`;
  const d = [f.dw && `${sg(f.dw)} lățime`, f.dd && `${sg(f.dd)} adâncime`].filter(Boolean);
  return <span className="text-emerald-700">Încape{d.length ? ` (${d.join(", ")})` : ""}</span>;
}

export default function ReplaceBox({ sel, ctx }) {
  const { id, products, library, model, modelRef, commit, canEdit, user } = ctx;
  const groups = useMemo(() => suggestReplacements(sel, { products, library, items: model.items || [] }),
    [sel, products, library, model.items]);
  const first = TABS.find(([k]) => groups[k]?.length)?.[0] || "own";
  const [tab, setTab] = useState(null);
  const cur = tab || first;
  const [busy, setBusy] = useState(false);
  const [modeler, setModeler] = useState(null); // "dims" | "photo"
  const fileRef = useRef(null);

  const apply = (c, msg = "Înlocuit") => {
    const m = modelRef.current;
    const it = m.items.find((x) => x.id === sel.id);
    if (!it) return;
    const f = fitCheck(m, it, c);
    commit({ ...m, items: m.items.map((x) => (x.id === it.id ? f.next : x)) });
    toast.success(`${msg}: ${c.label || "obiect"}${f.clash.length ? ` (atinge ${names(f.clash)})` : ""}. Ctrl+Z anulează.`);
  };

  const upload = async (file) => {
    if (!file) return;
    if (!/\.glb$/i.test(file.name)) { toast.error("Acceptăm modele .glb (exportă din SketchUp, Blender sau de la producător)."); return; }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await axios.post(`${API}/studio/projects/${id}/models`, fd);
      apply({ kind: sel.kind, w: sel.w, d: sel.d, h: sel.h, label: file.name.replace(/\.glb$/i, ""), model: r.data.model_url }, "Model propriu pus");
    } catch (e) {
      toast.error(errMsg(e, "Nu am putut urca modelul."));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const list = groups[cur] || [];
  return (
    <div className="mt-2 rounded border border-sky-200 bg-sky-50/40 p-2" data-testid="replace-box">
      <p className="mb-1 text-xs font-semibold text-slate-700">Înlocuiește cu…</p>
      <div className="mb-2 flex flex-wrap gap-1">
        {TABS.map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} data-testid={`replace-tab-${k}`}
            className={`rounded-full border px-2 py-0.5 text-[11px] ${cur === k ? "border-sky-500 bg-sky-100 text-sky-800" : "border-slate-200 bg-white text-slate-600"}`}>
            {l}{k !== "own" && groups[k]?.length ? ` (${groups[k].length})` : ""}
          </button>
        ))}
      </div>

      {cur !== "own" && (list.length ? (
        <div className="max-h-72 space-y-1 overflow-y-auto pr-0.5">
          {list.map((c) => {
            const f = fitCheck(model, sel, c);
            return (
              <div key={c.key} className="flex items-center gap-2 rounded border border-slate-200 bg-white p-1.5 text-[11px]" data-testid="replace-item">
                {c.image
                  ? <img src={c.image} alt="" className="h-10 w-10 flex-none rounded object-cover" />
                  : <span className="h-10 w-10 flex-none rounded" style={{ background: c.color || FURNITURE[c.kind]?.color || "#d4d4d8" }} />}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium" title={c.label}>{c.label}</p>
                  {c.partner && <p className="truncate text-slate-500">{c.partner}{c.price ? ` · de la ${c.price} ${c.currency}` : ""}</p>}
                  <p className="text-slate-400">{Math.round(c.w)}×{Math.round(c.d)}×{Math.round(c.h)} cm · <Fit f={f} /></p>
                  {c.url && <a className="text-sky-600 underline" href={c.url} target="_blank" rel="noreferrer">Vezi produsul</a>}
                </div>
                <button type="button" disabled={!canEdit} onClick={() => apply(c)} data-testid="replace-apply"
                  className="flex-none rounded bg-sky-600 px-2 py-1 text-[11px] text-white disabled:opacity-50">Pune</button>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-[11px] text-slate-500">
          {cur === "partner" ? "Încă nu avem produse de la parteneri pentru acest tip." : cur === "library" ? "Biblioteca nu are încă modele pentru acest tip." : "Produsele tale (modelate, din poză sau GLB) apar aici după ce le pui în proiect."}
          {" "}Încearcă „Modelul meu”.
        </p>
      ))}

      {cur === "own" && (
        <div className="space-y-1">
          <input ref={fileRef} type="file" accept=".glb,model/gltf-binary" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
          <button type="button" disabled={!canEdit || busy} onClick={() => fileRef.current?.click()} data-testid="replace-upload"
            className="flex w-full items-center justify-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs disabled:opacity-50">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} Urcă modelul tău 3D (.glb, max. 4 MB)
          </button>
          <button type="button" disabled={!canEdit} onClick={() => setModeler("dims")}
            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs disabled:opacity-50">Modelează pe dimensiuni</button>
          <button type="button" disabled={!canEdit} onClick={() => setModeler("photo")}
            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs disabled:opacity-50">Din poza produsului</button>
          <p className="text-[10px] text-slate-500">Modelul ia locul obiectului selectat, cu spatele în același loc. Dimensiunile le poți ajusta mai sus.</p>
        </div>
      )}

      {modeler === "dims" && <ProductModeler onClose={() => setModeler(null)} onPlace={(c) => { setModeler(null); apply(c, "Produs modelat pus"); }} />}
      {modeler === "photo" && (
        <PhotoModeler onClose={() => setModeler(null)} online={user?.role === "admin" ? {} : null}
          onPlace={(c) => { setModeler(null); apply(c, "Produs din poză pus"); }} />
      )}
    </div>
  );
}
