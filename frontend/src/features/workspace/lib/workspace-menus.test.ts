import { describe, expect, it } from "vitest";
import type { MenuEntry } from "./menu-model";
import { workspaceMenus, type WorkspaceCommands } from "./workspace-menus";

const noop = () => {};
const commands = (available: WorkspaceCommands["available"]): WorkspaceCommands =>
  new Proxy({ available } as WorkspaceCommands, {
    get: (target, key) => (key in target ? target[key as keyof WorkspaceCommands] : noop),
  });

const labels = (entries: MenuEntry[]) =>
  entries.map((e) => (e.kind === "separator" ? "-" : e.label));

describe("workspace menus", () => {
  it("leave out the entries of a feature turned off, and the separator it leaves behind", () => {
    const all = workspaceMenus(commands({ layers: true, moments: true, screensaver: true }));
    const none = workspaceMenus(commands({ layers: false, moments: false, screensaver: false }));
    const file = (menus: typeof all) => labels(menus[0].entries);
    expect(file(all)).toContain("I miei momenti");
    expect(file(none)).not.toContain("I miei momenti");
    expect(file(none).join(" ")).not.toMatch(/(^| )- -( |$)/);
    const view = (menus: typeof all) => labels(menus[2].entries);
    expect(view(all)).toEqual(expect.arrayContaining(["Livelli", "Salvaschermo", "Funzioni…"]));
    expect(view(none)).not.toContain("Livelli");
    expect(view(none)).not.toContain("Salvaschermo");
    expect(view(none)).toContain("Funzioni…");
  });

  it("never start or end a menu with a separator", () => {
    for (const menu of workspaceMenus(
      commands({ layers: false, moments: false, screensaver: false }),
    )) {
      expect(menu.entries[0].kind).not.toBe("separator");
      expect(menu.entries.at(-1)?.kind).not.toBe("separator");
    }
  });
});
