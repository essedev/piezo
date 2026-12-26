// The addresses of the page's screens. The address names the screen and its item, so a reload
// keeps it; production serves the page for any unknown path.

/**
 * The screens after login: the main menu, the workspace on the live patch, a saved moment, a
 * round of drafts, a song.
 */
export type View = "home" | "patch" | "moment" | "round" | "song";

type Item = "moment" | "round" | "song";

/** The screens that show no item. */
export type Page = Exclude<View, Item>;

/** A screen with the moment, round or song it shows, null on the others. */
export interface Location {
  view: View;
  item: string | null;
}

const PATHS: Record<Page, string> = { home: "/", patch: "/patch" };
// The screens of one item: their address names the item.
const ITEMS: Record<string, Item> = { moments: "moment", rounds: "round", songs: "song" };
// Their addresses before the page spoke English: links and bookmarks still open.
const OLD_ITEMS: Record<string, Item> = { momenti: "moment", bozze: "round", brani: "song" };
const ITEM = /^\/([a-z]+)\/([0-9a-f-]{36})$/;

/** The screen an address opens; the main menu for an unknown one. */
export function locationOf(path: string): Location {
  const match = ITEM.exec(path);
  const view = match && (ITEMS[match[1]] ?? OLD_ITEMS[match[1]]);
  if (view) return { view, item: match[2] };
  return { view: path === PATHS.patch ? "patch" : "home", item: null };
}

/** The address of a screen. */
export function pathOf({ view, item }: Location): string {
  if (view === "home" || view === "patch") return PATHS[view];
  const folder = Object.keys(ITEMS).find((name) => ITEMS[name] === view);
  return `/${folder}/${item}`;
}
