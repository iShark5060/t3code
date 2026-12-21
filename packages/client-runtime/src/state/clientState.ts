import * as Layer from "effect/Layer";

import * as AssetUrlMinter from "./assetUrlMinter.ts";
import * as EnvironmentServers from "./environmentServers.ts";
import * as MasterSettingsInherit from "./masterSettingsInherit.ts";
import * as EnvironmentShells from "./environmentShells.ts";
import * as EnvironmentThreads from "./environmentThreads.ts";
import * as ProjectFaviconUrls from "./projectFaviconUrls.ts";
import * as PullRequestRefreshes from "./pullRequestRefreshes.ts";
import * as ThreadCommandQueue from "./threadCommandQueue.ts";
import * as VcsStatuses from "./vcsStatuses.ts";

/** The client's sync engines, one per environment or thread, shared by every atom over them. */
export const layer = (subscription?: EnvironmentServers.ServerConfigSubscriptionOptions) => {
  const servers = EnvironmentServers.layer(subscription);
  return Layer.mergeAll(
    ThreadCommandQueue.layer.pipe(Layer.provideMerge(EnvironmentShells.layer)),
    EnvironmentThreads.layer,
    servers,
    MasterSettingsInherit.layer.pipe(Layer.provide(servers)),
    VcsStatuses.layer,
    PullRequestRefreshes.layer,
    ProjectFaviconUrls.layer.pipe(Layer.provideMerge(AssetUrlMinter.layer)),
  );
};
