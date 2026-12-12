// URL pentru fiecare secțiune din /client: /client?tab=house&sec=carte.
// Acasă = /client fără parametri. Alți parametri (ex. payment, session_id) se păstrează.
const DEFAULT_SEC = { house: "rezumat", jobs: "all" };

export function clientSearchFor(tab, sec, currentSearch = "") {
  const params = new URLSearchParams(currentSearch);
  params.delete("tab");
  params.delete("sec");
  if (tab && tab !== "home") {
    params.set("tab", tab);
    if (sec && sec !== DEFAULT_SEC[tab]) params.set("sec", sec);
  }
  const s = params.toString();
  return s ? `?${s}` : "";
}

export function sectionForTab(tab, { houseSection, jobsFilter, moreSection } = {}) {
  if (tab === "house") return houseSection;
  if (tab === "jobs") return jobsFilter;
  if (tab === "more") return moreSection;
  return null;
}
