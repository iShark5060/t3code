import { describe, expect, it } from "@effect/vitest";
import { EnvironmentId, ExecutionEnvironmentDescriptor } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import { DpopConnectionCredential, type ConnectionCredential } from "../connection/catalog.ts";
import * as ConnectionCredentialStore from "../connection/credentialStore.ts";
import { isHostCredentialRefusal } from "../connection/errors.ts";
import { ConnectionBlockedError } from "../connection/model.ts";
import * as ClientCapabilities from "../platform/capabilities.ts";
import * as ManagedRelay from "../relay/managedRelay.ts";
import * as RemoteEnvironmentAuthorization from "./service.ts";
import * as TokenStore from "./tokenStore.ts";

const ENVIRONMENT_ID = EnvironmentId.make("env-dpop-test");
const HTTP_BASE_URL = "https://host.example.test";
const WS_BASE_URL = "wss://host.example.test";

const DESCRIPTOR: ExecutionEnvironmentDescriptor = {
  environmentId: ENVIRONMENT_ID,
  label: "Test host",
  platform: { os: "linux", arch: "x64" },
  serverVersion: "0.0.50",
  capabilities: { repositoryIdentity: true },
};

const keyMismatchResponse = () =>
  Response.json(
    {
      _tag: "EnvironmentAuthInvalidError",
      code: "auth_invalid",
      reason: "invalid_credential",
      dpopFailureReason: "key_mismatch",
      traceId: "trace-key-mismatch",
    },
    { status: 401 },
  );

const makeHarness = Effect.fn("ServiceTest.makeHarness")(function* (input: {
  readonly credential: DpopConnectionCredential;
  readonly responses?: ReadonlyArray<Response>;
  readonly thumbprint?: string;
}) {
  const proofUrls = yield* Ref.make<Array<string>>([]);
  const credentials = new Map<string, ConnectionCredential>([["direct-1", input.credential]]);
  const queue = [...(input.responses ?? [])];

  const signerLayer = Layer.succeed(
    ManagedRelay.ManagedRelayDpopSigner,
    ManagedRelay.ManagedRelayDpopSigner.of({
      thumbprint: Effect.succeed(input.thumbprint ?? "thumbprint-1"),
      createProof: (proof) =>
        Ref.update(proofUrls, (urls) => [...urls, proof.url]).pipe(
          Effect.as(`proof-${proof.method}`),
        ),
    }),
  );

  const unusedRelay = Layer.succeed(
    ManagedRelay.ManagedRelayClient,
    ManagedRelay.ManagedRelayClient.of({
      relayUrl: "https://relay.invalid",
    } as ManagedRelay.ManagedRelayClient["Service"]),
  );

  const cloudSessionLayer = Layer.succeed(
    ClientCapabilities.CloudSession,
    ClientCapabilities.CloudSession.of({
      identity: Effect.succeedNone,
      clerkToken: Effect.fail(
        new ConnectionBlockedError({
          reason: "authentication",
          detail: "No cloud session configured in test.",
          hop: "device",
        }),
      ),
    }),
  );

  const deviceIdentityLayer = Layer.succeed(
    ClientCapabilities.RelayDeviceIdentity,
    ClientCapabilities.RelayDeviceIdentity.of({
      deviceId: Effect.succeedNone,
    }),
  );

  const presentationLayer = Layer.succeed(
    ClientCapabilities.ClientPresentation,
    ClientCapabilities.ClientPresentation.of({
      metadata: { label: "DAL Code Test", deviceType: "desktop" },
    }),
  );

  const tokenStoreLayer = Layer.succeed(
    TokenStore.RemoteDpopAccessTokenStore,
    TokenStore.make({
      get: () => Effect.succeedNone,
      put: () => Effect.void,
      remove: () => Effect.void,
    }),
  );

  const credentialStoreLayer = Layer.succeed(
    ConnectionCredentialStore.ConnectionCredentialStore,
    ConnectionCredentialStore.make({
      get: (connectionId) => Effect.succeed(Option.fromUndefinedOr(credentials.get(connectionId))),
      put: (connectionId, credential) =>
        Effect.sync(() => {
          credentials.set(connectionId, credential);
        }),
      remove: (connectionId) =>
        Effect.sync(() => {
          credentials.delete(connectionId);
        }),
    }),
  );

  const httpClientLayer = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.suspend(() => {
        if (request.url.endsWith("/.well-known/t3/environment")) {
          return Effect.succeed(HttpClientResponse.fromWeb(request, Response.json(DESCRIPTOR)));
        }
        const next = queue.shift();
        if (next === undefined) {
          return Effect.die(new Error(`Unexpected HTTP request: ${request.method} ${request.url}`));
        }
        return Effect.succeed(HttpClientResponse.fromWeb(request, next));
      }),
    ),
  );

  const layer = RemoteEnvironmentAuthorization.layerWithOptions().pipe(
    Layer.provide(
      Layer.mergeAll(
        signerLayer,
        unusedRelay,
        cloudSessionLayer,
        deviceIdentityLayer,
        presentationLayer,
        tokenStoreLayer,
        credentialStoreLayer,
        httpClientLayer,
      ),
    ),
  );

  return { layer, proofUrls };
});

