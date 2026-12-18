import { useAtomValue } from "@effect/atom-react";
import type { ServerProvider } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { barColor } from "../components/usage/UsageLimits";
import { useClientSettings } from "../hooks/useSettings";
import { environmentPresentations } from "../state/presentation";
import { buildUsageHoverRows, type UsageHoverAccount } from "./usageHoverRows";

function accountsFromProviders(providers: readonly ServerProvider[]): UsageHoverAccount[] {
  return providers.flatMap((provider) => {
    const windows = provider.usageLimits?.windows ?? [];
    if (windows.length === 0 || provider.usageLimits?.needsUsageAccess) return [];
    return [
      {
        driver: provider.driver,
        label: provider.displayName ?? provider.driver,
        windows,
      },
    ];
  });
}

export function UsageLimitsHoverCard() {
  const gt = useGT();
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const accounts = [...presentations.values()].flatMap((presentation) =>
    accountsFromProviders(presentation.serverConfig?.providers ?? []),
  );
  const rows = buildUsageHoverRows(accounts, showUsed);

  return (
    <div className="flex min-w-52 flex-col gap-2 py-1 text-left">
      <p className="text-sm font-medium text-sidebar-foreground">{gt`Limits`}</p>
      {rows.length === 0 ? (
        <p className="text-xs text-sidebar-muted-foreground">{gt`Limits have not loaded yet.`}</p>
      ) : (
        rows.map((row) => (
          <section key={`${row.driver}:${row.label}`}>
            <p className="mb-1 text-xs font-semibold text-sidebar-foreground">{row.label}</p>
            {row.bars.map((bar) => (
              <div
                key={bar.id}
                className="mt-1.5 grid grid-cols-[auto_minmax(7rem,1fr)] items-center gap-2"
              >
                <span className="text-xs text-secondary-label tabular-nums">{bar.short}</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-current/15">
                  <span
                    className="block h-full rounded-full"
                    style={{
                      width: `${bar.displayed}%`,
                      background: barColor(row.driver as ServerProvider["driver"]),
                    }}
                  />
                </span>
              </div>
            ))}
          </section>
        ))
      )}
    </div>
  );
}
