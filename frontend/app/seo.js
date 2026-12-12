// Server-side SEO for the catch-all SPA route: per-path <title>, description, Open Graph,
// canonical and robots, so crawlers get correct metadata before any JavaScript runs.
// Source of truth for public pages = the backend Page Registry (/api/public/pages/{key}),
// the same data admins edit; dynamic pages fetch their entity.

import { DI_PAGES, DI_STYLES, DI_LOCAL_CITIES } from "@/data/designInterior";
import { getLocalContent } from "@/data/designInteriorLocal";
import { getGhidBySlug } from "@/data/ghiduri";
import { getProblemaBySlug } from "@/data/problemeCasa";
import { CALC_PATH, CALC_TITLE, CALC_DESCRIPTION } from "@/data/calculatorEnergetic";

const SITE_URL = "https://propmanage.ro";
const BACKEND_URL = (process.env.BACKEND_URL || "http://localhost:8001").replace(/\/$/, "");

// Page Registry keys by route (db.pages.route).
const REGISTRY_ROUTES = {
  "/": "home",
  "/pricing": "pricing",
  "/de-ce-noi": "whyus",
  "/imobile-verificate": "estate",
  "/imobile-verificate/sell": "sell",
  "/marketplace": "marketplace",
  "/design-interior": "interior_design",
  "/design-exterior": "design_exterior",
  "/arhitectura": "arhitectura",
  "/digital-twin": "digital_twin",
  "/community": "community",
  "/demo": "demo",
  "/login": "login",
  "/register": "register",
  "/devino-specialist": "devino_specialist",
  "/devino-francizat": "devino_francizat",
  "/privacy": "privacy",
  "/terms": "terms",
  "/cookies": "cookies",
  "/trust": "trust",
};

// Authenticated / transactional areas: never indexed.
const PRIVATE_PREFIXES = [
  "/admin", "/studio", "/client", "/specialist", "/operator", "/dashboard", "/settings", "/kyc", "/auth",
  "/verify-email", "/report-respond", "/property/", "/franchise_admin", "/franciza", "/components-v2",
  "/status", "/privacy/notices", "/radacini",
];

async function getJson(path) {
  try {
    const r = await fetch(`${BACKEND_URL}${path}`, {
      headers: { "X-PM-Client": "propmanage-app" },
      signal: AbortSignal.timeout(2500),
      next: { revalidate: 300 },
    });
    return r.ok ? await r.json() : null;
  } catch {
    return null; // backend slow/down: fall back to the layout defaults
  }
}

function build({ path, title, description, ogTitle, ogDescription, ogImage, noindex }) {
  const meta = { alternates: { canonical: path } };
  if (title) meta.title = title;
  if (description) meta.description = description;
  if (noindex) meta.robots = { index: false, follow: false };
  const og = { url: `${SITE_URL}${path}` };
  if (ogTitle || title) og.title = ogTitle || title;
  if (ogDescription || description) og.description = ogDescription || description;
  if (ogImage) og.images = [{ url: ogImage }];
  meta.openGraph = og;
  meta.twitter = { title: og.title, description: og.description, ...(ogImage ? { images: [ogImage] } : {}) };
  return meta;
}

// Routes behind <ServiceGate> in the SPA (non-admins are redirected to "/" while the service is off).
const GATED_SERVICES = [{ prefix: "/marketplace", service: "specialisti" }];

async function serviceDisabled(path) {
  const gate = GATED_SERVICES.find((g) => path === g.prefix || path.startsWith(`${g.prefix}/`));
  if (!gate) return false;
  const vis = await getJson("/api/public/service-visibility");
  const svc = vis?.services?.[gate.service];
  return !!vis && !(svc && svc.active && svc.visible_site);
}