describe("RemoteEnvironmentAuthorization direct DPoP key mismatch", () => {
  it.effect.each([
    { name: "a live token's ticket", expiresAtEpochMs: Number.MAX_SAFE_INTEGER },
    { name: "an expired token's renewal", expiresAtEpochMs: 0 },
  ] as const)(
    "asks to pair again when the host refuses $name for a key this device lost",
    ({ expiresAtEpochMs }) =>
      Effect.gen(function* () {
        const harness = yield* makeHarness({
          responses: [keyMismatchResponse()],
          // Saved before credentials recorded their key.
          credential: new DpopConnectionCredential({
            accessToken: "old-key-token",
            expiresAtEpochMs,
          }),
        });

        const failure = yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          return yield* remote
            .authorizeDirectDpop({
              expectedEnvironmentId: ENVIRONMENT_ID,
              connectionId: "direct-1",
              httpBaseUrl: HTTP_BASE_URL,
              wsBaseUrl: WS_BASE_URL,
            })
            .pipe(Effect.flip);
        }).pipe(Effect.provide(harness.layer));

        expect(failure).toMatchObject({
          _tag: "ConnectionBlockedError",
          reason: "authentication",
          hop: "server",
        });
        expect(isHostCredentialRefusal(failure)).toBe(true);
        expect(failure.message).toContain("Pair it again");
        expect(yield* Ref.get(harness.proofUrls)).toHaveLength(1);
      }),
  );

  it.effect("asks to pair again when the saved direct token is bound to a lost device key", () =>
    Effect.gen(function* () {
      const harness = yield* makeHarness({
        credential: new DpopConnectionCredential({
          accessToken: "old-key-token",
          expiresAtEpochMs: Number.MAX_SAFE_INTEGER,
          dpopThumbprint: "thumbprint-0",
        }),
      });

      const failure = yield* Effect.gen(function* () {
        const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
        return yield* remote
          .authorizeDirectDpop({
            expectedEnvironmentId: ENVIRONMENT_ID,
            connectionId: "direct-1",
            httpBaseUrl: HTTP_BASE_URL,
            wsBaseUrl: WS_BASE_URL,
          })
          .pipe(Effect.flip);
      }).pipe(Effect.provide(harness.layer));

      expect(failure).toMatchObject({
        _tag: "ConnectionBlockedError",
        reason: "authentication",
        hop: "server",
      });
      expect(isHostCredentialRefusal(failure)).toBe(true);
      expect(failure.message).toContain("Pair it again");
      expect(yield* Ref.get(harness.proofUrls)).toEqual([]);
    }),
  );
});
