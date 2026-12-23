import { type EnvironmentId, type ServerConfig, WS_METHODS } from "@t3tools/contracts";
import {
  masterSettingsInheritIsEmpty,
  planMasterSettingsInherit,
} from "@t3tools/shared/masterSettingsInherit";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import * as EnvironmentRegistry from "../connection/registry.ts";
import * as Persistence from "../platform/persistence.ts";
import * as EnvironmentServers from "./environmentServers.ts";
import { runEnvironmentRpcCommand } from "./runtime.ts";

const inheritEnvironment = Effect.fn("MasterSettingsInherit.inheritEnvironment")(function* (
  environmentId: EnvironmentId,
  masterConfig: ServerConfig,
  destinationConfig: ServerConfig,
) {
  const registrations = yield* Persistence.ConnectionRegistrationStore;
  const plan = planMasterSettingsInherit({
    master: masterConfig.settings,
    destination: destinationConfig.settings,
    destinationProviders: destinationConfig.providers,
    masterKeybindings: masterConfig.keybindings,
    destinationKeybindings: destinationConfig.keybindings,
  });
  if (!masterSettingsInheritIsEmpty(plan)) {
    if (Object.keys(plan.patch).length > 0) {
      yield* runEnvironmentRpcCommand(environmentId, WS_METHODS.serverUpdateSettings, {
        patch: plan.patch,
      });
    }
    for (const operation of plan.keybindingOperations) {
      if (operation.kind === "upsert") {
        yield* runEnvironmentRpcCommand(environmentId, WS_METHODS.serverUpsertKeybinding, {
          key: operation.rule.key,
          command: operation.rule.command,
          ...(operation.rule.when === undefined ? {} : { when: operation.rule.when }),
          ...(operation.replace === undefined ? {} : { replace: operation.replace }),
        });
      } else {
        yield* runEnvironmentRpcCommand(environmentId, WS_METHODS.serverRemoveKeybinding, {
          key: operation.rule.key,
          command: operation.rule.command,
          ...(operation.rule.when === undefined ? {} : { when: operation.rule.when }),
        });
      }
    }
  }
  yield* registrations.markSettingsInherited(environmentId);
});

const inheritPending = (configs: Ref.Ref<ReadonlyMap<EnvironmentId, ServerConfig>>) =>
  Effect.fn("MasterSettingsInherit.inheritPending")(function* () {
    const registry = yield* EnvironmentRegistry.EnvironmentRegistry;
    const storage = yield* Persistence.ConnectionTargetStore;
    const masterId = yield* SubscriptionRef.get(registry.settingsMaster);
    if (masterId === null) return;
    const entries = yield* SubscriptionRef.get(registry.entries);
    if (!entries.has(masterId)) return;
    const latest = yield* Ref.get(configs);
    const masterConfig = latest.get(masterId);
    if (masterConfig === undefined) return;
    const inherited = new Set(yield* storage.listSettingsInherited);
    const pending = [...entries.keys()].filter(
      (environmentId) => environmentId !== masterId && !inherited.has(environmentId),
    );

    for (const environmentId of pending) {
      const destinationConfig = latest.get(environmentId);
      if (destinationConfig === undefined) continue;
      yield* inheritEnvironment(environmentId, masterConfig, destinationConfig).pipe(
        Effect.catchCauseIf(
          (cause) => !Cause.hasInterrupts(cause),
          (cause) =>
            Effect.logWarning("Could not inherit settings from the master environment.", {
              environmentId,
              cause: Cause.pretty(cause),
            }),
        ),
      );
    }
  });

const make = Effect.gen(function* () {
  const registry = yield* EnvironmentRegistry.EnvironmentRegistry;
  const servers = yield* EnvironmentServers.EnvironmentServers;
  const scope = yield* Effect.scope;
  const lock = yield* Semaphore.make(1);
  const watchersLock = yield* Semaphore.make(1);
  const watchers = yield* Ref.make<ReadonlyMap<EnvironmentId, Fiber.Fiber<void, never>>>(new Map());
  const configs = yield* Ref.make<ReadonlyMap<EnvironmentId, ServerConfig>>(new Map());
  const pending = inheritPending(configs);

  const run = pending().pipe(
    lock.withPermits(1),
    Effect.catch((error) =>
      Effect.logWarning("Could not inherit settings from the master environment.", { error }),
    ),
  );

  const stopWatching = Effect.fn("MasterSettingsInherit.stopWatching")(function* (
    environmentId: EnvironmentId,
  ) {
    const fiber = yield* Ref.modify(watchers, (current) => {
      const existing = current.get(environmentId);
      if (existing === undefined) return [undefined, current] as const;
      const next = new Map(current);
      next.delete(environmentId);
      return [existing, next] as const;
    });
    if (fiber !== undefined) {
      yield* Fiber.interrupt(fiber);
    }
    yield* Ref.update(configs, (current) => {
      if (!current.has(environmentId)) return current;
      const next = new Map(current);
      next.delete(environmentId);
      return next;
    });
  });

  const startWatching = Effect.fn("MasterSettingsInherit.startWatching")(function* (
    environmentId: EnvironmentId,
  ) {
    const current = yield* Ref.get(watchers);
    if (current.has(environmentId)) return;
    const fiber = yield* servers.config(environmentId).pipe(
      Stream.runForEach((config) =>
        Ref.update(configs, (existing) => {
          const next = new Map(existing);
          if (config === null) next.delete(environmentId);
          else next.set(environmentId, config);
          return next;
        }).pipe(Effect.andThen(run)),
      ),
      Effect.forkIn(scope),
    );
    yield* Ref.update(watchers, (existing) => {
      const next = new Map(existing);
      next.set(environmentId, fiber);
      return next;
    });
  });

  const reconcileWatchers = Effect.gen(function* () {
    const masterId = yield* SubscriptionRef.get(registry.settingsMaster);
    const entries = yield* SubscriptionRef.get(registry.entries);
    const desired = masterId === null ? new Set<EnvironmentId>() : new Set(entries.keys());

    const active = yield* Ref.get(watchers);
    for (const environmentId of active.keys()) {
      if (!desired.has(environmentId)) {
        yield* stopWatching(environmentId);
      }
    }

    if (masterId === null) {
      yield* Ref.set(configs, new Map());
      return false;
    }

    for (const environmentId of desired) {
      yield* startWatching(environmentId);
    }
    return true;
  });

  const sync = reconcileWatchers.pipe(
    watchersLock.withPermits(1),
    Effect.flatMap((shouldRun) => (shouldRun ? run : Effect.void)),
  );

  yield* SubscriptionRef.changes(registry.entries).pipe(
    Stream.runForEach(() => sync),
    Effect.forkScoped,
  );
  yield* SubscriptionRef.changes(registry.settingsMaster).pipe(
    Stream.runForEach(() => sync),
    Effect.forkScoped,
  );
});

export const layer = Layer.effectDiscard(make);
