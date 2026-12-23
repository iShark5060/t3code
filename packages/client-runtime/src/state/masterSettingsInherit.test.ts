import { describe, expect, it } from "@effect/vitest";
import {
  DEFAULT_SERVER_SETTINGS,
  EnvironmentId,
  WS_METHODS,
  type ResolvedKeybindingsConfig,
  type ServerConfig,
  type ServerSettings,
} from "@t3tools/contracts";
import {
  DEFAULT_RESOLVED_KEYBINDINGS,
  compileResolvedKeybindingsConfig,
  mergeWithDefaultKeybindings,
} from "@t3tools/shared/keybindings";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import type { ConnectionCatalogEntry } from "../connection/catalog.ts";
import * as EnvironmentRegistry from "../connection/registry.ts";
import * as EnvironmentSupervisor from "../connection/supervisor.ts";
import * as Persistence from "../platform/persistence.ts";
import type * as RpcSession from "../rpc/session.ts";
import * as EnvironmentServers from "./environmentServers.ts";
import * as EnvironmentSessions from "./environmentSessions.ts";
import * as MasterSettingsInherit from "./masterSettingsInherit.ts";

class TestRpcError extends Schema.TaggedError<TestRpcError>()("TestRpcError", {
  message: Schema.String,
}) {}

const MASTER_ID = EnvironmentId.make("env-master");
const DEST_A = EnvironmentId.make("env-dest-a");
const DEST_B = EnvironmentId.make("env-dest-b");

function makeConfig(
  settingsPatch: Partial<ServerSettings> = {},
  keybindings: ResolvedKeybindingsConfig = DEFAULT_RESOLVED_KEYBINDINGS,
): ServerConfig {
  return {
    settings: { ...DEFAULT_SERVER_SETTINGS, ...settingsPatch },
    providers: [],
    keybindings,
  } as unknown as ServerConfig;
}

interface RecordedCall {
  readonly environmentId: EnvironmentId;
  readonly method: string;
  readonly input: unknown;
}

