import { test } from "node:test";
import assert from "node:assert/strict";
import {
  backgroundColor, extractMask, maskBBox, traceOutline, simplify, latheProfile, analyzePhoto, photoSpec, autoTolerance,
} from "./photoModel.js";

/** Poză sintetică: fundal alb, obiect desenat de `inside(x,y)` cu culoarea `fg`. */
function image(w, h, inside, fg = [120, 60, 30]) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const c = inside(x, y) ? fg : [250, 250, 248];
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
  return d;
}

test("fundalul se estimează din margini", () => {
  const d = image(40, 30, (x, y) => x > 10 && x < 30 && y > 5 && y < 25);
  assert.deepEqual(backgroundColor(d, 40, 30), [250, 250, 248]);
});

test("masca păstrează interiorul deschis al obiectului (umplere din margini)", () => {
  // inel: interiorul are culoarea fundalului dar nu atinge marginea
  const ring = (x, y) => { const r = Math.hypot(x - 30, y - 30); return r < 20; };
  const d = image(60, 60, ring);
  // pată albă în mijloc
  for (let y = 27; y < 33; y++) for (let x = 27; x < 33; x++) { const i = (y * 60 + x) * 4; d[i] = d[i + 1] = 250; d[i + 2] = 248; }
  const m = extractMask(d, 60, 60);
  assert.equal(m[30 * 60 + 30], 1);
  assert.equal(m[0], 0);
});

test("se păstrează doar obiectul cel mai mare", () => {
  const d = image(50, 50, (x, y) => (x > 10 && x < 40 && y > 10 && y < 40) || (x < 3 && y > 45));
  const bb = maskBBox(extractMask(d, 50, 50), 50, 50);
  assert.deepEqual([bb.x0, bb.y0, bb.x1, bb.y1], [11, 11, 39, 39]);
});

test("conturul unui dreptunghi se simplifică la 4 colțuri", () => {
  const d = image(40, 30, (x, y) => x >= 5 && x <= 34 && y >= 4 && y <= 25);
  const m = extractMask(d, 40, 30);
  const pts = traceOutline(m, 40, 30);
  assert.ok(pts.length > 80);
  const s = simplify(pts, 1);
  assert.equal(s.length, 4);
  const xs = s.map((p) => p[0]).sort((a, b) => a - b), ys = s.map((p) => p[1]).sort((a, b) => a - b);
  assert.deepEqual([xs[0], xs[3], ys[0], ys[3]], [5, 34, 4, 25]);
});

test("profilul de rotație al unei vaze se îngustează la gât", () => {
  // corp lat jos, gât îngust sus
  const vase = (x, y) => (y > 30 ? Math.abs(x - 40) < 25 : y > 5 && Math.abs(x - 40) < 8);
  const d = image(80, 70, vase);
  const m = extractMask(d, 80, 70);
  const prof = latheProfile(m, 80, 70, maskBBox(m, 80, 70), { rows: 10 });
  assert.equal(prof.length, 11);
  assert.equal(prof[0][1], 0);
  assert.equal(prof[10][1], 1);
  assert.ok(prof[0][0] > 0.95);
  assert.ok(prof[10][0] < 0.4);
});

test("analyzePhoto: contur normalizat 0..1 cu y în sus; null pe poză goală", () => {
  const d = image(60, 40, (x, y) => x >= 10 && x < 50 && y >= 10 && y < 30);
  const a = analyzePhoto(d, 60, 40);
  assert.ok(a);
  assert.equal(a.aspect, 2);
  for (const [x, y] of a.outline) { assert.ok(x >= 0 && x <= 1); assert.ok(y >= 0 && y <= 1); }
  assert.ok(a.coverage > 0.95);
  assert.equal(a.color, "#783c1e");
  assert.equal(analyzePhoto(image(20, 20, () => false), 20, 20), null);
});

test("autoTolerance: produs închis pe fundal negru primește prag mic, nu e mâncat de fundal", () => {
  // fundal negru cu zgomot fin, obiect albastru-închis cu zone mai întunecate (ca o canapea în umbră)
  const w = 120, h = 80, d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, inside = x > 20 && x < 100 && y > 25 && y < 65;
    const shade = inside ? ((x + y) % 7 < 3 ? 36 : 60) : (x * 7 + y * 3) % 4;
    d[i] = inside ? shade / 3 : shade; d[i + 1] = inside ? shade / 3 : shade; d[i + 2] = inside ? shade : shade; d[i + 3] = 255;
  }
  const t = autoTolerance(d, w, h);
  assert.ok(t >= 12 && t <= 24, `prag ${t}`);
  const bb = maskBBox(extractMask(d, w, h, { tolerance: t }), w, h);
  assert.deepEqual([bb.x0, bb.y0, bb.x1, bb.y1], [21, 26, 99, 64]);
});

test("autoTolerance rămâne în interval pe poze simple și goale", () => {
  const t = autoTolerance(image(60, 40, (x, y) => x >= 10 && x < 50 && y >= 10 && y < 30), 60, 40);
  assert.ok(t >= 12 && t <= 56);
  assert.equal(autoTolerance(image(20, 20, () => false), 20, 20), 38);
});

test("photoSpec curăță modul și numele", () => {
  const s = photoSpec({ mode: "x", analysis: { outline: [[0, 0], [1, 0], [1, 1]], profile: [] }, tex: 5, name: "a".repeat(200) });
  assert.equal(s.type, "photo");
  assert.equal(s.mode, "frontal");
  assert.equal(s.tex, null);
  assert.equal(s.name.length, 80);
});
