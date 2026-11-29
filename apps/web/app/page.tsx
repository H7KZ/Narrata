import {
  BarChart3,
  Bot,
  ExternalLink,
  GraduationCap,
  KeyRound,
  Presentation,
  UserCheck,
  Users,
} from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Logo } from "../components/brand/Logo";
import { GalleryGrid } from "../components/gallery/GalleryGrid";
import { HeroDemo } from "../components/landing/HeroDemo";
import { LocaleSwitch } from "../components/shell/controls";
import { Button } from "../components/ui/button";

const STEPS = ["story", "model", "engine", "proof"] as const;
/** companies get their own section below */
const AUDIENCES = ["lecturers", "students", "analysts"] as const;
const BUSINESS = [
  { key: "demo", icon: Presentation },
  { key: "training", icon: BarChart3 },
  { key: "agents", icon: Bot },
  { key: "onboarding", icon: Users },
  { key: "hiring", icon: UserCheck },
] as const;

export default async function LandingPage() {
  const t = await getTranslations("landing");
  const nav = await getTranslations("nav");
  const tc = await getTranslations("common");
  return (
    <div className="min-h-dvh bg-paper">
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5 lg:px-10">
        <Link href="/" aria-label="Narrata" className="rounded-[var(--radius-control)]">
          <Logo />
        </Link>
        <nav className="flex items-center gap-1 text-[15px]">
          <Link
            href="/galerie"
            className="hidden rounded-[var(--radius-control)] px-3 py-2 text-ink-soft transition-colors hover:text-ink sm:block"
          >
            {nav("gallery")}
          </Link>
          <Link
            href="/api-docs"
            className="hidden rounded-[var(--radius-control)] px-3 py-2 text-ink-soft transition-colors hover:text-ink sm:block"
          >
            {nav("api")}
          </Link>
          <Button asChild size="sm" className="ml-2">
            <Link href="/studio">{nav("openApp")}</Link>
          </Button>
        </nav>
      </header>

      <main id="main">
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:px-10 lg:pt-14">
          <div>
            <h1 className="max-w-[17ch] text-[2.5rem] font-bold leading-[1.06] text-ink sm:text-[3.25rem]">
              {t("headline")}
            </h1>
            <p className="mt-6 max-w-[56ch] text-lg leading-relaxed text-ink-soft">{t("lede")}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg">
                <Link href="/studio">{t("ctaStart")}</Link>
              </Button>
              <Button asChild size="lg" variant="secondary">
                <Link href="/galerie">{t("ctaGallery")}</Link>
              </Button>
            </div>
          </div>
          <HeroDemo
            story={t("heroStory")}
            caption={t("heroCaption")}
            lateLabel={t("heroLate")}
            revenueLabel={t("heroRevenue")}
          />
        </section>

        <section className="border-y border-rule bg-surface-2">
          <div className="mx-auto max-w-6xl px-5 py-16 lg:px-10">
            <h2 className="text-[1.75rem] font-bold text-ink">{t("howTitle")}</h2>
            {/* a real pipeline, so the steps are numbered and joined by one line */}
            <ol className="mt-10 grid gap-8 md:grid-cols-4 md:gap-6">
              {STEPS.map((k, i) => (
                <li key={k}>
                  <div className="flex items-center gap-3">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full border-2 border-fis bg-surface font-display text-sm font-bold text-teal-strong">
                      {String(i + 1)}
                    </span>
                    {i < STEPS.length - 1 && (
                      <span aria-hidden className="hidden h-0.5 flex-1 bg-rule-strong md:block" />
                    )}
                  </div>
                  <h3 className="mt-4 text-lg font-bold text-ink">{t(`steps.${k}.title`)}</h3>
                  <p className="mt-1.5 text-[15px] leading-relaxed text-ink-soft">{t(`steps.${k}.body`)}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-16 lg:px-10">
          <h2 className="text-[1.75rem] font-bold text-ink">{t("forTitle")}</h2>
          <dl className="mt-8 grid gap-x-10 gap-y-8 md:grid-cols-3">
            {AUDIENCES.map((k) => (
              <div key={k} className="border-l-[3px] border-fis pl-5">
                <dt className="text-lg font-bold text-ink">{t(`audiences.${k}.title`)}</dt>
                <dd className="mt-1 max-w-[56ch] text-[15px] leading-relaxed text-ink-soft">
                  {t(`audiences.${k}.body`)}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section id="firmy" className="border-y border-rule bg-surface-2">
          <div className="mx-auto max-w-6xl px-5 py-16 lg:px-10">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="max-w-2xl">
                <h2 className="text-[1.75rem] font-bold text-ink">{t("biz.title")}</h2>
                <p className="mt-2 text-[17px] leading-relaxed text-ink-soft">{t("biz.lede")}</p>
              </div>
              <Button asChild variant="secondary">
                <Link href="/galerie">{t("biz.cta")}</Link>
              </Button>
            </div>
            <ul className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
              {BUSINESS.map(({ key, icon: Icon }) => (
                <li key={key} className="flex gap-4">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface text-teal ring-1 ring-rule">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <div>
                    <h3 className="text-lg font-bold text-ink">{t(`biz.items.${key}.title`)}</h3>
                    <p className="mt-1 text-[15px] leading-relaxed text-ink-soft">
                      {t(`biz.items.${key}.body`)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-20 lg:px-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <h2 className="text-[1.75rem] font-bold text-ink">{t("galleryTitle")}</h2>
              <p className="mt-2 text-[17px] leading-relaxed text-ink-soft">{t("galleryLede")}</p>
            </div>
            <Link
              href="/galerie"
              className="rounded-[var(--radius-control)] text-[15px] font-semibold text-teal underline-offset-4 hover:underline"
            >
              {t("galleryAll")}
            </Link>
          </div>
          <GalleryGrid limit={3} className="mt-8" />
        </section>

        <section className="border-t border-rule bg-surface-2">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 md:grid-cols-2 lg:px-10">
            <div>
              <h2 className="flex items-center gap-2.5 text-2xl font-bold text-ink">
                <KeyRound className="size-5 text-teal" aria-hidden />
                {t("byokTitle")}
              </h2>
              <p className="mt-3 max-w-[60ch] text-[15px] leading-relaxed text-ink-soft">{t("byokBody")}</p>
            </div>
            <div>
              <h2 className="flex items-center gap-2.5 text-2xl font-bold text-ink">
                <GraduationCap className="size-5 text-teal" aria-hidden />
                {t("fisTitle")}
              </h2>
              <p className="mt-3 max-w-[60ch] text-[15px] leading-relaxed text-ink-soft">{t("fisBody")}</p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-6 text-sm text-slate lg:px-10">
          <span>{tc("affiliation")}</span>
          <div className="flex items-center gap-4">
            <a
              href="https://github.com/H7KZ/Narrata"
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-control)] transition-colors hover:text-ink"
              rel="noreferrer"
            >
              {t("source")}
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
            <LocaleSwitch />
          </div>
        </div>
      </footer>
    </div>
  );
}
