/**
 * „Din poză”: utilizatorul pune o poză (gresie, faianță, parchet, tapet…), studio-ul ghicește ce e,
 * cât de mare e placa și unde se pune, apoi o aplică pe perete / pardoseală / tavan dintr-un click.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ImagePlus, X, Wand2 } from "lucide-react";
import { uid } from "./studioLib";
import {
  KINDS, SURFACES, JOINERY, isJoinery, analyzePixels, makeCustomMaterial, makeSeamless, suggestTarget, repeatCm,
  customKey, applyMaterial, applyCount,
} from "./model/customMaterial";

const MAX = 1024; // latura maximă a pozei salvate (clară de aproape, dar proiectul rămâne ușor)
const Q = 0.8; // calitatea JPEG
const HEAVY = 4e6; // peste ~4 MB de poze în proiect avertizăm (salvarea și deschiderea încetinesc)
const SCOPES = [
  { id: "wall", label: "Peretele selectat", need: "wall" },
  { id: "room", label: "Camera selectată", need: "room" },
  { id: "type", label: "Toate camerele de același tip", need: "room" },
  { id: "all", label: "Toată casa" },
];
const JSCOPES = [
  { id: "one", label: "Doar asta", need: "opening" },
  { id: "kind", label: "Toate de același fel", need: "opening" },
  { id: "all", label: "Toate ușile și ferestrele" },
];

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve(img); URL.revokeObjectURL(url); };
    img.onerror = () => { reject(new Error("Nu pot citi poza.")); URL.revokeObjectURL(url); };
    img.src = url;
  });
}

/** Decupajul (în fracțiuni din poză) redus la cel mult MAX px. */
function cropCanvas(img, c) {
  const sx = c.x * img.naturalWidth, sy = c.y * img.naturalHeight;
  const sw = Math.max(8, c.w * img.naturalWidth), sh = Math.max(8, c.h * img.naturalHeight);
  const k = Math.min(1, MAX / Math.max(sw, sh));
  const cv = document.createElement("canvas");
  cv.width = Math.round(sw * k); cv.height = Math.round(sh * k);
  cv.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  return cv;
}

function statsOf(cv) {
  const k = Math.min(1, 256 / Math.max(cv.width, cv.height));
  const s = document.createElement("canvas");
  s.width = Math.max(8, Math.round(cv.width * k)); s.height = Math.max(8, Math.round(cv.height * k));
  const ctx = s.getContext("2d");
  ctx.drawImage(cv, 0, 0, s.width, s.height);
  return analyzePixels(ctx.getImageData(0, 0, s.width, s.height).data, s.width, s.height);
}

function encode(cv, seamless) {
  if (!seamless) return cv.toDataURL("image/jpeg", Q);
  const out = document.createElement("canvas");
  out.width = cv.width; out.height = cv.height;
  const ctx = out.getContext("2d");
  const d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height);
  d.data.set(makeSeamless(d.data, cv.width, cv.height));
  ctx.putImageData(d, 0, 0);
  return out.toDataURL("image/jpeg", Q);
}

const Chip = ({ on, children, ...p }) => (
  <button type="button" {...p} className={`rounded-full px-2.5 py-1 text-xs ${on ? "bg-sky-600 text-white" : "border bg-white hover:bg-slate-50"}`}>{children}</button>
);

