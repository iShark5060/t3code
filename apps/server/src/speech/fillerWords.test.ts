import { describe, expect, it } from "vite-plus/test";

import { removeSpeechFillerWords } from "./fillerWords.ts";

describe("removeSpeechFillerWords", () => {
  it("drops standalone Polish hesitations and leaves names that only look like them", () => {
    expect(removeSpeechFillerWords("yyy popraw login", "pl")).toBe("popraw login");
    expect(removeSpeechFillerWords("well, eeee, yes.", "pl-PL")).toBe("well, yes.");
    expect(removeSpeechFillerWords("see eee.pl now", "pl")).toBe("see eee.pl now");
    expect(removeSpeechFillerWords("yyy popraw login", "en")).toBe("yyy popraw login");
    expect(removeSpeechFillerWords("yyy popraw login", "pl", "yyy")).toBe("yyy popraw login");
    expect(removeSpeechFillerWords("czekaj, yyy.", "pl", "czekaj,")).toBe("czekaj,");
  });

  it("keeps the sentence period when it drops a filler", () => {
    expect(removeSpeechFillerWords("Hello um.", "en")).toBe("Hello.");
    expect(removeSpeechFillerWords("Hello, um.", "en")).toBe("Hello.");
    expect(removeSpeechFillerWords("um.", "en")).toBe("");
  });

  it("keeps hyphenated expressions like uh-huh intact", () => {
    expect(
      removeSpeechFillerWords("Uh-huh, that's right. Um, uh-oh, it failed. Mm-hmm.", "en"),
    ).toBe("Uh-huh, that's right. uh-oh, it failed. Mm-hmm.");
  });
});
