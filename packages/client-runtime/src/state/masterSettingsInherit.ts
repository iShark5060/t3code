import { type EnvironmentId, type ServerConfig, WS_METHODS } from "@t3tools/contracts";
import {
  masterSettingsInheritIsEmpty,
  planMasterSettingsInherit,
} from "@t3tools/shared/masterSettingsInherit";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import type { ConnectionCatalogEntry } from "../connection/catalog.ts";
import * as EnvironmentRegistry from "../connection/registry.ts";
import * as Persistence from "../platform/persistence.ts";
import * as EnvironmentServers from "./environmentServers.ts";
import { runEnvironmentRpcCommand } from "./runtime.ts";

const inheritPending = (configs: Ref.Ref<ReadonlyMap<EnvironmentId, ServerConfig>>) =>
  Effect.fn("MasterSettingsInherit.inheritPending")(function* () {
    const registry = yield* EnvironmentRegistry.EnvironmentRegistry;
    const storage = yield* Persistence.ConnectionTargetStore;
    const registrations = yield* Persistence.ConnectionRegistrationStore;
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
        for (const binding of plan.keybindings) {
          yield* runEnvironmentRpcCommand(environmentId, WS_METHODS.serverUpsertKeybinding, {
            key: binding.key,
            command: binding.command,
            ...(binding.when === undefined ? {} : { when: binding.when }),
          });
        }
      }
      yield* registrations.markSettingsInherited(environmentId);
    }
  });

const make = Effect.gen(function* () {
  const registry = yield* EnvironmentRegistry.EnvironmentRegistry;
  const servers = yield* EnvironmentServers.EnvironmentServers;
  const lock = yield* Semaphore.make(1);
  const watching = yield* Ref.make<ReadonlySet<EnvironmentId>>(new Set());
  const configs = yield* Ref.make<ReadonlyMap<EnvironmentId, ServerConfig>>(new Map());
  const pending = inheritPending(configs);

  const run = pending().pipe(
    lock.withPermits(1),
    Effect.catch((error) =>
      Effect.logWarning("Could not inherit settings from the master environment.", { error }),
    ),
  );

  const watchConfig = (environmentId: EnvironmentId) =>
    Ref.modify(watching, (current) => {
      if (current.has(environmentId)) return [false, current] as const;
      const next = new Set(current);
      next.add(environmentId);
      return [true, next] as const;
    }).pipe(
      Effect.flatMap((started) =>
        started
          ? servers.config(environmentId).pipe(
              Stream.runForEach((config) =>
                Ref.update(configs, (current) => {
                  const next = new Map(current);
                  if (config === null) next.delete(environmentId);
                  else next.set(environmentId, config);
                  return next;
                }).pipe(Effect.andThen(run)),
              ),
              Effect.forkScoped,
            )
          : Effect.void,
      ),
    );

  const watchEntries = (entries: ReadonlyMap<EnvironmentId, ConnectionCatalogEntry>) =>
    SubscriptionRef.get(registry.settingsMaster).pipe(
      Effect.flatMap((masterId) =>
        masterId === null
          ? Effect.void
          : Effect.forEach(entries.keys(), watchConfig, { discard: true }).pipe(
              Effect.andThen(run),
            ),
      ),
    );

  yield* SubscriptionRef.changes(registry.entries).pipe(
    Stream.runForEach(watchEntries),
    Effect.forkScoped,
  );
  yield* SubscriptionRef.changes(registry.settingsMaster).pipe(
    Stream.runForEach((masterId) =>
      masterId === null
        ? Effect.void
        : SubscriptionRef.get(registry.entries).pipe(Effect.flatMap(watchEntries)),
    ),
    Effect.forkScoped,
  );
});

export const layer = Layer.effectDiscard(make);
