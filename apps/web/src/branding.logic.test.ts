import { describe, expect, it } from "vite-plus/test";

import { resolveWindowTitle } from "./branding.logic";

describe("resolveWindowTitle", () => {
  const base = {
    appDisplayName: "DAL Code (Beta)",
    projectTitle: "t3code",
    threadTitle: "Fix titles",
  } as const;

  it("appends the app name to the project and thread", () => {
    expect(resolveWindowTitle(base)).toBe("t3code / Fix titles - DAL Code (Beta)");
  });

  it("falls back to the app name with no open thread", () => {
    expect(resolveWindowTitle({ ...base, threadTitle: null })).toBe("DAL Code (Beta)");
  });

  it("appends the app name to the screen reader title", () => {
    expect(
      resolveWindowTitle({
        ...base,
        screenReader: { threadStatus: "Working" },
      }),
    ).toBe("Working: Fix titles - t3code - DAL Code (Beta)");
  });
});
