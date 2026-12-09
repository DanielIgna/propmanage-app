import { PublicPageClient } from "../public-pages";
import { JsonLd } from "../jsonld";
import { metadataForPath } from "../seo";
import { getBackendJson, getCms } from "../server-data";
import { CALC_PATH } from "@/data/calculatorEnergetic";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return metadataForPath(["calculator-clasa-energetica"]);
}

export default async function Page() {
  const [cms, options] = await Promise.all([getCms(), getBackendJson("/api/public/energy-estimate/options")]);
  return (
    <>
      <JsonLd path={CALC_PATH} />
      <PublicPageClient path={CALC_PATH} cms={cms} initialData={options} />
    </>
  );
}
