// oxlint-disable effecttsgo/node-builtin-import -- the fixture writes a real themes directory the reader scans.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { assert, it } from "@effect/vitest";

import { readLocalThemeBackground, readLocalThemes } from "./DesktopLocalThemes.ts";

it("reads a published theme and its background from the local themes directory", () => {
  const themesDir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-local-themes-"));
  try {
    NodeFS.writeFileSync(
      NodePath.join(themesDir, "grokbuild.json"),
      JSON.stringify({
        name: "Grok Build",
        appearance: "dark",
        canvas: "#111111",
        accent: "#eeeeee",
        css: "body { color: white; }",
      }),
    );
    NodeFS.writeFileSync(NodePath.join(themesDir, "grokbuild.png"), Buffer.from([137, 80, 78, 71]));
    NodeFS.writeFileSync(NodePath.join(themesDir, "dark.json"), JSON.stringify({ name: "Nope" }));

    const themes = readLocalThemes(themesDir);
    assert.equal(themes.length, 1);
    assert.equal(themes[0]?.id, "grokbuild");
    assert.equal(themes[0]?.css, "body { color: white; }");
    assert.equal(typeof themes[0]?.background, "string");

    const background = readLocalThemeBackground(themesDir, "grokbuild");
    assert.equal(background?.mime, "image/png");
    assert.equal(background?.base64, Buffer.from([137, 80, 78, 71]).toString("base64"));
  } finally {
    NodeFS.rmSync(themesDir, { recursive: true, force: true });
  }
});
