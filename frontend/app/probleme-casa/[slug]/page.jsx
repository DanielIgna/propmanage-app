import { redirect } from "next/navigation";
import { ContentPageClient } from "../../content-pages";
import { JsonLd } from "../../jsonld";
import { metadataForPath } from "../../seo";
import { getCms } from "../../server-data";
import { getProblemaBySlug } from "@/data/problemeCasa";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }) {
  const { slug } = await params;
  return metadataForPath(["probleme-casa", slug]);
}

export default async function Page({ params }) {
  const { slug } = await params;
  if (!getProblemaBySlug(slug)) redirect("/probleme-casa");
  const path = `/probleme-casa/${slug}`;
  return (<><JsonLd path={path} /><ContentPageClient path={path} cms={await getCms()} /></>);
}
