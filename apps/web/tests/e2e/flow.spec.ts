import { expect, test, type Page } from "@playwright/test";
import { screens, watchErrors } from "./helpers";

/**
 * The whole workflow over the real API + worker with fake domain services (250 ms per step):
 * story → agents → timeline → Generovat data → dataset (overview, dashboard, evidence, tables) →
 * detective → what-if → comparison, reload, cancel → resume. Screenshots: out/e2e-screens/flow/.
 */
const shot = screens("flow");

async function startStory(page: Page) {
  await page.goto("/studio");
  await page.getByRole("button", { name: "Příklad: Dodavatel" }).click();
  const created = page.waitForResponse(
    (r) => r.url().endsWith("/sessions") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Spustit agenty" }).click();
  expect((await created).status()).toBe(201);
  await expect(page).toHaveURL(/\/studio\?s=/);
}

test("story → timeline → data → dashboard → detective → what-if → comparison", async ({ page }) => {
  const errors = watchErrors(page);
  await startStory(page);
  await shot(page, "drafting");
  const canvas = page.getByRole("region", { name: "Plátno" });

  await expect(page.getByText("Návrh příběhu je připravený")).toBeVisible();
  await expect(canvas.getByRole("tab", { name: "Návrh příběhu", selected: true })).toBeVisible();
  await expect(canvas.getByRole("button", { name: "Generovat data" })).toBeEnabled();
  await shot(page, "story-editor");

  await canvas.getByRole("button", { name: "Generovat data" }).click();
  await expect(canvas.getByRole("tab", { name: "Dataset dat1", selected: true })).toBeVisible();
  await expect(canvas.getByText("Důkazy splněny")).toBeVisible();
  // ECharts renders SVG: the overview chart is drawn
  await expect(canvas.locator("[role=img] svg").first()).toBeVisible();
  await shot(page, "dataset-overview");

  await canvas.getByRole("tab", { name: "Dashboard" }).click();
  await expect(canvas.getByText("Řádků celkem")).toBeVisible();
  await shot(page, "dataset-dashboard");
  await canvas.getByRole("tab", { name: "Důkazy" }).click();
  await expect(canvas.getByText("✓ splněno").first()).toBeVisible();
  await canvas.getByRole("tab", { name: "Tabulky" }).click();
  await expect(canvas.getByText(/objednavky/).first()).toBeVisible();
  await shot(page, "dataset-tables");

  await page.getByRole("button", { name: "Spustit detektiva" }).last().click();
  await expect(page.getByText(/Detektiv data neznal a našel 100 %/)).toBeVisible();
  await shot(page, "detective");

  await page.getByRole("button", { name: "Co kdyby byl dopad poloviční?" }).last().click();
  await expect(canvas.getByRole("tab", { name: "Dataset dat2" })).toBeVisible();
  await canvas.getByRole("tab", { name: "Dataset dat2" }).click();
  await canvas.getByRole("tab", { name: "Porovnání s dat1" }).click();
  await expect(canvas.getByText("objednavky.count")).toBeVisible();
  await shot(page, "compare");

  // reload: the thread is rebuilt from the SSE replay (Postgres), without duplicates
  await page.reload();
  await expect(canvas.getByRole("tab", { name: "Dataset dat2" })).toBeVisible();
  await expect(canvas.getByRole("tab", { name: "Dataset dat1" })).toHaveCount(1);
  // the session is listed under my datasets
  await page.goto("/datasety");
  await expect(page.getByText("E-shop s domácími spotřebiči").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("cancel while drafting, then resume", async ({ page }) => {
  const errors = watchErrors(page);
  await startStory(page);
  await page.getByRole("button", { name: "Zrušit" }).click();
  await expect(page.getByText("Návrh byl zrušen. Můžu v něm pokračovat.")).toBeVisible();
  await page.getByRole("button", { name: "Pokračovat" }).click();
  await expect(page.getByText("Návrh příběhu je připravený")).toBeVisible();
  expect(errors).toEqual([]);
});
