import { say } from "@engine/locale";

/** "Song 3" with two songs, or the next number free: a deleted song leaves the count behind. */
export function newSongTitle(titles: readonly string[]): string {
  const taken = new Set(titles);
  for (let number = titles.length + 1; ; number += 1) {
    const title = say(`Song ${number}`, `Brano ${number}`);
    if (!taken.has(title)) return title;
  }
}
