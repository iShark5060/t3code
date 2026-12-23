import * as NodeVM from "node:vm";

import { describe, expect, it, vi } from "vite-plus/test";

import {
  PICTURE_IN_PICTURE_WINDOW_SCRIPT,
  applyPictureInPictureInput,
  mapPictureInPicturePoint,
  parsePictureInPictureInput,
} from "./pictureInPictureInput.ts";

const GUEST_SIZE = { width: 1280, height: 720 };

const createWindowHarness = () => {
  const frameListeners = new Map<string, Array<(event: Record<string, unknown>) => void>>();
  const windowListeners = new Map<string, Array<(event: Record<string, unknown>) => void>>();
  const capturedPointers = new Set<number>();
  const rawInputs: unknown[] = [];
  const sendInputEvent = vi.fn();
  const focus = vi.fn();

  const add = (
    target: Map<string, Array<(event: Record<string, unknown>) => void>>,
    type: string,
    listener: (event: Record<string, unknown>) => void,
  ) => {
    const existing = target.get(type) ?? [];
    existing.push(listener);
    target.set(type, existing);
  };

  const frame = {
    src: "",
    focus: vi.fn(),
    setPointerCapture: vi.fn((pointerId: number) => {
      capturedPointers.add(pointerId);
    }),
    hasPointerCapture: vi.fn((pointerId: number) => capturedPointers.has(pointerId)),
    releasePointerCapture: vi.fn((pointerId: number) => {
      capturedPointers.delete(pointerId);
    }),
    addEventListener: (type: string, listener: (event: Record<string, unknown>) => void) =>
      add(frameListeners, type, listener),
  };

  const sandboxWindow = {
    innerWidth: 480,
    innerHeight: 320,
    previewPictureInPicture: {
      onFrame: vi.fn(),
      sendInput: (raw: unknown) => {
        rawInputs.push(raw);
        const parsed = parsePictureInPictureInput(raw);
        expect(parsed).not.toBeNull();
        applyPictureInPictureInput({ focus, sendInputEvent }, parsed!, GUEST_SIZE);
      },
    },
    addEventListener: (type: string, listener: (event: Record<string, unknown>) => void) =>
      add(windowListeners, type, listener),
  };

  NodeVM.runInNewContext(PICTURE_IN_PICTURE_WINDOW_SCRIPT, {
    window: sandboxWindow,
    document: { getElementById: (id: string) => (id === "preview-frame" ? frame : null) },
    Math,
  });

  const dispatch = (
    target: Map<string, Array<(event: Record<string, unknown>) => void>>,
    type: string,
    init: Record<string, unknown> = {},
  ) => {
    const preventDefault = vi.fn();
    const event = { type, preventDefault, ...init };
    for (const listener of target.get(type) ?? []) listener(event);
    return { event, preventDefault };
  };

  return {
    frame,
    rawInputs,
    focus,
    sendInputEvent,
    fireFrame: (type: string, init?: Record<string, unknown>) =>
      dispatch(frameListeners, type, init),
    fireWindow: (type: string, init?: Record<string, unknown>) =>
      dispatch(windowListeners, type, init),
  };
};

