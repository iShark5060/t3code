import * as NodeEvents from "node:events";
import { describe, expect, it, vi } from "vite-plus/test";

import { holdPageDialogs } from "./PageDialogs.ts";

const info = { dialogType: "confirm", messageText: "Delete it?", defaultPromptText: "" };

function setup() {
  const contents = new NodeEvents.EventEmitter();
  const native = vi.fn();
  contents.on("-run-dialog", native);
  const changed = vi.fn();
  const hold = holdPageDialogs(contents, changed);
  const callback = vi.fn();
  return { contents, native, changed, hold, callback };
}

describe("holdPageDialogs", () => {
  it("keeps a page dialog pending instead of showing the native box", () => {
    const { contents, native, changed, callback } = setup();

    contents.emit("-run-dialog", info, callback);

    expect(native).not.toHaveBeenCalled();
    expect(callback).not.toHaveBeenCalled();
    expect(changed).toHaveBeenLastCalledWith({
      id: expect.any(Number),
      type: "confirm",
      message: "Delete it?",
      defaultValue: "",
    });
  });

  it("answers only the dialog it was meant for, once", () => {
    const { contents, hold, callback } = setup();
    contents.emit("-run-dialog", info, callback);
    const id = hold.current()!.id;

    expect(hold.answer(true, id)).toBe(true);
    expect(hold.answer(false)).toBe(false);
    expect(callback).toHaveBeenCalledExactlyOnceWith(true, "");

    const next = vi.fn();
    contents.emit("-run-dialog", info, next);
    expect(hold.answer(true, id)).toBe(false);
    expect(next).not.toHaveBeenCalled();
  });
});