export async function metadataForPath(slug) {
  const path = "/" + (slug || []).map(decodeURIComponent).join("/");

  if (await serviceDisabled(path)) {
    return build({ path: "/", noindex: true });
  }

  // Rădăcini: aplicație separată (autentificată) în aceeași bază de cod — titlu propriu, neindexată.
  if (path === "/radacini" || path.startsWith("/radacini/")) {
    return build({
      path,
      title: "Rădăcini",
      description: "Pământ, oameni și hrană locală — județul Cluj.",
      noindex: true,
    });
  }

  if (PRIVATE_PREFIXES.some((p) => path === p || path.startsWith(p.endsWith("/") ? p : `${p}/`))) {
    return build({ path, noindex: true });
  }

  const key = REGISTRY_ROUTES[path];
  if (key) {
    const page = await getJson(`/api/public/pages/${key}`);
    if (page) {
      return build({
        path,
        title: page.seo_title || undefined,
        description: page.seo_description || undefined,
        ogTitle: page.og_title || undefined,
        ogDescription: page.og_description || undefined,
        noindex: page.status && page.status !== "active",
      });
    }
    return build({ path });
  }

  // Blocuri: pagina unui bloc (canonical = URL-ul citibil) și paginile pe cartier / perioadă / formă.
  const blockId = path.match(/^\/blocuri\/(?:bloc\/.*-|cladire\/)([0-9a-f]{24})$/);
  if (blockId) {
    const b = (await getJson(`/api/public/buildings/${blockId[1]}`))?.building;
    if (!b) return build({ path }); // backend indisponibil / bloc inexistent: fără meta proprii
    const tl = b.truth_layer || {};
    const facts = [
      b.hartablocuri?.era_label,
      tl.regime?.derived_floors != null ? `regim P+${tl.regime.derived_floors}` : null,
      b.hartablocuri?.scari ? `${b.hartablocuri.scari} ${b.hartablocuri.scari == 1 ? "scară" : "scări"}` : null,
      b.form_label,
    ].filter(Boolean).join(", ");
    const where = b.place ? ` din ${b.place}` : "";
    return build({
      path: b.url || path,
      title: `${b.title || b.display_name || "Bloc"} | PropManage`,
      description: `${b.display_name || "Bloc"}${where}${facts ? `: ${facts}` : ""}. Vezi blocul pe harta 3D, completează datele cu vecinii și pornește Cartea Casei.`.slice(0, 160),
    });
  }
  const cluster = path.match(/^\/blocuri\/(?!bloc\/|cladire\/).+/);
  if (cluster) {
    const c = (await getJson(`/api/public/blocuri/cluster?slug=${encodeURIComponent(path)}`))?.cluster;
    if (c?.content) return build({ path, title: c.content.meta_title, description: c.content.meta_description });
    return build({ path });
  }

  const estate = path.match(/^\/imobile-verificate\/([^/]+)$/);
  if (estate) {
    const listing = await getJson(`/api/verified-estate/listings/${encodeURIComponent(estate[1])}`);
    if (listing?.title) {
      const desc = (listing.description || "").replace(/\s+/g, " ").slice(0, 160);
      const photo = (listing.gallery || listing.photos || listing.images || [])[0];
      return build({
        path,
        title: `${listing.title} · Imobil Verificat | PropManage`,
        description: desc || undefined,
        ogImage: typeof photo === "string" ? photo : photo?.url,
      });
    }
  }

  // Design interior: content pages, styles and local (city) pages — same rules as DesignInteriorPage.
  const style = path.match(/^\/design-interior\/stil\/([^/]+)$/);
  if (style && DI_STYLES[style[1]]) {
    const st = DI_STYLES[style[1]];
    return build({ path, title: st.title, description: st.description });
  }
  const di = path.match(/^\/design-interior\/([^/]+)$/);
  if (di && DI_PAGES[di[1]]) {
    const pg = DI_PAGES[di[1]];
    return build({ path, title: pg.title, description: pg.description });
  }
  if (di && DI_LOCAL_CITIES[di[1]]) {
    const cityName = DI_LOCAL_CITIES[di[1]];
    const content = getLocalContent(di[1]);
    const gate = await getJson(`/api/public/seo/gate?path=${encodeURIComponent(path)}`);
    const gated = gate ? gate.index === false : !content;
    const meta = build({
      path: gated && gate?.canonical ? new URL(gate.canonical, SITE_URL).pathname : path,
      title: content
        ? `Design interior ${cityName}: proiect, renovare și implementare | PropManage`
        : `Design interior ${cityName}: designeri verificați | PropManage`,
      description: content
        ? content.intro.slice(0, 155)
        : `Design interior în ${cityName}: lucrează cu designeri verificați, cu portofolii și recenzii reale. Proiect + implementare la cheie, cu deviz clar și plată directă.`,
      noindex: gated,
    });
    return meta;
  }
  if (style || di) {
    // Unknown slug: the SPA redirects to /design-interior.
    return build({ path: "/design-interior", noindex: true });
  }

  // Ghiduri, probleme și blog: titlu/descriere unice per pagină (aceleași valori ca useSEO din view-uri).
  if (path === "/ghiduri") {
    return build({
      path,
      title: "Ghiduri PropManage · Sfaturi, costuri și verificări pentru renovări 2026",
      description: "Ghiduri practice scrise de experți: cât costă renovări, cum verifici un instalator, ce vopsea alegi, cum plătești în siguranță o lucrare. Articole actualizate 2026.",
    });
  }
  const ghid = path.match(/^\/ghiduri\/([^/]+)$/);
  if (ghid) {
    const g = getGhidBySlug(ghid[1]);
    return g ? build({ path, title: g.title, description: g.description }) : build({ path: "/ghiduri", noindex: true });
  }
  if (path === "/probleme-casa") {
    return build({
      path,
      title: "Probleme frecvente în casă: cauze, soluții și costuri 2026 | PropManage",
      description: "De la infiltrații și mucegai la fisuri și umezeală — ghiduri clare cu cauzele reale ale problemelor casei tale, soluțiile corecte, costul orientativ și când chemi un specialist verificat.",
    });
  }
  const prob = path.match(/^\/probleme-casa\/([^/]+)$/);
  if (prob) {
    const p = getProblemaBySlug(prob[1]);
    return p ? build({ path, title: p.title, description: p.description }) : build({ path: "/probleme-casa", noindex: true });
  }
  if (path === "/blog") {
    return build({
      path,
      title: "Blog PropManage · Design interior, renovare, audit și imobile verificate 2026",
      description: "Articole editoriale PropManage: design interior și stiluri, renovare și costuri, audit și evaluare locuință, imobile verificate și lucrări cu specialiști verificați. Actualizat 2026.",
    });
  }
  const post = path.match(/^\/blog\/([^/]+)$/);
  if (post) {
    const a = await getJson(`/api/content/articles/${encodeURIComponent(post[1])}`);
    if (a?.title) {
      return build({
        path,
        title: `${a.title} | Blog PropManage`,
        description: (a.meta_description || a.excerpt || "").replace(/\s+/g, " ").slice(0, 160) || undefined,
        ogImage: a.cover_image || a.image || undefined,
      });
    }
    return build({ path: "/blog", noindex: true });
  }
  if (path === CALC_PATH) {
    // noindex cât timp metodologia nu e validată de auditor (activare automată când /options zice ready).
    const opts = await getJson("/api/public/energy-estimate/options");
    return build({ path, title: CALC_TITLE, description: CALC_DESCRIPTION, noindex: opts?.ready !== true });
  }

  // Other public pages set their final title client-side; the canonical must still be their own URL.
  return build({ path });
}