const makeHarness = Effect.fn("MasterSettingsInheritTest.makeHarness")(function* (options: {
  readonly initialMaster: EnvironmentId | null;
  readonly initialEntries: ReadonlyArray<EnvironmentId>;
  readonly initialConfigs?: ReadonlyMap<EnvironmentId, ServerConfig | null>;
  readonly handleRpc?: (call: RecordedCall) => Effect.Effect<unknown, TestRpcError>;
}) {
  const entriesMap = new Map<EnvironmentId, ConnectionCatalogEntry>(
    options.initialEntries.map((id) => [id, {} as ConnectionCatalogEntry]),
  );
  const entries =
    yield* SubscriptionRef.make<ReadonlyMap<EnvironmentId, ConnectionCatalogEntry>>(entriesMap);
  const settingsMaster = yield* SubscriptionRef.make<EnvironmentId | null>(options.initialMaster);
  const configRefs = new Map<EnvironmentId, SubscriptionRef.SubscriptionRef<ServerConfig | null>>();
  const activeWatchers = new Map<EnvironmentId, number>();
  const inherited = new Set<EnvironmentId>();
  const calls: Array<RecordedCall> = [];

  const getConfigRef = Effect.fn("MasterSettingsInheritTest.getConfigRef")(function* (
    environmentId: EnvironmentId,
  ) {
    let ref = configRefs.get(environmentId);
    if (ref === undefined) {
      ref = yield* SubscriptionRef.make<ServerConfig | null>(
        options.initialConfigs?.get(environmentId) ?? null,
      );
      configRefs.set(environmentId, ref);
    }
    return ref;
  });

  for (const id of options.initialEntries) {
    yield* getConfigRef(id);
  }

  const makeSupervisor = Effect.fn("MasterSettingsInheritTest.makeSupervisor")(function* (
    environmentId: EnvironmentId,
  ) {
    const client = {
      [WS_METHODS.serverUpdateSettings]: (input: unknown) => {
        const call: RecordedCall = {
          environmentId,
          method: WS_METHODS.serverUpdateSettings,
          input,
        };
        calls.push(call);
        return options.handleRpc
          ? options.handleRpc(call)
          : Effect.succeed(DEFAULT_SERVER_SETTINGS);
      },
      [WS_METHODS.serverUpsertKeybinding]: (input: unknown) => {
        const call: RecordedCall = {
          environmentId,
          method: WS_METHODS.serverUpsertKeybinding,
          input,
        };
        calls.push(call);
        return options.handleRpc
          ? options.handleRpc(call)
          : Effect.succeed({ keybindings: DEFAULT_RESOLVED_KEYBINDINGS, issues: [] });
      },
      [WS_METHODS.serverRemoveKeybinding]: (input: unknown) => {
        const call: RecordedCall = {
          environmentId,
          method: WS_METHODS.serverRemoveKeybinding,
          input,
        };
        calls.push(call);
        return options.handleRpc
          ? options.handleRpc(call)
          : Effect.succeed({ keybindings: DEFAULT_RESOLVED_KEYBINDINGS, issues: [] });
      },
    };
    const session = yield* SubscriptionRef.make(
      Option.some({ client } as unknown as RpcSession.RpcSession),
    );
    return {
      target: { environmentId, label: environmentId },
      session,
    } as unknown as EnvironmentSupervisor.EnvironmentSupervisor["Service"];
  });

  const runInEnv: EnvironmentRegistry.EnvironmentRegistry["Service"]["run"] = (
    environmentId,
    effect,
  ) =>
    Effect.provideServiceEffect(
      effect,
      EnvironmentSupervisor.EnvironmentSupervisor,
      makeSupervisor(environmentId),
    );

  const registry = EnvironmentRegistry.EnvironmentRegistry.of({
    entries,
    settingsMaster,
    run: runInEnv,
  } as unknown as EnvironmentRegistry.EnvironmentRegistry["Service"]);

  const sessions = EnvironmentSessions.EnvironmentSessions.of({
    authorize: () => Effect.void,
  } as unknown as EnvironmentSessions.EnvironmentSessions["Service"]);

  const configStream: EnvironmentServers.EnvironmentServers["Service"]["config"] = (
    environmentId,
  ) =>
    Stream.unwrap(
      Effect.acquireRelease(
        Effect.gen(function* () {
          activeWatchers.set(environmentId, (activeWatchers.get(environmentId) ?? 0) + 1);
          return yield* getConfigRef(environmentId);
        }),
        () =>
          Effect.sync(() => {
            const next = (activeWatchers.get(environmentId) ?? 1) - 1;
            if (next <= 0) activeWatchers.delete(environmentId);
            else activeWatchers.set(environmentId, next);
          }),
      ).pipe(Effect.map(SubscriptionRef.changes)),
    );

  const servers = EnvironmentServers.EnvironmentServers.of({
    config: configStream,
  } as unknown as EnvironmentServers.EnvironmentServers["Service"]);

  const targetStore = Persistence.ConnectionTargetStore.of({
    listSettingsInherited: Effect.sync(() => [...inherited]),
  } as unknown as Persistence.ConnectionTargetStore["Service"]);

  const markSettingsInherited: Persistence.ConnectionRegistrationStore["Service"]["markSettingsInherited"] =
    (environmentId) =>
      Effect.sync(() => {
        inherited.add(environmentId);
      });

  const registrationStore = Persistence.ConnectionRegistrationStore.of({
    markSettingsInherited,
  } as unknown as Persistence.ConnectionRegistrationStore["Service"]);

  const envLayer = Layer.mergeAll(
    Layer.succeed(EnvironmentRegistry.EnvironmentRegistry, registry),
    Layer.succeed(EnvironmentSessions.EnvironmentSessions, sessions),
    Layer.succeed(EnvironmentServers.EnvironmentServers, servers),
    Layer.succeed(Persistence.ConnectionTargetStore, targetStore),
    Layer.succeed(Persistence.ConnectionRegistrationStore, registrationStore),
  );

  const scope = yield* Scope.make();
  yield* Effect.addFinalizer(() => Scope.close(scope, Exit.void));
  yield* Layer.buildWithScope(MasterSettingsInherit.layer.pipe(Layer.provide(envLayer)), scope);

  const settle = Effect.gen(function* () {
    for (let i = 0; i < 15; i += 1) {
      yield* Effect.yieldNow;
    }
  });

  yield* settle;

  return {
    entries,
    settingsMaster,
    activeWatchers,
    inherited,
    calls,
    setConfig: (environmentId: EnvironmentId, config: ServerConfig | null) =>
      Effect.flatMap(getConfigRef(environmentId), (ref) => SubscriptionRef.set(ref, config)),
    settle,
  };
});

