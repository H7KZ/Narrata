import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "../../../components/shell/AppShell";
import { TeachingHome } from "../../../components/teaching/TeachingHome";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("teaching"))("title") };
}

export default async function TeachingPage() {
  const t = await getTranslations("teaching");
  return (
    <div className="mx-auto max-w-6xl px-5 py-10 lg:px-10">
      <PageHeader title={t("title")} lede={t("lede")} />
      <div className="mt-8">
        <TeachingHome />
      </div>
    </div>
  );
}
