// oxlint-disable effecttsgo/node-builtin-import -- Asserts the broker's private Unix socket mode.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { it } from "@effect/vitest";
import { EnvironmentId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { FetchHttpClient } from "effect/http";
import { expect } from "vite-plus/test";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as CodexManagedTokenBroker from "./CodexManagedTokenBroker.ts";

const layer = CodexManagedTokenBroker.layer.pipe(
  Layer.provideMerge(ServerSecretStore.layer),
  Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "t3-token-broker-test-" })),
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, FetchHttpClient.layer)),
  Layer.provide(
    Layer.succeed(ServerEnvironment.ServerEnvironmentIdentity, {
      getEnvironmentId: Effect.succeed(EnvironmentId.make("00000000-0000-4000-8000-000000000001")),
    }),
  ),
);

it.live("opens a private Unix socket for the managed token broker", () =>
  Effect.gen(function* () {
    const broker = yield* CodexManagedTokenBroker.CodexManagedTokenBroker;
    const endpoint = yield* broker.endpoint;
    if (endpoint.startsWith("\\\\.\\pipe\\")) return;
    const directory = NodePath.dirname(endpoint);
    const socket = yield* Effect.promise(() => NodeFSP.lstat(endpoint));
    expect(socket.isSocket()).toBe(true);
    expect(socket.mode & 0o777).toBe(0o600);
    const parent = yield* Effect.promise(() => NodeFSP.lstat(directory));
    expect(parent.mode & 0o777).toBe(0o700);
  }).pipe(Effect.provide(layer), Effect.scoped),
);
