import { expect, test } from "@playwright/test";
import { firstTemplate, resetLivePatch } from "./live-patch.ts";
import { clearSavedPatches } from "./saved-patches.ts";

test.beforeEach(async () => {
  await resetLivePatch();
  await clearSavedPatches();
});

test("the copy kept before a template is on the server after a reload", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();

  // The user's own work: the first template plus a second Cristallo.
  const added = page.locator('.react-flow__node[data-id="cristallo-2"]');
  await page.getByRole("navigation").getByRole("button", { name: "Cristallo" }).click();
  await expect(added).toBeVisible();

  await page.getByRole("button", { name: "Modelli" }).click();
  await page.getByRole("menuitem", { name: /Voce semplice/ }).click();
  await expect(added).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Caricato" })).toContainText(
    "Le mie patch",
  );

  await page.reload();
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();
  await page.getByRole("button", { name: "Modelli" }).click();
  const copy = page.getByRole("menuitem", { name: /Patch del/ });
  await expect(copy).toHaveCount(1);
  await expect(copy).toContainText("suona da sola");
  await copy.click();
  await expect(added).toBeVisible();
  expect(errors).toEqual([]);
});

test("the copies an older piezo kept in the browser move to the server once", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();
  const copies = [
    { id: "p1", savedAt: new Date(2026, 0, 5, 10, 30).getTime(), patch: firstTemplate() },
    { id: "p2", savedAt: new Date(2026, 0, 6, 10, 30).getTime(), patch: { modules: "nope" } },
  ];
  await page.evaluate(
    (data) => localStorage.setItem("piezo.saved-patches", data),
    JSON.stringify(copies),
  );

  await page.reload();
  await expect(
    page.getByText("Una copia salvata in questo browser non era una patch valida"),
  ).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("piezo.saved-patches")))
    .toBeNull();
  await page.getByRole("button", { name: "Modelli" }).click();
  await expect(page.getByRole("menuitem", { name: /Patch del 5 gen/ })).toHaveCount(1);

  // A second load finds nothing left to move.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();
  await page.getByRole("button", { name: "Modelli" }).click();
  await expect(page.getByRole("menuitem", { name: /Patch del/ })).toHaveCount(1);
});
