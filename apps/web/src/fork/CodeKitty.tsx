import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { CatIcon, FishIcon, PawPrintIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

import { Button } from "../components/ui/button";
import {
  Popover,
  PopoverClose,
  PopoverPopup,
  PopoverTitle,
  PopoverTrigger,
} from "../components/ui/popover";
import { usePortalContainer } from "../components/ui/portal-container";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "../components/ui/sidebar";
import { Switch } from "../components/ui/switch";
import { Toggle, ToggleGroup } from "../components/ui/toggle-group";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { startKitty } from "./kitty";

const sizes = [1, 1.5, 2] as const;
const modes = ["roam", "stay", "sleep"] as const;
const KittySettings = Schema.Struct({
  enabled: Schema.Boolean,
  scale: Schema.Literals(sizes),
  mode: Schema.Literals(modes),
});
const defaults: typeof KittySettings.Type = { enabled: true, scale: 1.5, mode: "roam" };

export function CodeKitty() {
  const gt = useGT();
  const container = usePortalContainer();
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [settings, setSettings] = useLocalStorage("t3:code-kitty:v1", defaults, KittySettings);
  const { enabled, scale, mode } = settings;
  const cat = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLImageElement>(null);
  const kitty = useRef<ReturnType<typeof startKitty> | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- owns the sprite animations and layout observers while the pet is visible
  useEffect(() => {
    if (!enabled || !cat.current || !strip.current) return;
    const pet = startKitty(cat.current, strip.current, scale, mode, reduced);
    kitty.current = pet;
    return () => {
      pet.dispose();
      kitty.current = null;
    };
  }, [enabled, scale, mode, reduced]);

  const label = gt`Code Kitty settings`;
  const modeLabels = { roam: gt`Roam`, stay: gt`Stay`, sleep: gt`Sleep` };
  return (
    <SidebarMenuItem className="shrink-0">
      <Popover>
        <SharedTooltipTrigger
          label={label}
          render={
            <PopoverTrigger
              render={<SidebarMenuButton size="icon" type="button" aria-label={label} />}
            />
          }
        >
          <CatIcon />
        </SharedTooltipTrigger>
        <PopoverPopup side="top" width="sm">
          <div className="flex items-center gap-2">
            <span className="size-[32px] overflow-clip dark:drop-shadow-xs dark:drop-shadow-white">
              <img
                src="/kitty/IDLE.png"
                alt=""
                className="relative -top-[18px] -left-[24px] max-w-none [image-rendering:pixelated]"
              />
            </span>
            <PopoverTitle className="flex-1">{gt`Code Kitty`}</PopoverTitle>
            <Switch
              aria-label={gt`Show kitty`}
              checked={enabled}
              onCheckedChange={(checked) => setSettings({ ...settings, enabled: checked })}
            />
          </div>
          {enabled ? (
            <div className="mt-3 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span>{gt`Size`}</span>
                <ToggleGroup
                  aria-label={gt`Kitty size`}
                  value={[String(scale)]}
                  onValueChange={([value]) => {
                    const next = sizes.find((size) => String(size) === value);
                    if (next) setSettings({ ...settings, scale: next });
                  }}
                >
                  {sizes.map((size) => (
                    <Toggle key={size} value={String(size)}>
                      {size}×
                    </Toggle>
                  ))}
                </ToggleGroup>
              </div>
              <ToggleGroup
                aria-label={gt`Kitty behavior`}
                className="w-full flex-wrap *:flex-auto"
                value={[reduced && mode === "roam" ? "stay" : mode]}
                onValueChange={([value]) => {
                  const next = modes.find((item) => item === value);
                  if (next) setSettings({ ...settings, mode: next });
                }}
              >
                {modes.map((item) => (
                  <Toggle key={item} value={item} disabled={reduced && item === "roam"}>
                    {modeLabels[item]}
                  </Toggle>
                ))}
              </ToggleGroup>
              {reduced ? (
                <p className="text-xs text-muted-foreground">{gt`Reduced motion is on.`}</p>
              ) : null}
              <div className="grid grid-cols-2 gap-2 border-t border-border pt-3">
                <PopoverClose
                  render={<Button size="sm" variant="outline" />}
                  onClick={() => kitty.current?.interact("EAT")}
                >
                  <FishIcon /> {gt`Feed`}
                </PopoverClose>
                <PopoverClose
                  render={<Button size="sm" variant="outline" />}
                  onClick={() => kitty.current?.interact("PLAY")}
                >
                  <PawPrintIcon /> {gt`Play`}
                </PopoverClose>
              </div>
            </div>
          ) : null}
        </PopoverPopup>
      </Popover>
      {enabled
        ? createPortal(
            <div
              aria-hidden
              className="pointer-events-none fixed inset-0 z-46 overflow-clip select-none"
            >
              <div
                ref={cat}
                className="group absolute top-0 left-0 [image-rendering:pixelated] dark:drop-shadow-xs dark:drop-shadow-white"
              >
                <div className="relative h-[64px] w-[80px] origin-top-left overflow-clip">
                  <img ref={strip} alt="" draggable={false} className="h-[64px] max-w-none" />
                  <img
                    src="/kitty/BOWL.png"
                    alt=""
                    className="absolute top-[38px] left-[12px] hidden group-data-[pose=EAT]:block"
                  />
                </div>
              </div>
            </div>,
            container ?? document.body,
          )
        : null}
    </SidebarMenuItem>
  );
}