describe("picture-in-picture input", () => {
  it("maps a letterboxed click onto the guest and clamps only when requested", () => {
    expect(mapPictureInPicturePoint(240, 160, { width: 480, height: 320 }, GUEST_SIZE)).toEqual({
      x: 640,
      y: 360,
    });
    expect(mapPictureInPicturePoint(10, 10, { width: 480, height: 320 }, GUEST_SIZE)).toBeNull();
    expect(
      mapPictureInPicturePoint(-20, 10, { width: 480, height: 320 }, GUEST_SIZE, true),
    ).toEqual({
      x: 0,
      y: 0,
    });
  });

  it("forwards a mapped click to the guest and focuses only on mouseDown", () => {
    const sendInputEvent = vi.fn();
    const focus = vi.fn();
    const down = parsePictureInPictureInput({
      type: "mouse",
      action: "down",
      clientX: 240,
      clientY: 160,
      viewWidth: 480,
      viewHeight: 320,
      button: "left",
      clickCount: 1,
      modifiers: ["leftbuttondown"],
    });
    expect(down).not.toBeNull();
    applyPictureInPictureInput({ focus, sendInputEvent }, down!, GUEST_SIZE);
    expect(focus).toHaveBeenCalledOnce();
    expect(sendInputEvent).toHaveBeenCalledWith({
      type: "mouseDown",
      x: 640,
      y: 360,
      button: "left",
      clickCount: 1,
      modifiers: ["leftbuttondown"],
    });
  });

  it("omits button and clickCount on mouseMove and does not focus the guest", () => {
    const harness = createWindowHarness();
    harness.fireFrame("pointermove", {
      clientX: 240,
      clientY: 160,
      button: 0,
      buttons: 0,
      ctrlKey: true,
    });

    expect(harness.focus).not.toHaveBeenCalled();
    expect(harness.sendInputEvent).toHaveBeenCalledExactlyOnceWith({
      type: "mouseMove",
      x: 640,
      y: 360,
      modifiers: ["control"],
    });
    const dispatched = harness.sendInputEvent.mock.calls[0]?.[0] as Record<string, unknown>;
    expect("button" in dispatched).toBe(false);
    expect("clickCount" in dispatched).toBe(false);
  });

  it("scales wheel deltas by deltaMode, negates them, sets canScroll, and does not focus", () => {
    const harness = createWindowHarness();

    harness.fireFrame("wheel", {
      clientX: 240,
      clientY: 160,
      deltaX: 10,
      deltaY: 120,
      deltaMode: 0,
      ctrlKey: true,
    });
    harness.fireFrame("wheel", {
      clientX: 240,
      clientY: 160,
      deltaX: -2,
      deltaY: 3,
      deltaMode: 1,
    });
    harness.fireFrame("wheel", {
      clientX: 240,
      clientY: 160,
      deltaX: 0,
      deltaY: 1,
      deltaMode: 2,
    });

    expect(harness.focus).not.toHaveBeenCalled();
    expect(harness.sendInputEvent.mock.calls.map(([event]) => event)).toEqual([
      {
        type: "mouseWheel",
        x: 640,
        y: 360,
        deltaX: -10,
        deltaY: -120,
        canScroll: true,
        modifiers: ["control"],
      },
      {
        type: "mouseWheel",
        x: 640,
        y: 360,
        deltaX: 32,
        deltaY: -48,
        canScroll: true,
        modifiers: [],
      },
      {
        type: "mouseWheel",
        x: 640,
        y: 360,
        deltaX: 0,
        deltaY: -720,
        canScroll: true,
        modifiers: [],
      },
    ]);
  });

  it("maps event.buttons and ctrlKey onto Electron modifiers", () => {
    const harness = createWindowHarness();

    harness.fireFrame("pointermove", {
      clientX: 240,
      clientY: 160,
      buttons: 1 | 2 | 4,
      ctrlKey: true,
      shiftKey: true,
    });

    expect(harness.sendInputEvent).toHaveBeenCalledWith({
      type: "mouseMove",
      x: 640,
      y: 360,
      modifiers: ["shift", "control", "leftbuttondown", "middlebuttondown", "rightbuttondown"],
    });
  });

  it("tracks real double and triple click counts despite PointerEvent.detail being 0", () => {
    const harness = createWindowHarness();

    for (const [index, timeStamp] of [100, 250, 400, 1200].entries()) {
      harness.fireFrame("pointerdown", {
        pointerId: 1,
        clientX: 240,
        clientY: 160,
        button: 0,
        buttons: 1,
        detail: 0,
        timeStamp,
      });
      harness.fireFrame("pointerup", {
        pointerId: 1,
        clientX: 240,
        clientY: 160,
        button: 0,
        buttons: 0,
        detail: 0,
        timeStamp: timeStamp + 20,
      });
      const expectedCount = index < 3 ? index + 1 : 1;
      expect(harness.sendInputEvent.mock.calls[index * 2]?.[0]).toMatchObject({
        type: "mouseDown",
        clickCount: expectedCount,
      });
      expect(harness.sendInputEvent.mock.calls[index * 2 + 1]?.[0]).toMatchObject({
        type: "mouseUp",
        clickCount: expectedCount,
      });
    }
  });

  it("releases held buttons on out-of-bounds pointerup, pointercancel, and lostpointercapture", () => {
    const harness = createWindowHarness();

    // Drag outside the letterbox and release: clamped mouseUp must still be sent.
    harness.fireFrame("pointerdown", {
      pointerId: 1,
      clientX: 240,
      clientY: 160,
      button: 0,
      buttons: 1,
      timeStamp: 100,
    });
    harness.fireFrame("pointerup", {
      pointerId: 1,
      clientX: -40,
      clientY: 5,
      button: 0,
      buttons: 0,
      timeStamp: 150,
    });
    // Subsequent lostpointercapture after normal pointerup must not emit a duplicate mouseUp.
    harness.fireFrame("lostpointercapture", { pointerId: 1, clientX: 0, clientY: 0 });

    expect(harness.sendInputEvent.mock.calls.map(([event]) => event)).toEqual([
      {
        type: "mouseDown",
        x: 640,
        y: 360,
        button: "left",
        clickCount: 1,
        modifiers: ["leftbuttondown"],
      },
      {
        type: "mouseUp",
        x: 0,
        y: 0,
        button: "left",
        clickCount: 1,
        modifiers: [],
      },
    ]);

    harness.sendInputEvent.mockClear();

    // pointercancel releases held buttons.
    harness.fireFrame("pointerdown", {
      pointerId: 2,
      clientX: 240,
      clientY: 160,
      button: 2,
      buttons: 2,
      timeStamp: 1000,
    });
    harness.fireFrame("pointercancel", {
      pointerId: 2,
      clientX: 520,
      clientY: 400,
    });
    expect(harness.sendInputEvent.mock.calls.map(([event]) => event)).toEqual([
      {
        type: "mouseDown",
        x: 640,
        y: 360,
        button: "right",
        clickCount: 1,
        modifiers: ["rightbuttondown"],
      },
      {
        type: "mouseUp",
        x: 1280,
        y: 720,
        button: "right",
        clickCount: 1,
        modifiers: [],
      },
    ]);

    harness.sendInputEvent.mockClear();

    // lostpointercapture without pointerup releases held buttons at the last known point.
    harness.fireFrame("pointerdown", {
      pointerId: 3,
      clientX: 240,
      clientY: 160,
      button: 1,
      buttons: 4,
      timeStamp: 2000,
    });
    harness.fireFrame("lostpointercapture", { pointerId: 3, clientX: 0, clientY: 0 });
    expect(harness.sendInputEvent.mock.calls.map(([event]) => event)).toEqual([
      {
        type: "mouseDown",
        x: 640,
        y: 360,
        button: "middle",
        clickCount: 1,
        modifiers: ["middlebuttondown"],
      },
      {
        type: "mouseUp",
        x: 640,
        y: 360,
        button: "middle",
        clickCount: 1,
        modifiers: [],
      },
    ]);
  });

  it("sends carriage return for Enter and honors ctrlKey on keyboard shortcuts", () => {
    const harness = createWindowHarness();

    const enterDown = harness.fireWindow("keydown", { key: "Enter" });
    expect(enterDown.preventDefault).toHaveBeenCalledOnce();
    const ctrlA = harness.fireWindow("keydown", { key: "a", ctrlKey: true });
    expect(ctrlA.preventDefault).toHaveBeenCalledOnce();

    expect(harness.focus).toHaveBeenCalledTimes(2);
    expect(harness.sendInputEvent.mock.calls.map(([event]) => event)).toEqual([
      { type: "rawKeyDown", keyCode: "Enter", modifiers: [] },
      { type: "char", keyCode: "\r", modifiers: [] },
      { type: "rawKeyDown", keyCode: "a", modifiers: ["control"] },
    ]);
  });

  it("handles IME compositionend and ignores keydown/keyup while composing", () => {
    const harness = createWindowHarness();

    const compDown = harness.fireWindow("keydown", { key: "a", isComposing: true });
    const compUp = harness.fireWindow("keyup", { key: "a", isComposing: true });
    expect(compDown.preventDefault).not.toHaveBeenCalled();
    expect(compUp.preventDefault).not.toHaveBeenCalled();
    expect(harness.sendInputEvent).not.toHaveBeenCalled();

    harness.fireWindow("compositionend", { data: "日本" });
    expect(harness.focus).toHaveBeenCalledOnce();
    expect(harness.sendInputEvent.mock.calls.map(([event]) => event)).toEqual([
      { type: "char", keyCode: "日", modifiers: [] },
      { type: "char", keyCode: "本", modifiers: [] },
    ]);
  });

  it("lets Alt+F4 and Cmd+W pass through without calling preventDefault", () => {
    const harness = createWindowHarness();

    const altF4Down = harness.fireWindow("keydown", { key: "F4", altKey: true });
    const altF4Up = harness.fireWindow("keyup", { key: "F4", altKey: true });
    const cmdWDown = harness.fireWindow("keydown", { key: "w", metaKey: true });
    const cmdWUp = harness.fireWindow("keyup", { key: "W", metaKey: true });

    expect(altF4Down.preventDefault).not.toHaveBeenCalled();
    expect(altF4Up.preventDefault).not.toHaveBeenCalled();
    expect(cmdWDown.preventDefault).not.toHaveBeenCalled();
    expect(cmdWUp.preventDefault).not.toHaveBeenCalled();
    expect(harness.sendInputEvent).not.toHaveBeenCalled();
    expect(harness.focus).not.toHaveBeenCalled();
  });
});
