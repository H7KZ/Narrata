import { expect, test } from "@playwright/test";
import { screens, watchErrors } from "./helpers";

/**
 * Screenshot review: every main page (white theme only) at desktop and phone width, plus a gallery
 * session. Files land in out/e2e-screens/review/ for a human (or an agent) to look at.
 */
const shot = screens("review");
const PAGES = ["/", "/studio", "/galerie", "/vyuka", "/api-docs", "/nastaveni"];

for (const width of [1440, 390])
  test(`review ${String(width)}px`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width, height: width > 500 ? 900 : 844 });
    for (const path of PAGES) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      // no horizontal overflow on any page
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${path} overflows by ${String(overflow)}px`).toBeLessThanOrEqual(1);
      await shot(page, `${String(width)}-${path === "/" ? "landing" : path.slice(1)}`, true);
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

test("a laptop width with the nav rail shows one pane at a time instead of a cramped split", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto("/galerie");
  await page
    .getByRole("link", { name: /Otevřít dataset/ })
    .first()
    .click();
  await expect(page.getByRole("button", { name: "Chat", pressed: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Plátno" })).toBeHidden();
  await page.getByRole("button", { name: /^Plátno/ }).click();
  await expect(page.getByRole("region", { name: "Plátno" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Konverzace" })).toBeHidden();
});

test("a gallery case replays like a live run; Zobrazit vše skips; the detective waits to be asked", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto("/galerie");
  const href = await page
    .getByRole("link", { name: /Otevřít dataset/ })
    .first()
    .getAttribute("href");
  await page.goto(`${href ?? "/studio"}&replay=1`);
  const skip = page.getByRole("button", { name: "Zobrazit vše" });
  await expect(skip).toBeVisible();
  // while replaying, the data is not there yet
  await expect(page.getByRole("tab", { name: /Dataset dat1/ })).toHaveCount(0);
  await skip.click();
  await expect(page.getByRole("tab", { name: /Dataset dat1/ }).first()).toBeVisible();
  await expect(skip).toBeHidden();
  // the blind detective's answer is not opened on its own (no spoiler)
  await expect(page.getByRole("tab", { name: /Slepý detektiv/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Ukázat detektiva" }).first().click();
  await expect(page.getByRole("tab", { name: /Slepý detektiv/ }).first()).toBeVisible();
  // "Přehrát znovu" starts it again
  await page.getByRole("button", { name: "Přehrát znovu" }).click();
  await expect(page.getByRole("button", { name: "Zobrazit vše" })).toBeVisible();
  expect(errors).toEqual([]);
});
