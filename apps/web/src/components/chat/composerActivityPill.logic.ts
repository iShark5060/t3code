import type { SecretRequestItem } from "@t3tools/client-runtime/secret-request";
import type { PendingApproval, PendingUserInput } from "../../session-logic";

export type ComposerActivityPillState =
  | {
      readonly kind: "question";
      readonly requestId: string;
      readonly prompt: PendingUserInput;
      readonly totalInteractiveCount: number;
    }
  | {
      readonly kind: "approval";
      readonly requestId: string;
      readonly approval: PendingApproval;
      readonly totalInteractiveCount: number;
    }
  | {
      readonly kind: "secret";
      readonly requestId: string;
      readonly item: SecretRequestItem;
      readonly totalInteractiveCount: number;
    }
  | {
      readonly kind: "working";
    };

export function resolveComposerActivityPill(input: {
  readonly pendingUserInputs: ReadonlyArray<PendingUserInput>;
  readonly pendingApprovals: ReadonlyArray<PendingApproval>;
  readonly heldApprovalRequestIds: ReadonlySet<string>;
  readonly pendingSecretRequests: ReadonlyArray<SecretRequestItem>;
  readonly isWorking: boolean;
  readonly isPreparingWorktree: boolean;
  readonly isCompacting: boolean;
  readonly providerStartingLabel: string | null;
}): ComposerActivityPillState | null {
  const visibleApprovals = input.pendingApprovals.filter(
    (approval) => !input.heldApprovalRequestIds.has(approval.requestId),
  );
  const totalInteractiveCount =
    input.pendingUserInputs.length + visibleApprovals.length + input.pendingSecretRequests.length;

  const firstQuestion = input.pendingUserInputs[0];
  if (firstQuestion) {
    return {
      kind: "question",
      requestId: `question:${firstQuestion.requestId}`,
      prompt: firstQuestion,
      totalInteractiveCount,
    };
  }

  const firstApproval = visibleApprovals[0];
  if (firstApproval) {
    return {
      kind: "approval",
      requestId: `approval:${firstApproval.requestId}`,
      approval: firstApproval,
      totalInteractiveCount,
    };
  }

  const firstSecret = input.pendingSecretRequests[0];
  if (firstSecret) {
    return {
      kind: "secret",
      requestId: `secret:${firstSecret.id}`,
      item: firstSecret,
      totalInteractiveCount,
    };
  }

  if (
    input.isWorking ||
    input.isPreparingWorktree ||
    input.isCompacting ||
    input.providerStartingLabel !== null
  ) {
    return { kind: "working" };
  }

  return null;
}
