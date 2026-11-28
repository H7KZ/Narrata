import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Logo } from "../components/brand/Logo";
import { GalleryGrid } from "../components/gallery/GalleryGrid";
import { HeroDemo } from "../components/landing/HeroDemo";
import { LocaleSwitch, ThemeSwitch } from "../components/shell/controls";
import { Button } from "../components/ui/button";

const STEPS = ["story", "model", "engine", "proof"] as const;
const AUDIENCES = ["lecturers", "students", "analysts", "business"] as const;

export default async function LandingPage() {
  const t = await getTranslations("landing");
  const nav = await getTranslations("nav");
  const tc = await getTranslations("common");
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5 lg:px-10">
        <Link href="/" aria-label="Narrata">
          <Logo withTagline />
        </Link>
        <nav className="flex items-center gap-1 text-sm">
          <Link
            href="/galerie"
            className="hidden rounded-[var(--radius-control)] px-3 py-2 text-ink-soft hover:text-ink sm:block"
          >
            {nav("gallery")}
          </Link>
          <Link
            href="/api-docs"
            className="hidden rounded-[var(--radius-control)] px-3 py-2 text-ink-soft hover:text-ink sm:block"
          >
            {nav("api")}
          </Link>
          <Button asChild size="sm" className="ml-2">
            <Link href="/studio">{nav("openApp")}</Link>
          </Button>
        </nav>
      </header>

      <main id="main">
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:px-10 lg:pt-16">
          <div>
            <h1 className="max-w-[18ch] text-4xl font-semibold leading-[1.08] text-ink sm:text-5xl">
              {t("headline")}
            </h1>
            <p className="mt-6 max-w-[60ch] text-lg leading-relaxed text-ink-soft">{t("lede")}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg">
                <Link href="/studio">{t("ctaStart")}</Link>
              </Button>
              <Button asChild size="lg" variant="secondary">
                <Link href="/galerie">{t("ctaGallery")}</Link>
              </Button>
            </div>
          </div>
          <HeroDemo story={t("heroStory")} caption={t("heroCaption")} />
        </section>

        <section className="border-y border-rule bg-surface">
          <div className="mx-auto max-w-6xl px-5 py-16 lg:px-10">
            <h2 className="text-2xl font-semibold text-ink">{t("howTitle")}</h2>
            <ol className="mt-8 grid gap-8 md:grid-cols-4">
              {STEPS.map((k, i) => (
                <li key={k} className="relative border-t-2 border-rule pt-4">
                  <span className="absolute -top-[9px] left-0 bg-surface pr-2 font-mono text-xs text-slate">
                    {String(i + 1)}
                  </span>
                  <h3 className="text-base font-semibold text-ink">{t(`steps.${k}.title`)}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink-soft">{t(`steps.${k}.body`)}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-16 lg:px-10">
          <h2 className="text-2xl font-semibold text-ink">{t("forTitle")}</h2>
          <dl className="mt-8 grid gap-x-12 gap-y-8 md:grid-cols-2">
            {AUDIENCES.map((k) => (
              <div key={k} className="border-l-2 border-teal pl-4">
                <dt className="text-base font-semibold text-ink">{t(`audiences.${k}.title`)}</dt>
                <dd className="mt-1.5 max-w-[56ch] text-sm leading-relaxed text-ink-soft">
                  {t(`audiences.${k}.body`)}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="mx-auto max-w-6xl px-5 pb-16 lg:px-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-semibold text-ink">{t("galleryTitle")}</h2>
              <p className="mt-2 text-base leading-relaxed text-slate">{t("galleryLede")}</p>
            </div>
            <Link href="/galerie" className="text-sm font-medium text-teal hover:underline">
              {nav("gallery")}
            </Link>
          </div>
          <GalleryGrid limit={3} className="mt-8" />
        </section>

        <section className="bg-ink text-paper dark:bg-surface">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 md:grid-cols-2 lg:px-10">
            <div>
              <h2 className="text-2xl font-semibold text-paper dark:text-ink">{t("byokTitle")}</h2>
              <p className="mt-3 max-w-[60ch] leading-relaxed text-paper/80 dark:text-ink-soft">
                {t("byokBody")}
              </p>
            </div>
            <div>
              <h2 className="text-2xl font-semibold text-paper dark:text-ink">{t("fisTitle")}</h2>
              <p className="mt-3 max-w-[60ch] leading-relaxed text-paper/80 dark:text-ink-soft">
                {t("fisBody")}
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-8 text-sm text-slate lg:px-10">
        <span>{tc("affiliation")}</span>
        <div className="flex items-center gap-3">
          <a
            href="https://github.com/H7KZ/Narrata"
            className="inline-flex items-center gap-1.5 hover:text-ink"
            rel="noreferrer"
          >
            <ExternalLink className="size-4" />
            GitHub
          </a>
          <ThemeSwitch />
          <LocaleSwitch />
        </div>
      </footer>
    </div>
  );
}
