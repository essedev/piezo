import { afterEach, expect, test, vi } from "vitest";
import { createFirstAccount } from "./api";

const ACCOUNT = {
  email: "ada@example.com",
  display_name: "Ada",
  password: "correct horse battery",
};

const answer = (status: number, body: unknown) =>
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json(body, { status })));

afterEach(() => vi.unstubAllGlobals());

test("a refused password says why and leaves the form open", async () => {
  answer(422, { detail: "la password deve avere almeno 12 caratteri" });
  expect(await createFirstAccount(ACCOUNT)).toEqual({
    ok: false,
    closed: false,
    message: "Account non creato: la password deve avere almeno 12 caratteri.",
  });
});

test("a malformed body is refused without showing the validator's report", async () => {
  answer(422, { detail: [{ loc: ["body", "email"], msg: "too long" }] });
  expect(await createFirstAccount(ACCOUNT)).toMatchObject({
    message: "Account non creato: controlla i campi.",
  });
});

test("an account made by someone else closes the form", async () => {
  answer(409, { detail: "la registrazione è chiusa" });
  expect(await createFirstAccount(ACCOUNT)).toMatchObject({ ok: false, closed: true });
});
