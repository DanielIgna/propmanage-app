/** Panoul Echipă: invitații pentru designeri și vizitatori. */
import { useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { API } from "../../DashShared";
import { errMsg } from "../model/useStudioStore";

export default function TeamPanel({ ctx }) {
  const { id, proj, setProj, user } = ctx;
  const [invite, setInvite] = useState({ email: "", role: "designer" });

  const addMember = async () => {
    if (!invite.email.trim()) return;
    try {
      const r = await axios.post(`${API}/studio/projects/${id}/members`, invite);
      setProj((p) => ({ ...p, members: r.data.members }));
      setInvite({ email: "", role: "designer" });
      toast.success("Colaborator adăugat.");
    } catch (e) { toast.error(errMsg(e, "Nu am putut adăuga colaboratorul.")); }
  };
  const removeMember = async (mid) => {
    try {
      const r = await axios.delete(`${API}/studio/projects/${id}/members/${mid}`);
      setProj((p) => ({ ...p, members: r.data.members }));
    } catch (e) { toast.error(errMsg(e, "Nu am putut scoate colaboratorul.")); }
  };

  return (
    <div className="space-y-3 text-xs">
      <p className="text-slate-600">Invită un designer să lucreze pe același proiect, sau pe cineva care doar să vadă. Persoana are nevoie de cont PropManage.</p>
      {proj.is_owner && (
        <div className="space-y-1.5">
          <input className="w-full rounded border border-slate-300 px-2 py-1" type="email" placeholder="email@exemplu.ro" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} />
          <div className="flex gap-1">
            <select className="flex-1 rounded border border-slate-300 px-1 py-1" value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value })}>
              <option value="designer">Designer (editează)</option><option value="viewer">Doar vizualizare</option>
            </select>
            <button type="button" onClick={addMember} className="rounded bg-sky-600 px-3 py-1 text-white">Invită</button>
          </div>
        </div>
      )}
      <ul className="divide-y rounded border">
        <li className="flex items-center justify-between px-2 py-1.5"><span>{proj.owner_email || "Proprietar"}</span><span className="text-slate-400">proprietar</span></li>
        {(proj.members || []).map((m) => (
          <li key={m.user_id} className="flex items-center justify-between px-2 py-1.5">
            <span>{m.name || m.email}</span>
            <span className="flex items-center gap-2 text-slate-400">{m.role === "designer" ? "designer" : "vizualizare"}
              {(proj.is_owner || m.user_id === (user?.id || user?._id)) && <button type="button" onClick={() => removeMember(m.user_id)} className="hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
