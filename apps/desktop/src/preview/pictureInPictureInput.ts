import type { WebContents } from "electron";

import { toKeyboardInputEvents } from "./GuestInput.ts";

type InputModifier = NonNullable<Electron.MouseInputEvent["modifiers"]>[number];
type MouseButton = "left" | "middle" | "right";
type WheelDeltaMode = 0 | 1 | 2;

const WHEEL_LINE_PX = 16;

export const PICTURE_IN_PICTURE_WINDOW_SCRIPT = `
      const frame = document.getElementById("preview-frame");
      const MULTI_CLICK_MS = 500;
      const MULTI_CLICK_SLOP_PX = 4;
      let heldButtons = 0;
      let capturedPointerId = null;
      let lastPoint = { clientX: 0, clientY: 0 };
      let lastClick = null;
      const clicks = { left: 1, middle: 1, right: 1 };
      const buttonOf = (button) => (button === 1 ? "middle" : button === 2 ? "right" : "left");
      const buttonBit = (button) => (button === "left" ? 1 : button === "right" ? 2 : 4);
      const countClick = (button, x, y, time) => {
        const count =
          lastClick &&
          lastClick.button === button &&
          time - lastClick.time < MULTI_CLICK_MS &&
          Math.hypot(x - lastClick.x, y - lastClick.y) < MULTI_CLICK_SLOP_PX
            ? lastClick.count + 1
            : 1;
        lastClick = { button, time, x, y, count };
        return count;
      };
      const modifiersOf = (event, buttons = event.buttons || 0) => {
        const modifiers = [];
        if (event.shiftKey) modifiers.push("shift");
        if (event.ctrlKey) modifiers.push("control");
        if (event.altKey) modifiers.push("alt");
        if (event.metaKey) modifiers.push("meta");
        if (buttons & 1) modifiers.push("leftbuttondown");
        if (buttons & 4) modifiers.push("middlebuttondown");
        if (buttons & 2) modifiers.push("rightbuttondown");
        return modifiers;
      };
      const modifierBits = (event) =>
        (event.altKey ? 1 : 0) + (event.ctrlKey ? 2 : 0) + (event.metaKey ? 4 : 0) + (event.shiftKey ? 8 : 0);
      const isWindowCloseShortcut = (event) =>
        (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key === "F4") ||
        (event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "w");
      const sendMouse = (action, event, button, clickCount, buttons) => {
        window.previewPictureInPicture.sendInput(
          action === "move"
            ? {
                type: "mouse",
                action,
                clientX: event.clientX,
                clientY: event.clientY,
                viewWidth: window.innerWidth,
                viewHeight: window.innerHeight,
                modifiers: modifiersOf(event, buttons),
              }
            : {
                type: "mouse",
                action,
                clientX: event.clientX,
                clientY: event.clientY,
                viewWidth: window.innerWidth,
                viewHeight: window.innerHeight,
                button,
                clickCount,
                modifiers: modifiersOf(event, buttons),
              },
        );
      };
      const releaseHeldButtons = (event) => {
        if (heldButtons === 0) return;
        capturedPointerId = null;
        let remaining = heldButtons;
        heldButtons = 0;
        const useLast =
          typeof event.clientX !== "number" ||
          typeof event.clientY !== "number" ||
          (event.type === "lostpointercapture" && event.clientX === 0 && event.clientY === 0);
        const clientX = useLast ? lastPoint.clientX : event.clientX;
        const clientY = useLast ? lastPoint.clientY : event.clientY;
        for (const [bit, button] of [[1, "left"], [4, "middle"], [2, "right"]]) {
          if (!(remaining & bit)) continue;
          remaining &= ~bit;
          window.previewPictureInPicture.sendInput({
            type: "mouse",
            action: "up",
            clientX,
            clientY,
            viewWidth: window.innerWidth,
            viewHeight: window.innerHeight,
            button,
            clickCount: clicks[button] || 1,
            modifiers: modifiersOf(event, remaining),
          });
        }
      };
      window.previewPictureInPicture.onFrame((next) => {
        frame.src = "data:image/jpeg;base64," + next.data;
      });
      frame.addEventListener("pointerdown", (event) => {
        frame.focus();
        try {
          frame.setPointerCapture(event.pointerId);
          capturedPointerId = event.pointerId;
        } catch {}
        const button = buttonOf(event.button);
        const bit = buttonBit(button);
        heldButtons = (event.buttons & 7) || (heldButtons | bit);
        lastPoint = { clientX: event.clientX, clientY: event.clientY };
        clicks[button] = countClick(button, event.clientX, event.clientY, event.timeStamp);
        sendMouse("down", event, button, clicks[button], heldButtons);
      });
      frame.addEventListener("pointermove", (event) => {
        lastPoint = { clientX: event.clientX, clientY: event.clientY };
        sendMouse("move", event, undefined, undefined, event.buttons || 0);
      });
      frame.addEventListener("pointerup", (event) => {
        lastPoint = { clientX: event.clientX, clientY: event.clientY };
        const button = buttonOf(event.button);
        const bit = buttonBit(button);
        heldButtons = (event.buttons & 7) & ~bit;
        if (capturedPointerId === event.pointerId && heldButtons === 0) {
          capturedPointerId = null;
          try {
            if (frame.hasPointerCapture?.(event.pointerId)) {
              frame.releasePointerCapture(event.pointerId);
            }
          } catch {}
        }
        sendMouse("up", event, button, clicks[button] || 1, heldButtons);
      });
      frame.addEventListener("pointercancel", releaseHeldButtons);
      frame.addEventListener("lostpointercapture", releaseHeldButtons);
      frame.addEventListener("wheel", (event) => {
        event.preventDefault();
        window.previewPictureInPicture.sendInput({
          type: "wheel",
          clientX: event.clientX,
          clientY: event.clientY,
          viewWidth: window.innerWidth,
          viewHeight: window.innerHeight,
          deltaX: event.deltaX,
          deltaY: event.deltaY,
          deltaMode: event.deltaMode ?? 0,
          modifiers: modifiersOf(event),
        });
      }, { passive: false });
      frame.addEventListener("contextmenu", (event) => event.preventDefault());
      window.addEventListener("keydown", (event) => {
        if (event.isComposing || event.keyCode === 229 || event.key === "Process") return;
        if (isWindowCloseShortcut(event)) return;
        event.preventDefault();
        const noShortcut = !event.ctrlKey && !event.metaKey && !event.altKey;
        const text = !noShortcut
          ? ""
          : event.key === "Enter"
            ? "\\r"
            : [...event.key].length === 1
              ? event.key
              : "";
        window.previewPictureInPicture.sendInput({
          type: "key",
          action: "down",
          key: event.key,
          text,
          modifiers: modifierBits(event),
        });
      });
      window.addEventListener("keyup", (event) => {
        if (event.isComposing || event.keyCode === 229 || event.key === "Process") return;
        if (isWindowCloseShortcut(event)) return;
        event.preventDefault();
        window.previewPictureInPicture.sendInput({
          type: "key",
          action: "up",
          key: event.key,
          text: "",
          modifiers: modifierBits(event),
        });
      });
      window.addEventListener("compositionend", (event) => {
        if (!event.data) return;
        window.previewPictureInPicture.sendInput({
          type: "text",
          text: event.data,
        });
      });
`;

