/**
 * „Din poza camerei”: 1–3 poze ale camerei reale → mobilierul și finisajele recunoscute,
 * așezate în camera din plan (la peretele potrivit, cu spatele la perete, fără suprapuneri). Ctrl+Z anulează.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { Camera, Loader2, X, Trash2 } from "lucide-react";
import { API } from "../DashShared";
import { FURNITURE, MATERIALS, ROOM_TYPES, materialsFor, uid } from "./studioLib";
import { roomFaces } from "./model/geometry";
import { defaultFacing, placeScan, mergeItems, itemsInRoom, applyScan } from "./model/roomScan";
import { errMsg } from "./model/useStudioStore";

const MAX = 1280; // latura pozei trimise la analiză (nu se salvează)
const MAX_PHOTOS = 3;

function toJpeg(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      resolve(cv.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Nu pot citi poza.")); };
    img.src = url;
  });
}

/** Schița camerei: click pe o latură = peretele din fața ta în poză. */
function RoomSketch({ room, faces, value, onPick }) {
  const xs = room.points.map((p) => +p[0]), ys = room.points.map((p) => +p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 || 1, h = Math.max(...ys) - y0 || 1;
  const pad = Math.max(w, h) * 0.12;
  return (
    <svg viewBox={`${x0 - pad} ${y0 - pad} ${w + 2 * pad} ${h + 2 * pad}`} className="h-28 w-28 shrink-0 rounded border bg-slate-50">
      <polygon points={room.points.map((p) => p.join(",")).join(" ")} fill="#e2e8f0" />
      {faces.map((f, i) => (
        <g key={i} onClick={() => onPick(i)} className="cursor-pointer">
          <line x1={f.p1[0]} y1={f.p1[1]} x2={f.p2[0]} y2={f.p2[1]} stroke="transparent" strokeWidth={pad * 0.8} />
          <line x1={f.p1[0]} y1={f.p1[1]} x2={f.p2[0]} y2={f.p2[1]} stroke={i === value ? "#0284c7" : "#64748b"} strokeWidth={i === value ? pad * 0.35 : pad * 0.12} />
          <text x={(f.p1[0] + f.p2[0]) / 2} y={(f.p1[1] + f.p2[1]) / 2} fontSize={pad * 0.7} textAnchor="middle" dominantBaseline="middle"
            fill={i === value ? "#0369a1" : "#334155"} fontWeight="600">{f.label}</text>
        </g>
      ))}
    </svg>
  );
}

export default function RoomPhotoDialog({ projectId, modelRef, commit, selection, onClose, onDone }) {
  const model = modelRef.current;
  const rooms = model.rooms || [];
  const [roomId, setRoomId] = useState(() => (selection?.type === "room" ? selection.id : rooms[0]?.id) || "");
  const room = rooms.find((r) => r.id === roomId) || null;
  const faces = useMemo(() => (room ? roomFaces(model, room) : []), [model, room]);
  const [photos, setPhotos] = useState([]); // {id, src, face, busy, error, objects, finishes}
  const [replace, setReplace] = useState(false);
  const [useFloor, setUseFloor] = useState(true);
  const [useWall, setUseWall] = useState(true);
  const [usage, setUsage] = useState(null);
  const fileRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  // la schimbarea camerei, fața implicită revine la cea opusă ușii
  useEffect(() => { setPhotos((ps) => ps.map((p) => ({ ...p, face: defaultFacing(faces) }))); }, [roomId]); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (pid, p) => setPhotos((ps) => ps.map((x) => (x.id === pid ? { ...x, ...p } : x)));
  const patchObj = (pid, i, p) => setPhotos((ps) => ps.map((x) => (x.id === pid ? { ...x, objects: x.objects.map((o, j) => (j === i ? { ...o, ...p } : o)) } : x)));

  const analyze = async (ph) => {
    patch(ph.id, { busy: true, error: null });
    try {
      const r = await axios.post(`${API}/studio/projects/${projectId}/room-scan`, {
        image: ph.src, room_name: room?.name || "", room_type: ROOM_TYPES[room?.type] || room?.type || "",
        kinds: Object.keys(FURNITURE),
        floors: materialsFor("floor").map(([k]) => k).slice(0, 120),
        walls: materialsFor("wall").map(([k]) => k).slice(0, 120),
      });
      patch(ph.id, { busy: false, objects: (r.data.objects || []).map((o) => ({ ...o, on: true })), finishes: r.data.finishes || {} });
      setUsage({ used: r.data.scans_used, limit: r.data.scan_limit });
    } catch (e) {
      patch(ph.id, { busy: false, error: errMsg(e, "Nu am putut analiza poza.") });
    }
  };

  const addFiles = async (files) => {
    const list = [...files].slice(0, MAX_PHOTOS - photos.length);
    for (const f of list) {
      try {
        const ph = { id: uid(), src: await toJpeg(f), face: defaultFacing(faces), objects: null, finishes: {} };
        setPhotos((ps) => [...ps, ph]);
        analyze(ph);
      } catch (e) { /* poza ilizibilă: o ignorăm */ }
    }
  };

  const finishes = photos.map((p) => p.finishes || {}).reduce((a, f) => ({ floor: a.floor || f.floor, wall: a.wall || f.wall }), {});
  const chosen = photos.reduce((n, p) => n + (p.objects || []).filter((o) => o.on).length, 0);
  const busy = photos.some((p) => p.busy);

  const place = () => {
    const m = modelRef.current;
    const inRoom = itemsInRoom(m, room);
    const keep = replace ? inRoom.filter((it) => it.locked) : inRoom;
    const per = photos.map((p) => placeScan(m, room, p.face, (p.objects || []).filter((o) => o.on), { keepItems: keep }));
    const items = mergeItems(per.map((r) => r.items));
    const skipped = per.reduce((n, r) => n + r.skipped.length, 0);
    const next = applyScan(m, room, {
      items, replace, newId: uid,
      floor: useFloor ? finishes.floor : null, wall: useWall ? finishes.wall : null,
    });
    commit(next);
    onDone?.({ placed: items.length, skipped });
    onClose();
  };

  const kinds = Object.entries(FURNITURE);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3" role="dialog" aria-modal="true" data-testid="studio-room-photo">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg bg-white shadow-xl">
        <div className="flex items-center justify-between border-b px-4 py-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold"><Camera className="h-4 w-4 text-sky-600" /> Camera ta din poze</h3>
          <button type="button" onClick={onClose} aria-label="Închide" className="rounded p-1 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-3 overflow-y-auto p-4 text-xs">
          {!rooms.length ? (
            <p className="text-slate-600">Planul nu are camere. Desenează sau citește întâi planul, apoi revino aici.</p>
          ) : (
            <>
              <p className="text-slate-600">Fă 1–3 poze ale camerei, din ușă sau din colțuri. Recunoaștem mobilierul și finisajele și le așezăm în camera din plan. Pozele nu se salvează.</p>
              <label className="flex items-center gap-2">
                <span className="font-medium">Camera</span>
                <select value={roomId} onChange={(e) => setRoomId(e.target.value)} className="rounded border border-slate-300 px-1 py-1" data-testid="room-photo-room">
                  {rooms.map((r) => <option key={r.id} value={r.id}>{r.name || ROOM_TYPES[r.type] || "Cameră"}</option>)}
                </select>
              </label>

              {photos.map((p, pi) => (
                <div key={p.id} className="rounded border p-2" data-testid="room-photo-item">
                  <div className="flex gap-3">
                    <img src={p.src} alt={`Poza ${pi + 1}`} className="h-28 w-40 shrink-0 rounded object-cover" />
                    {room && <RoomSketch room={room} faces={faces} value={p.face} onPick={(i) => patch(p.id, { face: i })} />}
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="font-medium">Peretele din fața ta în poză: <span className="text-sky-700">{faces[p.face]?.label}</span></p>
                      <p className="text-slate-500">Dă click pe latura din schiță pe care o vezi în fața ta în poză.</p>
                      {p.busy && <p className="flex items-center gap-1 text-slate-500"><Loader2 className="h-3 w-3 animate-spin" /> Analizez poza…</p>}
                      {p.error && <p className="text-red-600">{p.error} <button type="button" className="underline" onClick={() => analyze(p)}>Reîncearcă</button></p>}
                      <button type="button" className="flex items-center gap-1 text-slate-500 hover:text-red-600" onClick={() => setPhotos((ps) => ps.filter((x) => x.id !== p.id))}>
                        <Trash2 className="h-3 w-3" /> Scoate poza</button>
                    </div>
                  </div>
                  {p.objects && (
                    p.objects.length ? (
                      <table className="mt-2 w-full">
                        <thead><tr className="text-left text-slate-500"><th></th><th>Obiect</th><th>L × A × Î (cm)</th><th>Lângă</th></tr></thead>
                        <tbody>
                          {p.objects.map((o, i) => (
                            <tr key={i} className={o.on ? "" : "opacity-40"}>
                              <td><input type="checkbox" checked={o.on} onChange={(e) => patchObj(p.id, i, { on: e.target.checked })} aria-label="Include" /></td>
                              <td className="flex items-center gap-1">
                                {o.color && <span className="inline-block h-3 w-3 rounded-sm border" style={{ background: o.color }} />}
                                <select value={o.kind} onChange={(e) => patchObj(p.id, i, { kind: e.target.value })} className="max-w-[10rem] rounded border border-slate-200 px-1 py-0.5">
                                  {kinds.map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                                </select>
                              </td>
                              <td className="whitespace-nowrap">
                                {["w", "d", "h"].map((k) => (
                                  <input key={k} type="number" min={1} value={o[k]} onChange={(e) => patchObj(p.id, i, { [k]: +e.target.value || o[k] })}
                                    className="mr-1 w-12 rounded border border-slate-200 px-1 py-0.5" aria-label={k} />
                                ))}
                              </td>
                              <td className="text-slate-500">{{ back: "peretele din față", left: "peretele din stânga", right: "peretele din dreapta", none: "liber în cameră" }[o.against]}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : <p className="mt-2 text-slate-500">N-am recunoscut mobilier în poza asta.</p>
                  )}
                </div>
              ))}

              {photos.length < MAX_PHOTOS && (
                <button type="button" onClick={() => fileRef.current?.click()} data-testid="room-photo-add"
                  className="flex w-full items-center justify-center gap-2 rounded border-2 border-dashed border-slate-300 py-4 text-slate-600 hover:border-sky-400 hover:text-sky-700">
                  <Camera className="h-4 w-4" /> {photos.length ? "Adaugă încă o poză din alt unghi" : "Alege poze ale camerei"}
                </button>
              )}
              <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />

              {(finishes.floor || finishes.wall) && (
                <div className="space-y-1 rounded bg-slate-50 p-2">
                  <p className="font-medium">Finisaje recunoscute</p>
                  {finishes.floor && <label className="flex items-center gap-2"><input type="checkbox" checked={useFloor} onChange={(e) => setUseFloor(e.target.checked)} /> Pardoseală: {MATERIALS[finishes.floor]?.label || finishes.floor}</label>}
                  {finishes.wall && <label className="flex items-center gap-2"><input type="checkbox" checked={useWall} onChange={(e) => setUseWall(e.target.checked)} /> Pereți: {MATERIALS[finishes.wall]?.label || finishes.wall}</label>}
                  <p className="text-slate-500">Pentru textura exactă a pardoselii folosește „Din poză” la materiale.</p>
                </div>
              )}
              <label className="flex items-center gap-2"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} data-testid="room-photo-replace" /> Înlocuiește mobilierul existent din cameră (cel blocat rămâne)</label>
              {usage && <p className="text-slate-400">Analize luna asta: {usage.used} din {usage.limit}</p>}
            </>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t px-4 py-2">
          <button type="button" onClick={onClose} className="rounded border px-3 py-1.5 text-xs">Renunță</button>
          <button type="button" disabled={!room || busy || (!chosen && !(useFloor && finishes.floor) && !(useWall && finishes.wall))} onClick={place} data-testid="room-photo-place"
            className="rounded bg-sky-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">Pune în 3D{chosen ? ` (${chosen})` : ""}</button>
        </div>
      </div>
    </div>
  );
}
