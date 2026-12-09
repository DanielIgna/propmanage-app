import { PublicPageClient } from "../public-pages";
import { metadataForPath } from "../seo";
import { getBackendJson, getCms } from "../server-data";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return metadataForPath(["pricing"]);
}

export default async function Page() {
  const [cms, plans] = await Promise.all([getCms(), getBackendJson("/api/house-health/plans/public")]);
  return <PublicPageClient path="/pricing" cms={cms} initialData={plans?.items?.length ? plans : null} />;
}
