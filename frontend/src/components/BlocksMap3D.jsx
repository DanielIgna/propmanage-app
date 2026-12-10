import React, { useEffect, useRef, useState } from "react";
import axios from "axios";
import "maplibre-gl/dist/maplibre-gl.css";

// Fundalul hărții: o singură setare. Implicit OpenFreeMap (gratuit, fără cheie);
// se poate muta pe tile-uri proprii (PMTiles) doar schimbând NEXT_PUBLIC_MAP_STYLE_URL.
export const MAP_STYLE_URL = process.env.NEXT_PUBLIC_MAP_STYLE_URL || "https://tiles.openfreemap.org/styles/liberty";
const API = `${process.env.NEXT_PUBLIC_BACKEND_URL}/api`;
const FALLBACK_STYLE = {
  version: 8, sources: {},
  layers: [{ id: "bg", type: "background", paint: { "background-color": "#1c1c1f" } }],
};
const CLUJ = [23.5899, 46.7712];

// completarea datelor (0-100) → culoare: roșu = puține date, verde-lime = complet
const COLOR = ["interpolate", ["linear"], ["coalesce", ["get", "completeness"], 0],
  0, "#ef4444", 40, "#f59e0b", 70, "#a3e635", 100, "#d4ff3a"];

// Dreptunghi centrat pe poziția blocului (orientarea reală nu e cunoscută → aliniat N-S).
function footprint(f) {
  const p = f.properties || {};
  const [lng, lat] = f.geometry.coordinates;
  const L = p.length_m || 0, D = p.depth_m || 0;
  if (!L || !D) return null;
  const dLat = D / 2 / 111320, dLng = L / 2 / (111320 * Math.cos((lat * Math.PI) / 180));
  const h = p.height_m || (p.levels ? p.levels * 2.8 : 0);
  if (!h) return null;
  return {
    type: "Feature", properties: { ...p, h },
    geometry: { type: "Polygon", coordinates: [[
      [lng - dLng, lat - dLat], [lng + dLng, lat - dLat], [lng + dLng, lat + dLat], [lng - dLng, lat + dLat], [lng - dLng, lat - dLat],
    ]] },
  };
}

// --- potrivire pe conturul real al clădirii (stratul "building" din tile-urile hărții) ---
function inRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const polysOf = (g) => (g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : []);
/** Distanța în metri de la punct până la marginea conturului. */
function metersToRing(pt, ring) {
  const kx = 111320 * Math.cos((pt[1] * Math.PI) / 180), ky = 111320;
  let best = Infinity;
  for (let i = 1; i < ring.length; i++) {
    const ax = (ring[i - 1][0] - pt[0]) * kx, ay = (ring[i - 1][1] - pt[1]) * ky;
    const dx = (ring[i][0] - ring[i - 1][0]) * kx, dy = (ring[i][1] - ring[i - 1][1]) * ky;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
function bboxOf(polys) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  polys.forEach(p => p[0].forEach(([x, y]) => { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }));
  return b;
}
/** Un punct sigur în interiorul conturului, același la fiecare clic pe aceeași clădire. */
function innerPoint(ring) {
  const n = ring.length - 1 || 1;
  const c = ring.slice(0, n).reduce((a, [x, y]) => [a[0] + x / n, a[1] + y / n], [0, 0]);
  if (inRing(c, ring)) return c;
  const [, y0, , y1] = bboxOf([[ring]]), y = (y0 + y1) / 2, xs = [];
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1], [bx, by] = ring[i];
    if ((ay > y) !== (by > y)) xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
  }
  xs.sort((a, b) => a - b);
  return xs.length >= 2 ? [(xs[0] + xs[1]) / 2, y] : c;
}
const MAX_SNAP_M = 15; // punctul blocului poate fi ușor lângă clădire (intrare, trotuar)

