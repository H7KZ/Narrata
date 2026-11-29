import { redirect } from "next/navigation";

/** Old links (/chat?s=…) keep working: the workspace moved to /studio. */
export default async function ChatRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  redirect(typeof sp.s === "string" ? `/studio?s=${encodeURIComponent(sp.s)}` : "/studio");
}
