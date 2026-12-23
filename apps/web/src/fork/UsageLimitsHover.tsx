import { useAtomValue } from "@effect/atom-react";
import { PROVIDER_DISPLAY_NAMES } from "@t3tools/contracts";
import { collectLimitAccounts } from "@t3tools/shared/usageLimits";
import { useGT } from "gt-react";

import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";
import { barColor } from "../components/usage/UsageLimits";
import { useClientSettings } from "../hooks/useSettings";
import { environmentPresentations } from "../state/presentation";
import { buildUsageHoverRows } from "./usageHoverRows";

export function UsageLimitsHoverCard() {
  const gt = useGT();
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const accounts = collectLimitAccounts(presentations).map((account) => ({
    driver: account.driver,
    label: account.displayName ?? PROVIDER_DISPLAY_NAMES[account.driver] ?? account.driver,
    windows: account.limits.windows,
  }));
  const rows = buildUsageHoverRows(accounts, showUsed);

  return (
    <div className="flex min-w-52 flex-col px-1 text-left text-pretty">
      <p className="text-sm leading-5 font-medium">{gt`Limits`}</p>
      {rows.length === 0 ? (
        <p className="mt-0.5 text-xs leading-4 text-muted-foreground">{gt`Limits have not loaded yet.`}</p>
      ) : (
        rows.map((row) => (
          <section className="pt-3 pb-1" key={`${row.driver}:${row.label}`}>
            <p className="mb-1 text-xs leading-4 font-semibold">{row.label}</p>
            {row.bars.map((bar) => (
              <Tooltip key={bar.id}>
                <TooltipTrigger
                  render={
                    <div className="mt-1.5 grid grid-cols-[auto_minmax(7rem,1fr)] items-center gap-2">
                      <span className="text-xs leading-5 text-muted-foreground tabular-nums">
                        {bar.short}
                      </span>
                      <span className="h-1.5 overflow-hidden rounded-full bg-current/15">
                        <span
                          className="block h-full rounded-full"
                          style={{
                            width: `${bar.displayed}%`,
                            background: bar.secondary
                              ? `color-mix(in oklab, ${barColor(row.driver)} 48%, var(--muted-foreground))`
                              : barColor(row.driver),
                          }}
                        />
                      </span>
                    </div>
                  }
                />
                <TooltipPopup>{bar.title}</TooltipPopup>
              </Tooltip>
            ))}
          </section>
        ))
      )}
    </div>
  );
}
