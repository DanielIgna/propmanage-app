/**
 * Starea modelului din editor: încărcare (cu migrare), autosalvare, istoric anulare/refacere.
 * Toate modificările trec pe aici, ca editorul, planul 2D și vederea 3D să vadă același model.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { API } from "../../DashShared";
import { migrateModel, removeElement, updateElement } from "./schema";
import { syncAttached } from "./geometry";

const HISTORY = 80;
const SAVE_DELAY = 1500;
export const errMsg = (e, d) => e?.response?.data?.detail || d;

export default function useStudioStore(projectId, canEdit) {
  const [model, setModelRaw] = useState(null);
  const [saveState, setSaveState] = useState("saved");
  const [, bump] = useState(0);
  const modelRef = useRef(null);
  const past = useRef([]), future = useRef([]);
  const saveTimer = useRef(null);

  const flush = useCallback(async () => {
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
    if (!modelRef.current) return;
    setSaveState("saving");
    try {
      await axios.put(`${API}/studio/projects/${projectId}`, { model: modelRef.current });
      setSaveState("saved");
    } catch (e) {
      setSaveState("error");
      toast.error(errMsg(e, "Salvarea a eșuat."));
    }
  }, [projectId]);

  /** Schimbare fără punct în istoric (ex. în timpul unei trageri). */
  const setModel = useCallback((m0) => {
    // instalațiile prinse de pereți urmează peretele (mutat, rotit, îngroșat) sau offset-ul editat
    const m = m0 && syncAttached(m0);
    modelRef.current = m;
    setModelRaw(m);
    if (!canEdit) return;
    setSaveState("dirty");
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flush, SAVE_DELAY);
  }, [canEdit, flush]);

  /** Încarcă un model venit de la server (deschidere, plan citit); nu îl salvează înapoi. */
  const load = useCallback((m, { record = false } = {}) => {
    if (record && modelRef.current) checkpointRef.current();
    const v2 = migrateModel(m);
    modelRef.current = v2;
    setModelRaw(v2);
  }, []);

  const checkpoint = useCallback((prev) => {
    past.current.push(prev || modelRef.current);
    if (past.current.length > HISTORY) past.current.shift();
    future.current = [];
    bump((x) => x + 1);
  }, []);
  const checkpointRef = useRef(checkpoint);
  checkpointRef.current = checkpoint;

  /** Schimbare cu punct în istoric. */
  const commit = useCallback((m) => { checkpoint(); setModel(m); }, [checkpoint, setModel]);

  const undo = useCallback(() => {
    if (!past.current.length) return;
    future.current.push(modelRef.current);
    setModel(past.current.pop());
    bump((x) => x + 1);
  }, [setModel]);
  const redo = useCallback(() => {
    if (!future.current.length) return;
    past.current.push(modelRef.current);
    setModel(future.current.pop());
    bump((x) => x + 1);
  }, [setModel]);

  const update = useCallback((type, id, patch) => commit(updateElement(modelRef.current, type, id, patch)), [commit]);
  const remove = useCallback((type, id) => commit(removeElement(modelRef.current, type, id)), [commit]);

  // salvează la ieșire; avertizează dacă rămân modificări nesalvate
  useEffect(() => () => { if (saveTimer.current) flush(); }, [flush]);
  useEffect(() => {
    const h = (e) => { if (saveTimer.current) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, []);

  return {
    model, modelRef, saveState, setModel, load, checkpoint, commit, undo, redo, update, remove, flush,
    pending: () => !!saveTimer.current,
    canUndo: past.current.length > 0, canRedo: future.current.length > 0,
  };
}
