import { describe, expect, it } from "vitest";
import { formatModified } from "./dates";

describe("formatModified", () => {
  const now = new Date(2026, 10, 17, 18, 0);
  it("names today and yesterday, dates the rest", () => {
    expect(formatModified(new Date(2026, 10, 17, 14, 5).toISOString(), now)).toBe("oggi 14:05");
    expect(formatModified(new Date(2026, 10, 16, 23, 59).toISOString(), now)).toBe("ieri 23:59");
    expect(formatModified(new Date(2026, 10, 2, 9, 30).toISOString(), now)).toBe("2 nov 09:30");
    expect(formatModified(new Date(2025, 0, 5).toISOString(), now)).toBe("5 gen 2025");
  });
  it("says nothing for a date it cannot read", () => {
    expect(formatModified("not a date", now)).toBe("");
  });
});
