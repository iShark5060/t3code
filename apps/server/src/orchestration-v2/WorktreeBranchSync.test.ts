import { assert, it } from "@effect/vitest";
import {
  CommandId,
  EventId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ProviderThreadId,
  ThreadId,
  type OrchestrationV2ServerCommand,
} from "@t3tools/contracts";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as Quiescence from "@t3tools/shared/Quiescence";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { vi } from "vite-plus/test";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { CodexProviderCapabilities } from "./Adapters/CodexAdapterSupport.ts";
import * as EventSink from "./EventSink.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ThreadManagement from "./ThreadManagementService.ts";
import * as WorktreeBranchSync from "./WorktreeBranchSync.ts";
import { makeThread, threadCreatedEvent } from "../../testkit/PersistenceFixtures.ts";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";

it.effect(
  "reconciles shared worktree branches without changing root checkouts or detached HEADs",
  () =>
    Effect.gen(function* () {
      const reconciled = yield* Deferred.make<void>();
      const quiescence = Quiescence.makeController();
      const commands: OrchestrationV2ServerCommand[] = [];
      let linkResolutions = 0;
      const now = yield* DateTime.now;

      const databaseLayer = SqlitePersistence.layerMemory;
      const baseRuntime = ProviderReplayHarness.layerWithRegistry(
        { name: "worktree-branch-sync" },
        ProviderAdapterRegistry.layerFromAdapters([]),
        { databaseLayer, runEffectWorker: false },
      );
      const decoratedThreads = Layer.effect(
        ThreadManagement.ThreadManagementService,
        Effect.gen(function* () {
          const threads = yield* ThreadManagement.ThreadManagementService;
          return ThreadManagement.ThreadManagementService.of({
            ...threads,
            dispatch: (command) =>
              Effect.gen(function* () {
                commands.push(command);
                if (
                  command.type === "thread.metadata.update" &&
                  command.threadId === ThreadId.make("generated")
                ) {
                  return yield* new Orchestrator.OrchestratorDispatchError({
                    commandId: command.commandId,
                    commandType: command.type,
                    cause: "Thread moved before branch metadata could be applied.",
                  });
                }
                return { sequence: commands.length, storedEvents: [] };
              }),
          });
        }),
      ).pipe(Layer.provide(baseRuntime));

      const layer = Layer.mergeAll(
        baseRuntime,
        decoratedThreads,
        Layer.succeed(Quiescence.Quiescence, quiescence.tracker),
        FileSystem.layerNoop({
          // The link is retargeted to /worktree after the first event resolves it.
          realPath: (path) =>
            Effect.succeed(
              path === "/link/worktree"
                ? linkResolutions++ === 0
                  ? "/elsewhere"
                  : "/worktree"
                : path,
            ),
        }),
      );

      yield* Effect.gen(function* () {
        const sink = yield* EventSink.EventSinkV2;
        const seeded = [
          makeThread(ThreadId.make("generated"), now, {
            branch: "t3/unify-converter-branches",
            worktreePath: "/worktree",
            updatedAt: DateTime.add(now, { minutes: 1 }),
          }),
          makeThread(ThreadId.make("shared"), now, {
            branch: "t3/bfc349ae",
            worktreePath: "/link/worktree",
          }),
          makeThread(ThreadId.make("current"), now, {
            branch: "union",
            worktreePath: "/worktree",
          }),
          makeThread(ThreadId.make("root"), now, {
            branch: "main",
            worktreePath: null,
          }),
          makeThread(ThreadId.make("other"), now, {
            branch: "feature",
            worktreePath: "/other",
          }),
          makeThread(ThreadId.make("archived"), now, {
            branch: "t3/bfc349ae",
            worktreePath: "/worktree",
            archivedAt: now,
          }),
        ];
        yield* sink.write({
          events: seeded.map((thread) => threadCreatedEvent(`seed:${thread.id}`, thread, now)),
        });

        yield* Layer.build(
          WorktreeBranchSync.layerWith({
            currentBranch: () => Effect.succeed("union"),
            branchChanges: Stream.fromIterable([null, "t3/bfc349ae", "union"]).pipe(
              Stream.map((refName) => ({ cwd: "/worktree", refName })),
              Stream.ensuring(Deferred.succeed(reconciled, undefined)),
            ),
          }),
        );
        yield* Deferred.await(reconciled);
        yield* quiescence.awaitIdle;
        assert.deepEqual(
          commands.map((command) => {
            assert.equal(command.type, "thread.metadata.update");
            if (command.type !== "thread.metadata.update") throw new Error("Unexpected command");
            return [
              command.threadId,
              command.branch,
              command.expectedBranch,
              command.expectedWorktreePath,
            ];
          }),
          [
            ["shared", "union", "t3/bfc349ae", "/link/worktree"],
            ["generated", "union", "t3/unify-converter-branches", "/worktree"],
            ["archived", "union", "t3/bfc349ae", "/worktree"],
          ],
        );
      }).pipe(Effect.provide(layer));
    }),
);

