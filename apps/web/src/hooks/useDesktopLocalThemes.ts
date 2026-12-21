import type { EnvironmentTheme } from "@t3tools/contracts";

import { appAtomRegistry } from "../rpc/atomRegistry";
import { desktopLocalThemesAtom } from "../state/server";

function isWindowsDesktop(): boolean {
  return window.desktopBridge?.getClientPlatform() === "win32";
}

/** Keeps userdata themes live on Windows even when the local environment is off. */
export function startDesktopLocalThemes(): () => void {
  const bridge = window.desktopBridge;
  if (!isWindowsDesktop() || bridge?.getLocalEnvironmentThemes === undefined) {
    return () => {};
  }

  let cancelled = false;
  const apply = (themes: ReadonlyArray<EnvironmentTheme>) => {
    if (!cancelled) appAtomRegistry.set(desktopLocalThemesAtom, themes);
  };

  void bridge.getLocalEnvironmentThemes().then(apply, () => {});
  const unsubscribe = bridge.onLocalEnvironmentThemes?.(apply);
  return () => {
    cancelled = true;
    unsubscribe?.();
  };
}
