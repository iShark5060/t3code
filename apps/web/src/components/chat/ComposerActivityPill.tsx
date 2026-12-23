import {
  approvalDetail,
  FULL_ACCESS_OVERRIDE_QUESTION,
  fullAccessOverrideExplanation,
  PUSH_HOOKS_APPROVAL_LABEL,
  PUSH_HOOKS_APPROVAL_QUESTION,
} from "@t3tools/client-runtime/state/thread-requests";
import type { SecretRequestItem } from "@t3tools/client-runtime/secret-request";
import type { PendingUserInputDraftAnswer } from "@t3tools/client-runtime/state/pending-user-input";
import type {
  EnvironmentId,
  ProviderApprovalDecision,
  RuntimeRequestId,
  ScopedThreadRef,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  HelpCircleIcon,
  KeyRoundIcon,
  ShieldIcon,
  XIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import type { PendingApproval, PendingUserInput } from "../../session-logic";
import { tickTextContent } from "~/lib/tickTextContent";
import { cn } from "~/lib/utils";
import { Button, InlineButton } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Spinner } from "../ui/spinner";
import { ApprovalText } from "./ApprovalText";
import { resolveComposerActivityPill } from "./composerActivityPill.logic";
import { ComposerPendingApprovalActions } from "./ComposerPendingApprovalActions";
import { ComposerPendingUserInputPanel } from "./ComposerPendingUserInputPanel";
import { PushHooksApprovalDetails } from "./PushHooksApprovalDetails";
import { PendingSecretRequestForm } from "./SecretRequestCard";
import { APPROVAL_PRESENTATION } from "./TimelinePendingApprovalRow";
import { formatWorkingTimerNow } from "./TimelineWorkGroupRows.logic";

function WorkingElapsedTimer({
  createdAt,
  environmentId,
}: {
  readonly createdAt: string;
  readonly environmentId: EnvironmentId;
}) {
  const m = useMessages();
  return (
    <span
      ref={tickTextContent(() => formatWorkingTimerNow(createdAt, environmentId, m), true)}
      className="text-muted-foreground tabular-nums"
    />
  );
}

const PILL_SURFACE_CLASS =
  "border border-border/80 bg-card/95 shadow-sm backdrop-blur-md dark:bg-popover/95 dark:shadow-none";

const CARD_SURFACE_CLASS =
  "overflow-hidden rounded-2xl border border-border/80 bg-card/95 shadow-md backdrop-blur-md dark:bg-popover/95 dark:shadow-none";

