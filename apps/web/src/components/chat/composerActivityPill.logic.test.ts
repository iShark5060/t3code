import { describe, expect, it } from "vite-plus/test";
import { RuntimeRequestId, TurnItemId, type ThreadId } from "@t3tools/contracts";
import type { SecretRequestItem } from "@t3tools/client-runtime/secret-request";
import type { PendingApproval, PendingUserInput } from "../../session-logic";
import { resolveComposerActivityPill } from "./composerActivityPill.logic";

const makeQuestion = (id: string) =>
  ({
    requestId: RuntimeRequestId.make(id),
    threadId: "thread-1" as ThreadId,
    questions: [],
    responseCapability: "live",
    dismissible: true,
  }) as unknown as PendingUserInput;

const makeApproval = (id: string) =>
  ({
    requestId: RuntimeRequestId.make(id),
    requestKind: "command",
    responseCapability: "live",
    detail: `echo ${id}`,
  }) as unknown as PendingApproval;

const makeSecret = (id: string) =>
  ({
    id: TurnItemId.make(id),
    type: "secret_request",
    label: "API_KEY",
    status: "waiting",
  }) as unknown as SecretRequestItem;

const idleInput = {
  pendingUserInputs: [] as ReadonlyArray<PendingUserInput>,
  pendingApprovals: [] as ReadonlyArray<PendingApproval>,
  heldApprovalRequestIds: new Set<string>(),
  pendingSecretRequests: [] as ReadonlyArray<SecretRequestItem>,
  isWorking: false,
  isPreparingWorktree: false,
  isCompacting: false,
  providerStartingLabel: null,
};

describe("resolveComposerActivityPill", () => {
  it("returns null when idle with no pending items", () => {
    expect(resolveComposerActivityPill(idleInput)).toBeNull();
  });

  it("prioritizes questions over approvals, secrets, and working state", () => {
    const question = makeQuestion("q-1");
    const result = resolveComposerActivityPill({
      ...idleInput,
      pendingUserInputs: [question],
      pendingApprovals: [makeApproval("a-1")],
      pendingSecretRequests: [makeSecret("s-1")],
      isWorking: true,
    });
    expect(result).toEqual({
      kind: "question",
      requestId: "question:q-1",
      prompt: question,
      totalInteractiveCount: 3,
    });
  });

  it("filters out held approvals and falls back to secrets or working", () => {
    const secret = makeSecret("s-1");
    expect(
      resolveComposerActivityPill({
        ...idleInput,
        pendingApprovals: [makeApproval("a-held")],
        heldApprovalRequestIds: new Set(["a-held"]),
        pendingSecretRequests: [secret],
      }),
    ).toEqual({
      kind: "secret",
      requestId: "secret:s-1",
      item: secret,
      totalInteractiveCount: 1,
    });

    expect(
      resolveComposerActivityPill({
        ...idleInput,
        pendingApprovals: [makeApproval("a-held")],
        heldApprovalRequestIds: new Set(["a-held"]),
        isPreparingWorktree: true,
      }),
    ).toEqual({ kind: "working" });
  });

  it("shows visible approvals ahead of secrets and working state", () => {
    const approval = makeApproval("a-live");
    expect(
      resolveComposerActivityPill({
        ...idleInput,
        pendingApprovals: [makeApproval("a-held"), approval],
        heldApprovalRequestIds: new Set(["a-held"]),
        pendingSecretRequests: [makeSecret("s-1")],
        isWorking: true,
      }),
    ).toEqual({
      kind: "approval",
      requestId: "approval:a-live",
      approval,
      totalInteractiveCount: 2,
    });
  });

  it("shows working for compacting or provider starting states", () => {
    expect(resolveComposerActivityPill({ ...idleInput, isCompacting: true })).toEqual({
      kind: "working",
    });
    expect(
      resolveComposerActivityPill({ ...idleInput, providerStartingLabel: "Starting Claude" }),
    ).toEqual({ kind: "working" });
  });
});
