import { expect, test } from "@playwright/test";
import { resetLivePatch } from "./live-patch.ts";

test.beforeEach(resetLivePatch);

test("the menu bar works from the keyboard and runs its commands", async ({ page }) => {
  await page.goto("/patch");
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();
  const bar = page.getByRole("menubar");

  // F10 reaches the bar; arrows move and open, Esc closes and then leaves.
  await page.keyboard.press("F10");
  await expect(bar.getByRole("menuitem", { name: "File" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  const edit = page.getByRole("menu", { name: "Modifica" });
  await expect(edit).toBeVisible();
  await page.keyboard.press("ArrowRight");
  const view = page.getByRole("menu", { name: "Visualizza" });
  await expect(view.getByRole("menuitemcheckbox", { name: /Vista immersiva/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(view).toHaveCount(0);
  await expect(bar.getByRole("menuitem", { name: "Visualizza" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(bar.getByRole("menuitem", { name: "Visualizza" })).not.toBeFocused();

  // A toggle in Visualizza hides the minimap and the legend, and remembers it.
  await bar.getByRole("menuitem", { name: "Visualizza" }).click();
  await view.getByRole("menuitemcheckbox", { name: "Minimappa e legenda" }).click();
  await expect(page.getByLabel("Colori dei cavi")).toHaveCount(0);
  await bar.getByRole("menuitem", { name: "Visualizza" }).click();
  await expect(view.getByRole("menuitemcheckbox", { name: "Minimappa e legenda" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await view.getByRole("menuitemcheckbox", { name: "Minimappa e legenda" }).click();
  await expect(page.getByLabel("Colori dei cavi")).toBeVisible();

  // Arrange modules lays the modules out on the server; a second time there is nothing to do.
  await bar.getByRole("menuitem", { name: "Visualizza" }).click();
  await view.getByRole("menuitem", { name: "Disponi i moduli" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: /Moduli disposti|già in ordine/ }),
  ).toBeVisible();
  await bar.getByRole("menuitem", { name: "Visualizza" }).click();
  await view.getByRole("menuitem", { name: "Disponi i moduli" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "I moduli sono già in ordine." }),
  ).toBeVisible();

  // A change makes undo available; the menu entry and Cmd+Z do the same.
  await page.getByRole("navigation").getByRole("button", { name: "Cristallo" }).click();
  const added = page.locator('.react-flow__node[data-id="cristallo-2"]');
  await expect(added).toBeVisible();
  await bar.getByRole("menuitem", { name: "Modifica" }).click();
  await edit.getByRole("menuitem", { name: /Annulla/ }).click();
  await expect(added).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(added).toBeVisible();

  // Cmd+S on a patch never saved asks for a name; the help panel lists the shortcuts.
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByRole("dialog", { name: "Salva come" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await bar.getByRole("menuitem", { name: "Aiuto" }).click();
  await page.getByRole("menuitem", { name: /Scorciatoie e comandi/ }).click();
  await expect(page.getByRole("region", { name: "Scorciatoie e comandi" })).toContainText(
    "Salva come",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: "Scorciatoie e comandi" })).toHaveCount(0);
});