export function ComposerActivityPill(props: {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  readonly cwd: string | null;
  readonly canOperateThread: boolean;
  readonly pendingUserInputs: PendingUserInput[];
  readonly holdingUserInput: boolean;
  readonly onRevealPendingQuestions: () => void;
  readonly pendingApprovals: ReadonlyArray<PendingApproval>;
  readonly heldApprovalRequestIds: ReadonlySet<string>;
  readonly pendingSecretRequests: ReadonlyArray<SecretRequestItem>;
  readonly respondingRequestIds: RuntimeRequestId[];
  readonly activePendingIsResponding: boolean;
  readonly activePendingDraftAnswers: Record<string, PendingUserInputDraftAnswer>;
  readonly activePendingQuestionIndex: number;
  readonly onSelectActivePendingUserInputOption: (
    questionId: string,
    optionValue: string,
  ) => boolean;
  readonly onAdvanceActivePendingUserInput: () => void;
  readonly onDismissActivePendingUserInput: (requestId: RuntimeRequestId) => void;
  readonly onRespondToApproval?:
    | ((requestId: RuntimeRequestId, decision: ProviderApprovalDecision) => Promise<unknown>)
    | undefined;
  readonly isWorking: boolean;
  readonly activeWorkStartedAt: string | null;
  readonly isPreparingWorktree: boolean;
  readonly isCompacting: boolean;
  readonly providerStartingLabel: string | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const [collapsedRequestId, setCollapsedRequestId] = useState<string | null>(null);

  const state = resolveComposerActivityPill({
    pendingUserInputs: props.pendingUserInputs,
    pendingApprovals: props.pendingApprovals,
    heldApprovalRequestIds: props.heldApprovalRequestIds,
    pendingSecretRequests: props.pendingSecretRequests,
    isWorking: props.isWorking,
    isPreparingWorktree: props.isPreparingWorktree,
    isCompacting: props.isCompacting,
    providerStartingLabel: props.providerStartingLabel,
  });

  if (state === null) return null;

  if (state.kind === "working") {
    const label = props.isPreparingWorktree
      ? gt`Setting up worktree`
      : props.isCompacting
        ? gt`Compacting`
        : (props.providerStartingLabel ?? gt`Working`);
    return (
      <div
        data-activity="frame"
        data-expanded="false"
        className="pointer-events-none mx-auto mb-2 flex w-full justify-center"
      >
        <div
          role="status"
          className={cn(
            "pointer-events-auto inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs",
            PILL_SURFACE_CLASS,
          )}
        >
          <Spinner size="xs" tone="muted" aria-hidden />
          <span className="font-medium text-foreground">{label}</span>
          {props.activeWorkStartedAt ? (
            <WorkingElapsedTimer
              createdAt={props.activeWorkStartedAt}
              environmentId={props.environmentId}
            />
          ) : null}
        </div>
      </div>
    );
  }

  const isHeldQuestion = state.kind === "question" && props.holdingUserInput;
  const isCollapsed = isHeldQuestion || collapsedRequestId === state.requestId;
  const isExpanded = !isCollapsed;

  const toggleExpanded = () => {
    if (isHeldQuestion) {
      props.onRevealPendingQuestions();
      setCollapsedRequestId((current) => (current === state.requestId ? null : current));
      return;
    }
    setCollapsedRequestId((current) => (current === state.requestId ? null : state.requestId));
  };

  let icon: ReactNode;
  let title: string;
  let countLabel: string | null = null;
  let expandedContent: ReactNode = null;
  let cardWidthClass = "max-w-[30rem]";
  let dismissControl: ReactNode = null;

  if (state.kind === "approval") {
    const { approval } = state;
    const presentation = APPROVAL_PRESENTATION[approval.requestKind];
    const label = approval.pushHooks ? PUSH_HOOKS_APPROVAL_LABEL : presentation.label;
    const canRespond = approval.responseCapability === "live";
    icon = <ShieldIcon aria-hidden className="size-3.5 shrink-0 text-warning" />;
    title = m(label);
    if (state.totalInteractiveCount > 1) {
      countLabel = `1/${state.totalInteractiveCount}`;
    }
    expandedContent = (
      <div
        role="group"
        aria-label={m(label)}
        data-activity="details"
        data-v2-item-type="approval_request"
        className="flex flex-col gap-3 p-3.5 text-xs"
      >
        <div className="max-h-48 overflow-y-auto overscroll-contain">
          <div className="flex min-w-0 flex-col gap-2">
            {approval.appName || approval.fullAccessOverride ? (
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                {approval.appName ? (
                  <span className="min-w-0 truncate text-muted-foreground">{approval.appName}</span>
                ) : (
                  <span />
                )}
                {approval.fullAccessOverride ? (
                  <Popover>
                    <PopoverTrigger openOnHover render={<InlineButton tone="muted" />}>
                      {m(FULL_ACCESS_OVERRIDE_QUESTION)}
                    </PopoverTrigger>
                    <PopoverPopup
                      aria-label={m(FULL_ACCESS_OVERRIDE_QUESTION)}
                      tooltipStyle
                      side="top"
                      className="max-w-[min(22rem,calc(100vw-2rem))] whitespace-normal"
                    >
                      {fullAccessOverrideExplanation(approval.fullAccessOverride, m)}
                    </PopoverPopup>
                  </Popover>
                ) : null}
              </div>
            ) : null}
            {approval.pushHooks ? (
              <>
                <span className="block min-w-0 text-foreground select-text! wrap-anywhere">
                  {m(PUSH_HOOKS_APPROVAL_QUESTION)}
                </span>
                <PushHooksApprovalDetails pushHooks={approval.pushHooks} />
              </>
            ) : (
              <ApprovalText
                text={approvalDetail(approval, m) || m(presentation.label)}
                label={m(presentation.detailLabel)}
                {...(approval.requestKind === "command"
                  ? {}
                  : { className: "font-sans text-muted-foreground" })}
              />
            )}
            {approval.reason ? (
              <p className="text-muted-foreground select-text wrap-anywhere">{approval.reason}</p>
            ) : null}
          </div>
        </div>
        {canRespond ? (
          props.onRespondToApproval ? (
            <div className="flex min-w-0 items-center gap-2">
              <ComposerPendingApprovalActions
                environmentId={props.environmentId}
                requestId={approval.requestId}
                disabled={!props.canOperateThread}
                isResponding={props.respondingRequestIds.includes(approval.requestId)}
                canRespond={canRespond}
                layout="pill"
                options={approval.options}
                onRespondToApproval={props.onRespondToApproval}
              />
            </div>
          ) : null
        ) : (
          <p className="text-warning-foreground">
            <T>Provider process is gone. Interrupt or restart the run to respond.</T>
          </p>
        )}
      </div>
    );
  } else if (state.kind === "secret") {
    const { item } = state;
    icon = <KeyRoundIcon aria-hidden className="size-3.5 shrink-0 text-warning" />;
    title = item.label;
    if (state.totalInteractiveCount > 1) {
      countLabel = `1/${state.totalInteractiveCount}`;
    }
    expandedContent = (
      <div data-activity="details" className="max-h-72 overflow-y-auto overscroll-contain">
        <PendingSecretRequestForm embedded environmentId={props.environmentId} item={item} />
      </div>
    );
  } else {
    const { prompt } = state;
    cardWidthClass = "max-w-[36rem]";
    const activeQuestion =
      prompt.questions[props.activePendingQuestionIndex] ?? prompt.questions[0];
    icon = <HelpCircleIcon aria-hidden className="size-3.5 shrink-0 text-info" />;
    title = activeQuestion?.header || gt`Question`;
    if (prompt.questions.length > 1) {
      countLabel = `${props.activePendingQuestionIndex + 1}/${prompt.questions.length}`;
    } else if (state.totalInteractiveCount > 1) {
      countLabel = `1/${state.totalInteractiveCount}`;
    }
    const isResponding = props.respondingRequestIds.includes(prompt.requestId);
    if (prompt.dismissible && isExpanded) {
      dismissControl = (
        <Button
          size="icon-micro"
          variant="ghost-muted"
          aria-label={gt`Dismiss question without answering`}
          disabled={isResponding}
          data-pending-user-input-dismiss
          className="absolute right-2 top-1/2 -translate-y-1/2"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            props.onDismissActivePendingUserInput(prompt.requestId);
          }}
        >
          <XIcon />
        </Button>
      );
    }
    expandedContent = (
      <div data-activity="question" className="max-h-72 overflow-y-auto overscroll-contain">
        <ComposerPendingUserInputPanel
          embeddedInActivityPill
          collapsed={isCollapsed}
          pendingUserInputs={props.pendingUserInputs}
          onReveal={props.holdingUserInput ? props.onRevealPendingQuestions : undefined}
          cwd={props.cwd ?? undefined}
          threadRef={props.threadRef}
          disabled={!props.canOperateThread}
          respondingRequestIds={
            props.activePendingIsResponding
              ? [...props.respondingRequestIds, prompt.requestId]
              : props.respondingRequestIds
          }
          answers={props.activePendingDraftAnswers}
          questionIndex={props.activePendingQuestionIndex}
          onToggleOption={props.onSelectActivePendingUserInputOption}
          onAdvance={props.onAdvanceActivePendingUserInput}
          onDismiss={props.onDismissActivePendingUserInput}
        />
      </div>
    );
  }

  return (
    <div
      data-activity="frame"
      data-expanded={isExpanded ? "true" : "false"}
      className="pointer-events-none mx-auto mb-2 flex w-full justify-center"
    >
      {isCollapsed ? (
        <button
          type="button"
          onMouseDown={isHeldQuestion ? (event) => event.preventDefault() : undefined}
          onClick={toggleExpanded}
          data-pending-user-input-toggle={state.kind === "question" ? "collapsed" : undefined}
          className={cn(
            "pointer-events-auto inline-flex max-w-full cursor-pointer items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            PILL_SURFACE_CLASS,
          )}
        >
          {icon}
          <span className="truncate">{title}</span>
          {countLabel ? (
            <span className="text-muted-foreground tabular-nums">{countLabel}</span>
          ) : null}
          <ChevronUpIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      ) : (
        <div className={cn("pointer-events-auto w-full", cardWidthClass, CARD_SURFACE_CLASS)}>
          {expandedContent}
          <div className="relative border-t border-border/60">
            <button
              type="button"
              onClick={toggleExpanded}
              data-pending-user-input-toggle={state.kind === "question" ? "expanded" : undefined}
              className={cn(
                "flex w-full cursor-pointer items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-foreground transition-colors hover:bg-foreground/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                dismissControl !== null && "px-9",
              )}
            >
              {icon}
              <span className="truncate">{title}</span>
              {countLabel ? (
                <span className="text-muted-foreground tabular-nums">{countLabel}</span>
              ) : null}
              <ChevronDownIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
            {dismissControl}
          </div>
        </div>
      )}
    </div>
  );
}
