import { expect, test } from "vitest";
import { newSongTitle } from "./new-title";

test("a new song takes the number after the count", () => {
  expect(newSongTitle([])).toBe("Brano 1");
  expect(newSongTitle(["Brano 1", "Notturno"])).toBe("Brano 3");
});

test("a number still in use after a deletion is skipped", () => {
  expect(newSongTitle(["Brano 2", "Brano 3"])).toBe("Brano 4");
});
