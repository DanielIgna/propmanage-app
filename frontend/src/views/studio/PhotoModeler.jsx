"use client";
// Din poză în 3D. Varianta gratuită: silueta din poză (fundal uniform) extrudată sau rotită, cu poza pe față,
// calculată în browser. Varianta online (doar admin, dacă e configurată): model texturat complet, generat pe server.
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { Canvas } from "@react-three/fiber";
import { Bounds, OrbitControls, ContactShadows, Environment, Lightformer, useGLTF } from "@react-three/drei";
import { Download, ImagePlus, Loader2, Sparkles, X } from "lucide-react";
import PhotoBody, { exportGLB } from "./PhotoBody";
import { PHOTO_MODES, analyzePhoto, autoTolerance, photoSpec } from "./model/photoModel";

const ax = axios.create({ baseURL: process.env.NEXT_PUBLIC_BACKEND_URL, withCredentials: true });
const ANALYZE_EDGE = 640;

async function loadImage(src) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = src;
  await img.decode();
  return img;
}

function jpeg(img, sx, sy, sw, sh, maxEdge, q = 0.82) {
  const k = Math.min(1, maxEdge / Math.max(sw, sh));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(sw * k));
  c.height = Math.max(1, Math.round(sh * k));
  c.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", q);
}

/** Analizează poza (sensibilitate automată când `tolerance` e null); textura e decupată exact pe obiect (UV 0..1 = cutia obiectului). */
function processImage(img, tolerance) {
  const nw = img.naturalWidth, nh = img.naturalHeight;
  const k = Math.min(1, ANALYZE_EDGE / Math.max(nw, nh));
  const w = Math.max(1, Math.round(nw * k)), h = Math.max(1, Math.round(nh * k));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h);
  const data = g.getImageData(0, 0, w, h).data;
  const t = tolerance ?? autoTolerance(data, w, h);
  const a = analyzePhoto(data, w, h, { tolerance: t });
  if (!a) return null;
  const sx = a.bbox.x0 / k, sy = a.bbox.y0 / k, sw = a.bbox.w / k, sh = a.bbox.h / k;
  return { ...a, tolerance: t, texHi: jpeg(img, sx, sy, sw, sh, 1024, 0.88), texLo: jpeg(img, sx, sy, sw, sh, 384, 0.8) };
}

function Num({ label, value, onChange }) {
  return (
    <label className="block text-[11px] text-slate-600">
      {label}
      <input type="number" min={1} max={2000} value={value} onChange={(e) => onChange(Math.max(1, Math.min(2000, Number(e.target.value) || 1)))}
        className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs" />
    </label>
  );
}

function OnlineModel({ url }) {
  const { scene } = useGLTF(url);
  return <primitive object={scene} />;
}

/**
 * Props: onClose; onPlace(item) pentru plan (opțional); onSaveGlb(blob) pentru catalog (opțional);
 * initial { image, w, d, h, name }; online { productId } activează generarea online (admin).
 */
