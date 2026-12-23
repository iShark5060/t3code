import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { SettingsIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "../components/ui/button";
import { RedactedSensitiveText } from "../components/settings/RedactedSensitiveText";
import { Input } from "../components/ui/input";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { useSidebar } from "../components/ui/sidebar";
import { useLocalStorage } from "../hooks/useLocalStorage";
import {
  CONTRIBUTION_WEEKS,
  type ContributionAccount,
  type ContributionEntry,
  EMPTY_CONTRIBUTION_ACCOUNT,
  buildHeatmapModel,
  contributionEntriesFromJson,
  githubPushEventsToEntries,
} from "./contributionHeatmap";

const ACCOUNT_KEY = "t3:contribution-account:v1";
const CACHE_KEY = "t3:contribution-entries:v1";
const ContributionAccountSchema = Schema.Struct({
  host: Schema.Literals(["github", "forgejo"]),
  baseUrl: Schema.String,
  username: Schema.String,
});
function accountCacheKey(account: ContributionAccount): string {
  return `${CACHE_KEY}:${account.host}:${account.baseUrl}:${account.username}`;
}

function forgejoOrigin(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

async function loadEntries(
  account: ContributionAccount,
  signal: AbortSignal,
): Promise<ContributionEntry[]> {
  if (account.host === "github") {
    const entries: ContributionEntry[] = [];
    for (let page = 1; page <= 3; page += 1) {
      const response = await fetch(
        `https://api.github.com/users/${encodeURIComponent(account.username)}/events/public?per_page=100&page=${page}`,
        {
          signal,
          credentials: "omit",
          headers: { Accept: "application/vnd.github+json" },
        },
      );
      if (!response.ok) throw new Error(String(response.status));
      const events: unknown = await response.json();
      if (!Array.isArray(events) || events.length === 0) break;
      entries.push(...githubPushEventsToEntries(events));
      if (events.length < 100) break;
    }
    return entries;
  }
  const origin = forgejoOrigin(account.baseUrl);
  if (!origin) throw new Error("url");
  const response = await fetch(
    `${origin}/api/v1/users/${encodeURIComponent(account.username)}/heatmap`,
    { signal, credentials: "omit" },
  );
  if (!response.ok) throw new Error(String(response.status));
  const entries = contributionEntriesFromJson(await response.json());
  if (!entries) throw new Error("heatmap");
  return entries;
}

export function ContributionHeatmap() {
  const gt = useGT();
  const { state } = useSidebar();
  const [account, setAccount] = useLocalStorage(
    ACCOUNT_KEY,
    EMPTY_CONTRIBUTION_ACCOUNT,
    ContributionAccountSchema,
  );
  const [fetched, setFetched] = useState<{
    readonly key: string;
    readonly entries: readonly ContributionEntry[];
  } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(account);
  const host = account.host;
  const baseUrl = account.baseUrl;
  const username = account.username.trim();
  const cacheKey = accountCacheKey({ host, baseUrl, username });
  const showForm = editing || !username;
  const failed = failedKey === cacheKey;
  const cached = username ? contributionEntriesFromJson(readCache(cacheKey)) : null;
  const entries = fetched?.key === cacheKey ? fetched.entries : cached;
  const openConfig = () => {
    setDraft(account);
    setEditing(true);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the selected public account's commit days
  useEffect(() => {
    if (!username) return;
    const current = { host, baseUrl, username };
    const key = accountCacheKey(current);
    const controller = new AbortController();
    const refresh = () => {
      void loadEntries(current, controller.signal)
        .then((next) => {
          if (controller.signal.aborted) return;
          writeCache(key, next);
          setFetched({ key, entries: next });
          setFailedKey(null);
        })
        .catch(() => {
          if (!controller.signal.aborted) setFailedKey(key);
        });
    };
    refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) refresh();
    }, 15 * 60_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [host, baseUrl, username]);

  if (state === "collapsed") return null;

  const model = entries ? buildHeatmapModel(entries) : null;
  const summary = model
    ? model.total === 1
      ? gt`${{ count: model.total }} commit · ${{ weeks: model.weeks }} weeks`
      : gt`${{ count: model.total }} commits · ${{ weeks: model.weeks }} weeks`
    : failed
      ? gt`Offline · ${{ weeks: CONTRIBUTION_WEEKS }} weeks`
      : gt`Loading · ${{ weeks: CONTRIBUTION_WEEKS }} weeks`;

  return (
    <section className="shrink-0 border-t border-sidebar-border/60 px-3 py-2">
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <h2 className="text-xs font-medium text-sidebar-foreground">
          <SharedTooltipTrigger
            render={
              <button
                type="button"
                className="group inline-flex items-center gap-1 rounded-sm hover:text-foreground"
                onClick={editing && username ? () => setEditing(false) : openConfig}
              >
                {gt`Activity`}
                <SettingsIcon className="size-3 text-sidebar-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
              </button>
            }
            label={gt`Configure activity`}
          />
        </h2>
        {editing && username ? (
          <button
            type="button"
            className="text-2xs text-sidebar-muted-foreground hover:text-foreground"
            onClick={() => setEditing(false)}
          >
            {gt`Close`}
          </button>
        ) : (
          <RedactedSensitiveText
            key={username}
            value={username}
            ariaLabel={gt`Toggle account label visibility`}
            revealTooltip={gt`Click to reveal account`}
            hideTooltip={gt`Click to hide account`}
            className="truncate"
          />
        )}
      </div>
      {showForm ? (
        <AccountForm
          draft={draft}
          onChange={setDraft}
          onSave={(next) => {
            setAccount(next);
            setEditing(false);
          }}
          onClear={() => {
            setAccount(EMPTY_CONTRIBUTION_ACCOUNT);
            setDraft(EMPTY_CONTRIBUTION_ACCOUNT);
            setEditing(false);
          }}
        />
      ) : (
        <>
          <p className="mb-1.5 truncate text-2xs text-sidebar-muted-foreground tabular-nums">
            {summary}
          </p>
          <button
            type="button"
            aria-label={gt`Configure activity`}
            className="grid w-full cursor-pointer gap-0.75"
            onClick={openConfig}
            style={{
              gridTemplateColumns: `repeat(${CONTRIBUTION_WEEKS}, minmax(0, 1fr))`,
              gridTemplateRows: "repeat(7, 1fr)",
              gridAutoFlow: "column",
            }}
          >
            {model
              ? model.cells.map((cell, index) => (
                  <span
                    key={cell.day}
                    className="aspect-square rounded-xs"
                    style={{
                      backgroundColor: cell.color,
                      boxShadow:
                        index === model.cells.length - 1 ? "inset 0 0 0 1px #b5c8dc" : undefined,
                    }}
                  />
                ))
              : null}
          </button>
        </>
      )}
    </section>
  );
}

function AccountForm({
  draft,
  onChange,
  onSave,
  onClear,
}: {
  readonly draft: ContributionAccount;
  readonly onChange: (next: ContributionAccount) => void;
  readonly onSave: (next: ContributionAccount) => void;
  readonly onClear: () => void;
}) {
  const gt = useGT();
  const username = draft.username.trim();
  const origin = draft.host === "github" ? "https://github.com" : forgejoOrigin(draft.baseUrl);
  const canSave = username.length > 0 && origin !== null;
  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSave || !origin) return;
        onSave({
          host: draft.host,
          username,
          baseUrl: draft.host === "github" ? "" : origin,
        });
      }}
    >
      <div className="flex gap-1">
        <Button
          type="button"
          size="compact"
          variant={draft.host === "github" ? "secondary" : "ghost"}
          onClick={() => onChange({ ...draft, host: "github" })}
        >
          {gt`GitHub`}
        </Button>
        <Button
          type="button"
          size="compact"
          variant={draft.host === "forgejo" ? "secondary" : "ghost"}
          onClick={() => onChange({ ...draft, host: "forgejo" })}
        >
          {gt`Forgejo`}
        </Button>
      </div>
      {draft.host === "forgejo" ? (
        <Input
          size="sm"
          value={draft.baseUrl}
          placeholder={gt`https://git.example.com`}
          aria-label={gt`Forgejo address`}
          onChange={(event) => onChange({ ...draft, baseUrl: event.target.value })}
        />
      ) : null}
      <Input
        size="sm"
        value={draft.username}
        placeholder={gt`username`}
        aria-label={gt`Username`}
        onChange={(event) => onChange({ ...draft, username: event.target.value })}
      />
      <div className="flex gap-1">
        <Button type="submit" size="compact" disabled={!canSave}>
          {gt`Save`}
        </Button>
        <Button type="button" size="compact" variant="ghost" onClick={onClear}>
          {gt`Clear`}
        </Button>
      </div>
    </form>
  );
}

function readCache(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeCache(key: string, entries: readonly ContributionEntry[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(entries));
  } catch {
    // A full disk should not block the graph already on screen.
  }
}
