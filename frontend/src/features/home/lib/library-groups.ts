// "My patches" in groups: one per folder, by name, then the patches out of every folder.
// Pure: each group keeps the library's order, the last saved first.
import { getLocale } from "@engine/locale";
import type { Folder, SavedPatchSummary } from "../../documents/lib/api";

/** A folder with the patches it holds. */
export interface FolderGroup {
  folder: Folder;
  patches: SavedPatchSummary[];
}

/** The library grouped: the folders (empty ones too) and the patches in none. */
export interface LibraryGroups {
  folders: FolderGroup[];
  loose: SavedPatchSummary[];
}

/** Groups the patches by folder; a patch whose folder is unknown counts as loose. */
export function groupLibrary(patches: SavedPatchSummary[], folders: Folder[]): LibraryGroups {
  const byId = new Map<string, FolderGroup>(
    folders.map((folder) => [folder.id, { folder, patches: [] }]),
  );
  const loose: SavedPatchSummary[] = [];
  for (const patch of patches) {
    const group = patch.folder_id === null ? undefined : byId.get(patch.folder_id);
    if (group) group.patches.push(patch);
    else loose.push(patch);
  }
  const sorted = [...byId.values()].sort((a, b) =>
    a.folder.name.localeCompare(b.folder.name, getLocale(), { sensitivity: "base" }),
  );
  return { folders: sorted, loose };
}