export default function PhotoModeler({ onClose, onPlace, onSaveGlb, initial = {}, online = null }) {
  const [img, setImg] = useState(null);
  const [err, setErr] = useState(null);
  const [tolerance, setTolerance] = useState(null); // null = automat
  const [mode, setMode] = useState("frontal");
  const [dims, setDims] = useState({ w: initial.w || 80, d: initial.d || 80, h: initial.h || 80 });
  const [name, setName] = useState(initial.name || "");
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const [job, setJob] = useState(null); // { id, status, progress, model_url }
  const bodyRef = useRef(null);
  const fileRef = useRef(null);
  const hasInitialDims = !!(initial.w && initial.h);

  const analysis = useMemo(() => {
    if (!img) return null;
    try {
      return processImage(img, tolerance);
    } catch {
      return { error: "Poza vine de pe alt site și nu poate fi citită. Salveaz-o și încarc-o de pe calculator." };
    }
  }, [img, tolerance]);

  // proporțiile din poză, dacă nu avem dimensiunile produsului
  useEffect(() => {
    if (!analysis?.aspect || hasInitialDims) return;
    setDims((cur) => {
      if (mode === "profil") return { ...cur, h: Math.round(cur.d / analysis.aspect) };
      if (mode === "rotatie") return { ...cur, d: cur.w, h: Math.round(cur.w / analysis.aspect) };
      return { ...cur, h: Math.round(cur.w / analysis.aspect) };
    });
  }, [analysis, mode, hasInitialDims]);

  useEffect(() => {
    if (!initial.image) return;
    loadImage(initial.image).then(setImg).catch(() => setErr("Nu am putut încărca poza produsului."));
  }, [initial.image]);

  const pick = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setErr(null); setJob(null);
    const url = URL.createObjectURL(f);
    try { setImg(await loadImage(url)); setTolerance(null); } catch { setErr("Fișierul nu e o imagine validă."); }
  };

  const ok = analysis && !analysis.error;
  const spec = useMemo(() => (ok ? photoSpec({ mode, analysis, tex: analysis.texHi, color: analysis.color, name }) : null), [ok, mode, analysis, name]);
  const maxDim = Math.max(dims.w, dims.d, dims.h) / 100;
  const showOnline = job?.status === "SUCCEEDED" && job.model_url;

  const place = () => {
    if (showOnline) {
      onPlace({ kind: "box", w: dims.w, d: dims.d, h: dims.h, color: "#d4d4d8", label: name || "Produs din poză", model: job.model_url });
    } else {
      onPlace({ kind: "custom", spec: { ...spec, tex: analysis.texLo }, w: dims.w, d: dims.d, h: dims.h, color: analysis.color,
        label: `${name || "Produs din poză"} ${dims.w}×${dims.d}×${dims.h}` });
    }
    onClose();
  };

  const glbBlob = async () => new Blob([await exportGLB(bodyRef.current)], { type: "model/gltf-binary" });
  const download = async () => {
    setBusy("glb");
    try {
      const blob = await glbBlob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${(name || "produs").replace(/[^\w-]+/g, "_").slice(0, 40)}.glb`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e2) { setMsg(e2?.message || "Exportul a eșuat."); } finally { setBusy(null); }
  };
  const save = async () => {
    setBusy("save"); setMsg(null);
    try { await onSaveGlb(await glbBlob()); setMsg("Model salvat la produs."); } catch (e2) {
      setMsg(e2?.response?.data?.detail || e2?.message || "Nu am putut salva modelul.");
    } finally { setBusy(null); }
  };

  // varianta online: pornește și urmărește lucrarea
  const startOnline = async () => {
    setBusy("online"); setMsg(null);
    try {
      const image = jpeg(img, 0, 0, img.naturalWidth, img.naturalHeight, 1024, 0.9);
      const r = await ax.post("/api/studio/photo3d", { image, name: name || null });
      setJob({ id: r.data.task_id, status: "PENDING", progress: 0 });
    } catch (e2) {
      setMsg(e2?.response?.data?.detail || "Serviciul online nu răspunde.");
    } finally { setBusy(null); }
  };
  useEffect(() => {
    if (!job?.id || ["SUCCEEDED", "FAILED", "CANCELED"].includes(job.status)) return undefined;
    const t = setTimeout(async () => {
      try {
        const q = online?.productId ? `?product_id=${online.productId}` : "";
        const r = await ax.get(`/api/studio/photo3d/${job.id}${q}`);
        setJob({ id: job.id, ...r.data });
        if (r.data.status === "SUCCEEDED" && online?.productId) { setMsg("Modelul online a fost salvat la produs."); online.onSaved?.(r.data.model_url); }
        if (r.data.status === "FAILED") setMsg(r.data.error || "Generarea online a eșuat.");
      } catch (e2) {
        setJob((j) => ({ ...j, status: "FAILED" }));
        setMsg(e2?.response?.data?.detail || "Nu am putut verifica lucrarea online.");
      }
    }, 5000);
    return () => clearTimeout(t);
  }, [job, online?.productId]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3" role="dialog" aria-modal="true" aria-label="Produs 3D din poză">
      <div className="flex h-[min(680px,95vh)] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white text-slate-900 shadow-2xl md:flex-row">
        <div className="relative min-h-[260px] flex-1 bg-gradient-to-b from-slate-100 to-slate-200">
          {spec || showOnline ? (
            <Canvas shadows dpr={[1, 2]} gl={{ preserveDrawingBuffer: false }} camera={{ position: [maxDim * 1.2, maxDim * 0.8, maxDim * 1.8], fov: 35 }}>
              <ambientLight intensity={0.4} />
              <directionalLight position={[2, 4, 5]} intensity={1.5} castShadow shadow-mapSize={[2048, 2048]} />
              <Environment resolution={256}>
                <Lightformer form="rect" intensity={2} position={[0, 3, 4]} scale={[6, 3, 1]} />
                <Lightformer form="rect" intensity={1} position={[-4, 2, -2]} scale={[3, 3, 1]} />
                <Lightformer form="rect" intensity={0.8} position={[4, 2, 0]} scale={[3, 3, 1]} />
              </Environment>
              <Bounds key={`${mode}-${showOnline ? "o" : "f"}`} fit clip observe margin={1.4}>
                {showOnline
                  ? <Suspense fallback={null}><OnlineModel url={`${process.env.NEXT_PUBLIC_BACKEND_URL || ""}${job.model_url}`} /></Suspense>
                  : <PhotoBody ref={bodyRef} spec={spec} w={dims.w} d={dims.d} h={dims.h} />}
              </Bounds>
              <ContactShadows position={[0, 0.001, 0]} opacity={0.45} scale={maxDim * 4} blur={2.4} far={maxDim * 1.5} />
              <OrbitControls minDistance={0.3} maxDistance={maxDim * 6} maxPolarAngle={Math.PI / 2 - 0.02} makeDefault />
            </Canvas>
          ) : (
            <button type="button" onClick={() => fileRef.current?.click()}
              className="flex h-full w-full flex-col items-center justify-center gap-2 text-slate-500 hover:text-sky-700">
              <ImagePlus className="h-10 w-10" />
              <span className="text-sm font-medium">Alege o poză a produsului</span>
              <span className="max-w-xs text-center text-xs">Cel mai bine iese pe fundal alb sau uniform, produsul întreg, fotografiat drept din față (sau din lateral).</span>
            </button>
          )}
          {(err || analysis?.error) && <p className="absolute inset-x-3 top-3 rounded bg-rose-50 px-3 py-2 text-xs text-rose-700">{err || analysis.error}</p>}
          {img && !ok && !analysis?.error && <p className="absolute inset-x-3 top-3 rounded bg-amber-50 px-3 py-2 text-xs text-amber-800">Nu am găsit produsul în poză. Mărește sensibilitatea sau folosește o poză pe fundal uniform.</p>}
        </div>
        <div className="flex w-full flex-col md:w-80">
          <div className="flex items-center justify-between border-b px-4 py-2.5">
            <h3 className="text-sm font-semibold">Produs 3D din poză</h3>
            <button type="button" onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-100" aria-label="Închide"><X className="h-4 w-4" /></button>
          </div>
          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3">
            <div className="flex items-center gap-2">
              {ok && <svg viewBox="0 0 1 1" className="h-14 w-14 shrink-0 rounded border bg-slate-50" aria-label="Silueta găsită">
                <polygon points={analysis.outline.map(([x, y]) => `${x},${1 - y}`).join(" ")} fill={analysis.color} stroke="#0284c7" strokeWidth="0.01" />
              </svg>}
              <button type="button" onClick={() => fileRef.current?.click()} className="flex-1 rounded border border-slate-300 px-3 py-2 text-xs hover:bg-slate-50">
                {img ? "Altă poză" : "Alege poza"}
              </button>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={pick} data-testid="photo-input" />
            </div>
            <label className="block text-[11px] text-slate-600">
              <span className="flex items-center justify-between gap-2">
                <span>Sensibilitate fundal</span>
                <span className="flex items-center gap-2">
                  {tolerance !== null && (
                    <button type="button" onClick={() => setTolerance(null)} className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px] hover:bg-slate-50" data-testid="photo-tol-auto">Automat</button>
                  )}
                  <span className="font-medium text-slate-800">
                    {tolerance ?? analysis?.tolerance ?? "–"}{tolerance === null && <span className="ml-1 font-normal text-slate-500">automat</span>}
                  </span>
                </span>
              </span>
              <input type="range" min={8} max={90} value={tolerance ?? analysis?.tolerance ?? 38} onChange={(e) => setTolerance(Number(e.target.value))} className="w-full accent-sky-600" />
            </label>
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Cum e fotografiat</p>
              {Object.entries(PHOTO_MODES).map(([k, m]) => (
                <button key={k} type="button" onClick={() => setMode(k)} disabled={showOnline}
                  className={`block w-full rounded border px-2 py-1.5 text-left text-xs ${mode === k ? "border-sky-500 bg-sky-50 text-sky-800" : "border-slate-200 hover:bg-slate-50"}`}>
                  <span className="font-medium">{m.label}</span><span className="block text-[10px] text-slate-500">{m.hint}</span>
                </button>
              ))}
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Dimensiuni reale (cm)</p>
              <div className="grid grid-cols-3 gap-1.5">
                <Num label="Lățime" value={dims.w} onChange={(w) => setDims({ ...dims, w })} />
                <Num label="Adâncime" value={dims.d} onChange={(d) => setDims({ ...dims, d })} />
                <Num label="Înălțime" value={dims.h} onChange={(h) => setDims({ ...dims, h })} />
              </div>
            </div>
            <label className="block text-[11px] text-slate-600">Nume
              <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs" placeholder="ex. Fotoliu Standard" />
            </label>
            {online && img && (
              <div className="rounded-lg border border-violet-200 bg-violet-50/60 p-2.5">
                <button type="button" onClick={startOnline} disabled={!!busy || (job && !["SUCCEEDED", "FAILED", "CANCELED"].includes(job.status))}
                  className="flex w-full items-center justify-center gap-1.5 rounded bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-700 disabled:opacity-50">
                  {busy === "online" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} Generează online (model complet)
                </button>
                {job && <p className="mt-1.5 text-[11px] text-violet-800">
                  {job.status === "SUCCEEDED" ? "Gata, vezi previzualizarea." : job.status === "FAILED" ? "Eșuat." : `În lucru… ${job.progress || 0}%`}
                </p>}
              </div>
            )}
            {msg && <p className="text-xs text-slate-600">{msg}</p>}
          </div>
          <div className="flex flex-wrap gap-2 border-t px-4 py-3">
            <button type="button" onClick={download} disabled={!ok || !!busy || showOnline} title="Descarcă modelul GLB"
              className="rounded border border-slate-300 px-3 py-2 text-xs hover:bg-slate-50 disabled:opacity-50">
              {busy === "glb" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            </button>
            {onSaveGlb && !showOnline && (
              <button type="button" onClick={save} disabled={!ok || !!busy} className="flex-1 rounded bg-slate-800 px-3 py-2 text-xs font-medium text-white disabled:opacity-50">
                {busy === "save" ? "Se salvează…" : "Salvează la produs"}
              </button>
            )}
            {onPlace && (
              <button type="button" onClick={place} disabled={!ok && !showOnline} className="flex-1 rounded bg-sky-600 px-3 py-2 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-50">Plasează în plan</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
