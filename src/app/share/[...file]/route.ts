import { allPages, OPENING, pictureOf } from "@/lib/pages";
import { picture } from "@/lib/picture";

/** The pictures of shared links. The build draws one for every page. */
export const dynamic = "force-static";
export const dynamicParams = false;
const every = () => [...allPages(), OPENING];
export const generateStaticParams = () => every().map((p) => ({ file: pictureOf(p.path).split("/").slice(2) }));
export async function GET(_: Request, { params }: { params: Promise<{ file: string[] }> }) {
  const at = `/share/${(await params).file.join("/")}`;
  const page = every().find((p) => pictureOf(p.path) === at);
  return page ? picture(page) : new Response(null, { status: 404 });
}
