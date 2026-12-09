import { redirect } from "next/navigation";
import { ContentPageClient } from "../../content-pages";
import { JsonLd } from "../../jsonld";
import { metadataForPath } from "../../seo";
import { getCms } from "../../server-data";
import { getGhidBySlug } from "@/data/ghiduri";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }) {
  const { slug } = await params;
  return metadataForPath(["ghiduri", slug]);
}

export default async function Page({ params }) {
  const { slug } = await params;
  if (!getGhidBySlug(slug)) redirect("/ghiduri");
  const path = `/ghiduri/${slug}`;
  return (<><JsonLd path={path} /><ContentPageClient path={path} cms={await getCms()} /></>);
}
