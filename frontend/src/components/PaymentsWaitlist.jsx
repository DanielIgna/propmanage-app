// Listă de așteptare pentru plăți: email + consimțământ explicit (salvat cu data în backend).
import React, { useState } from "react";
import axios from "axios";
import { API } from "../views/DashShared";
import { formatApiError } from "../auth";

export const PaymentsWaitlist = ({ defaultEmail = "", source = "app" }) => {
  const [email, setEmail] = useState(defaultEmail || "");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    if (!consent) return setErr("Bifează acordul pentru a continua.");
    setBusy(true);
    try {
      await axios.post(`${API}/public/payments-waitlist`, { email, consent: true, source });
      setDone(true);
    } catch (ex) {
      setErr(formatApiError(ex));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return <p className="mt-3 text-sm font-semibold text-slate-700" data-testid="payments-waitlist-done">Mulțumim! Te anunțăm când plățile sunt disponibile.</p>;
  }
  return (
    <form onSubmit={submit} className="mt-3 space-y-2" data-testid="payments-waitlist-form">
      <p className="text-sm text-slate-600">Plățile online nu sunt disponibile încă. Lasă-ți emailul și te anunțăm imediat ce se activează.</p>
      <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Emailul tău"
        className="w-full px-4 py-3 rounded-full border-2 border-slate-200 text-sm outline-none" data-testid="payments-waitlist-email" />
      <label className="flex items-start gap-2 text-xs text-slate-600">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" data-testid="payments-waitlist-consent" />
        <span>Sunt de acord să fiu anunțat când plățile sunt disponibile</span>
      </label>
      {err && <p className="text-xs text-red-600">{err}</p>}
      <button type="submit" disabled={busy} className="px-5 py-2.5 rounded-full text-sm font-bold text-black disabled:opacity-50" style={{ background: "#d4ff3a" }}>
        {busy ? "…" : "Anunță-mă"}
      </button>
    </form>
  );
};
