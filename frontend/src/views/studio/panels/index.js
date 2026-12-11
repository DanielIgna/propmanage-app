/** Registrul taburilor din panoul din dreapta. Un tab nou = o componentă `({ ctx })` + o intrare aici. */
import { Layers, Box, Paintbrush, Sparkles, Users, Calculator, Plug, ClipboardList, Activity } from "lucide-react";
import PropsPanel from "./PropsPanel";
import CatalogPanel from "./CatalogPanel";
import MaterialsPanel from "./MaterialsPanel";
import RenderPanel from "./RenderPanel";
import TeamPanel from "./TeamPanel";
import QtyPanel from "./QtyPanel";
import InstallPanel from "./InstallPanel";
import CarePanel from "./CarePanel";
import HealthPanel from "./HealthPanel";

export const PANELS = [
  { id: "props", icon: Layers, label: "Proprietăți", Component: PropsPanel },
  { id: "catalog", icon: Box, label: "Mobilier", Component: CatalogPanel },
  { id: "install", icon: Plug, label: "Instalații", Component: InstallPanel },
  { id: "care", icon: ClipboardList, label: "Fișă", Component: CarePanel },
  { id: "health", icon: Activity, label: "Evaluare", Component: HealthPanel },
  { id: "materials", icon: Paintbrush, label: "Materiale", Component: MaterialsPanel },
  { id: "render", icon: Sparkles, label: "Randare", Component: RenderPanel },
  { id: "team", icon: Users, label: "Echipă", Component: TeamPanel },
  { id: "qty", icon: Calculator, label: "Cantități", Component: QtyPanel },
];
