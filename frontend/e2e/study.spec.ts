import { expect, test } from "@playwright/test";
import { resetLivePatch } from "./live-patch.ts";

test.beforeEach(resetLivePatch);

test("Studio is a small book: index, search, links, back and forward", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/patch");
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();

  // A module's kind lands on its page, with the index one click away.
  await page.getByRole("button", { name: "Apri la scheda di Cristallo in Studio" }).click();
  const study = page.getByRole("complementary", { name: "Come funziona: Cristallo" });
  await expect(study.getByText("Deriva", { exact: true })).toBeVisible();
  await study.getByRole("button", { name: "Indice" }).click();
  const index = page.getByRole("complementary", { name: /Cristallo/ });
  await expect(index.getByRole("region", { name: "Guida" }).getByRole("button")).toHaveCount(8);
  await expect(index.getByRole("button", { name: /^Cristallo/ })).toHaveAttribute(
    "aria-current",
    "page",
  );

  // The search ignores accents, and its letters are not shortcuts (I would go immersive).
  // Enter opens the first hit.
  const search = index.getByRole("searchbox", { name: "Cerca in Studio" });
  await expect(search).toBeFocused();
  await search.pressSequentially("velocita");
  await expect(index.getByRole("region", { name: "Risultati" })).toContainText("Tastiera");
  expect(await page.evaluate(() => localStorage.getItem("piezo.immersive"))).not.toBe("1");
  await search.fill("segnali");
  await search.press("Enter");
  const signals = page.getByRole("complementary", { name: "Studio: I segnali" });
  await expect(signals.getByRole("heading", { name: "I segnali" })).toBeVisible();
  await expect(signals.getByRole("navigation", { name: "In questa pagina" })).toBeVisible();

  // A link inside the page opens another page; back and forward walk the history.
  await signals.getByRole("button", { name: "Pendolo", exact: true }).click();
  await expect(page.getByRole("complementary", { name: "Come funziona: Pendolo" })).toBeVisible();
  await page.getByRole("button", { name: "Pagina precedente" }).click();
  await expect(signals).toBeVisible();
  await page.getByRole("button", { name: "Pagina precedente" }).click();
  await expect(study).toBeVisible();
  await page.getByRole("button", { name: "Pagina successiva" }).click();
  await expect(signals).toBeVisible();
  await signals.getByRole("button", { name: /Pagina dopo/ }).click();
  const families = page.getByRole("complementary", { name: "Studio: Famiglie e comportamenti" });
  await expect(families).toBeVisible();

  // Esc closes; the menu opens it again on the page last read, also after a reload.
  await page.keyboard.press("Escape");
  await expect(families).toHaveCount(0);
  await page.reload();
  await page.getByRole("menubar").getByRole("menuitem", { name: "Visualizza" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Studio" }).click();
  await expect(families).toBeVisible();

  // Aiuto > Guida opens the introduction, also over another page.
  await page.getByRole("menubar").getByRole("menuitem", { name: "Aiuto" }).click();
  await page.getByRole("menuitem", { name: "Guida" }).click();
  await expect(page.getByRole("complementary", { name: "Studio: Introduzione" })).toBeVisible();

  // The width follows the handle and is remembered.
  const handle = page.getByRole("separator", { name: "Larghezza di Studio" });
  const before = Number(await handle.getAttribute("aria-valuenow"));
  await handle.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(handle).toHaveAttribute("aria-valuenow", String(before + 24));
  await page.reload();
  await page.getByRole("menubar").getByRole("menuitem", { name: "Visualizza" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Studio" }).click();
  await expect(handle).toHaveAttribute("aria-valuenow", String(before + 24));
  expect(errors).toEqual([]);
});
