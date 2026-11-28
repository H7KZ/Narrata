import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { GalleryGrid } from "../../../components/gallery/GalleryGrid";
import { PageHeader } from "../../../components/shell/AppShell";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("gallery"))("title") };
}

export default async function Page() {
  const t = await getTranslations("gallery");
  return (
    <div className="mx-auto max-w-6xl px-5 py-10 lg:px-10">
      <PageHeader title={t("title")} lede={t("lede")} />
      <div className="mt-8">
        <GalleryGrid />
      </div>
    </div>
  );
}
