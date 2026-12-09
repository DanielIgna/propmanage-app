import {
  ArrowLeftRight,
  Briefcase,
  FlaskConical,
  Gavel,
  Home,
  Landmark,
  Tractor,
  ClipboardCheck,
  FileSignature,
  Flag,
  Inbox,
  LayoutDashboard,
  ListChecks,
  MapPin,
  Settings,
  ShieldCheck,
  Sprout,
  Store,
  UserRound,
  Users,
} from "lucide-react";

export const RADACINI_ENABLED = process.env.NEXT_PUBLIC_RADACINI_ENABLED === "true";

// Domenii: gol = același origin (local, preview-uri Vercel). Producție: https://radacini.propmanage.ro / https://propmanage.ro
const trimSlash = (u) => (u || "").replace(/\/+$/, "");
export const RADACINI_ORIGIN = trimSlash(process.env.NEXT_PUBLIC_RADACINI_URL);
export const MAIN_ORIGIN = trimSlash(process.env.NEXT_PUBLIC_MAIN_URL);
/** URL (absolut dacă NEXT_PUBLIC_RADACINI_URL e setat) către o cale Rădăcini, ex. radaciniUrl("/radacini/admin"). */
export const radaciniUrl = (path = "/radacini") => `${RADACINI_ORIGIN}${path.startsWith("/") ? path : `/${path}`}`;
/** URL către PropManage (domeniul principal), ex. mainUrl("/register"). */
export const mainUrl = (path = "/") => `${MAIN_ORIGIN}${path.startsWith("/") ? path : `/${path}`}`;

// Plăcile hărții: implicit OpenStreetMap; un furnizor propriu (ex. cu acord de prelucrare) se setează din env.
export const TILE_URL =
  process.env.NEXT_PUBLIC_RADACINI_TILE_URL || "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
export const TILE_ATTRIBUTION =
  process.env.NEXT_PUBLIC_RADACINI_TILE_ATTRIBUTION ||
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

// requires: "staff" = is_staff · "manager" = role manager · absent = vizibil pentru toți
const NAV_ITEMS = [
  { to: "/radacini", label: "Panou", icon: LayoutDashboard, testid: "radacini-nav-panou" },
  { to: "/radacini/terenuri", label: "Terenuri", icon: MapPin, testid: "radacini-nav-terenuri" },
  { to: "/radacini/terenurile-mele", label: "Terenurile mele", icon: Sprout, testid: "radacini-nav-terenurile-mele" },
  { to: "/radacini/cereri", label: "Cereri", icon: Inbox, testid: "radacini-nav-cereri" },
  { to: "/radacini/acorduri", label: "Acorduri", icon: FileSignature, testid: "radacini-nav-acorduri" },
  { to: "/radacini/proiecte", label: "Proiecte", icon: Briefcase, testid: "radacini-nav-proiecte" },
  { to: "/radacini/piata", label: "Piață", icon: Store, testid: "radacini-nav-piata" },
  { to: "/radacini/rezervari", label: "Rezervări", icon: ArrowLeftRight, testid: "radacini-nav-rezervari" },
  { to: "/radacini/comunitati", label: "Comunități", icon: Users, testid: "radacini-nav-comunitati" },
  { to: "/radacini/composesorate", label: "Composesorate", icon: Landmark, testid: "radacini-nav-composesorate" },
  { to: "/radacini/gospodaria", label: "Gospodăria mea", icon: Home, testid: "radacini-nav-gospodaria" },
  { to: "/radacini/prestator", label: "Prestator", icon: Tractor, testid: "radacini-nav-prestator" },
  { to: "/radacini/dispute", label: "Dispute", icon: Gavel, testid: "radacini-nav-dispute" },
  { to: "/radacini/raportari", label: "Raportări", icon: Flag, testid: "radacini-nav-raportari" },
  { to: "/radacini/profil", label: "Profil", icon: UserRound, testid: "radacini-nav-profil" },
  { to: "/radacini/operator", label: "Operator", icon: ClipboardCheck, requires: "staff", testid: "radacini-nav-operator" },
  { to: "/radacini/admin", label: "Administrare", icon: ShieldCheck, requires: "manager", testid: "radacini-nav-admin" },
  { to: "/radacini/personal", label: "Personal", icon: Users, requires: "manager", testid: "radacini-nav-personal" },
  { to: "/radacini/conturi-test", label: "Conturi de test", icon: FlaskConical, requires: "superadmin", testid: "radacini-nav-conturi-test" },
  { to: "/radacini/setari", label: "Setări", icon: Settings, testid: "radacini-nav-setari" },
];

// Progres (dev) nu apare în producție.
const DEV_ITEMS =
  process.env.NODE_ENV !== "production"
    ? [{ to: "/radacini/progres", label: "Progres", icon: ListChecks, testid: "radacini-nav-progres" }]
    : [];

export const NAV = [...NAV_ITEMS, ...DEV_ITEMS];

export const canSee = (item, staff, user) => {
  if (!item.requires) return true;
  if (item.requires === "superadmin") return staff?.role === "manager" && user?.role === "admin";
  if (item.requires === "staff") return !!staff?.is_staff;
  if (item.requires === "manager") return staff?.role === "manager";
  return false;
};