export default function PhotoMaterialDialog({ modelRef, commit, selection, initialTarget = null, onClose, onDone }) {
  const model = modelRef.current;
  const [img, setImg] = useState(null);
  const [name, setName] = useState("");
  const [crop, setCrop] = useState({ x: 0, y: 0, w: 1, h: 1 });
  const [mat, setMat] = useState(null); // materialul propus, editabil
  const [target, setTarget] = useState(initialTarget);
  const [scope, setScope] = useState(null);
  const [seam, setSeam] = useState(true);
  const [err, setErr] = useState("");
  const [drag, setDrag] = useState(false);
  const boxRef = useRef(null);
  const dragFrom = useRef(null);
  const canvasRef = useRef(null);

  const room = selection?.type === "room" ? (model.rooms || []).find((r) => r.id === selection.id) : null;
  const wall = selection?.type === "wall" ? selection.id : null;
  const opening = selection?.type === "opening" ? (model.openings || []).find((o) => o.id === selection.id) : null;
  const surfaces = opening || isJoinery(initialTarget) ? [...SURFACES, ...JOINERY] : SURFACES;

  const pick = async (file) => {
    if (!file) return;
    if (!/^image\//.test(file.type)) { setErr("Alege o poză (JPG, PNG, WEBP)."); return; }
    setErr("");
    try {
      const im = await loadImage(file);
      setName(file.name || "");
      setCrop({ x: 0, y: 0, w: 1, h: 1 });
      setImg(im);
    } catch (e) { setErr(e.message); }
  };

  // lipire din clipboard (Ctrl+V cu o poză copiată din magazinul online)
  useEffect(() => {
    const onPaste = (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith("image/")); if (f) pick(f); };
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("paste", onPaste);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("paste", onPaste); window.removeEventListener("keydown", onKey); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // analiza: la fiecare poză / decupaj nou
  useEffect(() => {
    if (!img) return;
    const cv = cropCanvas(img, crop);
    canvasRef.current = cv;
    const st = statsOf(cv);
    setMat((prev) => {
      const fresh = makeCustomMaterial({ id: prev?.id || uid(), name, stats: st });
      const kind = prev?.userKind ? prev.kind : fresh.kind;
      const m = prev?.userKind ? { ...makeCustomMaterial({ id: fresh.id, name, stats: st, kind }), userKind: true } : fresh;
      if (!prev) { setTarget((t) => t || suggestTarget(m.kind, selection, room)); setSeam(m.seamless); }
      return m;
    });
  }, [img, crop]); // eslint-disable-line react-hooks/exhaustive-deps

  const src = useMemo(() => (mat && canvasRef.current ? encode(canvasRef.current, seam && mat.seamless) : ""), [mat?.id, mat?.kind, crop, seam, img]); // eslint-disable-line react-hooks/exhaustive-deps

  const setKind = (kind) => {
    const k = KINDS[kind];
    setMat((m) => ({ ...m, kind, userKind: true, tw: k.tw, th: k.th, gloss: k.gloss, seamless: k.seamless,
      nx: k.seamless ? 1 : Math.max(1, m.nx), ny: k.seamless ? 1 : Math.max(1, m.ny), targets: k.targets }));
    setSeam(k.seamless);
    if (!isJoinery(target) && !k.targets.includes(target)) setTarget(suggestTarget(kind, selection, room));
  };

  const jt = isJoinery(target);
  const used = (model.materials || []).reduce((a, m) => a + (m.src?.length || 0), 0) + (src?.length || 0);
  const heavy = used > HEAVY;
  const scopes = jt
    ? JSCOPES.filter((s) => !s.need || opening).map((s) => (s.id === "kind" && opening ? { ...s, label: opening.kind === "door" || target === "leaf" ? "Toate ușile" : "Toate ferestrele" } : s))
    : SCOPES.filter((s) => (s.need === "wall" ? wall && target === "wall" : s.need === "room" ? !!room : true));
  const sc = scopes.some((s) => s.id === scope) ? scope : scopes[0]?.id;
  const opts = { target, scope: sc, room, wall, side: selection?.side || null, opening: opening?.id || null };
  const count = target && sc ? applyCount(model, opts) : 0;

  const save = (alsoBrush) => {
    if (!mat || !src) return;
    const { userKind, confidence, reason, ...clean } = mat; // eslint-disable-line no-unused-vars
    const targets = [...new Set([...(KINDS[mat.kind].targets || []), target].filter(Boolean))];
    const cm = { ...clean, src, label: (mat.label || "").trim() || `${KINDS[mat.kind].label} din poză`, targets };
    const key = customKey(cm.id);
    let next = { ...modelRef.current, materials: [...(modelRef.current.materials || []), cm] };
    if (target && sc && count) next = applyMaterial(next, { ...opts, key });
    commit(next);
    onDone?.({ key, target, count: target && sc ? count : 0, brush: alsoBrush });
    onClose();
  };

  // decupare: tragi un dreptunghi peste poză
  const rel = (e) => {
    const b = boxRef.current.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (e.clientY - b.top) / b.height))];
  };
  const [live, setLive] = useState(null);
  const onDown = (e) => { e.preventDefault(); dragFrom.current = rel(e); setLive({ x: dragFrom.current[0], y: dragFrom.current[1], w: 0, h: 0 }); };
  const onMove = (e) => {
    if (!dragFrom.current) return;
    const [x0, y0] = dragFrom.current, [x1, y1] = rel(e);
    setLive({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) });
  };
  const onUp = () => {
    if (live && live.w > 0.05 && live.h > 0.05) setCrop(live);
    dragFrom.current = null; setLive(null);
  };
  const shown = live || crop;

  const tiles = mat && !KINDS[mat.kind].seamless;
  const rep = mat ? repeatCm(mat) : { w: 100, h: 100 };
  const k = mat ? KINDS[mat.kind] : null;
  const pct = (v) => Math.round(v * 100);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3" role="dialog" aria-modal="true" data-testid="studio-photo-material">
      <div className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b px-4 py-2.5">
          <h2 className="text-sm font-semibold">Material din poză</h2>
          <button type="button" onClick={onClose} aria-label="Închide" className="rounded p-1 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>

        {!img ? (
          <label
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
            className={`m-4 flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed p-10 text-center ${drag ? "border-sky-500 bg-sky-50" : "border-slate-300"}`}>
            <ImagePlus className="h-8 w-8 text-slate-400" />
            <span className="text-sm font-medium">Trage aici poza cu gresia, faianța, parchetul sau tapetul</span>
            <span className="text-xs text-slate-500">sau apasă ca s-o alegi · merge și Ctrl+V cu o poză copiată din magazin</span>
            <span className="text-xs text-slate-400">Cel mai bine: poză dreaptă, de sus, cu 1–4 plăci întregi și lumină egală.</span>
            <input type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} data-testid="photo-material-file" />
            {err && <span className="text-xs text-red-600">{err}</span>}
          </label>
        ) : (
          <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-4 md:grid-cols-2">
            <div className="space-y-2">
              <p className="text-xs text-slate-500">Trage cu mouse-ul peste poză ca să păstrezi doar materialul (fără mobilă, umbre sau margini).</p>
              <div ref={boxRef} className="relative cursor-crosshair select-none overflow-hidden rounded border"
                onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp}>
                <img src={img.src} alt="" className="block w-full" draggable={false} />
                <div className="pointer-events-none absolute border-2 border-sky-500 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]"
                  style={{ left: `${pct(shown.x)}%`, top: `${pct(shown.y)}%`, width: `${pct(shown.w)}%`, height: `${pct(shown.h)}%` }} />
              </div>
              <div className="flex gap-2 text-xs">
                <button type="button" className="rounded border px-2 py-1" onClick={() => setCrop({ x: 0, y: 0, w: 1, h: 1 })}>Toată poza</button>
                <label className="cursor-pointer rounded border px-2 py-1">Altă poză<input type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} /></label>
              </div>
              <p className="text-xs font-medium text-slate-600">Cum arată pe 2 × 2 m</p>
              <div className="aspect-square w-full max-w-[220px] rounded border" data-testid="photo-material-preview"
                style={{ backgroundImage: src ? `url(${src})` : undefined, backgroundColor: mat?.color, backgroundSize: `${(rep.w / 200) * 100}% ${(rep.h / 200) * 100}%` }} />
            </div>

            {mat && (
              <div className="space-y-3 text-xs">
                <div className="flex items-start gap-2 rounded bg-sky-50 p-2 text-sky-900">
                  <Wand2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    {mat.userKind ? "Ai ales" : "Pare"} <b>{k.label.toLowerCase()}</b>
                    {tiles && <> cu plăci de <b>{mat.tw}×{mat.th} cm</b></>}
                    {target && <> → <b>{surfaces.find((s) => s.id === target)?.label.toLowerCase()}</b></>}.
                    {!mat.userKind && mat.confidence < 0.6 && " Nu sunt sigur, alege tipul de mai jos dacă nu e corect."}
                  </span>
                </div>

                <label className="block">
                  <span className="font-medium text-slate-600">Nume</span>
                  <input className="mt-1 w-full rounded border px-2 py-1" value={mat.label} onChange={(e) => setMat({ ...mat, label: e.target.value })} />
                </label>

                <div>
                  <p className="mb-1 font-medium text-slate-600">Ce este</p>
                  <div className="flex flex-wrap gap-1">
                    {Object.entries(KINDS).map(([id, x]) => <Chip key={id} on={mat.kind === id} onClick={() => setKind(id)}>{x.label}</Chip>)}
                  </div>
                </div>

                {tiles ? (
                  <div className="grid grid-cols-2 gap-2">
                    <label>Placa, lățime (cm)<input type="number" min="5" className="mt-1 w-full rounded border px-2 py-1" value={mat.tw} onChange={(e) => setMat({ ...mat, tw: Math.max(5, +e.target.value || 5) })} /></label>
                    <label>Placa, înălțime (cm)<input type="number" min="5" className="mt-1 w-full rounded border px-2 py-1" value={mat.th} onChange={(e) => setMat({ ...mat, th: Math.max(5, +e.target.value || 5) })} /></label>
                    <label>Plăci în poză, pe lățime<input type="number" min="1" max="20" className="mt-1 w-full rounded border px-2 py-1" value={mat.nx} onChange={(e) => setMat({ ...mat, nx: Math.min(20, Math.max(1, +e.target.value || 1)) })} /></label>
                    <label>Plăci în poză, pe înălțime<input type="number" min="1" max="20" className="mt-1 w-full rounded border px-2 py-1" value={mat.ny} onChange={(e) => setMat({ ...mat, ny: Math.min(20, Math.max(1, +e.target.value || 1)) })} /></label>
                    <label className="col-span-2 flex items-center gap-2">
                      <input type="checkbox" checked={!!mat.joint} onChange={(e) => setMat({ ...mat, joint: e.target.checked ? { mm: 3, color: "#d6d2ca" } : null })} />
                      Desenează rostul (dacă poza n-are rosturi)
                      {mat.joint && <>
                        <input type="number" min="1" max="15" className="w-14 rounded border px-1 py-0.5" value={mat.joint.mm} onChange={(e) => setMat({ ...mat, joint: { ...mat.joint, mm: Math.max(1, +e.target.value || 1) } })} /> mm
                        <input type="color" value={mat.joint.color} onChange={(e) => setMat({ ...mat, joint: { ...mat.joint, color: e.target.value } })} />
                      </>}
                    </label>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <label className="block">O poză acoperă (cm)
                      <input type="number" min="10" className="ml-2 w-20 rounded border px-2 py-1" value={mat.tw} onChange={(e) => { const v = Math.max(10, +e.target.value || 10); setMat({ ...mat, tw: v, th: v }); }} />
                    </label>
                    <label className="flex items-center gap-2"><input type="checkbox" checked={seam} onChange={(e) => setSeam(e.target.checked)} /> Îmbină marginile (nu se vede unde se repetă)</label>
                  </div>
                )}

                <label className="block">Luciu: {mat.gloss < 0.3 ? "mat" : mat.gloss < 0.65 ? "satinat" : "lucios"}
                  <input type="range" min="0" max="1" step="0.05" className="w-full" value={mat.gloss} onChange={(e) => setMat({ ...mat, gloss: +e.target.value })} />
                </label>

                <div>
                  <p className="mb-1 font-medium text-slate-600">Pe ce o pui</p>
                  <div className="flex flex-wrap gap-1">
                    {surfaces.map((s) => <Chip key={s.id} on={target === s.id} onClick={() => setTarget(s.id)}>{s.label}{k.targets[0] === s.id ? " ★" : ""}</Chip>)}
                    <Chip on={!target} onClick={() => setTarget(null)}>Doar în paletă</Chip>
                  </div>
                </div>

                {target && (
                  <div>
                    <p className="mb-1 font-medium text-slate-600">Unde</p>
                    <div className="flex flex-wrap gap-1">
                      {scopes.map((s) => <Chip key={s.id} on={sc === s.id} onClick={() => setScope(s.id)}>{s.label}</Chip>)}
                    </div>
                    {jt ? (!opening && <p className="mt-1 text-slate-400">Selectează o ușă sau o fereastră înainte, ca s-o pui doar acolo.</p>)
                      : (!room && !wall && <p className="mt-1 text-slate-400">Selectează o cameră sau un perete înainte, ca s-o pui doar acolo.</p>)}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {img && mat && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-2.5">
            {heavy && <span className="mr-auto text-[11px] text-amber-700">Proiectul are multe poze ({(used / 1e6).toFixed(1)} MB). Șterge din cele nefolosite ca să se deschidă repede.</span>}
            {!jt && <button type="button" className="rounded border px-3 py-1.5 text-xs" onClick={() => save(true)} data-testid="photo-material-brush">Salvează și pictez eu</button>}
            <button type="button" className="rounded bg-sky-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50" onClick={() => save(false)}
              disabled={!src} data-testid="photo-material-apply">
              {target && count ? `Aplică pe ${jt ? (count === 1 ? "o ușă/fereastră" : `${count} uși/ferestre`) : count === 1 ? "o suprafață" : `${count} suprafețe`}` : "Salvează în paletă"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
