import { describe, expect, it } from "vite-plus/test";

import { removeSpeechFillerWords } from "./fillerWords.ts";

describe("removeSpeechFillerWords", () => {
  it("drops standalone Polish hesitations and leaves names that only look like them", () => {
    expect(removeSpeechFillerWords("yyy popraw login", "pl")).toBe("popraw login");
    expect(removeSpeechFillerWords("well, eeee, yes.", "pl-PL")).toBe("well, yes.");
    expect(removeSpeechFillerWords("see eee.pl now", "pl")).toBe("see eee.pl now");
    expect(removeSpeechFillerWords("yyy popraw login", "en")).toBe("yyy popraw login");
  });
});