/** Caută clădirea din hartă care conține punctul (sau cea mai apropiată, sub 25 m). */
function matchBuilding(map, pt, maxM = MAX_SNAP_M) {
  let parts;
  try { parts = map.querySourceFeatures("openmaptiles", { sourceLayer: "building" }); } catch { return null; }
  // La zoom mic tile-urile grupează multe clădiri într-un singur MultiPolygon → lucrăm pe poligoane individuale.
  let hit = null, best = null;
  for (const f of parts) {
    for (const poly of polysOf(f.geometry)) {
      if (inRing(pt, poly[0])) { hit = { f, poly }; break; }
      const d = metersToRing(pt, poly[0]);
      if (d < maxM && (!best || d < best.d)) best = { f, poly, d };
    }
    if (hit) break;
  }
  const m = hit || best;
  if (!m) return null;
  // o clădire tăiată de marginea tile-ului vine în bucăți lipite, din feature-uri cu același id → le unim
  const box = bboxOf([m.poly]), pad = 1 / 111320;
  const touches = (p) => { const b = bboxOf([p]);
    return b[0] <= box[2] + pad && b[2] >= box[0] - pad && b[1] <= box[3] + pad && b[3] >= box[1] - pad; };
  const seen = new Set(), coords = [];
  const add = (p) => { const k = JSON.stringify(p[0][0]) + p[0].length; if (!seen.has(k)) { seen.add(k); coords.push(p); } };
  add(m.poly);
  if (m.f.id != null) parts.filter(f => f.id === m.f.id && f !== m.f).forEach(f => {
    const ps = polysOf(f.geometry); if (ps.length === 1 && touches(ps[0])) add(ps[0]);
  });
  // id-ul ascunde volumul gri al hărții doar dacă feature-ul e o singură clădire
  const single = polysOf(m.f.geometry).length === 1;
  return { id: single ? m.f.id : null, fid: m.f.id, inner: innerPoint(m.poly[0]), geometry: { type: "MultiPolygon", coordinates: coords } };
}

