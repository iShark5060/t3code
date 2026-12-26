import "vite-plus/test/config";
import { defineConfig } from "vite-plus";

import { cachedTestInclude } from "../../scripts/lib/cached-tests.ts";

const cachedInclude = await cachedTestInclude();
const vitestCacheDir = process.env.T3_VITEST_CACHE_DIR?.trim() || undefined;

export default defineConfig({
  test: {
    environment: "node",
    ...(vitestCacheDir ? { fsModuleCachePath: vitestCacheDir } : {}),
    include: cachedInclude ?? [
      "src/**/*.test.ts",
      "stories/**/*.story.ts",
      "benchmarks/**/*.test.ts",
    ],
    setupFiles: [
      "../shared/src/testing/i18n.ts",
      "../shared/src/testing/longTempDir.ts",
      "../shared/src/testing/providerEnv.ts",
      "../shared/src/testing/gitEnv.ts",
    ],
  },
});
