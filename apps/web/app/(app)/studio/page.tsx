import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Studio } from "../../../components/studio/Studio";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("studio"))("title") };
}

export default async function StudioPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const s = typeof sp.s === "string" && /^[0-9a-f-]{36}$/.test(sp.s) ? sp.s : null;
  return <Studio key={s ?? "new"} sessionId={s} />;
}
