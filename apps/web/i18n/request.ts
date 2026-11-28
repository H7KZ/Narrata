/**
 * Locale without URL prefixes: the NEXT_LOCALE cookie (set by the language switch), else the
 * browser's Accept-Language, else Czech. Generated data has its own locale per dataset.
 */
import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";

export const LOCALES = ["cs", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const LOCALE_COOKIE = "NEXT_LOCALE";

const isLocale = (v: string | undefined): v is Locale => v === "cs" || v === "en";

export default getRequestConfig(async () => {
  const fromCookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  let locale: Locale = "cs";
  if (isLocale(fromCookie)) locale = fromCookie;
  else {
    const accept = (await headers()).get("accept-language") ?? "";
    const first = accept.split(",")[0]?.trim().slice(0, 2).toLowerCase();
    if (first === "en") locale = "en";
  }
  const messages = (await import(`../messages/${locale}.json`)) as { default: Record<string, unknown> };
  return { locale, messages: messages.default, timeZone: "Europe/Prague" };
});
