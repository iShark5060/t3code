import { expect, it } from "vite-plus/test";
import { applySpeechAliases, makeSpeechTextCorrector } from "./customWords.ts";

it("corrects each streaming partial the same as a fresh corrector would", () => {
  const words = ["GitHub", "Kubernetes"];
  const partials = [
    "git",
    "git hub",
    "git hubs",
    "Git hub's",
    "git hub's kuber",
    "GIT HUB kubernetis",
    "git hub's kubernetis, git",
  ];
  const reused = makeSpeechTextCorrector(words);
  for (const text of partials) {
    expect(reused(text)).toBe(makeSpeechTextCorrector(words)(text));
  }
  expect(reused("git hub's kubernetis")).toBe("GitHub's Kubernetes");
});

it("rewrites a dictionary phrase whose spaces are not a single ASCII space", () => {
  expect(applySpeechAliases("open git\u00a0hub", [{ term: "GitHub", aliases: ["git hub"] }])).toBe(
    "open GitHub",
  );
});
