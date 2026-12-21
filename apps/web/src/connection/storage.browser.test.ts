import { Persistence } from "@t3tools/client-runtime/platform";
import { EnvironmentQueryStore } from "@t3tools/client-runtime/state/query-persistence";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as TestClock from "effect/testing/TestClock";

import { makeThreadProjectionFixture } from "../test-fixtures";
import * as ConnectionStorage from "./storage";

describe("IndexedDB query cache", () => {
  it.effect("round trips per environment and clears with the environment", () =>
    Effect.gen(function* () {
      const store = (yield* EnvironmentQueryStore)!;
      const first = EnvironmentId.make("query-first");
      yield* store.save(first, "pr", "cached");
      expect(yield* store.load(first, "pr")).toEqual(Option.some("cached"));
      expect(yield* store.load(EnvironmentId.make("query-second"), "pr")).toEqual(Option.none());
      yield* (yield* Persistence.EnvironmentCacheStore).clear(first);
      expect(yield* store.load(first, "pr")).toEqual(Option.none());
    }).pipe(Effect.provide(ConnectionStorage.layer)),
  );
});

describe("IndexedDB thread cache", () => {
  it.effect("a background save fills a missing copy and replaces only an older one", () =>
    Effect.gen(function* () {
      const cache = yield* Persistence.EnvironmentCacheStore;
      const environmentId = EnvironmentId.make("thread-background-save");
      const projection = makeThreadProjectionFixture();
      const sequenceAfter = (snapshotSequence: number, wanted = true) =>
        cache
          .saveThreadIfNewer(environmentId, { snapshotSequence, projection }, () => wanted)
          .pipe(
            Effect.andThen(cache.loadThread(environmentId, projection.thread.id)),
            Effect.map(Option.map((snapshot) => snapshot.snapshotSequence)),
          );
      expect(yield* sequenceAfter(11, false)).toEqual(Option.none());
      expect(yield* sequenceAfter(11)).toEqual(Option.some(11));
      yield* cache.saveThread(environmentId, { snapshotSequence: 12, projection });
      expect(yield* sequenceAfter(11)).toEqual(Option.some(12));
      expect(yield* sequenceAfter(13)).toEqual(Option.some(13));
      yield* cache.clear(environmentId);
    }).pipe(Effect.provide(ConnectionStorage.layer)),
  );

  it.effect("keeps only the 64 most recently saved threads", () =>
    Effect.gen(function* () {
      const cache = yield* Persistence.EnvironmentCacheStore;
      const environmentId = EnvironmentId.make("thread-bounded");
      const ids = Array.from({ length: 70 }, (_, index) => `thread-${index}`);
      yield* Effect.forEach(ids, (id) => {
        const projection = makeThreadProjectionFixture();
        const threadId = ThreadId.make(id);
        return cache
          .saveThread(environmentId, {
            snapshotSequence: 1,
            projection: {
              ...projection,
              thread: {
                ...projection.thread,
                id: threadId,
                title: id,
                lineage: { ...projection.thread.lineage, rootThreadId: threadId },
              },
            },
          })
          .pipe(Effect.andThen(TestClock.adjust("1 millis")));
      });
      const kept = yield* Effect.forEach(ids, (id) =>
        cache.loadThread(environmentId, ThreadId.make(id)).pipe(Effect.map(Option.isSome)),
      );
      expect(kept.filter(Boolean)).toHaveLength(64);
      expect(kept.slice(0, 6)).toEqual(Array(6).fill(false));
      expect(kept.at(-1)).toBe(true);
    }).pipe(Effect.provide(ConnectionStorage.layer)),
  );
});
