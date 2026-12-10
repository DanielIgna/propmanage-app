/**
 * Registrul uneltelor din bara stângă. O unealtă nouă = o intrare aici + tratarea ei în Plan2D (după `id`).
 * `group` le separă vizual; `discipline` spune ce strat trebuie să fie vizibil când e activă.
 */
import { MousePointer2, PenLine, Square, DoorOpen, AppWindow, RectangleHorizontal, Ruler, Scaling } from "lucide-react";

export const TOOLS = [
  { id: "select", icon: MousePointer2, label: "Selectează / mută", key: "v", group: "general", readOnlyOk: true },
  { id: "wall", icon: PenLine, label: "Desenează pereți", key: "w", group: "arhitectura", discipline: "arhitectura" },
  { id: "room", icon: Square, label: "Cameră / pardoseală", key: "c", group: "arhitectura", discipline: "arhitectura" },
  { id: "door", icon: DoorOpen, label: "Ușă", key: "d", group: "arhitectura", discipline: "arhitectura" },
  { id: "window", icon: AppWindow, label: "Fereastră", key: "f", group: "arhitectura", discipline: "arhitectura" },
  { id: "opening", icon: RectangleHorizontal, label: "Gol în perete", group: "arhitectura", discipline: "arhitectura" },
  { id: "measure", icon: Ruler, label: "Ruletă: măsoară și arată distanța până la pereți", key: "m", group: "general", readOnlyOk: true },
  { id: "calibrate", icon: Scaling, label: "Calibrează scara după o cotă cunoscută", group: "general" },
];

export const toolTitle = (t) => (t.key ? `${t.label} (${t.key.toUpperCase()})` : t.label);
export const TOOL_BY_KEY = Object.fromEntries(TOOLS.filter((t) => t.key).map((t) => [t.key, t.id]));
