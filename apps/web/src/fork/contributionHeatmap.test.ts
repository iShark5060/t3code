import { describe, expect, it } from "vite-plus/test";

import { buildHeatmapModel, githubPushEventsToEntries } from "./contributionHeatmap";

describe("contribution heatmap", () => {
  it("buckets forgejo timestamps onto the local day and shades empty days", () => {
    const now = new Date(2026, 11, 18, 12);
    const timestamp = Math.floor(new Date(2026, 11, 18, 9).getTime() / 1000);
    const model = buildHeatmapModel(
      [
        { timestamp, contributions: 2 },
        { timestamp: timestamp + 30, contributions: 1 },
      ],
      { now, weeks: 1 },
    );

    expect(model.total).toBe(3);
    expect(model.cells).toHaveLength(7);
    expect(model.cells.at(-1)?.count).toBe(3);
    expect(model.cells[0]?.count).toBe(0);
    expect(model.cells[0]?.color).not.toBe(model.cells.at(-1)?.color);
  });

  it("counts GitHub push events and ignores everything else", () => {
    expect(
      githubPushEventsToEntries([
        {
          type: "PushEvent",
          created_at: "2026-12-18T12:00:00.000Z",
          payload: { distinct_size: 4 },
        },
        { type: "WatchEvent", created_at: "2026-12-18T12:00:00.000Z" },
        { type: "PushEvent", created_at: "not-a-date", payload: { commits: [{}] } },
      ]),
    ).toEqual([
      { timestamp: Math.floor(Date.parse("2026-12-18T12:00:00.000Z") / 1000), contributions: 4 },
    ]);
  });

  it("counts slim GitHub push payloads once and skips explicit empty pushes", () => {
    const createdAt = "2026-12-18T12:00:00.000Z";
    expect(
      githubPushEventsToEntries([
        {
          type: "PushEvent",
          created_at: createdAt,
          payload: { before: "a", head: "b", push_id: 1, ref: "refs/heads/main", repository_id: 2 },
        },
        { type: "PushEvent", created_at: createdAt, payload: { distinct_size: 0 } },
        { type: "PushEvent", created_at: createdAt, payload: { commits: [] } },
      ]),
    ).toEqual([{ timestamp: Math.floor(Date.parse(createdAt) / 1000), contributions: 1 }]);
  });
});
