import { describe, expect, it } from "vite-plus/test";

import { resolveSpellCheckerLanguages } from "./SpellCheckerLanguages.ts";

// Chromium lists a bare "en" (the en-US dictionary) next to the regional ones.
const AVAILABLE = ["de-DE", "en", "en-AU", "en-GB", "en-US", "fr", "pt-BR", "pt-PT"];

describe("resolveSpellCheckerLanguages", () => {
  it("matches a regional dictionary even when the OS supplies locale extensions", () => {
    expect(
      resolveSpellCheckerLanguages(["en-US"], ["en-GB-u-hc-h23", "en", "pt-PT-x-local"], AVAILABLE),
    ).toEqual(["en-GB", "pt-PT"]);
  });

  it("replaces the packaged en-US default with the OS languages in order", () => {
    expect(resolveSpellCheckerLanguages(["en-US"], ["en-GB", "pt-BR"], AVAILABLE)).toEqual([
      "en-GB",
      "pt-BR",
    ]);
  });

  it("keeps English spellcheck when the OS lists only a non-English language", () => {
    expect(resolveSpellCheckerLanguages(["en-US"], ["sv-SE"], ["en-US", "sv"])).toContain("en-US");
  });
});
