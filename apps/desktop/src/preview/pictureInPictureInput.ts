import type { WebContents } from "electron";

import { toKeyboardInputEvents } from "./GuestInput.ts";

type InputModifier = NonNullable<Electron.MouseInputEvent["modifiers"]>[number];

export interface PictureInPictureSize {
  readonly width: number;
  readonly height: number;
}

export type PictureInPictureInput =
  | {
      readonly type: "mouse";
      readonly action: "move" | "down" | "up";
      readonly clientX: number;
      readonly clientY: number;
      readonly viewWidth: number;
      readonly viewHeight: number;
      readonly button: "left" | "middle" | "right";
      readonly clickCount: number;
      readonly modifiers: ReadonlyArray<InputModifier>;
    }
  | {
      readonly type: "wheel";
      readonly clientX: number;
      readonly clientY: number;
      readonly viewWidth: number;
      readonly viewHeight: number;
      readonly deltaX: number;
      readonly deltaY: number;
      readonly modifiers: ReadonlyArray<InputModifier>;
    }
  | {
      readonly type: "key";
      readonly action: "down" | "up";
      readonly key: string;
      readonly text: string;
      readonly modifiers: number;
    };

const BUTTONS = new Set(["left", "middle", "right"]);
const MODIFIERS = new Set(["shift", "control", "alt", "meta", "altgr"]);

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const modifiersOf = (value: unknown): ReadonlyArray<InputModifier> | null => {
  if (
    !Array.isArray(value) ||
    value.some((entry) => typeof entry !== "string" || !MODIFIERS.has(entry))
  )
    return null;
  return value as ReadonlyArray<InputModifier>;
};

export function parsePictureInPictureInput(value: unknown): PictureInPictureInput | null {
  if (typeof value !== "object" || value === null || !("type" in value)) return null;
  if (value.type === "mouse") {
    if (
      !("action" in value) ||
      (value.action !== "move" && value.action !== "down" && value.action !== "up") ||
      !("clientX" in value) ||
      !finite(value.clientX) ||
      !("clientY" in value) ||
      !finite(value.clientY) ||
      !("viewWidth" in value) ||
      !finite(value.viewWidth) ||
      !("viewHeight" in value) ||
      !finite(value.viewHeight) ||
      !("button" in value) ||
      typeof value.button !== "string" ||
      !BUTTONS.has(value.button) ||
      !("clickCount" in value) ||
      !finite(value.clickCount) ||
      !("modifiers" in value)
    )
      return null;
    const modifiers = modifiersOf(value.modifiers);
    if (!modifiers) return null;
    return {
      type: "mouse",
      action: value.action,
      clientX: value.clientX,
      clientY: value.clientY,
      viewWidth: value.viewWidth,
      viewHeight: value.viewHeight,
      button: value.button as "left" | "middle" | "right",
      clickCount: Math.max(1, Math.round(value.clickCount)),
      modifiers,
    };
  }
  if (value.type === "wheel") {
    if (
      !("clientX" in value) ||
      !finite(value.clientX) ||
      !("clientY" in value) ||
      !finite(value.clientY) ||
      !("viewWidth" in value) ||
      !finite(value.viewWidth) ||
      !("viewHeight" in value) ||
      !finite(value.viewHeight) ||
      !("deltaX" in value) ||
      !finite(value.deltaX) ||
      !("deltaY" in value) ||
      !finite(value.deltaY) ||
      !("modifiers" in value)
    )
      return null;
    const modifiers = modifiersOf(value.modifiers);
    if (!modifiers) return null;
    return {
      type: "wheel",
      clientX: value.clientX,
      clientY: value.clientY,
      viewWidth: value.viewWidth,
      viewHeight: value.viewHeight,
      deltaX: value.deltaX,
      deltaY: value.deltaY,
      modifiers,
    };
  }
  if (value.type === "key") {
    if (
      !("action" in value) ||
      (value.action !== "down" && value.action !== "up") ||
      !("key" in value) ||
      typeof value.key !== "string" ||
      !("text" in value) ||
      typeof value.text !== "string" ||
      !("modifiers" in value) ||
      !finite(value.modifiers)
    )
      return null;
    return {
      type: "key",
      action: value.action,
      key: value.key,
      text: value.text,
      modifiers: value.modifiers,
    };
  }
  return null;
}

/** Maps a point in the letterboxed preview onto the guest's CSS pixels. */
export function mapPictureInPicturePoint(
  clientX: number,
  clientY: number,
  view: PictureInPictureSize,
  guest: PictureInPictureSize,
): { readonly x: number; readonly y: number } | null {
  if (!(view.width > 0 && view.height > 0 && guest.width > 0 && guest.height > 0)) return null;
  const scale = Math.min(view.width / guest.width, view.height / guest.height);
  const width = guest.width * scale;
  const height = guest.height * scale;
  const x = (clientX - (view.width - width) / 2) / scale;
  const y = (clientY - (view.height - height) / 2) / scale;
  if (x < 0 || y < 0 || x > guest.width || y > guest.height) return null;
  return { x, y };
}

export function applyPictureInPictureInput(
  webContents: Pick<WebContents, "focus" | "sendInputEvent">,
  input: PictureInPictureInput,
  guest: PictureInPictureSize,
): void {
  if (input.type === "key") {
    webContents.focus();
    for (const event of toKeyboardInputEvents({
      type: input.action === "down" ? "keyDown" : "keyUp",
      key: input.key,
      text: input.action === "down" ? input.text : "",
      modifiers: input.modifiers,
    })) {
      webContents.sendInputEvent(event);
    }
    return;
  }
  const point = mapPictureInPicturePoint(
    input.clientX,
    input.clientY,
    { width: input.viewWidth, height: input.viewHeight },
    guest,
  );
  if (!point) return;
  webContents.focus();
  if (input.type === "wheel") {
    webContents.sendInputEvent({
      type: "mouseWheel",
      x: point.x,
      y: point.y,
      deltaX: input.deltaX,
      deltaY: input.deltaY,
      modifiers: [...input.modifiers],
    } as Electron.MouseWheelInputEvent);
    return;
  }
  webContents.sendInputEvent({
    type: input.action === "down" ? "mouseDown" : input.action === "up" ? "mouseUp" : "mouseMove",
    x: point.x,
    y: point.y,
    button: input.button,
    clickCount: input.clickCount,
    modifiers: [...input.modifiers],
  } as Electron.MouseInputEvent);
}
