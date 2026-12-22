import { describe, expect, it, vi } from "vite-plus/test";

import {
  applyPictureInPictureInput,
  mapPictureInPicturePoint,
  parsePictureInPictureInput,
} from "./pictureInPictureInput.ts";

describe("picture-in-picture input", () => {
  it("maps a letterboxed click onto the guest", () => {
    expect(
      mapPictureInPicturePoint(240, 160, { width: 480, height: 320 }, { width: 1280, height: 720 }),
    ).toEqual({
      x: 640,
      y: 360,
    });
    expect(
      mapPictureInPicturePoint(10, 10, { width: 480, height: 320 }, { width: 1280, height: 720 }),
    ).toBeNull();
  });

  it("forwards a mapped click to the guest", () => {
    const sendInputEvent = vi.fn();
    const focus = vi.fn();
    const input = parsePictureInPictureInput({
      type: "mouse",
      action: "down",
      clientX: 240,
      clientY: 160,
      viewWidth: 480,
      viewHeight: 320,
      button: "left",
      clickCount: 1,
      modifiers: [],
    });
    expect(input).not.toBeNull();
    applyPictureInPictureInput({ focus, sendInputEvent }, input!, { width: 1280, height: 720 });
    expect(focus).toHaveBeenCalledOnce();
    expect(sendInputEvent).toHaveBeenCalledWith({
      type: "mouseDown",
      x: 640,
      y: 360,
      button: "left",
      clickCount: 1,
      modifiers: [],
    });
  });
});
