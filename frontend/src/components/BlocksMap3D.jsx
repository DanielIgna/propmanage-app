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

/** Harta 3D a blocurilor: fundal OpenFreeMap + stratul nostru (poziții exacte, volumetrie estimată). */
export default function BlocksMap3D({ city, buildingId, height = "clamp(320px, 60vh, 560px)", onSelect, onCount, onData }) {
  const box = useRef(null);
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
        map.addSource("pm-mass", { type: "geojson", data: { type: "FeatureCollection", features: feats.map(footprint).filter(Boolean) } });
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

        if (!buildingId && feats.length > 1) {
          const b = new maplibregl.LngLatBounds();
          feats.forEach(f => b.extend(f.geometry.coordinates));
          map.fitBounds(b, { padding: 40, maxZoom: 15, duration: 0 });
        }

        const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10 });
        const hover = (e) => {
          const p = e.features?.[0]?.properties;
          if (!p) return;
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
        const leave = () => { map.getCanvas().style.cursor = ""; popup.remove(); };
        const pick = (e) => { const id = e.features?.[0]?.properties?.id; if (id && onSelect) onSelect(id); };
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
