import { ContentPageClient } from "../content-pages";
import { JsonLd } from "../jsonld";
import { metadataForPath } from "../seo";
import { getCms } from "../server-data";

export const dynamic = "force-dynamic";
export const generateMetadata = () => metadataForPath(["probleme-casa"]);

export default async function Page() {
  return (<><JsonLd path="/probleme-casa" /><ContentPageClient path="/probleme-casa" cms={await getCms()} /></>);
}
