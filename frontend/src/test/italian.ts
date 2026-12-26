// The tests read the page in Italian, the language the shared cases of contracts/ are written in;
// a test about English chooses it itself.
import { beforeEach } from "vitest";
import { setLocale } from "@engine/locale";

setLocale("it");
beforeEach(() => setLocale("it"));
