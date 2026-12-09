# PropManage — Production Performance RCA (deployment `phased-document`)

Active run: `1b4dd14c-...` · image `e3d3d85d` · tier_0 (Starter) · frontend_type=cloudflare · cluster target-2
Scope: read-only production RCA. Nothing was changed in production.

> IMPORTANT upfront: the map-endpoint fix you described (TTL cache + single-flight + `buildings.city` index + `Cache-Control: public`) is **NOT in production yet**. The live image still runs the uncached full-scan version, and production `buildings` has **no `city` index** (verified below). So production symptoms reflect the OLD code.

---

## 1) Per-process memory inside the production pod

I have **no exec/live-metrics tool** into the running pod, so I cannot print live RSS numbers per PID. What I CAN state with certainty, from the deployed manifest + source, is the process inventory that occupies the 512Mi:

| Process | Present in prod pod? | Evidence |
|---|---|---|
| uvicorn `server:app` **--workers 1** (single Python process) | YES — the memory consumer | `etc/supervisor/conf.d/supervisord.conf`: `command=uvicorn server:app --host 0.0.0.0 --port 8001 --workers 1` (entrypoint strips `--reload`) |
| nginx (reverse proxy to :8001 only) | YES — negligible | `entrypoint.sh` starts `nginx -g 'daemon off;'` |
| node / `yarn start` frontend | **NO** | frontend is Cloudflare/R2-served; entrypoint starts only backend + nginx. The `[program:frontend] yarn start` in supervisord is **preview-only** |
| mongod in-pod | **NO** | external Mongo Atlas (`MONGO_URL`); `[program:mongodb]` is preview-only |
| headless browser / chromium / prerender | **NO (not running in pod)** | `playwright==1.60.0` is in requirements.txt, but used only by `qa_automation.py`, which spawns a subprocess and **skips when the chromium binary is absent**; `Dockerfile.cloudbuild` never runs `playwright install chromium`, so no browser binary exists in the image |

So the single uvicorn worker is what sits at the ceiling. It is a large monolith: imports `litellm 1.80.0`, ~20+ APScheduler jobs, and extensive `ai_brain/` `autonomy/` modules + many routers. Baseline is high by construction, not by leak.

Constant-high vs spike: the pod was **OOMKilled (exit 137) at 2026-11-25T01:30:51Z (restart_count=1)** — hard proof peak memory reached the 512Mi limit. Your 24h monitoring showing constant ~100% is consistent with a high baseline + spike → OOM. I could not independently measure steady-state RSS (no metrics tool), so for the "baseline %" I rely on your monitoring + this OOMKill.

**Conclusion on the leak question: consistent with your code analysis — no evidence of a leak. The problem is baseline footprint vs a 512Mi ceiling, not unbounded growth.**

## 2) CPU-spike ↔ route / User-Agent correlation

**This is NOT observable from production backend logs.** Two hard limitations, both verified:
- uvicorn access logs use the default format with **no User-Agent field**: `INFO: 34.49.150.102:0 - "GET /api/... HTTP/1.1" 200 OK`.
- **Every request shows the same edge-proxy source IP `34.49.150.102`** (GCP/Cloudflare edge), so client IPs are not distinguishable either.
- A 24h filtered search for `bot|crawl|spider|prerender|googlebot|...` returned **0 lines** — because the UA never reaches these logs, not because there are no bots.

To attribute spikes to Googlebot/scrapers per-route you need **Cloudflare edge/access logs**, which I cannot query. I could not confirm or deny bot traffic hammering `/api/public/blocuri/map`, `/marketplace/specialists`, `/blocuri`, etc. from production.

What IS visible in the pod during the 24h window:
- Recurring ASGI ERROR: `RuntimeError: No response returned.` thrown in **`_demo_activity_middleware` at `backend/server.py:160`** (a `@app.middleware("http")` BaseHTTPMiddleware). This fires when `call_next` yields no response — typically a **client disconnect mid-request** (exactly what happens during the 10s-latency spikes) or a downstream raise. These are logged ERROR and inflate the error rate.
- Heavy admin dashboard polling returning 401: `/api/admin/activity-feed-live`, `/api/admin/ai/health-score`, `/api/admin/autonomy/*` — constant background load even unauthenticated.
- Liveness/readiness probe **503 ×13** between 00:23–13:29 and a fresh pod taking ~90s + repeated 503 startup-probe failures to boot at 14:11 — the app is being starved/killed under load.

## 3) Edge/CDN prerender service

**Confirmed a bot-prerender path exists at the edge** (platform-side; deployment has `crawler_enabled: true`). Live proof — the `/blocuri` page returns **different responses by User-Agent**:
- normal browser UA → `cache-control: no-cache, no-store, must-revalidate` (SPA shell)
- `Googlebot/2.1` UA → **`cache-control: public, max-age=3600`** (prerendered, cacheable HTML)

