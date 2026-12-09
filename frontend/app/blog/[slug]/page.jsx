import { notFound } from "next/navigation";
import { ContentPageClient } from "../../content-pages";
import { JsonLd } from "../../jsonld";
import { metadataForPath } from "../../seo";
import { getCms, fetchBackend } from "../../server-data";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }) {
  const { slug } = await params;
  return metadataForPath(["blog", slug]);
}

export default async function Page({ params }) {
  const { slug } = await params;
  const path = `/blog/${slug}`;
  const [cms, { status, data }] = await Promise.all([getCms(), fetchBackend(`/api/content/articles/${encodeURIComponent(slug)}`)]);
  if (status === 404) notFound(); // articol inexistent/nepublicat: 404 real, nu soft-404
  return (<><JsonLd path={path} data={{ article: data }} /><ContentPageClient path={path} cms={cms} article={data} /></>);
}
