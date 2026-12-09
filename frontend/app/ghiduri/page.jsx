import { ContentPageClient } from "../content-pages";
import { JsonLd } from "../jsonld";
import { metadataForPath } from "../seo";
import { getCms } from "../server-data";

export const dynamic = "force-dynamic";
export const generateMetadata = () => metadataForPath(["ghiduri"]);

export default async function Page() {
  return (<><JsonLd path="/ghiduri" /><ContentPageClient path="/ghiduri" cms={await getCms()} /></>);
}
