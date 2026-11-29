import { expect, test } from "@playwright/test";
import { screens, watchErrors } from "./helpers";

const shot = screens("teaching");

test("lecturer creates an assignment from the gallery; a student submits; the lecturer sees it", async ({
  page,
  context,
}) => {
  const errors = watchErrors(page);
  await page.goto("/vyuka");
  await page.getByRole("combobox", { name: "Dataset" }).click();
  await page.getByRole("option").filter({ hasText: "Galerie:" }).first().click();
  await page.getByLabel("Název zadání").fill("Cvičení e2e");
  await page.getByLabel("Zadání pro studenty").fill("Najděte, co se v datech změnilo.");
  await page.getByRole("button", { name: "Vytvořit zadání" }).click();
  await expect(page.getByRole("heading", { name: "Zadání je připravené" })).toBeVisible();
  await shot(page, "created");
  const studentUrl = await page.locator("#student-link").inputValue();
  const manageUrl = await page.locator("#manage-link").inputValue();
  expect(manageUrl).toContain("#t=");

  const student = await context.newPage();
  await student.goto(studentUrl);
  await expect(student.getByRole("heading", { level: 1, name: "Cvičení e2e" })).toBeVisible();
  await expect(student.getByRole("tab").first()).toBeVisible();
  await student.getByLabel("Jméno nebo přezdívka").fill("Jana");
  await student.getByLabel("Co se stalo").fill("Dodavatel zpožďuje dodávky");
  await student.getByLabel("Od kdy").fill("2025-03-01");
  await student.getByLabel("Koho se to týká").fill("SUP-002");
  await student.getByRole("button", { name: "Odevzdat" }).click();
  await expect(student.getByText("Odevzdáno.").first()).toBeVisible();
  await shot(student, "student-submitted");
  // the submission survives a reload (receipt in this browser)
  await student.reload();
  await expect(student.getByRole("heading", { name: "Vaše odevzdání" })).toBeVisible();
  await expect(student.getByText("Dodavatel zpožďuje dodávky")).toBeVisible();

  await page.goto(manageUrl);
  await expect(page.getByRole("heading", { name: "Skutečný příběh" })).toBeVisible();
  await page.getByRole("button", { name: /Jana/ }).click();
  await page.getByRole("radio", { name: "Uznat" }).first().click();
  await page.getByLabel("Body").fill("7");
  await page.getByLabel("Komentář pro studenta").fill("Dobrá práce, chybí datum konce.");
  await page.getByRole("button", { name: "Uložit hodnocení" }).click();
  await expect(page.getByText("7/10 b.")).toBeVisible();
  await shot(page, "manage");
  await page.getByRole("button", { name: "Odhalit příběh studentům" }).click();
  await expect(page.getByText("Příběh je odhalený").first()).toBeVisible();

  await student.reload();
  await expect(student.getByRole("heading", { name: "Příběh za daty" })).toBeVisible();
  await expect(student.getByText("7 / 10 bodů")).toBeVisible();
  await expect(student.getByText("Dobrá práce, chybí datum konce.")).toBeVisible();
  await shot(student, "student-reviewed");
  expect(errors).toEqual([]);
});

test("a wrong manage link is refused", async ({ page }) => {
  await page.goto("/vyuka/spravovat/00000000-0000-4000-8000-000000000000#t=wrong");
  await expect(page.getByText("Tento odkaz pro správu neplatí.", { exact: false })).toBeVisible();
});
