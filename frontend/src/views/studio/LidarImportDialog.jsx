/**
 * „Importă scanare LiDAR”: fișierul exportat de o aplicație cu scanare RoomPlan (iPhone/iPad Pro) → plan curățat
 * (pereți pe axe, colțuri închise, pereții dubli contopiți), cu uși, ferestre, camere și mobilier. Ctrl+Z anulează.
 */
import { useMemo, useState } from "react";
import { ScanLine, X } from "lucide-react";
import { FURNITURE, uid } from "./studioLib";
import { parseRoomPlan, scanToStudio, applyLidar } from "./model/lidar";

/** Caută un .json într-o arhivă zip/usdz (intrări stocate sau comprimate). */
async function jsonFromZip(buf) {
  const v = new DataView(buf), dec = new TextDecoder();
  let p = 0;
  while (p + 30 <= buf.byteLength && v.getUint32(p, true) === 0x04034b50) {
    const method = v.getUint16(p + 8, true), size = v.getUint32(p + 18, true);
    const nl = v.getUint16(p + 26, true), xl = v.getUint16(p + 28, true);
    const name = dec.decode(new Uint8Array(buf, p + 30, nl)), start = p + 30 + nl + xl;
    const data = new Uint8Array(buf, start, size);
    if (/\.json$/i.test(name)) {
      if (method === 0) return dec.decode(data);
      if (method === 8 && typeof DecompressionStream !== "undefined") {
        const s = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
        return await new Response(s).text();
      }
    }
    if (!size) break; // dimensiune în descriptorul de la final: nu putem sări mai departe
    p = start + size;
  }
  return null;
}

async function readScan(file) {
  if (/\.json$/i.test(file.name)) return parseRoomPlan(await file.text());
  const text = await jsonFromZip(await file.arrayBuffer());
  if (text) return parseRoomPlan(text);
  throw new Error("Fișierul .usdz nu conține datele camerei în format citibil. Exportă scanarea ca JSON (RoomPlan) din aplicația de scanare și încarcă fișierul .json.");
}

function Preview({ scan }) {
  const xs = scan.walls.flatMap((w) => [w.x1, w.x2]), ys = scan.walls.flatMap((w) => [w.y1, w.y2]);
  const x0 = Math.min(...xs) - 40, y0 = Math.min(...ys) - 40, W = Math.max(...xs) - x0 + 40, H = Math.max(...ys) - y0 + 40;
  const byId = Object.fromEntries(scan.walls.map((w) => [w.id, w]));
  return (
    <svg viewBox={`${x0} ${y0} ${W} ${H}`} className="h-56 w-full rounded border bg-slate-50" data-testid="lidar-preview">
      {scan.rooms.map((r, i) => <polygon key={i} points={r.points.map((p) => p.join(",")).join(" ")} fill="#ede9fe" opacity="0.7" />)}
      {scan.items.map((it, i) => (
        <rect key={i} x={it.x - it.w / 2} y={it.y - it.d / 2} width={it.w} height={it.d} fill="#cbd5e1" stroke="#64748b" strokeWidth="2"
          transform={`rotate(${it.rot} ${it.x} ${it.y})`}><title>{FURNITURE[it.kind]?.label || it.label || it.kind}</title></rect>
      ))}
      {scan.walls.map((w) => <line key={w.id} x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke="#334155" strokeWidth={w.thickness} strokeLinecap="square" />)}
      {scan.openings.map((o) => {
        const w = byId[o.wall], L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L;
        const a = o.offset - o.width / 2, b = o.offset + o.width / 2;
        return <line key={o.id} x1={w.x1 + ux * a} y1={w.y1 + uy * a} x2={w.x1 + ux * b} y2={w.y1 + uy * b}
          stroke={o.kind === "window" ? "#38bdf8" : o.kind === "door" ? "#f59e0b" : "#ffffff"} strokeWidth={w.thickness - 4} />;
      })}
      {scan.rooms.map((r, i) => (
        <text key={i} x={r.points.reduce((a, p) => a + p[0], 0) / r.points.length} y={r.points.reduce((a, p) => a + p[1], 0) / r.points.length}
          fontSize={Math.max(14, W / 30)} textAnchor="middle" fill="#5b21b6" stroke="#fff" strokeWidth="3" paintOrder="stroke">{r.name}</text>
      ))}
    </svg>
  );
}

