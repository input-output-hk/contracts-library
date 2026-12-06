import { describe, expect, it } from "vitest";
import {
  DEFAULT_PROPOSE_TTL_MS,
  proposalTiming,
} from "../../src/settings/settings";

describe("proposalTiming", () => {
  it("anchors next_apply on the validity window's end", () => {
    const timing = proposalTiming({
      validFrom: 1_010_000,
      applyDelay: 60_000,
      ttlMs: 120_000,
    });
    expect(timing.untilMs).toBe(1_130_000);
    expect(timing.nextApply).toBe(1_130_000 + 60_000);
  });

  it("defaults the validity window to DEFAULT_PROPOSE_TTL_MS", () => {
    const validFrom = 2_000_000;
    const timing = proposalTiming({ validFrom, applyDelay: 0 });
    expect(timing.untilMs).toBe(validFrom + DEFAULT_PROPOSE_TTL_MS);
  });

  it("keeps next_apply >= upper + apply_delay when the bound is rounded down", () => {
    // The builder turns `untilMs` into the start of the slot containing it,
    // so the upper bound the validator sees is at most `untilMs`.
    const slotLength = 1_000;
    const applyDelay = 30_000;
    const timing = proposalTiming({
      validFrom: 1_234_000,
      applyDelay,
      ttlMs: 45_500,
    });
    const upper = Math.floor(timing.untilMs / slotLength) * slotLength;
    expect(upper).toBeLessThanOrEqual(timing.untilMs);
    expect(timing.nextApply).toBeGreaterThanOrEqual(upper + applyDelay);
  });
});
