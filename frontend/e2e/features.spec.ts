import { expect, test } from "@playwright/test";
import { resetLivePatch } from "./live-patch.ts";

test.beforeEach(resetLivePatch);

test("a feature turned off leaves menus and bar, on every load, until turned on", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/patch");
  const bar = page.getByRole("menubar");
  const record = page.getByRole("button", { name: /Registra/ });
  await expect(record).toBeVisible();

  await bar.getByRole("menuitem", { name: "Visualizza" }).click();
  await page.getByRole("menuitem", { name: "Funzioni…" }).click();
  const dialog = page.getByRole("dialog", { name: "Funzioni" });
  await dialog.getByRole("switch", { name: "Momenti" }).click();
  await dialog.getByRole("switch", { name: "Livelli" }).click();
  await expect(dialog.getByRole("switch", { name: "Livelli" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await dialog.getByRole("button", { name: "Fatto" }).click();
  await expect(record).toHaveCount(0);

  // The choice is the account's: it is still there after a reload.
  await page.reload();
  await expect(page.getByLabel("Patch aperta")).toBeVisible();
  await expect(record).toHaveCount(0);
  await bar.getByRole("menuitem", { name: "Visualizza" }).click();
  await expect(page.getByRole("menuitemcheckbox", { name: "Livelli" })).toHaveCount(0);
  await bar.getByRole("menuitem", { name: "File" }).click();
  await expect(page.getByRole("menuitem", { name: "I miei momenti" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await bar.getByRole("menuitem", { name: "Visualizza" }).click();
  await page.getByRole("menuitem", { name: "Funzioni…" }).click();
  await dialog.getByRole("switch", { name: "Momenti" }).click();
  await dialog.getByRole("button", { name: "Fatto" }).click();
  await expect(record).toBeVisible();
  expect(errors).toEqual([]);
});
