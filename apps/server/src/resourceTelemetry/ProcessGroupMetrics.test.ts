import { assert, describe, it } from "@effect/vitest";
import type { ResourceTelemetryProcess } from "@t3tools/contracts";

import { groupProcesses } from "./ProcessGroupMetrics.ts";

const process = (
  pid: number,
  ppid: number,
  name: string,
  category: ResourceTelemetryProcess["category"],
  command = name,
): ResourceTelemetryProcess =>
  ({
    identity: { pid },
    ppid,
    name,
    command,
    category,
    residentBytes: pid === 100 ? 100_000 : 102_000,
    cpuPercent: pid === 100 ? 100 : 102,
  }) as ResourceTelemetryProcess;

describe("groupProcesses", () => {
  it("ignores a reused launcher PID whose parent is not the server", () => {
    const totals = groupProcesses(
      [
        process(100, 1, "node", "server"),
        process(102, 100, "claude", "server-child", "claude --print"),
        process(101, 102, "bash", "server-child", "bash"),
        process(103, 101, "codex", "server-child", "codex --help"),
      ],
      101,
    );

    assert.deepStrictEqual(Object.fromEntries(totals), {
      server: { residentBytes: 100_000, cpuPercent: 100, count: 1 },
      claude: { residentBytes: 306_000, cpuPercent: 306, count: 3 },
    });
  });

  it("attributes launcher-spawned children to their provider groups", () => {
    const totals = groupProcesses(
      [
        process(100, 1, "node", "server"),
        process(101, 100, "node", "server-child", "node -e proxy"),
        process(102, 101, "claude", "server-child", "claude --print"),
        process(103, 102, "git", "server-child", "git status"),
        process(104, 101, "codex", "server-child", "codex app-server"),
      ],
      101,
    );

    assert.equal(totals.get("claude")?.count, 2);
    assert.equal(totals.get("codex")?.count, 1);
    assert.equal(totals.get("other")?.count, 1);
  });
});
