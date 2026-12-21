import { describe, expect, it } from "vite-plus/test";

import { deriveThreadTitleSeed } from "./threadTitle.ts";

describe("deriveThreadTitleSeed", () => {
  it("counts tile-only image attachments alongside an inline image chip without double-counting", () => {
    expect(
      deriveThreadTitleSeed({
        text: "[first.png](t3-context://v1/image/image_one)",
        attachments: [
          { type: "image", name: "first.png", mimeType: "image/png", sizeBytes: 1 },
          { type: "image", name: "second.png", mimeType: "image/png", sizeBytes: 1 },
        ],
      }),
    ).toBe("Attached images");

    expect(
      deriveThreadTitleSeed({
        text: "[first.png](t3-context://v1/image/image_one)",
        attachments: [{ type: "image", name: "first.png", mimeType: "image/png", sizeBytes: 1 }],
      }),
    ).toBe("Attached image");
  });
});
