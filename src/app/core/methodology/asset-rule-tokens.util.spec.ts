import { describe, expect, it } from "vitest";

import { SAMPLE_THRESHOLDS } from "../../../testing/asset-thresholds";
import { assetRuleTokens } from "./asset-rule-tokens.util";
import { renderMethodologyCopy } from "./methodology-render.util";

describe("assetRuleTokens", () => {
  it("renders each backend number with its unit, as a `{{assetRules.<field>}}` token", () => {
    const tokens = assetRuleTokens(SAMPLE_THRESHOLDS);

    expect(Object.keys(tokens).sort()).toEqual(
      Object.keys(SAMPLE_THRESHOLDS)
        .map((field) => `assetRules.${field}`)
        .sort(),
    );
    expect(
      renderMethodologyCopy("{{assetRules.ridersToConfirm}}, {{assetRules.quietCloseHours}}", {
        ...tokens,
      }),
    ).toBe("3 riders, 48 hours");
    expect(tokens["assetRules.undoMinutes"]).toBe("20 minutes");
    expect(tokens["assetRules.newIssuesPerDay"]).toBe("6 new breakdowns");
    expect(tokens["assetRules.entriesPerDay"]).toBe("40 reports and votes");
    expect(tokens["assetRules.noteMaxLength"]).toBe("150 characters");
    expect(tokens["assetRules.flagsPerDay"]).toBe("7 flags");
    expect(tokens["assetRules.flagAccountsToHide"]).toBe("3 accounts");
    expect(tokens["assetRules.noteHoldHours"]).toBe("12 hours");
  });

  it("reads as English when a number is 1", () => {
    const tokens = assetRuleTokens({
      ...SAMPLE_THRESHOLDS,
      ridersToConfirm: 1,
      quietCloseHours: 1,
      minAccountAgeDays: 1,
      undoMinutes: 1,
      newIssuesPerDay: 1,
      entriesPerDay: 1,
      noteMaxLength: 1,
      flagsPerDay: 1,
      flagAccountsToHide: 1,
    });

    expect(tokens["assetRules.ridersToConfirm"]).toBe("1 rider");
    expect(tokens["assetRules.quietCloseHours"]).toBe("1 hour");
    expect(tokens["assetRules.minAccountAgeDays"]).toBe("1 day");
    expect(tokens["assetRules.undoMinutes"]).toBe("1 minute");
    expect(tokens["assetRules.newIssuesPerDay"]).toBe("1 new breakdown");
    expect(tokens["assetRules.entriesPerDay"]).toBe("1 report or vote");
    expect(tokens["assetRules.noteMaxLength"]).toBe("1 character");
    expect(tokens["assetRules.flagsPerDay"]).toBe("1 flag");
    expect(tokens["assetRules.flagAccountsToHide"]).toBe("1 account");
  });
});
