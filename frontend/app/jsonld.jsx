// JSON-LD emis pe server (crawlerele nu rulează JS). Oglindește ce setează useSEO în view-uri;
// useSEO sare peste injectare când găsește script[data-ssr-jsonld].
import { getGhidBySlug } from "@/data/ghiduri";
import { getProblemaBySlug } from "@/data/problemeCasa";
import { CALC_PATH, CALC_TITLE, CALC_DESCRIPTION, CALC_FAQ } from "@/data/calculatorEnergetic";

const SITE = "https://propmanage.ro";
const org = { "@type": "Organization", name: "PropManage", url: SITE };
const publisher = { ...org, logo: { "@type": "ImageObject", url: `${SITE}/og-cover.svg` } };
const crumbs = (items) => ({
  "@type": "BreadcrumbList",
  itemListElement: items.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: `${SITE}${path}` })),
});
const faq = (list) => ({
  "@type": "FAQPage",
  mainEntity: list.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
});
const wrap = (graph) => ({ "@context": "https://schema.org", "@graph": graph });

function articleGraph(item, base, label) {
  const url = `${SITE}${base}/${item.slug}`;
  return wrap([
    {
      "@type": "Article", headline: item.h1, description: item.description, url,
      datePublished: item.publishedAt, dateModified: item.updatedAt, inLanguage: "ro-RO",
      author: org, publisher, mainEntityOfPage: url,
    },
    faq(item.faq || []),
    crumbs([["Acasă", "/"], [label, base], [item.h1, `${base}/${item.slug}`]]),
  ]);
}

export function jsonLdForPath(path, data = {}) {
  let m = path.match(/^\/ghiduri\/([^/]+)$/);
  if (m) { const g = getGhidBySlug(m[1]); return g ? articleGraph(g, "/ghiduri", "Ghiduri") : null; }
  m = path.match(/^\/probleme-casa\/([^/]+)$/);
  if (m) { const p = getProblemaBySlug(m[1]); return p ? articleGraph(p, "/probleme-casa", "Probleme casă") : null; }
  m = path.match(/^\/blog\/([^/]+)$/);
  if (m && data.article) {
    const a = data.article;
    const url = `${SITE}/blog/${a.slug}`;
    return wrap([
      {
        "@type": "BlogPosting", headline: a.title, description: a.meta_description || a.excerpt, url,
        datePublished: a.published_at, dateModified: a.updated_at || a.published_at, inLanguage: "ro-RO",
        publisher: org, mainEntityOfPage: url,
      },
      crumbs([["Acasă", "/"], ["Blog", "/blog"], [a.title, `/blog/${a.slug}`]]),
      ...(a.faq?.length ? [faq(a.faq)] : []),
    ]);
  }
  if (path === "/blog") {
    return wrap([
      { "@type": "Blog", name: "Blog PropManage", url: `${SITE}/blog`, inLanguage: "ro-RO", publisher: org },
      crumbs([["Acasă", "/"], ["Blog", "/blog"]]),
    ]);
  }
  if (path === CALC_PATH) {
    return wrap([
      {
        "@type": "WebApplication", name: CALC_TITLE.split(" | ")[0], description: CALC_DESCRIPTION,
        url: `${SITE}${CALC_PATH}`, applicationCategory: "UtilitiesApplication", operatingSystem: "Web",
        inLanguage: "ro-RO", isAccessibleForFree: true, publisher: org,
        offers: { "@type": "Offer", price: "0", priceCurrency: "RON" },
      },
      faq(CALC_FAQ),
      crumbs([["Acasă", "/"], ["Calculator clasă energetică", CALC_PATH]]),
    ]);
  }
  if (path === "/ghiduri") return wrap([crumbs([["Acasă", "/"], ["Ghiduri", "/ghiduri"]])]);
  if (path === "/probleme-casa") return wrap([crumbs([["Acasă", "/"], ["Probleme casă", "/probleme-casa"]])]);
  return null;
}

/** <script> JSON-LD pentru server components. `<` escapat contra închiderii premature a tag-ului. */
export function JsonLd({ path, data }) {
  const obj = jsonLdForPath(path, data);
  if (!obj) return null;
  const html = JSON.stringify(obj).replace(/</g, "\\u003c");
  return <script type="application/ld+json" data-ssr-jsonld="true" dangerouslySetInnerHTML={{ __html: html }} />;
}
