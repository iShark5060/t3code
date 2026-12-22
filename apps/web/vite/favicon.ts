// oxlint-disable effecttsgo/node-builtin-import -- Vite middleware and emit run outside the Effect runtime.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import type { Plugin } from "vite-plus";

import { BRAND_ASSET_PATHS } from "../../../scripts/lib/brand-assets.ts";

// index.html links here. Dev has no public file; the build emits the same SVG the Windows icon uses.
export function faviconPlugin(): Plugin {
  const source = NodePath.resolve(
    import.meta.dirname,
    "../../..",
    BRAND_ASSET_PATHS.productionLogoSvg,
  );
  const read = () => NodeFS.readFileSync(source);
  return {
    name: "t3code:favicon",
    configureServer(server) {
      server.middlewares.use("/favicon.svg", (_req, res) => {
        res.setHeader("Content-Type", "image/svg+xml");
        res.end(read());
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "favicon.svg", source: read() });
    },
  };
}