export interface PictureInPictureSize {
  readonly width: number;
  readonly height: number;
}

export type PictureInPictureInput =
  | {
      readonly type: "mouse";
      readonly action: "move";
      readonly clientX: number;
      readonly clientY: number;
      readonly viewWidth: number;
      readonly viewHeight: number;
      readonly modifiers: ReadonlyArray<InputModifier>;
    }
  | {
      readonly type: "mouse";
      readonly action: "down" | "up";
      readonly clientX: number;
      readonly clientY: number;
      readonly viewWidth: number;
      readonly viewHeight: number;
      readonly button: MouseButton;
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
      readonly deltaMode: WheelDeltaMode;
      readonly modifiers: ReadonlyArray<InputModifier>;
    }
  | {
      readonly type: "key";
      readonly action: "down" | "up";
      readonly key: string;
      readonly text: string;
      readonly modifiers: number;
    }
  | {
      readonly type: "text";
      readonly text: string;
    };

const BUTTONS = new Set<string>(["left", "middle", "right"]);
const BUTTON_MODIFIERS = new Set<InputModifier>([
  "leftbuttondown",
  "middlebuttondown",
  "rightbuttondown",
]);
const MODIFIERS = new Set<string>([
  "shift",
  "control",
  "alt",
  "meta",
  "leftbuttondown",
  "middlebuttondown",
  "rightbuttondown",
]);

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const negate = (value: number): number => (value === 0 ? 0 : -value);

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
      !("modifiers" in value)
    )
      return null;
    const modifiers = modifiersOf(value.modifiers);
    if (!modifiers) return null;
    if (value.action === "move") {
      return {
        type: "mouse",
        action: "move",
        clientX: value.clientX,
        clientY: value.clientY,
        viewWidth: value.viewWidth,
        viewHeight: value.viewHeight,
        modifiers,
      };
    }
    if (
      !("button" in value) ||
      typeof value.button !== "string" ||
      !BUTTONS.has(value.button) ||
      !("clickCount" in value) ||
      !finite(value.clickCount)
    )
      return null;
    return {
      type: "mouse",
      action: value.action,
      clientX: value.clientX,
      clientY: value.clientY,
      viewWidth: value.viewWidth,
      viewHeight: value.viewHeight,
      button: value.button as MouseButton,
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
    const rawDeltaMode = "deltaMode" in value ? value.deltaMode : 0;
    if (rawDeltaMode !== 0 && rawDeltaMode !== 1 && rawDeltaMode !== 2) return null;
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
      deltaMode: rawDeltaMode,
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
  if (value.type === "text") {
    if (!("text" in value) || typeof value.text !== "string" || value.text.length === 0)
      return null;
    return {
      type: "text",
      text: value.text,
    };
  }
  return null;
}

