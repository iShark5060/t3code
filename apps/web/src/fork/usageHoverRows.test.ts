import { ProviderDriverKind, type ServerProviderUsageWindow } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { buildUsageHoverRows } from "./usageHoverRows";

function window(
  id: string,
  kind: ServerProviderUsageWindow["kind"],
  usedPercent: number,
): ServerProviderUsageWindow {
  return { id, kind, label: id, usedPercent };
}

describe("usage hover rows", () => {
  it("hides Cursor's combined bar when Auto and API are both present", () => {
    const rows = buildUsageHoverRows(
      [
        {
          driver: ProviderDriverKind.make("cursor"),
          label: "Grok Build",
          windows: [
            window("totalPercentUsed", "session", 80),
            window("autoPercentUsed", "session", 20),
            window("apiPercentUsed", "session", 40),
          ],
        },
      ],
      false,
    );

    expect(rows[0]?.bars.map((bar) => bar.short)).toEqual(["Auto", "API"]);
    expect(rows[0]?.bars.map((bar) => bar.displayed)).toEqual([80, 60]);
  });

  it("keeps windows of the same kind apart and pools matching ids across accounts", () => {
    const rows = buildUsageHoverRows(
      [
        {
          driver: ProviderDriverKind.make("codex"),
          label: "Codex",
          windows: [window("primary", "session", 20), window("spark", "session", 60)],
        },
        {
          driver: ProviderDriverKind.make("codex"),
          label: "Codex",
          windows: [window("primary", "session", 40)],
        },
      ],
      true,
    );

    expect(rows[0]?.bars.map((bar) => [bar.id, bar.displayed])).toEqual([
      ["primary", 30],
      ["spark", 60],
    ]);
  });

  it("labels Claude's Sonnet and Opus weekly windows and keeps full titles", () => {
    const rows = buildUsageHoverRows(
      [
        {
          driver: ProviderDriverKind.make("claudeAgent"),
          label: "Claude",
          windows: [
            { ...window("seven_day", "weekly", 10), windowDurationMins: 7 * 24 * 60 },
            { ...window("seven_day_sonnet", "weekly", 20), label: "7-day Sonnet" },
            { ...window("seven_day_opus", "weekly", 30), label: "7-day Opus" },
          ],
        },
      ],
      false,
    );

    expect(rows[0]?.bars.map((bar) => bar.short)).toEqual(["7d", "Opus", "Sonnet"]);
    expect(rows[0]?.bars.map((bar) => bar.title)).toEqual([
      "seven_day",
      "7-day Opus",
      "7-day Sonnet",
    ]);
  });

  it("marks Antigravity third-party quota bars as secondary", () => {
    const rows = buildUsageHoverRows(
      [
        {
          driver: ProviderDriverKind.make("antigravity"),
          label: "Antigravity",
          windows: [window("3p-weekly", "weekly", 10), window("gemini-weekly", "weekly", 10)],
        },
      ],
      false,
    );

    expect(rows[0]?.bars.map((bar) => [bar.id, bar.secondary])).toEqual([
      ["gemini-weekly", false],
      ["3p-weekly", true],
    ]);
  });
});
