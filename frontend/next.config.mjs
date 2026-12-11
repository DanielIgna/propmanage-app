import path from "node:path";
import { fileURLToPath } from "node:url";

// FastAPI backend (proiectul Vercel propmanage-api). /api and /uploads are proxied same-origin, so cookies and
// CORS behave pe același origin.
const BACKEND_URL = (process.env.BACKEND_URL || "http://localhost:8001").replace(/\/$/, "");

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Optional separate build dir, so a second `next dev` (e.g. a preview on another port) can run
  // next to the main one — Next refuses two dev servers sharing the same .next/dev lock.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  // The SPA calls `${NEXT_PUBLIC_BACKEND_URL}/api/...`; empty = same origin (via the rewrites below).
  env: {
    NEXT_PUBLIC_BACKEND_URL: process.env.NEXT_PUBLIC_BACKEND_URL ?? "",
  },
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*` },
      { source: "/uploads/:path*", destination: `${BACKEND_URL}/uploads/:path*` },
    ];
  },
  // Antete mutate din public/_headers (format Netlify, fără efect pe Vercel).
  // Doar în producție: în dev, chunk-urile păstrează același nume și browserul ar servi versiuni vechi.
  async headers() {
    if (process.env.NODE_ENV !== "production") return [];
    return [
      { source: "/_next/static/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
    ];
  },
  images: { unoptimized: true },
  // frontend/ has its own lockfile next to the repo-root one: pin the workspace root.
  turbopack: { root: path.dirname(fileURLToPath(import.meta.url)) },
};

export default nextConfig;