describe("MasterSettingsInherit", () => {
  it.effect(
    "isolates per-environment errors so a failing destination does not abort syncing others",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const harness = yield* makeHarness({
            initialMaster: MASTER_ID,
            initialEntries: [MASTER_ID, DEST_A, DEST_B],
            initialConfigs: new Map([
              [MASTER_ID, makeConfig({ threadGroupsEnabled: true })],
              [DEST_A, makeConfig()],
              [DEST_B, makeConfig()],
            ]),
            handleRpc: (call) =>
              call.environmentId === DEST_A
                ? Effect.fail(new TestRpcError({ message: "dest A unavailable" }))
                : Effect.succeed(DEFAULT_SERVER_SETTINGS),
          });

          expect(harness.inherited.has(DEST_A)).toBe(false);
          expect(harness.inherited.has(DEST_B)).toBe(true);
          expect(
            harness.calls.some(
              (call) =>
                call.environmentId === DEST_B && call.method === WS_METHODS.serverUpdateSettings,
            ),
          ).toBe(true);
        }),
      ),
  );

  it.effect(
    "sends replace/remove keybinding RPCs and resumes remaining bindings on partial retry",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const masterKeybindings = mergeWithDefaultKeybindings(
            compileResolvedKeybindingsConfig([
              { key: "mod+j", command: "thread.stop" },
              { key: "alt+left", command: "navigation.back" },
            ]),
          );

          let failNavigationBack = true;
          const harness = yield* makeHarness({
            initialMaster: MASTER_ID,
            initialEntries: [MASTER_ID, DEST_A],
            initialConfigs: new Map([
              [MASTER_ID, makeConfig({}, masterKeybindings)],
              [DEST_A, makeConfig()],
            ]),
            handleRpc: (call) => {
              if (
                failNavigationBack &&
                call.method === WS_METHODS.serverUpsertKeybinding &&
                (call.input as { readonly command?: string }).command === "navigation.back"
              ) {
                return Effect.fail(new TestRpcError({ message: "transient failure" }));
              }
              return Effect.succeed({ keybindings: DEFAULT_RESOLVED_KEYBINDINGS, issues: [] });
            },
          });

          expect(harness.inherited.has(DEST_A)).toBe(false);
          expect(harness.calls).toEqual([
            {
              environmentId: DEST_A,
              method: WS_METHODS.serverUpsertKeybinding,
              input: {
                key: "mod+j",
                command: "thread.stop",
                replace: expect.objectContaining({ key: "escape", command: "thread.stop" }),
              },
            },
            {
              environmentId: DEST_A,
              method: WS_METHODS.serverUpsertKeybinding,
              input: {
                key: "alt+left",
                command: "navigation.back",
                replace: expect.objectContaining({ command: "navigation.back" }),
              },
            },
          ]);

          harness.calls.length = 0;
          failNavigationBack = false;
          const partialKeybindings = mergeWithDefaultKeybindings(
            compileResolvedKeybindingsConfig([{ key: "mod+j", command: "thread.stop" }]),
          );
          yield* harness.setConfig(DEST_A, makeConfig({}, partialKeybindings));
          yield* harness.settle;

          expect(harness.inherited.has(DEST_A)).toBe(true);
          expect(harness.calls).toEqual([
            {
              environmentId: DEST_A,
              method: WS_METHODS.serverUpsertKeybinding,
              input: {
                key: "alt+left",
                command: "navigation.back",
                replace: expect.objectContaining({ command: "navigation.back" }),
              },
            },
            {
              environmentId: DEST_A,
              method: WS_METHODS.serverRemoveKeybinding,
              input: expect.objectContaining({ command: "navigation.back" }),
            },
          ]);
        }),
      ),
  );

  it.effect(
    "interrupts config watcher fibers when an environment is removed or settingsMaster becomes null",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const harness = yield* makeHarness({
            initialMaster: MASTER_ID,
            initialEntries: [MASTER_ID, DEST_A, DEST_B],
            initialConfigs: new Map([
              [MASTER_ID, makeConfig()],
              [DEST_A, makeConfig()],
              [DEST_B, makeConfig()],
            ]),
          });

          expect(harness.activeWatchers.get(MASTER_ID)).toBe(1);
          expect(harness.activeWatchers.get(DEST_A)).toBe(1);
          expect(harness.activeWatchers.get(DEST_B)).toBe(1);

          yield* SubscriptionRef.update(harness.entries, (current) => {
            const next = new Map(current);
            next.delete(DEST_B);
            return next;
          });
          yield* harness.settle;

          expect(harness.activeWatchers.get(MASTER_ID)).toBe(1);
          expect(harness.activeWatchers.get(DEST_A)).toBe(1);
          expect(harness.activeWatchers.has(DEST_B)).toBe(false);

          yield* SubscriptionRef.set(harness.settingsMaster, null);
          yield* harness.settle;

          expect(harness.activeWatchers.size).toBe(0);
        }),
      ),
  );
});
