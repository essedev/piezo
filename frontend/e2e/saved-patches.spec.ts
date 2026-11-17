import { expect, test } from "@playwright/test";
import { firstTemplate, resetLivePatch } from "./live-patch.ts";
import { clearSavedPatches } from "./saved-patches.ts";

test.beforeEach(async () => {
  await resetLivePatch();
  await clearSavedPatches();
});

test("save as, then rename, duplicate, delete and open again from the main menu", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/patch");
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();
  const title = page.getByLabel("Patch aperta");

  // The user's own work: the first demo plus a second Cristallo, not saved yet.
  const added = page.locator('.react-flow__node[data-id="cristallo-2"]');
  await page.getByRole("navigation").getByRole("button", { name: "Cristallo" }).click();
  await expect(added).toBeVisible();
  await expect(title).toContainText("non salvata");

  await page.keyboard.press("ControlOrMeta+Shift+s");
  const saveAs = page.getByRole("dialog", { name: "Salva come" });
  await saveAs.getByLabel("Nome").fill("Il mio giro");
  await saveAs.getByRole("button", { name: "Salva" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Salvata come Il mio giro" }),
  ).toBeVisible();
  await expect(title).toHaveText("Il mio giro");
  await expect(page).toHaveTitle("Il mio giro · piezo");

  // In the main menu it is the open one; rename and duplicate it there.
  await page.keyboard.press("ControlOrMeta+o");
  const library = page.getByRole("list", { name: "Le mie patch" });
  await expect(library.getByRole("listitem")).toHaveCount(1);
  await expect(library).toContainText("aperta");
  await library.getByRole("button", { name: "Rinomina Il mio giro" }).click();
  const rename = page.getByRole("dialog", { name: "Rinomina" });
  await rename.getByLabel("Nome").fill("Giro lungo");
  await rename.getByRole("button", { name: "Rinomina" }).click();
  await expect(page.getByRole("region", { name: "Patch aperta" })).toContainText("Giro lungo");
  await library.getByRole("button", { name: "Duplica Giro lungo" }).click();
  await expect(library.getByRole("button", { name: "Apri Giro lungo (copia)" })).toBeVisible();
  await library.getByRole("button", { name: "Elimina Giro lungo (copia)" }).click();
  await page
    .getByRole("dialog", { name: "Elimina patch" })
    .getByRole("button", { name: "Elimina" })
    .click();
  await expect(library.getByRole("listitem")).toHaveCount(1);

  // A saved patch has nothing to lose: a demo opens at once, and the saved one comes back.
  await page.getByRole("button", { name: /Voce semplice/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Untitled, it shows the demo's title until it is saved.
  await expect(title).toHaveText("Voce semplice");
  await expect(page.getByRole("heading", { name: "Respiro" })).toBeVisible();
  await expect(added).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+o");
  await library.getByRole("button", { name: "Apri Giro lungo" }).click();
  await expect(added).toBeVisible();
  await expect(title).toHaveText("Giro lungo");

  // A change, then Save: the same saved patch is overwritten, and the marker goes.
  const ids = async () =>
    ((await (await page.request.get("/api/patches")).json()) as { id: string }[]).map((p) => p.id);
  const before = await ids();
  await page
    .locator('.react-flow__node[data-id="cristallo-2"]')
    .getByRole("slider")
    .first()
    .focus();
  await page.keyboard.press("ArrowUp");
  await expect(title).toContainText("non salvata");
  await expect(page).toHaveTitle("• Giro lungo · piezo");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByRole("status").filter({ hasText: "Salvata Giro lungo" })).toBeVisible();
  await expect(title).toHaveText("Giro lungo");
  expect(await ids()).toEqual(before);
  await page.reload();
  await expect(title).toHaveText("Giro lungo");
  expect(errors).toEqual([]);
});

test("the copies an older piezo kept in the browser move to the server once", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Riprendi" })).toBeVisible();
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
  const library = page.getByRole("list", { name: "Le mie patch" });
  await expect(library.getByRole("button", { name: /^Apri Patch del 5 gen/ })).toHaveCount(1);

  // A second load finds nothing left to move.
  await page.reload();
  await expect(library.getByRole("listitem")).toHaveCount(1);
});
