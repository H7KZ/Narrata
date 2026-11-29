import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Source_Sans_3, Titillium_Web } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Providers } from "./providers";
import "./globals.css";
import "./a2ui.css";
import "./chat.css";

/* The typefaces of the FIS VŠE website: Titillium Web for headings, Source Sans for text. */
const display = Titillium_Web({
  subsets: ["latin", "latin-ext"],
  weight: ["600", "700"],
  variable: "--font-titillium",
});
const sans = Source_Sans_3({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-source-sans",
});
const mono = IBM_Plex_Mono({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500"],
  variable: "--font-plex-mono",
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return {
    title: { default: t("title"), template: "%s · Narrata" },
    description: t("description"),
    applicationName: "Narrata",
    icons: { icon: "/icon.svg" },
  };
}

export const viewport: Viewport = { themeColor: "#ffffff", colorScheme: "light" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <body className="min-h-dvh font-sans antialiased">
        <NextIntlClientProvider>
          <Providers>{children}</Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
