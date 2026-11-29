import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ApiReference } from "../../../components/apidocs/ApiReference";
import { PageHeader } from "../../../components/shell/AppShell";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("apiDocs"))("title") };
}

export default async function ApiDocsPage() {
  const t = await getTranslations("apiDocs");
  return (
    <div className="mx-auto max-w-6xl px-5 py-10 lg:px-10">
      <PageHeader title={t("title")} lede={t("lede")} />
      <div className="mt-8">
        <ApiReference />
      </div>
    </div>
  );
}
