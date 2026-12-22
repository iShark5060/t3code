import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useSyncExternalStore } from "react";

import { makeNodesWithThisDocument, mirrorDocumentStyles } from "~/threadPopoutStore";

interface DocumentPictureInPicture {
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
}

export interface ServerPictureInPictureSession {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly tabId: string;
  readonly window: Window;
  readonly mount: HTMLElement;
}

let active: (ServerPictureInPictureSession & { readonly stop: () => void }) | null = null;
const listeners = new Set<() => void>();
let openedPopouts = 0;

const emit = () => {
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const serverPictureInPictureKey = (threadId: string, tabId: string) =>
  JSON.stringify([threadId, tabId]);

const documentPictureInPicture = (): DocumentPictureInPicture | null => {
  if (typeof window === "undefined") return null;
  const api = (window as Window & { documentPictureInPicture?: DocumentPictureInPicture })
    .documentPictureInPicture;
  return api && typeof api.requestWindow === "function" ? api : null;
};

export function supportsServerPictureInPicture(): boolean {
  return documentPictureInPicture() !== null || typeof window.open === "function";
}

export function useServerPictureInPictureKey(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => active?.key ?? null,
    () => null,
  );
}

export function useServerPictureInPictureSession(): ServerPictureInPictureSession | null {
  return useSyncExternalStore(
    subscribe,
    () => active,
    () => null,
  );
}

export function closeServerPictureInPicture(): void {
  const current = active;
  active = null;
  current?.stop();
  emit();
}

async function openPopoutWindow(): Promise<Window> {
  const pictureInPicture = documentPictureInPicture();
  if (pictureInPicture) {
    try {
      return await pictureInPicture.requestWindow({ width: 640, height: 400 });
    } catch {
      // Document PiP can refuse after the user gesture is gone; a normal window still works.
    }
  }
  openedPopouts += 1;
  const name = `t3-preview-popout:${openedPopouts}`;
  await window.desktopBridge?.allowThreadPopout(name);
  const child = window.open("about:blank", name, "popup=yes,width=640,height=400");
  if (child === null) throw new Error("The preview window could not be opened.");
  return child;
}

/** Open during user activation so the browser allows the window. */
export async function openServerPictureInPicture(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly tabId: string;
  readonly seed?: HTMLCanvasElement | null;
}): Promise<void> {
  closeServerPictureInPicture();
  const child = await openPopoutWindow();
  makeNodesWithThisDocument(child.document);
  const stopMirroringStyles = mirrorDocumentStyles(child.document);
  child.document.documentElement.style.height = "100%";
  child.document.body.style.cssText = "margin:0;height:100%;overflow:hidden";
  const mount = child.document.createElement("div");
  mount.style.cssText = "height:100%";
  child.document.body.append(mount);
  const onLeave = () => {
    if (active === current) closeServerPictureInPicture();
  };
  const current: ServerPictureInPictureSession & { readonly stop: () => void } = {
    key: serverPictureInPictureKey(input.threadId, input.tabId),
    environmentId: input.environmentId,
    threadId: input.threadId,
    tabId: input.tabId,
    window: child,
    mount,
    stop: () => {
      child.removeEventListener("pagehide", onLeave);
      stopMirroringStyles();
      if (!child.closed) child.close();
    },
  };
  child.addEventListener("pagehide", onLeave);
  active = current;
  emit();
}
