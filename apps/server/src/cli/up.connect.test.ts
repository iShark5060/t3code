import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NetService from "@t3tools/shared/Net";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as TestConsole from "effect/testing/TestConsole";
import { Command } from "effect/cli";

import packageJson from "../../package.json" with { type: "json" };
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as BootService from "../cloud/bootService.ts";
import * as CliState from "../cloud/CliState.ts";
import { CLOUD_ENDPOINT_RUNTIME_CONFIG, CLOUD_LINKED_USER_ID } from "../cloud/config.ts";
import * as ServerConfig from "../config.ts";
import { resolveCliAuthConfig } from "./config.ts";
import { UpConnectHooks, upCommand } from "./up.ts";

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, NetService.layer))(
  "t3 up with T3 Connect",
  (it) => {
    it.effect("a failed restart after --connect undoes it, then restarts", () =>
      Effect.gen(function* () {
        const events: Array<string> = [];
        const fs = yield* FileSystem.FileSystem;
        const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-up-connect-test-" });
        yield* fs.writeFileString(`${baseDir}/service.env`, "T3CODE_LAN=false\n");
        const status = {
          supported: true,
          installed: true,
          current: true,
          unitPath: "/home/me/.config/systemd/user/t3code.service",
          logPath: "/home/me/.t3/userdata/logs/boot-service.log",
        };
        const bootService = BootService.BootService.of({
          status: Effect.succeed(status),
          withStopped: (operation) => operation,
          restart: Effect.sync(() => events.push("restart")).pipe(
            Effect.andThen(
              Effect.fail(new BootService.BootServiceCommandError({ step: "restart" })),
            ),
          ),
          install: () => Effect.die("an installed, current service is not reinstalled"),
          uninstall: Effect.succeed(false),
        });

        const exit = yield* Command.runWith(upCommand, { version: packageJson.version })([
          "--base-dir",
          baseDir,
          "--connect",
        ]).pipe(
          Effect.provideService(BootService.BootService, bootService),
          Effect.provideService(UpConnectHooks, {
            ...UpConnectHooks.defaultValue(),
            hasCloudPublicConfig: true,
            linkEnvironmentForConnect: () =>
              CliState.setCliDesiredCloudLink(true, "managed").pipe(
                Effect.tap(() => Effect.sync(() => events.push("link"))),
                Effect.as({ identity: "me@example.com" } as const),
              ),
            disconnectCloud: () =>
              CliState.setCliDesiredCloudLink(false).pipe(
                Effect.tap(() => Effect.sync(() => events.push("unlink"))),
                Effect.as({ status: "succeeded" } as const),
              ),
          }),
          Effect.provideService(HostProcess.Environment, {}),
          Effect.provide(
            Layer.mergeAll(
              ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} })),
              Layer.fresh(TestConsole.layer),
              FetchHttpClient.layer,
            ),
          ),
          Effect.exit,
        );

        expect(exit._tag).toBe("Failure");
        // Any unlink comes before the restart on the old settings.
        expect(events).toEqual(["link", "restart", "unlink", "restart"]);
        const config = yield* resolveCliAuthConfig(
          { baseDir: Option.some(baseDir) },
          Option.none(),
        ).pipe(Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} }))));
        const persistedLink = yield* Effect.all({
          desired: CliState.readCliDesiredCloudLink,
          mode: CliState.readCliDesiredLinkMode,
        }).pipe(
          Effect.provide(ServerSecretStore.layer.pipe(Layer.provide(ServerConfig.layer(config)))),
        );
        expect(persistedLink).toEqual({ desired: false, mode: "managed" });
        expect(yield* fs.readFileString(`${baseDir}/service.env`)).toBe("T3CODE_LAN=false\n");
      }),
    );

    it.effect.each([
      // Recovers with its relay credential, whatever account the CLI is signed in to.
      { label: "an app-created link proceeds", cliDesired: false, conflict: false },
      { label: "a CLI link names the account conflict", cliDesired: true, conflict: true },
    ])("--connect with a CLI token for another account: $label", (input) =>
      Effect.gen(function* () {
        const events: Array<string> = [];
        const fs = yield* FileSystem.FileSystem;
        const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-up-connect-test-" });
        yield* fs.writeFileString(`${baseDir}/service.env`, "T3CODE_LAN=false\n");
        const secretsDir = `${baseDir}/userdata/secrets`;
        yield* fs.makeDirectory(secretsDir, { recursive: true });
        if (input.cliDesired) {
          yield* fs.writeFileString(
            `${secretsDir}/${CliState.CLOUD_CLI_DESIRED_LINK_SECRET}.bin`,
            "managed",
          );
        }
        yield* fs.writeFileString(`${secretsDir}/${CLOUD_LINKED_USER_ID}.bin`, "user_a");
        yield* fs.writeFileString(`${secretsDir}/${CLOUD_ENDPOINT_RUNTIME_CONFIG}.bin`, "{}");
        yield* fs.writeFileString(
          `${secretsDir}/cloud-cli-oauth-token.bin`,
          JSON.stringify({
            accessToken: "access-b",
            refreshToken: "refresh-b",
            expiresAtEpochMs: 4_102_444_800_000,
          }),
        );
        const encodeJwtPart = (value: unknown) =>
          Buffer.from(JSON.stringify(value)).toString("base64url");
        const requests: Array<string> = [];
        const fetch: typeof globalThis.fetch = Object.assign(
          (req: Parameters<typeof globalThis.fetch>[0]) => {
            requests.push(String(req));
            return Promise.resolve(
              Response.json({
                challenge: [encodeJwtPart({}), encodeJwtPart({ sub: "user_b" }), "c2ln"].join("."),
                expiresAt: "2099-01-01T00:00:00.000Z",
              }),
            );
          },
          { preconnect: () => {} },
        );
        const bootService = BootService.BootService.of({
          status: Effect.succeed({
            supported: true,
            installed: true,
            current: true,
            unitPath: "/home/me/.config/systemd/user/t3code.service",
            logPath: "/home/me/.t3/userdata/logs/boot-service.log",
          }),
          withStopped: (operation) => operation,
          restart: Effect.sync(() => events.push("restart")).pipe(Effect.as("skipped" as const)),
          install: () => Effect.die("an installed, current service is not reinstalled"),
          uninstall: Effect.succeed(false),
        });

        const exit = yield* Command.runWith(upCommand, { version: packageJson.version })([
          "--base-dir",
          baseDir,
          "--connect",
        ]).pipe(
          Effect.provideService(BootService.BootService, bootService),
          Effect.provideService(UpConnectHooks, {
            ...UpConnectHooks.defaultValue(),
            hasCloudPublicConfig: true,
            linkEnvironmentForConnect: () =>
              Effect.sync(() => events.push("link")).pipe(
                Effect.as({ identity: "me@example.com" } as const),
              ),
          }),
          Effect.provideService(HostProcess.Environment, {}),
          Effect.provideService(FetchHttpClient.Fetch, fetch),
          Effect.provide(
            Layer.mergeAll(
              ConfigProvider.layer(
                ConfigProvider.fromEnv({ env: { T3CODE_RELAY_URL: "https://relay.example.test" } }),
              ),
              Layer.fresh(TestConsole.layer),
              FetchHttpClient.layer,
            ),
          ),
          Effect.exit,
        );

        if (input.conflict) {
          expect(exit).toMatchObject({
            _tag: "Failure",
            cause: { reasons: [{ error: { _tag: "CloudCliAccountMismatchError" } }] },
          });
        } else {
          expect(exit._tag).toBe("Success");
          expect(requests).toEqual([]);
        }
        expect(events).not.toContain("link");
      }),
    );
  },
);