This prerender runs on Emergent platform infra, **not inside your pod** (no headless browser in the pod — see §1). BUT: when it renders a page for a bot it calls your backend `/api/*`, and those are uncached (see §4), so bot crawl waves DO drive origin CPU/memory on the single worker. Internals of the edge prerender I cannot inspect.

## 4) Production CDN caching of public API + static assets

**Verified live against `https://phased-document.emergent.host`:**
- `/api/public/buildings/cities` → `cf-cache-status: DYNAMIC`, **no `cache-control` header from origin**
- `/api/public/blocuri/map` → `cf-cache-status: DYNAMIC`, **no `cache-control` header from origin**

`DYNAMIC` = Cloudflare does **NOT** cache these; **every request passes through to the pod**. The origin currently sends no `Cache-Control` at all (your `Cache-Control: public` fix is undeployed), so there is nothing for the edge to cache on. Static frontend assets ARE edge-served (Cloudflare/R2). The preview-ingress `no-store` override you saw is a preview behavior; production simply has no cache header to honor yet. Deploying the `Cache-Control: public` fix is the prerequisite for the edge to begin caching these public responses (assuming the CF worker honors origin cache-control for `/api/public/*`).

## 5) Pod limits + steady-state vs limit

- **Limits (tier_0 / Starter):** memory_limit **512Mi** (request 200Mi), cpu_limit **250m = 0.25 vCPU** (request 50m), replicas 2, **HPA disabled, VPA disabled**.
- **Peak memory:** reached 512Mi → OOMKilled (hard evidence).
- **Steady-state %:** I cannot measure it directly (no metrics/exec tool). Relying on your monitoring (memory ~100% constant, CPU spikes to 100%=0.25 core) + the OOMKill. By your own rule (no leak AND normal usage >75% ⇒ upgrade), a ~100% constant memory baseline already clears that bar — but the honest statement is the ceiling is simply small for this monolith, and I recommend deploying the code fixes first, then re-reading the graphs.

### The CPU hotspot, quantified
Live `backend/routes/hartablocuri.py:186`: `async for b in db.buildings.find(q, {"city":1,"context":1}):` — **no `.limit()`, no cache**. Production `buildings` = **3408 documents**, and its indexes are only `_id`, `context.external_sources...`, `context.norm_address` — **there is NO `city` index**. So the map query is a 3408-doc collection scan + per-doc Python transform, uncached (DYNAMIC), on every hit, on a 0.25-vCPU limit. This is the single clearest driver of the CPU-to-100%/10s-latency windows, and it is exactly the hotspot you already fixed but have not deployed.

---

## Root cause summary
1. **CPU spikes / 10s latency:** uncached, unindexed full-collection scan on `/api/public/blocuri/map` (3408 docs, no `city` index) + no edge caching (DYNAMIC) → every user/bot/prerender hit burns the 0.25-vCPU limit. (Your fix addresses this but is undeployed.)
2. **Memory ~100% + restarts:** large single-worker monolith baseline sits near the 512Mi tier_0 ceiling → OOMKilled under spikes. No leak.
3. **Error rate:** (a) probe 503s + OOM restarts during spikes = real 5xx; (b) `_demo_activity_middleware` `RuntimeError: No response returned` on client disconnects during slow responses = ERROR noise.
4. **No in-pod headless/prerender** — playwright chromium is not installed/launched; frontend is Cloudflare-served. The bot prerender is a platform edge service that nonetheless drives uncached origin API load.

## Recommended fixes (not applied — read-only RCA)
- **CODE (E1):** deploy the map fix (TTL cache + single-flight + `buildings.city` index + `Cache-Control: public`); confirm the `city` index actually lands in prod. Add `Cache-Control: public` to the other public GETs (`/api/public/buildings/cities`, `/marketplace/specialists`) so the edge can cache them. Fix `_demo_activity_middleware` to not raise on client disconnect (guard/convert from BaseHTTPMiddleware). Throttle/stop admin dashboard polling when unauthenticated.
- **USER (Resources):** the 512Mi ceiling is a confirmed binding constraint (OOMKilled). Deploy the code fixes first to cut CPU; if memory still sits ~100% with no leak, raise to tier_1 to stop OOM restarts. HPA is off at tier_0, so there's no autoscale cushion.
- **PLATFORM:** verify the Cloudflare edge worker honors origin `Cache-Control: public` for `/api/public/*` (so DYNAMIC → HIT after the code fix), and review the `crawler_enabled` edge prerender's crawl rate against a 0.25-vCPU origin.
