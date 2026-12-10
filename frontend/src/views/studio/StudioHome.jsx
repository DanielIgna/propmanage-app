import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import axios from "axios";
import { Plus, Upload, Loader2, Trash2, Sparkles, Home, LayoutGrid, Users } from "lucide-react";
import { toast } from "sonner";
import { API } from "../DashShared";
import { useAuth } from "../../auth";

const errMsg = (e, d) => e?.response?.data?.detail || d;

function Cover({ p }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!p.cover) return undefined;
    let alive = true, made = null;
    axios.get(`${API}/studio/projects/${p.id}/files/${encodeURIComponent(p.cover)}`, { responseType: "blob" })
      .then((r) => { if (alive) { made = URL.createObjectURL(r.data); setUrl(made); } }).catch(() => {});
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [p.id, p.cover]);
  if (url) return <img src={url} alt="" className="aspect-video w-full object-cover" />;
  return <div className="flex aspect-video items-center justify-center bg-gradient-to-br from-slate-100 to-sky-50"><LayoutGrid className="h-8 w-8 text-slate-300" /></div>;
}

export default function StudioHome() {
  const nav = useNavigate();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(null);
  const fileRef = useRef(null);

  const load = () => axios.get(`${API}/studio/projects`).then((r) => setData(r.data)).catch((e) => toast.error(errMsg(e, "Nu am putut încărca proiectele.")));
  useEffect(() => { if (user) load(); }, [user]);

  if (user === false) {
    return (
      <div className="min-h-screen bg-slate-50 p-10 text-center text-slate-900"><div className="mx-auto max-w-lg">
        <h1 className="mb-2 text-xl font-semibold">Design interior 3D</h1>
        <p className="mb-5 text-slate-600">Intră în cont ca să îți desenezi locuința în 3D, să alegi finisaje și mobilier și să generezi randări.</p>
        <Link to="/login?next=/studio" className="rounded bg-sky-600 px-4 py-2 text-white">Intră în cont</Link>
      </div></div>
    );
  }

  const create = async (template, name) => {
    setBusy(template);
    try {
      const r = await axios.post(`${API}/studio/projects`, { name, template });
      nav(`/studio/${r.data.id}`);
    } catch (e) { toast.error(errMsg(e, "Nu am putut crea proiectul.")); setBusy(null); }
  };

  const fromPhoto = async (file) => {
    if (!file) return;
    setBusy("photo");
    let pid = null;
    try {
      const r = await axios.post(`${API}/studio/projects`, { name: "Plan din poză", template: "blank" });
      pid = r.data.id;
      const fd = new FormData(); fd.append("file", file);
      await axios.post(`${API}/studio/projects/${pid}/plan-image`, fd);
      toast.message("Citesc planul… durează câteva secunde.");
      await axios.post(`${API}/studio/projects/${pid}/recognize`);
      toast.success("Planul a fost transformat. Verifică pereții și camerele.");
    } catch (e) {
      toast.error(errMsg(e, "Nu am putut citi planul automat. Poți desena peste poză."));
    }
    if (pid) nav(`/studio/${pid}`); else setBusy(null);
  };

  const remove = async (p) => {
    if (!window.confirm(`Ștergi proiectul „${p.name}”? Se șterg și randările.`)) return;
    try { await axios.delete(`${API}/studio/projects/${p.id}`); load(); } catch (e) { toast.error(errMsg(e, "Nu am putut șterge.")); }
  };

  const cards = [
    { key: "photo", icon: Upload, title: "Din poza planului", text: "Încarci planul, AI-ul desenează pereții, ușile și camerele.", onClick: () => fileRef.current?.click(), accent: "border-violet-300 bg-violet-50" },
    { key: "apartment", icon: Home, title: "Apartament 2 camere", text: "Pornești de la un exemplu și îl modifici.", onClick: () => create("apartment", "Apartament 2 camere") },
    { key: "room", icon: LayoutGrid, title: "O cameră", text: "O cameră de 4×3,5 m, gata de mobilat.", onClick: () => create("room", "Camera mea") },
    { key: "blank", icon: Plus, title: "Plan gol", text: "Desenezi singur pereții, de la zero.", onClick: () => create("blank", "Proiect nou") },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900"><div className="mx-auto max-w-6xl px-4 py-8" data-testid="studio-home">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Designurile mele</h1>
          <p className="text-sm text-slate-600">Plan 2D, vedere 3D, finisaje, mobilier de la parteneri și randări AI.</p>
        </div>
        {data && <p className="flex items-center gap-1 text-xs text-slate-500"><Sparkles className="h-3.5 w-3.5 text-violet-600" />Randări luna asta: {data.renders_used}/{data.render_limit}</p>}
      </div>

      <div className="mb-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <button key={c.key} type="button" disabled={!!busy} onClick={c.onClick} data-testid={`studio-new-${c.key}`}
            className={`flex flex-col items-start gap-2 rounded-lg border p-4 text-left transition hover:shadow disabled:opacity-60 ${c.accent || "bg-white"}`}>
            {busy === c.key ? <Loader2 className="h-5 w-5 animate-spin" /> : <c.icon className="h-5 w-5 text-slate-700" />}
            <span className="font-medium">{c.title}</span>
            <span className="text-xs text-slate-500">{c.text}</span>
          </button>
        ))}
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { fromPhoto(e.target.files?.[0]); e.target.value = ""; }} />
      </div>

      {!data ? <Loader2 className="mx-auto h-6 w-6 animate-spin text-slate-400" /> : !data.projects.length ? (
        <p className="text-center text-sm text-slate-500">Încă nu ai niciun proiect. Alege una dintre variantele de mai sus.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.projects.map((p) => (
            <div key={p.id} className="group overflow-hidden rounded-lg border bg-white">
              <Link to={`/studio/${p.id}`}><Cover p={p} /></Link>
              <div className="flex items-start justify-between gap-2 p-3">
                <Link to={`/studio/${p.id}`} className="min-w-0">
                  <p className="truncate font-medium">{p.name}</p>
                  <p className="text-xs text-slate-500">
                    {p.stats?.floor_m2 ? `${Number(p.stats.floor_m2).toFixed(1)} m² · ` : ""}{p.stats?.rooms ?? 0} camere · {p.stats?.items ?? 0} obiecte
                  </p>
                  {p.role !== "owner" && <p className="mt-0.5 flex items-center gap-1 text-[11px] text-sky-700"><Users className="h-3 w-3" />{p.role === "designer" ? "Designer" : "Vizualizare"} · {p.owner_email}</p>}
                </Link>
                {p.role === "owner" && (
                  <button type="button" onClick={() => remove(p)} className="text-slate-300 hover:text-red-600" title="Șterge"><Trash2 className="h-4 w-4" /></button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div></div>
  );
}
