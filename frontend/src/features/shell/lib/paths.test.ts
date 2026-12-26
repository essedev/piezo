import { expect, it } from "vitest";
import { locationOf, pathOf } from "./paths";

const ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

it.each([
  ["/", { view: "home", item: null }],
  ["/patch", { view: "patch", item: null }],
  [`/moments/${ID}`, { view: "moment", item: ID }],
  [`/rounds/${ID}`, { view: "round", item: ID }],
  [`/songs/${ID}`, { view: "song", item: ID }],
] as const)("%s names its screen", (path, location) => {
  expect(locationOf(path)).toEqual(location);
  expect(pathOf(location)).toBe(path);
});

it.each([
  ["momenti", "moments"],
  ["bozze", "rounds"],
  ["brani", "songs"],
])("an old /%s/<id> address is the one under /%s", (old, current) => {
  expect(pathOf(locationOf(`/${old}/${ID}`))).toBe(`/${current}/${ID}`);
});

it("opens the main menu for an unknown address", () => {
  for (const path of ["/songs", "/songs/12", `/tostring/${ID}`, "/nowhere"])
    expect(locationOf(path)).toEqual({ view: "home", item: null });
});
