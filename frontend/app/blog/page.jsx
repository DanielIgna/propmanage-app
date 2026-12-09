import { ContentPageClient } from "../content-pages";
import { JsonLd } from "../jsonld";
import { metadataForPath } from "../seo";
import { getCms, getBackendJson } from "../server-data";

export const dynamic = "force-dynamic";
export const generateMetadata = () => metadataForPath(["blog"]);

export default async function Page() {
  const [cms, list] = await Promise.all([getCms(), getBackendJson("/api/content/articles")]);
  // Backend indisponibil (null): view-ul face fetch pe client ca până acum.
  const posts = list ? list.articles || [] : null;
  return (<><JsonLd path="/blog" /><ContentPageClient path="/blog" cms={cms} posts={posts} /></>);
}
