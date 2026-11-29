import { expect, test } from "@playwright/test";
import { watchErrors } from "./helpers";

const PAGES = [
  { path: "/", heading: /propojené tabulky/ },
  { path: "/studio", heading: "Nový příběh" },
  { path: "/galerie", heading: "Galerie" },
  { path: "/datasety", heading: "Moje datasety" },
  { path: "/vyuka", heading: "Výuka" },
  { path: "/api-docs", heading: "API" },
  { path: "/nastaveni", heading: "Nastavení" },
];

for (const p of PAGES)
  test(`${p.path} renders without errors`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(p.path);
    await expect(page.getByRole("heading", { level: 1, name: p.heading })).toBeVisible();
    expect(errors).toEqual([]);
  });

test("navigation rail reaches every section; the old /chat link redirects", async ({ page }) => {
  await page.goto("/studio");
  for (const name of ["Galerie", "Moje datasety", "Výuka", "API", "Nastavení"]) {
    await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
  await page.getByRole("link", { name: "Nový příběh" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Nový příběh" })).toBeVisible();
  await page.goto("/chat");
  await expect(page).toHaveURL(/\/studio$/);
});

test("language switch to English and back", async ({ page }) => {
  await page.goto("/galerie");
  await page.getByRole("radio", { name: "en" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Gallery" })).toBeVisible();
  await page.getByRole("radio", { name: "cs" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Galerie" })).toBeVisible();
});

test("white theme only: a dark OS preference leaves the page white", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/nastaveni");
  await expect(page.getByRole("heading", { level: 1, name: "Nastavení" })).toBeVisible();
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe("rgb(255, 255, 255)");
  await expect(page.getByRole("radio", { name: "Tmavý" })).toHaveCount(0);
});

test("BYOK settings: saving a key shows it masked and sends headers with the next job", async ({ page }) => {
  await page.goto("/nastaveni");
  await page.getByLabel("API klíč").fill("sk-ant-e2e-test-0000");
  await page.getByRole("button", { name: "Uložit" }).click();
  await expect(page.getByText(/klíč sk-a…0000/)).toBeVisible();
  await page.goto("/studio");
  await page.getByRole("button", { name: "Příklad: Dodavatel" }).click();
  const created = page.waitForRequest((r) => r.url().endsWith("/sessions") && r.method() === "POST");
  await page.getByRole("button", { name: "Spustit agenty" }).click();
  const headers = (await created).headers();
  expect(headers["x-llm-provider"]).toBe("anthropic");
  expect(headers["x-llm-key"]).toBe("sk-ant-e2e-test-0000");
  await page.goto("/nastaveni");
  await page.getByRole("button", { name: "Odstranit klíč" }).click();
  await expect(page.getByText("Žádný klíč.", { exact: false })).toBeVisible();
});
