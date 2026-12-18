export const CONTRIBUTION_WEEKS = 20;

const COLORS = ["#26262699", "#5e84a8", "#6f90b0", "#81a1c1", "#9bb4ce", "#b5c8dc"] as const;

export interface ContributionEntry {
  readonly timestamp: number;
  readonly contributions: number;
}

export interface ContributionAccount {
  readonly host: "github" | "forgejo";
  readonly baseUrl: string;
  readonly username: string;
}

export const EMPTY_CONTRIBUTION_ACCOUNT: ContributionAccount = {
  host: "github",
  baseUrl: "",
  username: "",
};

export function formatLocalDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function aggregateByLocalDay(entries: readonly ContributionEntry[]): Map<string, number> {
  const byDay = new Map<string, number>();
  for (const entry of entries) {
    const timestamp = Number(entry.timestamp);
    const count = Number(entry.contributions);
    if (!Number.isFinite(timestamp) || !Number.isFinite(count) || count <= 0) continue;
    const key = formatLocalDay(new Date(timestamp * 1000));
    byDay.set(key, (byDay.get(key) ?? 0) + count);
  }
  return byDay;
}

function thresholdsFor(counts: readonly number[], levelCount: number): number[] {
  const nonZero = counts.filter((count) => count > 0).sort((left, right) => left - right);
  if (nonZero.length === 0) return [];
  const thresholds: number[] = [];
  for (let level = 1; level < levelCount; level += 1) {
    const index = Math.max(0, Math.ceil((level / levelCount) * nonZero.length) - 1);
    const value = nonZero[index];
    if (value !== undefined) thresholds.push(value);
  }
  return thresholds;
}

function levelForCount(count: number, thresholds: readonly number[]): number {
  if (count <= 0) return 0;
  let level = 1;
  for (const threshold of thresholds) {
    if (count > threshold) level += 1;
  }
  return level;
}

export function buildHeatmapModel(
  entries: readonly ContributionEntry[],
  options?: { readonly weeks?: number; readonly now?: Date },
) {
  const weeks = options?.weeks ?? CONTRIBUTION_WEEKS;
  const now = options?.now ?? new Date();
  const totalDays = weeks * 7;
  const byDay = aggregateByLocalDay(entries);
  const counts: number[] = [];
  let total = 0;
  for (let index = 0; index < totalDays; index += 1) {
    const day = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - (totalDays - 1 - index),
    );
    const count = byDay.get(formatLocalDay(day)) ?? 0;
    counts.push(count);
    total += count;
  }
  const thresholds = thresholdsFor(counts, COLORS.length - 1);
  return {
    weeks,
    total,
    cells: counts.map((count, index) => {
      const day = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - (totalDays - 1 - index),
      );
      return {
        day: formatLocalDay(day),
        count,
        color: COLORS[levelForCount(count, thresholds)] ?? COLORS[0],
      };
    }),
  };
}

/** Public GitHub events only include recent pushes, and at most 300 of them. */
export function githubPushEventsToEntries(events: readonly unknown[]): ContributionEntry[] {
  const entries: ContributionEntry[] = [];
  for (const event of events) {
    if (event === null || typeof event !== "object") continue;
    const record = event as {
      type?: unknown;
      created_at?: unknown;
      payload?: { distinct_size?: unknown; commits?: unknown };
    };
    if (record.type !== "PushEvent" || typeof record.created_at !== "string") continue;
    const at = Date.parse(record.created_at);
    if (!Number.isFinite(at)) continue;
    const distinct = record.payload?.distinct_size;
    const commits = record.payload?.commits;
    const count =
      typeof distinct === "number" ? distinct : Array.isArray(commits) ? commits.length : 0;
    if (count <= 0) continue;
    entries.push({ timestamp: Math.floor(at / 1000), contributions: count });
  }
  return entries;
}

export function contributionEntriesFromJson(value: unknown): ContributionEntry[] | null {
  if (!Array.isArray(value)) return null;
  const entries: ContributionEntry[] = [];
  for (const item of value) {
    if (item === null || typeof item !== "object") continue;
    const record = item as { timestamp?: unknown; contributions?: unknown };
    const timestamp = Number(record.timestamp);
    const contributions = Number(record.contributions);
    if (!Number.isFinite(timestamp) || !Number.isFinite(contributions)) continue;
    entries.push({ timestamp, contributions });
  }
  return entries;
}
