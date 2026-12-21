import { Schema } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { PreviewNavStatus } from "./preview.ts";
import { PreviewAutomationNavigateInput, PreviewAutomationOpenInput } from "./previewAutomation.ts";

const decodeOpenInput = Schema.decodeUnknownSync(PreviewAutomationOpenInput);
const decodeNavigateInput = Schema.decodeUnknownSync(PreviewAutomationNavigateInput);
const decodeNavStatus = Schema.decodeUnknownSync(PreviewNavStatus);

describe("preview URLs", () => {
  it("accept a prefilled issue form URL longer than 2,048 characters", () => {
    const url = `https://github.com/pingdotgg/t3code/issues/new?title=${"a".repeat(3000)}`;
    expect(decodeOpenInput({ url }).url).toBe(url);
    expect(decodeNavigateInput({ tabId: "preview-t", url }).url).toBe(url);
    expect(
      decodeNavigateInput({
        tabId: "preview-t",
        target: { kind: "url", url },
      }).target,
    ).toEqual({ kind: "url", url });
    expect(decodeNavStatus({ _tag: "Success", url, title: "New issue" })).toEqual({
      _tag: "Success",
      url,
      title: "New issue",
    });
  });
});
