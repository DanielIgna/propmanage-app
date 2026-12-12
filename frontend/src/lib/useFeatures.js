// Fluxuri puse deoparte (escrow, Wallet / tokeni). Implicit oprite; backend-ul decide
// prin FEATURE_ESCROW / FEATURE_WALLET (GET /api/public/features). Orice eroare = oprit.
import { useEffect, useState } from "react";
import { api } from "./api";

export const FEATURES_OFF = Object.freeze({ escrow: false, wallet: false });

let cache = null;
let pending = null;

export function loadFeatures() {
  if (cache) return Promise.resolve(cache);
  if (!pending) {
    pending = api
      .get("/public/features")
      .then((r) => {
        const d = r?.data || {};
        cache = { escrow: d.escrow === true, wallet: d.wallet === true };
        return cache;
      })
      .catch(() => {
        pending = null;
        return FEATURES_OFF;
      });
  }
  return pending;
}

export function useFeatures() {
  const [features, setFeatures] = useState(cache || FEATURES_OFF);
  useEffect(() => {
    let alive = true;
    loadFeatures().then((f) => alive && setFeatures(f));
    return () => {
      alive = false;
    };
  }, []);
  return features;
}

// Citire sincronă (după ce loadFeatures() s-a rezolvat); până atunci: oprit.
export const featuresNow = () => cache || FEATURES_OFF;
