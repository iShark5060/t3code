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
});
