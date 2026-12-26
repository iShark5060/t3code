import { cn } from "../lib/utils";

export function T3AppIcon(props: { readonly className?: string }) {
  return <img src="/logo-transparent.svg" alt="" className={cn("light:invert", props.className)} />;
}