/** Harta 3D a blocurilor: fundal OpenFreeMap + stratul nostru (poziții exacte, volumetrie estimată). */
export default function BlocksMap3D({ city, buildingId, height = "clamp(320px, 60vh, 560px)", onSelect, onCount, onData, pickMode = false, onPick }) {
  const box = useRef(null);
  const pickRef = useRef({ on: pickMode, cb: onPick });
  pickRef.current = { on: pickMode, cb: onPick };
  useEffect(() => { const c = mapRef.current?.getCanvas(); if (c) c.style.cursor = pickMode ? "crosshair" : ""; }, [pickMode]);
  const mapRef = useRef(null);
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const p = new URLSearchParams();
    if (buildingId) p.set("building_id", buildingId); else if (city) p.set("city", city);
    let alive = true;
    axios.get(`${API}/public/blocuri/geo?${p}`)
      .then(r => { if (alive) { setData(r.data); onCount?.(r.data.features?.length || 0); onData?.(r.data); } })
      .catch(() => alive && setData({ type: "FeatureCollection", features: [] }));
    return () => { alive = false; };
  }, [city, buildingId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!data || !box.current) return undefined;
    let map, cancelled = false;
    import("maplibre-gl").then(({ default: maplibregl }) => {
      if (cancelled || !box.current) return;
      const feats = data.features || [];
      const first = feats[0]?.geometry?.coordinates;
      map = new maplibregl.Map({
        container: box.current, style: MAP_STYLE_URL,
        center: first || CLUJ, zoom: buildingId ? 17 : (feats.length ? 13 : 12),
        pitch: buildingId ? 55 : 40, bearing: buildingId ? -20 : 0, attributionControl: false,
      });
      mapRef.current = map;
      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
      map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: data.attribution || "" }));

      let styleOk = false;
      map.on("error", (e) => {
        // stilul de bază nu s-a încărcat (rețea/serviciu căzut) → fundal simplu, stratul nostru rămâne
        if (!styleOk && !map.isStyleLoaded()) { styleOk = true; setFailed(true); map.setStyle(FALLBACK_STYLE); }
        else if (e?.error) console.warn("map:", e.error.message);
      });

      const addOurLayers = () => {
        if (map.getSource("pm-blocks")) return;
        styleOk = true;
        const hasGlyphs = !!map.getStyle().glyphs;
        map.addSource("pm-blocks", { type: "geojson", data, cluster: !buildingId, clusterMaxZoom: 14, clusterRadius: 45 });
        // pe pagina unui bloc așteptăm potrivirea pe conturul real, ca să nu apară întâi dreptunghiul estimat
        map.addSource("pm-mass", { type: "geojson", data: { type: "FeatureCollection", features: buildingId ? [] : feats.map(footprint).filter(Boolean) } });
        map.addLayer({ id: "pm-mass", type: "fill-extrusion", source: "pm-mass", minzoom: buildingId ? 0 : 15,
          paint: { "fill-extrusion-color": COLOR, "fill-extrusion-height": ["get", "h"], "fill-extrusion-opacity": 0.85 } });
        map.addLayer({ id: "pm-clusters", type: "circle", source: "pm-blocks", filter: ["has", "point_count"],
          paint: { "circle-color": "#d4ff3a", "circle-opacity": 0.85, "circle-stroke-color": "#0a0a0b", "circle-stroke-width": 2,
            "circle-radius": ["step", ["get", "point_count"], 14, 20, 18, 100, 24, 500, 30] } });
        if (hasGlyphs) {
          map.addLayer({ id: "pm-cluster-count", type: "symbol", source: "pm-blocks", filter: ["has", "point_count"],
            layout: { "text-field": ["get", "point_count_abbreviated"], "text-size": 12, "text-font": ["Noto Sans Bold"] },
            paint: { "text-color": "#0a0a0b" } });
        }
        map.addLayer({ id: "pm-points", type: "circle", source: "pm-blocks", filter: ["!", ["has", "point_count"]],
          paint: { "circle-color": COLOR, "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 4, 16, 7],
            "circle-stroke-color": "#0a0a0b", "circle-stroke-width": 1.5,
            "circle-opacity": buildingId ? 0 : ["interpolate", ["linear"], ["zoom"], 15, 1, 16.5, 0.25] } });

        // Volumul nostru pe conturul real al clădirii: rulează când tile-urile din zonă sunt încărcate
        // (zoom ≥ 15); dreptunghiul estimat rămâne doar dacă nu găsim clădirea în hartă.
        const snapped = new Map(); // id bloc → { geometry, id clădire }
        const snap = () => {
          if (map.getZoom() < 15 || !map.getSource("openmaptiles") || !map.areTilesLoaded()) {
            if (buildingId && !snap.tried && !map.getSource("openmaptiles")) { // fundal indisponibil → dreptunghiul estimat
              snap.tried = true;
              map.getSource("pm-mass")?.setData({ type: "FeatureCollection", features: feats.map(footprint).filter(Boolean) });
            }
            return;
          }
          const bounds = map.getBounds();
          let changed = !snap.tried && !!buildingId;
          snap.tried = true;
          feats.forEach(f => {
            const id = f.properties?.id;
            if (!id || snapped.has(id) || !bounds.contains(f.geometry.coordinates)) return;
            // poziția aleasă de locatari pe clădirea corectă are prioritate față de punctul din baza de referință
            const mp = Array.isArray(f.properties?.map_point) ? f.properties.map_point : null;
            const m = matchBuilding(map, mp || f.geometry.coordinates, mp ? 3 : MAX_SNAP_M);
            if (m) { snapped.set(id, m); changed = true; }
          });
          if (!changed) return;
          const mass = feats.map(f => {
            const m = snapped.get(f.properties?.id);
            if (!m) return footprint(f);
            const p = f.properties || {};
            const h = p.height_m || (p.levels ? p.levels * 2.8 : 0) || 0;
            return h ? { type: "Feature", properties: { ...p, h }, geometry: m.geometry } : null;
          }).filter(Boolean);
          map.getSource("pm-mass")?.setData({ type: "FeatureCollection", features: mass });
          // ascundem volumul gri al hărții pentru clădirile acoperite de ale noastre (fără dublură)
          const ids = [...snapped.values()].map(m => m.id).filter(v => v != null);
          if (ids.length && map.getLayer("building-3d")) map.setFilter("building-3d", ["!", ["in", ["id"], ["literal", ids]]]);
          if (buildingId && snapped.size === 1 && (!snap.centered || snap.recenter)) {
            snap.recenter = false;
            snap.centered = true;
            const b = new maplibregl.LngLatBounds();
            [...snapped.values()][0].geometry.coordinates.forEach(p => p[0].forEach(c => b.extend(c)));
            map.easeTo({ center: b.getCenter(), duration: 400 });
          }
        };
        map.on("idle", snap);

        // Modul „alege clădirea corectă”: clic pe o clădire din hartă → volumul se mută acolo, iar punctul ales pleacă la server.
        map.on("click", (e) => {
          const { on, cb } = pickRef.current;
          if (!on || !buildingId || !feats[0]) return;
          // Harta e înclinată: pixelul clicat e pe acoperiș/perete, iar baza clădirii e mai jos pe ecran.
          // Coborâm pixel cu pixel până intrăm în conturul de la sol al clădirii nimerite.
          const layers = ["building-3d", "pm-mass"].filter(l => map.getLayer(l));
          const rendered = map.queryRenderedFeatures(e.point, { layers });
          const ids = new Set(rendered.filter(r => r.layer.id === "building-3d" && r.id != null).map(r => r.id));
          let m = null;
          for (let dy = 0; dy <= 300 && !m; dy += 3) {
            const ll = map.unproject([e.point.x, e.point.y + dy]);
            const c = matchBuilding(map, [ll.lng, ll.lat], 0);
            if (c && (!ids.size || ids.has(c.fid))) m = c;
            if (!rendered.length) break; // clic pe sol: doar punctul exact
          }
          if (!m) { cb?.(null); return; }
          const pt = m.inner.map(v => Math.round(v * 1e6) / 1e6);
          feats[0].properties = { ...feats[0].properties, map_point: pt };
          snapped.clear(); snap.tried = false; snap.recenter = true;
          snap();
          cb?.(pt);
        });

        if (!buildingId && feats.length > 1) {
          const b = new maplibregl.LngLatBounds();
          feats.forEach(f => b.extend(f.geometry.coordinates));
          map.fitBounds(b, { padding: 40, maxZoom: 15, duration: 0 });
        }

        const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10 });
        const hover = (e) => {
          const p = e.features?.[0]?.properties;
          if (!p || pickRef.current.on) return;
          map.getCanvas().style.cursor = onSelect ? "pointer" : "";
          const meta = [p.place, p.era_label && `construit ${p.era_label}`, p.levels ? `${p.levels} niveluri` : null, `date ${p.completeness}%`].filter(Boolean).join(" · ");
          const el = document.createElement("div");
          el.style.cssText = "font:12px system-ui;color:#111;max-width:220px";
          const t = document.createElement("b"); t.textContent = p.name || "Bloc";
          const m = document.createElement("div"); m.textContent = meta;
          const n = document.createElement("div"); n.style.cssText = "color:#92400e;font-size:10px"; n.textContent = "volumetrie estimată";
          el.append(t, m, n);
          popup.setLngLat(e.lngLat).setDOMContent(el).addTo(map);
        };
        const leave = () => { map.getCanvas().style.cursor = pickRef.current.on ? "crosshair" : ""; popup.remove(); };
        const pick = (e) => { if (pickRef.current.on) return; const pr = e.features?.[0]?.properties; if (pr?.id && onSelect) onSelect(pr.id, pr.url); };
        ["pm-points", "pm-mass"].forEach(l => { map.on("mousemove", l, hover); map.on("mouseleave", l, leave); map.on("click", l, pick); });
        map.on("click", "pm-clusters", async (e) => {
          const f = e.features[0];
          const z = await map.getSource("pm-blocks").getClusterExpansionZoom(f.properties.cluster_id);
          map.easeTo({ center: f.geometry.coordinates, zoom: z });
        });
        map.on("mouseenter", "pm-clusters", () => { map.getCanvas().style.cursor = "pointer"; });
        map.on("mouseleave", "pm-clusters", () => { map.getCanvas().style.cursor = ""; });
      };
      map.on("style.load", addOurLayers);
      if (map.isStyleLoaded()) addOurLayers();
    });
    return () => { cancelled = true; map?.remove(); mapRef.current = null; };
  }, [data, buildingId, onSelect]);

  return (
    <div className="relative rounded-2xl overflow-hidden border border-white/10 bg-[#1c1c1f]" style={{ height }} data-testid="blocks-map-3d">
      <div ref={box} style={{ width: "100%", height: "100%" }} />
      {!data && <div className="absolute inset-0 flex items-center justify-center text-sm text-stone-500">Se încarcă harta…</div>}
      {data && !(data.features || []).length && (
        <div className="absolute bottom-3 left-3 rounded-lg bg-black/70 px-3 py-1.5 text-xs text-stone-300">Niciun bloc cu poziție pentru filtrul curent.</div>
      )}
      {failed && <div className="absolute top-3 left-3 rounded-lg bg-black/70 px-3 py-1.5 text-[11px] text-amber-300">Fundalul hărții e indisponibil momentan — blocurile se văd în continuare.</div>}
    </div>
  );
}
