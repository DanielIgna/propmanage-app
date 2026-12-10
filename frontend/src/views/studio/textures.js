// Texturi procedurale (CanvasTexture) — fără descărcări; un tile = MATERIALS[k].tile cm.
import * as THREE from "three";
import { MATERIALS } from "./studioLib";

const SIZE = 256;
const cache = new Map();

function rng(seed) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function shade(hex, amt) {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, amt);
  return `#${c.getHexString()}`;
}

function draw(ctx, m) {
  const S = SIZE, r = rng(m.label.length * 97 + 13);
  ctx.fillStyle = m.color; ctx.fillRect(0, 0, S, S);
  switch (m.pattern) {
    case "brick": {
      const rows = 8, bh = S / rows, bw = S / 4;
      for (let y = 0; y < rows; y++) {
        const off = y % 2 ? bw / 2 : 0;
        for (let x = -1; x < 5; x++) {
          ctx.fillStyle = shade(m.color, (r() - 0.5) * 0.12);
          ctx.fillRect(x * bw + off + 2, y * bh + 2, bw - 4, bh - 4);
        }
      }
      ctx.strokeStyle = m.joint; ctx.lineWidth = 3;
      for (let y = 0; y <= rows; y++) { ctx.beginPath(); ctx.moveTo(0, y * bh); ctx.lineTo(S, y * bh); ctx.stroke(); }
      break;
    }
    case "stone": {
      ctx.fillStyle = m.joint; ctx.fillRect(0, 0, S, S);
      let y = 0;
      while (y < S) {
        const h = 28 + r() * 30; let x = -r() * 40;
        while (x < S) {
          const w = 40 + r() * 60;
          ctx.fillStyle = shade(m.color, (r() - 0.5) * 0.2);
          ctx.beginPath();
          ctx.roundRect ? ctx.roundRect(x + 3, y + 3, w - 6, h - 6, 6) : ctx.rect(x + 3, y + 3, w - 6, h - 6);
          ctx.fill(); x += w;
        }
        y += h;
      }
      break;
    }
    case "stripes": {
      ctx.fillStyle = m.color2;
      for (let x = 0; x < S; x += S / 6) ctx.fillRect(x, 0, S / 14, S);
      break;
    }
    case "floral": {
      ctx.fillStyle = m.color2;
      for (let i = 0; i < 9; i++) {
        const cx = ((i % 3) + 0.5 + (Math.floor(i / 3) % 2) * 0.3) * (S / 3), cy = (Math.floor(i / 3) + 0.5) * (S / 3);
        for (let p = 0; p < 5; p++) {
          const a = (p / 5) * Math.PI * 2;
          ctx.beginPath(); ctx.ellipse(cx + Math.cos(a) * 10, cy + Math.sin(a) * 10, 9, 5, a, 0, Math.PI * 2); ctx.fill();
        }
      }
      break;
    }
    case "geo": {
      ctx.strokeStyle = m.color2; ctx.lineWidth = 3;
      const n = 4, c = S / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        ctx.beginPath();
        ctx.moveTo(i * c + c / 2, j * c); ctx.lineTo(i * c + c, j * c + c / 2);
        ctx.lineTo(i * c + c / 2, j * c + c); ctx.lineTo(i * c, j * c + c / 2); ctx.closePath(); ctx.stroke();
      }
      break;
    }
    case "wood": {
      const planks = 6, ph = S / planks;
      for (let i = 0; i < planks; i++) {
        ctx.fillStyle = shade(m.color, (r() - 0.5) * 0.1);
        const off = r() * S;
        ctx.fillRect(0, i * ph, S, ph);
        ctx.strokeStyle = shade(m.color, -0.08); ctx.lineWidth = 1;
        for (let g = 0; g < 5; g++) {
          ctx.beginPath(); const gy = i * ph + r() * ph;
          ctx.moveTo(0, gy); ctx.bezierCurveTo(S / 3, gy + 3, (2 * S) / 3, gy - 3, S, gy); ctx.stroke();
        }
        ctx.strokeStyle = shade(m.color, -0.2); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(0, i * ph); ctx.lineTo(S, i * ph); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(off, i * ph); ctx.lineTo(off, (i + 1) * ph); ctx.stroke();
      }
      break;
    }
    case "herringbone": {
      const w = S / 8, l = S / 2;
      for (let y = -l; y < S + l; y += w * 2) for (let x = -l; x < S + l; x += l) {
        ctx.save(); ctx.translate(x, y);
        ctx.fillStyle = shade(m.color, (r() - 0.5) * 0.12); ctx.rotate(Math.PI / 4); ctx.fillRect(0, 0, l * 0.7, w - 2);
        ctx.restore();
        ctx.save(); ctx.translate(x + l / 2, y);
        ctx.fillStyle = shade(m.color, (r() - 0.5) * 0.12); ctx.rotate((3 * Math.PI) / 4); ctx.fillRect(0, 0, l * 0.7, w - 2);
        ctx.restore();
      }
      break;
    }
    case "tiles": {
      const tw = (m.tw / m.tile) * S, th = (m.th / m.tile) * S;
      for (let y = 0, row = 0; y < S; y += th, row++) for (let x = 0; x < S; x += tw) {
        ctx.fillStyle = shade(m.color, (r() - 0.5) * 0.04);
        ctx.fillRect(x + (m.tw < 30 && row % 2 ? tw / 2 : 0), y, tw, th);
      }
      ctx.strokeStyle = m.joint; ctx.lineWidth = 2;
      for (let y = 0, row = 0; y <= S; y += th, row++) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke();
        for (let x = (m.tw < 30 && row % 2 ? tw / 2 : 0); x <= S; x += tw) {
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + th); ctx.stroke();
        }
      }
      break;
    }
    case "marble": {
      ctx.strokeStyle = m.color2; ctx.globalAlpha = 0.5;
      for (let i = 0; i < 7; i++) {
        ctx.lineWidth = 0.5 + r() * 2;
        ctx.beginPath(); let x = r() * S, y = 0; ctx.moveTo(x, y);
        while (y < S) { x += (r() - 0.5) * 40; y += 15 + r() * 20; ctx.lineTo(x, y); }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case "concrete": {
      for (let i = 0; i < 1800; i++) {
        ctx.fillStyle = shade(m.color, (r() - 0.5) * 0.15);
        ctx.fillRect(r() * S, r() * S, 2, 2);
      }
      break;
    }
    default: { // paint — zgomot foarte fin
      for (let i = 0; i < 600; i++) {
        ctx.fillStyle = shade(m.color, (r() - 0.5) * 0.03);
        ctx.fillRect(r() * S, r() * S, 2, 2);
      }
    }
  }
}

function baseTexture(key) {
  if (cache.has(key)) return cache.get(key);
  const m = MATERIALS[key] || MATERIALS.vopsea_alb;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  draw(canvas.getContext("2d"), m);
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  cache.set(key, t);
  return t;
}

/** Textură pentru o suprafață de w×h cm (repetarea corectă la scară reală). */
export function textureFor(key, wCm, hCm) {
  const m = MATERIALS[key] || MATERIALS.vopsea_alb;
  const tile = m.tile || 100;
  const t = baseTexture(key).clone();
  t.needsUpdate = true;
  t.repeat.set(Math.max(0.05, wCm / tile), Math.max(0.05, hCm / tile));
  return t;
}

/** Previzualizare mică pentru paleta de materiale (dataURL). */
export function swatch(key) {
  const m = MATERIALS[key];
  if (!m || typeof document === "undefined") return "";
  const c = document.createElement("canvas");
  c.width = c.height = SIZE;
  draw(c.getContext("2d"), m);
  return c.toDataURL("image/jpeg", 0.7);
}
