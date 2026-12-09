// Proxy Next 16 (fostul "middleware"): separă domeniile PropManage și Rădăcini pe același deployment.
// Activ doar cu NEXT_PUBLIC_RADACINI_ENABLED=true și RADACINI_HOST setat. Fără logică grea: doar redirect-uri pe host/cale.
import { NextResponse } from "next/server";

const ENABLED = process.env.NEXT_PUBLIC_RADACINI_ENABLED === "true";
const RADACINI_HOST = (process.env.RADACINI_HOST || "").trim().toLowerCase(); // ex. radacini.propmanage.ro (local: radacini.localhost:3000)
const MAIN_HOSTS = (process.env.MAIN_HOSTS || "")
  .split(",")
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean); // ex. propmanage.ro,www.propmanage.ro (local: localhost:3000)

// Pe subdomeniul Rădăcini se servesc doar aceste prefixe; restul merge pe domeniul principal.
const RADACINI_PASS = [
  "/radacini", // aplicația (și /radacini-icons, /radacini-manifest.webmanifest)
  "/api",
  "/uploads",
  "/auth/callback",
  "/_next",
  "/sw.js",
  "/favicon",
  "/.well-known",
];
const startsWithSeg = (p, prefix) => p === prefix || p.startsWith(prefix + "/") || p.startsWith(prefix + ".") || p.startsWith(prefix + "-");
const passesOnRadacini = (p) => RADACINI_PASS.some((x) => (x === "/radacini" ? startsWithSeg(p, x) : p === x || p.startsWith(x)));

const hostOf = (request) => (request.headers.get("x-forwarded-host") || request.headers.get("host") || "").toLowerCase();
const protoOf = (request) => (request.headers.get("x-forwarded-proto") || request.nextUrl.protocol.replace(":", "") || "https").split(",")[0];

// Redirect cu Location absolut, setat explicit (NextResponse.redirect îl poate face relativ când crede că e același origin).
const go = (location, status) => new NextResponse(null, { status, headers: { location } });

export function proxy(request) {
  if (!ENABLED || !RADACINI_HOST) return NextResponse.next();
  const host = hostOf(request);
  const { pathname, search } = request.nextUrl;
  const proto = protoOf(request);

  // Host Rădăcini
  if (host === RADACINI_HOST) {
    // robots propriu: beta închisă, fără indexare
    if (pathname === "/robots.txt") {
      return new NextResponse("User-agent: *\nDisallow: /\n", { headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    if (pathname.startsWith("/sitemap")) return new NextResponse("Not found", { status: 404 }); // sitemap-urile PropManage nu se servesc aici
    if (pathname === "/") return go(`${proto}://${RADACINI_HOST}/radacini${search}`, 307);
    if (!passesOnRadacini(pathname)) {
      const main = MAIN_HOSTS[0];
      if (main) return go(`${proto}://${main}${pathname}${search}`, 307);
    }
    return NextResponse.next();
  }

  // Host PropManage principal: /radacini* trece definitiv pe subdomeniu
  if (MAIN_HOSTS.includes(host) && (pathname === "/radacini" || pathname.startsWith("/radacini/"))) {
    return go(`${proto}://${RADACINI_HOST}${pathname}${search}`, 301);
  }
  return NextResponse.next();
}

export const config = {
  // Exclude resursele statice, ca proxy-ul să nu ruleze inutil (/api, /uploads trec totuși: au nevoie de host check doar pentru robots/redirect, deci sunt excluse aici).
  matcher: ["/((?!_next/static|_next/image|api/|uploads/|favicon\\.ico|radacini-icons/|ux-preview/|img/).*)"],
};
