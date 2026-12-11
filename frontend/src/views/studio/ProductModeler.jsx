"use client";
// Modelator de produse (Pro): tip + dimensiuni + parametri + finisaje, cu previzualizare 3D live.
import { useMemo, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Bounds, OrbitControls, ContactShadows, Environment, Lightformer } from "@react-three/drei";
import { X } from "lucide-react";
import ProductBody from "./ProductBody";
import { PRODUCT_TYPES, FINISHES, FABRICS, METALS, normalizeSpec, productLabel, productColor } from "./model/productBuilder";

const UPHOLSTERED = ["canapea", "pat"];

function Swatches({ label, options, value, onChange }) {
  return (
    <div>
      <p className="mb-1 text-[11px] font-medium text-slate-600">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {Object.entries(options).map(([k, o]) => (
          <button key={k} type="button" title={o.label} onClick={() => onChange(k)}
            className={`h-7 w-7 rounded-full border ${value === k ? "ring-2 ring-sky-500 ring-offset-1" : "border-slate-300"}`}
            style={{ background: o.color }} aria-label={o.label} />
        ))}
      </div>
    </div>
  );
}

function Num({ label, value, min, max, step = 1, onChange }) {
  return (
    <label className="block text-[11px] text-slate-600">
      <span className="flex justify-between"><span>{label}</span><span className="font-medium text-slate-800">{value}</span></span>
      <input type="range" className="w-full accent-sky-600" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export default function ProductModeler({ onClose, onPlace }) {
  const [type, setType] = useState("dulap");
  const [dims, setDims] = useState(PRODUCT_TYPES.dulap.dims);
  const [params, setParams] = useState({});
  const [finish, setFinish] = useState("stejar");
  const [front, setFront] = useState("stejar");
  const [fabric, setFabric] = useState("bej");
  const [metal, setMetal] = useState("negru");
  const spec = useMemo(() => normalizeSpec({ type, params, finish, front, fabric, metal }), [type, params, finish, front, fabric, metal]);
  const def = PRODUCT_TYPES[type];
  const maxDim = Math.max(dims.w, dims.d, dims.h) / 100;

  const pickType = (t) => { setType(t); setDims(PRODUCT_TYPES[t].dims); setParams({}); };
  const place = () => {
    onPlace({ kind: "custom", spec, w: dims.w, d: dims.d, h: dims.h, color: productColor(spec), label: productLabel(spec, dims.w, dims.d, dims.h) });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3" role="dialog" aria-modal="true" aria-label="Modelator de produse">
      <div className="flex h-[min(680px,95vh)] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white text-slate-900 shadow-2xl md:flex-row">
        <div className="relative min-h-[260px] flex-1 bg-gradient-to-b from-slate-100 to-slate-200">
          <Canvas shadows dpr={[1, 2]} camera={{ position: [maxDim * 1.3, maxDim * 0.9, maxDim * 1.7], fov: 35 }}>
            <ambientLight intensity={0.35} />
            <directionalLight position={[3, 5, 4]} intensity={1.6} castShadow shadow-mapSize={[2048, 2048]} />
            <Environment resolution={256}>
              <Lightformer form="rect" intensity={2} position={[0, 4, 3]} scale={[6, 3, 1]} />
              <Lightformer form="rect" intensity={1} position={[-4, 2, -2]} scale={[3, 3, 1]} />
              <Lightformer form="rect" intensity={0.8} position={[4, 2, 0]} scale={[3, 3, 1]} />
            </Environment>
            <Bounds key={type} fit clip observe margin={1.5}>
              <ProductBody spec={spec} w={dims.w} d={dims.d} h={dims.h} />
            </Bounds>
            <ContactShadows position={[0, 0.001, 0]} opacity={0.45} scale={maxDim * 4} blur={2.4} far={maxDim * 1.5} />
            <OrbitControls minDistance={0.5} maxDistance={maxDim * 5} maxPolarAngle={Math.PI / 2 - 0.02} makeDefault />
          </Canvas>
          <p className="pointer-events-none absolute bottom-2 left-3 text-xs text-slate-500">{productLabel(spec, dims.w, dims.d, dims.h)} cm</p>
        </div>
        <div className="flex w-full flex-col md:w-80">
          <div className="flex items-center justify-between border-b px-4 py-2.5">
            <h3 className="text-sm font-semibold">Modelator de produse</h3>
            <button type="button" onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-100" aria-label="Închide"><X className="h-4 w-4" /></button>
          </div>
          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3">
            <div className="grid grid-cols-2 gap-1.5">
              {Object.entries(PRODUCT_TYPES).map(([k, t]) => (
                <button key={k} type="button" onClick={() => pickType(k)}
                  className={`rounded border px-2 py-1.5 text-left text-xs ${type === k ? "border-sky-500 bg-sky-50 font-medium text-sky-800" : "border-slate-200 hover:bg-slate-50"}`}>{t.label}</button>
              ))}
            </div>
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Dimensiuni (cm)</p>
              <Num label="Lățime" value={dims.w} min={30} max={type === "bucatarie" ? 600 : 400} step={5} onChange={(w) => setDims({ ...dims, w })} />
              <Num label="Adâncime" value={dims.d} min={25} max={type === "pat" ? 240 : 150} step={5} onChange={(d) => setDims({ ...dims, d })} />
              <Num label="Înălțime" value={dims.h} min={30} max={280} step={5} onChange={(h) => setDims({ ...dims, h })} />
            </div>
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Construcție</p>
              {def.params.map((p) => (
                <Num key={p.key} label={p.label} value={spec.params[p.key]} min={p.min} max={p.max} step={p.step}
                  onChange={(v) => setParams({ ...params, [p.key]: v })} />
              ))}
            </div>
            <div className="space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Finisaje</p>
              <Swatches label="Corp" options={FINISHES} value={finish} onChange={setFinish} />
              {!UPHOLSTERED.includes(type) && type !== "masa" && <Swatches label="Fronturi" options={FINISHES} value={front} onChange={setFront} />}
              {UPHOLSTERED.includes(type) && <Swatches label="Tapițerie" options={FABRICS} value={fabric} onChange={setFabric} />}
              <Swatches label="Metal (mânere, picioare)" options={METALS} value={metal} onChange={setMetal} />
            </div>
          </div>
          <div className="flex gap-2 border-t px-4 py-3">
            <button type="button" onClick={onClose} className="flex-1 rounded border border-slate-300 px-3 py-2 text-xs hover:bg-slate-50">Renunță</button>
            <button type="button" onClick={place} className="flex-1 rounded bg-sky-600 px-3 py-2 text-xs font-medium text-white hover:bg-sky-700">Plasează în plan</button>
          </div>
        </div>
      </div>
    </div>
  );
}
