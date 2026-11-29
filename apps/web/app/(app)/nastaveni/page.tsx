import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LlmSettingsForm } from "../../../components/settings/LlmSettingsForm";
import { PageHeader } from "../../../components/shell/AppShell";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("settings"))("title") };
}

export default async function SettingsPage() {
  const t = await getTranslations("settings");
  return (
    <div className="mx-auto max-w-6xl px-5 py-10 lg:px-10">
      <PageHeader title={t("title")} lede={t("lede")} />
      <div className="mt-8">
        <LlmSettingsForm />
      </div>
    </div>
  );
}
