import { describe, expect, it } from "vitest";
import type { Folder, SavedPatchSummary } from "../../documents/lib/api";
import { groupLibrary } from "./library-groups";

const patch = (id: string, folder: string | null): SavedPatchSummary => ({
  id,
  name: id,
  origin: "user",
  parent_id: null,
  folder_id: folder,
  created_at: "",
  updated_at: "",
  module_types: [],
});
const folder = (id: string, name: string): Folder => ({ id, name, created_at: "" });

describe("library groups", () => {
  it("groups by folder in name order, keeps the library's order inside, empty folders too", () => {
    const groups = groupLibrary(
      [patch("c", "t"), patch("b", null), patch("a", "t"), patch("x", "gone")],
      [folder("t", "launch teaser"), folder("p", "Prove")],
    );
    expect(groups.folders.map((g) => [g.folder.name, g.patches.map((p) => p.id)])).toEqual([
      ["launch teaser", ["c", "a"]],
      ["Prove", []],
    ]);
    // A folder the list does not know yet (deleted meanwhile) leaves its patch loose.
    expect(groups.loose.map((p) => p.id)).toEqual(["b", "x"]);
  });
});
