import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword, newDeviceKey, seal, open } from "./crypto";
import { appendEntry, verifyChain, type AuditEntry } from "./audit";
import { shiftToUtc, isValidTimeZone } from "./time";
import { coverageSlots, doubleBookings } from "./coverage";

describe("crypto", () => {
  it("verifies passwords", async () => {
    const h = await hashPassword("correct horse", 1000);
    expect(await verifyPassword("correct horse", h)).toBe(true);
    expect(await verifyPassword("wrong", h)).toBe(false);
  });
  it("seals and opens", async () => {
    const k = await newDeviceKey();
    const s = await seal(k, "xai-secret");
    expect(s).not.toContain("xai-secret");
    expect(await open(k, s)).toBe("xai-secret");
  });
});

describe("audit chain", () => {
  it("detects tampering", async () => {
    const e: AuditEntry[] = [];
    for (const a of ["a", "b", "c"]) e.push(await appendEntry(e.at(-1), { actorId: "u", action: a, target: "t" }));
    expect(await verifyChain(e)).toBeNull();
    e[1] = { ...e[1], action: "forged" };
    expect(await verifyChain(e)).toBe(2);
  });
});

describe("time zones", () => {
  it("validates zones", () => { expect(isValidTimeZone("Asia/Colombo")).toBe(true); expect(isValidTimeZone("Mars/Base")).toBe(false); });
  it("handles overnight shifts", () => {
    const s = shiftToUtc({ date: "2025-03-03", start: "22:00", end: "06:00", tz: "UTC" });
    expect(s.hours).toBe(8);
    expect(s.end.toISOString()).toBe("2025-03-04T06:00:00.000Z");
  });
  it("uses real elapsed time across US spring-forward", () => {
    const s = shiftToUtc({ date: "2025-03-08", start: "22:00", end: "06:00", tz: "America/New_York" });
    expect(s.hours).toBe(7);
  });
  it("uses real elapsed time across US fall-back", () => {
    const s = shiftToUtc({ date: "2025-11-01", start: "22:00", end: "06:00", tz: "America/New_York" });
    expect(s.hours).toBe(9);
  });
  it("converts Colombo (+05:30) correctly", () => {
    expect(shiftToUtc({ date: "2025-06-02", start: "08:00", end: "16:00", tz: "Asia/Colombo" }).start.toISOString()).toBe("2025-06-02T02:30:00.000Z");
  });
});

describe("coverage", () => {
  const H = 3600_000;
  it("five agents on the same shift is valid, not a conflict", () => {
    const as = ["a", "b", "c", "d", "e"].map((employeeId) => ({ employeeId, start: 8 * H, end: 16 * H }));
    expect(doubleBookings(as)).toHaveLength(0);
    const slots = coverageSlots([{ start: 8 * H, end: 16 * H, min: 5 }], as, 8 * H, 16 * H, H);
    expect(slots.every((s) => s.level === "ok")).toBe(true);
  });
  it("flags understaffing and none-required intervals", () => {
    const slots = coverageSlots([{ start: 0, end: 2 * H, min: 2, target: 3 }], [{ employeeId: "a", start: 0, end: H }, { employeeId: "b", start: 0, end: 2 * H }], 0, 3 * H, H);
    expect(slots.map((s) => s.level)).toEqual(["warning", "under", "none"]);
  });
  it("detects same-employee double booking", () => {
    expect(doubleBookings([{ employeeId: "a", start: 0, end: 5 }, { employeeId: "a", start: 4, end: 9 }])).toHaveLength(1);
  });
});
