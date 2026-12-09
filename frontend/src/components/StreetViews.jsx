import React, { useState } from "react";
import { Camera, ExternalLink, Satellite } from "lucide-react";

// Cheie Google Maps Embed API (gratuit, nelimitat; restricționată pe domeniu). Fără cheie → doar linkuri.
const EMBED_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY || "";

export const streetLinks = (lat, lng) => ({
  streetView: `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`,
  // focus=map: rămâne pe hartă la bloc (fără, Mapillary sare la cea mai apropiată poză, poate pe altă stradă)
  mapillary: `https://www.mapillary.com/app/?lat=${lat}&lng=${lng}&z=18&focus=map`,
  satellite: `https://www.google.com/maps/@?api=1&map_action=map&center=${lat},${lng}&zoom=19&basemap=satellite`,
});

/** Imagini reale ale blocului: linkuri fără cheie + Street View încorporat (doar la cerere, dacă există cheie). */
export default function StreetViews({ lat, lng }) {
  const [open, setOpen] = useState(false);
  if (lat == null || lng == null) return null;
  const l = streetLinks(lat, lng);
  const btn = "inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3.5 py-1.5 text-xs text-stone-300 hover:border-[#d4ff3a] hover:text-[#d4ff3a]";
  return (
    <div className="mt-4" data-testid="blocuri-street-views">
      <div className="flex flex-wrap gap-2">
        {EMBED_KEY && !open && (
          <button type="button" onClick={() => setOpen(true)} className={btn} data-testid="blocuri-street-embed-btn">
            <Camera className="w-3.5 h-3.5" /> Vezi strada aici
          </button>
        )}
        <a href={l.streetView} target="_blank" rel="noreferrer nofollow" className={btn} data-testid="blocuri-street-gsv">
          <Camera className="w-3.5 h-3.5" /> Street View <ExternalLink className="w-3 h-3" />
        </a>
        <a href={l.mapillary} target="_blank" rel="noreferrer nofollow" className={btn} data-testid="blocuri-street-mapillary">
          <Camera className="w-3.5 h-3.5" /> Mapillary <ExternalLink className="w-3 h-3" />
        </a>
        <a href={l.satellite} target="_blank" rel="noreferrer nofollow" className={btn} data-testid="blocuri-street-satellite">
          <Satellite className="w-3.5 h-3.5" /> Din satelit <ExternalLink className="w-3 h-3" />
        </a>
      </div>
      {open && (
        <div className="mt-3 rounded-2xl overflow-hidden border border-white/10" style={{ height: "clamp(240px, 40vh, 380px)" }}>
          <iframe title="Street View" width="100%" height="100%" style={{ border: 0 }} loading="lazy" allowFullScreen
            referrerPolicy="no-referrer-when-downgrade"
            src={`https://www.google.com/maps/embed/v1/streetview?key=${encodeURIComponent(EMBED_KEY)}&location=${lat},${lng}&fov=80`} />
        </div>
      )}
      <div className="mt-2 text-[11px] text-stone-500">Se deschid la poziția blocului. Imaginile de stradă (Google / Mapillary, comunitate, CC BY-SA) sunt cele mai apropiate disponibile — dacă strada nu e acoperită, pot fi de pe o stradă vecină sau mai vechi.</div>
    </div>
  );
}