const MODES = [
  ["level", "Nivel nou", "Scanarea intră pe un nivel separat; planul actual rămâne neatins."],
  ["replace", "Înlocuiește planul", "Pereții, camerele, mobilierul și instalațiile nivelului curent se înlocuiesc."],
  ["beside", "Alături de plan", "Se adaugă în dreapta planului existent, pe același nivel."],
];

export default function LidarImportDialog({ modelRef, commit, onClose, onDone }) {
  const [parsed, setParsed] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const empty = !(modelRef.current.walls || []).length;
  const [mode, setMode] = useState(empty ? "replace" : "level");
  const scan = useMemo(() => {
    if (!parsed) return null;
    try { return scanToStudio(parsed, { newId: uid }); } catch (e) { setError(e.message); return null; }
  }, [parsed]);

  const onFile = async (file) => {
    if (!file) return;
    setBusy(true); setError(""); setParsed(null);
    try { setParsed(await readScan(file)); } catch (e) { setError(e instanceof SyntaxError ? "Fișierul nu e un JSON valid." : e.message); }
    setBusy(false);
  };
  const apply = () => {
    try {
      commit(applyLidar(modelRef.current, scan, { mode, newId: uid }));
      onDone?.(scan.stats);
      onClose();
    } catch (e) { setError(e.message); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3" role="dialog" aria-label="Importă scanare LiDAR" data-testid="lidar-dialog">
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col rounded-lg bg-white shadow-xl">
        <div className="flex items-center gap-2 border-b px-4 py-2">
          <ScanLine className="h-4 w-4 text-indigo-600" />
          <h2 className="flex-1 text-sm font-semibold">Importă scanare LiDAR</h2>
          <button type="button" onClick={onClose} aria-label="Închide" className="rounded p-1 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
          <p className="text-slate-600">Scanează locuința cu o aplicație care folosește RoomPlan (iPhone sau iPad Pro cu LiDAR) și încarcă fișierul exportat (.json sau .usdz). Pereții se îndreaptă, colțurile se închid, iar pereții dintre camere se contopesc automat.</p>
          <input type="file" accept=".json,.usdz,application/json" onChange={(e) => onFile(e.target.files?.[0])} data-testid="lidar-file"
            className="block w-full text-xs file:mr-2 file:rounded file:border-0 file:bg-indigo-50 file:px-3 file:py-1 file:text-indigo-700" />
          {busy && <p className="text-slate-500">Citesc scanarea…</p>}
          {error && <p className="rounded bg-red-50 p-2 text-red-700" data-testid="lidar-error">{error}</p>}
          {scan && (
            <>
              <Preview scan={scan} />
              <p className="text-slate-700" data-testid="lidar-stats">
                {scan.stats.rooms} {scan.stats.rooms === 1 ? "cameră" : "camere"} · {scan.stats.walls} pereți · {scan.stats.openings} uși/ferestre · {scan.stats.items} obiecte · înălțime {scan.wallHeight} cm
                {scan.stats.angle ? ` · rotit ${scan.stats.angle}° pe axe` : ""}
                {scan.stats.lost ? <span className="text-amber-700"> · {scan.stats.lost} goluri fără perete potrivit (omise)</span> : null}
              </p>
              <div className="space-y-1">
                {MODES.map(([k, l, hint]) => (
                  <label key={k} className="flex items-start gap-2">
                    <input type="radio" name="lidar-mode" checked={mode === k} onChange={() => setMode(k)} data-testid={`lidar-mode-${k}`} className="mt-0.5" />
                    <span><b>{l}</b> <span className="text-slate-500">· {hint}</span></span>
                  </label>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t px-4 py-2 text-xs">
          <button type="button" onClick={onClose} className="rounded border px-3 py-1">Renunță</button>
          <button type="button" disabled={!scan} onClick={apply} data-testid="lidar-apply" className="rounded bg-indigo-600 px-3 py-1 text-white disabled:opacity-50">Importă</button>
        </div>
      </div>
    </div>
  );
}