/** Maps a point in the letterboxed preview onto the guest's unzoomed DIP viewport. */
export function mapPictureInPicturePoint(
  clientX: number,
  clientY: number,
  view: PictureInPictureSize,
  guest: PictureInPictureSize,
  clamp = false,
): { readonly x: number; readonly y: number } | null {
  if (!(view.width > 0 && view.height > 0 && guest.width > 0 && guest.height > 0)) return null;
  const scale = Math.min(view.width / guest.width, view.height / guest.height);
  const width = guest.width * scale;
  const height = guest.height * scale;
  const x = (clientX - (view.width - width) / 2) / scale;
  const y = (clientY - (view.height - height) / 2) / scale;
  if (x < 0 || y < 0 || x > guest.width || y > guest.height) {
    if (!clamp) return null;
    return {
      x: Math.min(guest.width, Math.max(0, x)),
      y: Math.min(guest.height, Math.max(0, y)),
    };
  }
  return { x, y };
}

export function applyPictureInPictureInput(
  webContents: Pick<WebContents, "focus" | "sendInputEvent">,
  input: PictureInPictureInput,
  guest: PictureInPictureSize,
): void {
  if (input.type === "text") {
    webContents.focus();
    for (const event of toKeyboardInputEvents({
      type: "char",
      text: input.text,
      modifiers: 0,
    })) {
      webContents.sendInputEvent(event);
    }
    return;
  }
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
  const clamp =
    input.type === "mouse" &&
    (input.action === "up" ||
      (input.action === "move" && input.modifiers.some((entry) => BUTTON_MODIFIERS.has(entry))));
  const point = mapPictureInPicturePoint(
    input.clientX,
    input.clientY,
    { width: input.viewWidth, height: input.viewHeight },
    guest,
    clamp,
  );
  if (!point) return;
  if (input.type === "wheel") {
    const scaleX = input.deltaMode === 1 ? WHEEL_LINE_PX : input.deltaMode === 2 ? guest.width : 1;
    const scaleY = input.deltaMode === 1 ? WHEEL_LINE_PX : input.deltaMode === 2 ? guest.height : 1;
    webContents.sendInputEvent({
      type: "mouseWheel",
      x: point.x,
      y: point.y,
      deltaX: negate(input.deltaX * scaleX),
      deltaY: negate(input.deltaY * scaleY),
      canScroll: true,
      modifiers: [...input.modifiers],
    });
    return;
  }
  if (input.action === "move") {
    webContents.sendInputEvent({
      type: "mouseMove",
      x: point.x,
      y: point.y,
      modifiers: [...input.modifiers],
    });
    return;
  }
  if (input.action === "down") webContents.focus();
  webContents.sendInputEvent({
    type: input.action === "down" ? "mouseDown" : "mouseUp",
    x: point.x,
    y: point.y,
    button: input.button,
    clickCount: input.clickCount,
    modifiers: [...input.modifiers],
  });
}
