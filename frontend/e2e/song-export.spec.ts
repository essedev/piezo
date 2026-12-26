import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { BASE_URL } from "./account.ts";
import { firstTemplate, resetLivePatch } from "./live-patch.ts";
import { clearSongs } from "./songs.ts";

test("the editor renders, plays and downloads authenticated mixes, stems and loops", async ({
  page,
}) => {
  await resetLivePatch();
  await clearSongs();
  const response = await page.request.post("/api/songs", {
    headers: { Origin: BASE_URL },
    data: {
      title: "Video",
      document: {
        length_s: 2,
        tracks: [{ id: "test", name: "Test", patch: firstTemplate() }],
      },
    },
  });
  expect(response.status(), await response.text()).toBe(201);
  const { id } = (await response.json()) as { id: string };
  await page.goto(`/brani/${id}`);
  const panel = page.getByRole("region", { name: "Esporta audio" });
  await panel.getByLabel("Tracce separate").check();
  await panel.getByRole("button", { name: "Crea render" }).click();
  await panel.getByRole("button", { name: "Ascolta il render" }).click();
  await panel.getByRole("button", { name: "Ferma il render" }).click();
  for (const [label, signature] of [
    ["WAV 24 bit", "RIFF"],
    ["FLAC", "fLaC"],
    ["Tracce ZIP", "PK"],
  ] as const) {
    const link = panel.getByRole("link", { name: label });
    await expect(link).toHaveAttribute("href", new RegExp(`^/api/songs/${id}/renders/`));
    const download = page.waitForEvent("download");
    await link.click();
    const file = await readFile(await (await download).path());
    expect(file.subarray(0, signature.length).toString()).toBe(signature);
  }
  await panel.getByLabel("Loop continuo").check();
  await panel.getByRole("button", { name: "Crea loop" }).click();
  const download = page.waitForEvent("download");
  await panel.getByRole("link", { name: "WAV 24 bit" }).click();
  const wav = await readFile(await (await download).path());
  expect(wav.readUInt32LE(wav.indexOf("data") + 4)).toBe(2 * 48000 * 2 * 3);
  await page.getByRole("spinbutton", { name: "Tempo" }).fill("133");
  await expect(panel.getByText(/Il render è della versione 1/)).toBeVisible();
  await expect(panel.getByRole("link")).toHaveCount(0);
});
