import { expect, test } from "@playwright/test";
import { screens, watchErrors } from "./helpers";

/**
 * Screenshot review: every main page in light and dark, desktop and phone width, plus a gallery
 * session. Files land in out/e2e-screens/review/ for a human (or an agent) to look at.
 */
const shot = screens("review");
const PAGES = ["/", "/studio", "/galerie", "/vyuka", "/api-docs", "/nastaveni"];

for (const scheme of ["light", "dark"] as const)
  for (const width of [1440, 390])
    test(`review ${scheme} ${String(width)}px`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: width > 500 ? 900 : 844 });
      for (const path of PAGES) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        // no horizontal overflow on any page
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `${path} overflows by ${String(overflow)}px`).toBeLessThanOrEqual(1);
        await shot(page, `${scheme}-${String(width)}-${path === "/" ? "landing" : path.slice(1)}`, true);
      }
      expect(errors).toEqual([]);
    });

test("review a gallery session", async ({ page }) => {
  await page.goto("/galerie");
  await page
    .getByRole("link", { name: /Otevřít dataset/ })
    .first()
    .click();
  await expect(page.getByText("Galerie · jen pro čtení")).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Plátno" })
      .getByRole("tab", { name: /Dataset dat/ })
      .first(),
  ).toBeVisible();
  await shot(page, "gallery-session");
});