it.effect("preserves a provider attachment committed after branch planning", () => {
  const instanceId = ProviderInstanceId.make("codex");
  const adapter = {
    instanceId,
    driver: ProviderDriverKind.make("codex"),
    getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
    planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" as const }),
    openSession: () => Effect.die("No provider process needed for branch reconciliation"),
  } as ProviderAdapter.ProviderAdapter["Service"];
  const layerTest = ProviderReplayHarness.layerWithRegistry(
    { name: "worktree-branch-race" },
    ProviderAdapterRegistry.layerFromAdapters([adapter]),
    { databaseLayer: SqlitePersistence.layerMemory, runEffectWorker: false },
  );
  return Effect.gen(function* () {
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    const projections = yield* ProjectionStore.ProjectionStoreV2;
    const sink = yield* EventSink.EventSinkV2;
    const threadId = ThreadId.make("thread:branch-race");
    const providerId = ProviderThreadId.make("provider:concurrent-attachment");
    const worktreePath = "/git-worktree";
    yield* orchestrator.dispatch({
      type: "thread.create",
      commandId: CommandId.make("create-branch-race"),
      threadId,
      projectId: ProjectId.make("project:branch-race"),
      title: "Branch race",
      modelSelection: { instanceId, model: "fixture" },
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: "t3/temporary",
      worktreePath,
      createdBy: "user",
      creationSource: "web",
    });
    const write = sink.write;
    let injected = false;
    const attach = Effect.gen(function* () {
      if (injected) return;
      injected = true;
      const now = yield* DateTime.now;
      yield* write({
        events: [
          {
            id: EventId.make("attach-during-branch-write"),
            type: "provider-thread.updated",
            threadId,
            occurredAt: now,
            payload: {
              id: providerId,
              driver: adapter.driver,
              providerInstanceId: instanceId,
              providerSessionId: null,
              appThreadId: threadId,
              ownerNodeId: null,
              nativeThreadRef: null,
              nativeConversationHeadRef: null,
              status: "idle",
              firstRunOrdinal: null,
              lastRunOrdinal: null,
              handoffIds: [],
              forkedFrom: null,
              createdAt: now,
              updatedAt: now,
            },
          },
        ],
      });
      assert.equal((yield* projections.getThread(threadId)).activeProviderThreadId, providerId);
    }).pipe(Effect.orDie);
    const commitCommand = sink.commitCommand;
    // Provider ingestion writes outside the command lock, between planning and commit.
    using _commitSpy = vi
      .spyOn(sink, "commitCommand")
      .mockImplementation((input) => attach.pipe(Effect.andThen(commitCommand(input))));
    using _writeSpy = vi
      .spyOn(sink, "write")
      .mockImplementation((input) => attach.pipe(Effect.andThen(write(input))));
    const reconciled = yield* Deferred.make<void>();
    const quiescence = Quiescence.makeController();
    yield* Layer.build(
      WorktreeBranchSync.layerWith({
        currentBranch: () => Effect.succeed("renamed"),
        branchChanges: Stream.make({ cwd: worktreePath, refName: "renamed" }).pipe(
          Stream.ensuring(Deferred.succeed(reconciled, undefined)),
        ),
      }),
    ).pipe(
      Effect.provide(
        Layer.mergeAll(
          FileSystem.layerNoop({}),
          Layer.succeed(Quiescence.Quiescence, quiescence.tracker),
        ),
      ),
    );
    yield* Deferred.await(reconciled);
    yield* quiescence.awaitIdle;
    const result = yield* projections.getThread(threadId);
    assert.equal(injected, true);
    assert.equal(result.branch, "renamed");
    assert.equal(result.activeProviderThreadId, providerId);
  }).pipe(Effect.scoped, Effect.provide(layerTest));
});
