// Pagina publică /prezentare: prezentarea ghidată 3D (StudioDemo) pe tot ecranul, fără cont.
// Link-uri spre pachete și spre home; folosită în marketing și din profilul clientului.
import React, { Suspense, lazy } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight } from "lucide-react";

const StudioDemo = lazy(() => import("./studio/demo/StudioDemo"));

export const PublicPresentationPage = () => (
  <div className="min-h-screen bg-stone-950 px-4 py-6 text-white md:px-8" data-testid="presentation-page">
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <div className="flex items-center gap-3">
        <Link to="/" className="inline-flex items-center gap-1 text-sm text-white/70 hover:text-white"><ArrowLeft className="h-4 w-4" /> Acasă</Link>
        <span className="flex-1" />
        <Link to="/pricing" className="inline-flex items-center gap-1 rounded-full bg-[#d4ff3a] px-4 py-2 text-sm font-semibold text-black hover:bg-[#c5f000]" data-testid="presentation-pricing">
          Vezi pachetele <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
      <div>
        <h1 className="font-serif text-3xl tracking-tight md:text-5xl">Ce primești cu PropManage</h1>
        <p className="mt-2 max-w-2xl text-sm text-white/60 md:text-base">
          Un apartament demo în 3D, pas cu pas. La fiecare pas vezi ce face platforma și în ce pachet e inclus.
        </p>
      </div>
      <Suspense fallback={<div className="flex h-[70vh] items-center justify-center rounded-2xl border border-white/10 text-sm text-white/50">Se încarcă prezentarea…</div>}>
        <StudioDemo height="h-[55vh] lg:h-[calc(100vh-220px)] lg:min-h-[520px]" />
      </Suspense>
    </div>
  </div>
);

export default PublicPresentationPage;
