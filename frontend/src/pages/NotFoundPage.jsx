import React from "react";
import { Link } from "react-router-dom";
import { useSEO } from "../hooks/useSEO";

// Client-side 404 page. Replaces the previous soft-404 redirect-to-home so Google
// sees a `noindex` not-found page instead of a duplicate homepage at HTTP 200.
// (A true HTTP 404 status for unknown routes is enforced at the CDN/edge layer.)
export const NotFoundPage = () => {
  useSEO({
    title: "Pagină negăsită (404) · PropManage",
    description: "Pagina căutată nu există sau a fost mutată.",
    noindex: true,
  });
  return (
    <div className="min-h-screen bg-[#0a0a0b] text-stone-100 flex items-center justify-center px-6" data-testid="not-found-page">
      <div className="text-center max-w-md">
        <div className="text-6xl font-bold text-[#d4ff3a]">404</div>
        <h1 className="mt-4 text-2xl font-semibold">Pagină negăsită</h1>
        <p className="mt-2 text-stone-400">Linkul este greșit sau pagina a fost mutată.</p>
        <Link to="/" className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-medium bg-[#d4ff3a] text-black" data-testid="not-found-home">
          Înapoi la pagina principală
        </Link>
      </div>
    </div>
  );
};

export default NotFoundPage;
