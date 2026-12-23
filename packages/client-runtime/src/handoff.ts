import type {
  ModelSelection,
  OrchestrationV2ModelSwitch,
  OrchestrationV2Run,
  OrchestrationV2TurnItem,
  ProviderInstanceId,
  ServerProvider,
  ServerProviderModel,
} from "@t3tools/contracts";
import {
  DEFAULT_VARIANT_CHOICE_ID,
  getModelSelectionStringOptionValue,
  getProviderOptionCurrentValue,
} from "@t3tools/shared/model";

import { isReasoningSelect } from "./modelTraits.ts";
import type { ThreadStructure } from "./state/models.ts";
import { REASONING_EFFORT_OPTION_IDS } from "./state/threadExecution.ts";

export type HandoffTimelineRun = Pick<
  OrchestrationV2Run,
  "id" | "ordinal" | "providerInstanceId" | "modelSelection"
>;

export type HandoffEndpoints = ReturnType<typeof resolveHandoffEndpoints>;

export function resolvePendingHandoff(
  projection:
    | (Pick<ThreadStructure, "thread" | "contextTransfers" | "runs" | "visibleTurnItems"> &
        Partial<Pick<ThreadStructure, "messages">>)
    | null
    | undefined,
  selection: ModelSelection | null | undefined,
  providers: ReadonlyArray<ServerProvider>,
  // `/clear` armed a fresh session for the next message.
  freshSession = false,
): HandoffEndpoints | null {
  // A thread with an empty timeline has nothing to hand off. Any loaded row
  // counts: paging can leave a window of only tool rows.
  if (freshSession || !projection?.visibleTurnItems.length) return null;
  const isScheduledFresh = (run: ThreadStructure["runs"][number]) =>
    run.freshContext === true &&
    (projection.visibleTurnItems.some(
      ({ item }) =>
        item.type === "user_message" && item.runId === run.id && item.scheduledTaskId !== undefined,
    ) ||
      projection.messages?.some(
        (message) =>
          (message.id === run.userMessageId || message.runId === run.id) &&
          message.scheduledTaskId !== undefined,
      ));
  // A committed handoff or interruption can establish the provider before startup finishes.
  // Ordinal, not array position: an update for a run outside a windowed snapshot is appended.
  let started: ThreadStructure["runs"][number] | undefined;
  let hasActiveRun = false;
  for (const run of projection.runs) {
    if (
      run.status === "preparing" ||
      run.status === "starting" ||
      run.status === "running" ||
      run.status === "waiting"
    ) {
      hasActiveRun = true;
    }
    if (
      run.status !== "rolled_back" &&
      (run.startedAt !== null ||
        (run.status === "interrupted" && !isScheduledFresh(run)) ||
        (run.status === "starting" && run.contextHandoffId !== null)) &&
      (started === undefined || run.ordinal > started.ordinal)
    )
      started = run;
  }
  // A manual send on an idle thread runs ahead of held or usage-limited queued runs.
  if (
    projection.runs.some(
      (run) =>
        run.freshContext === true &&
        run.startedAt === null &&
        ((hasActiveRun && run.status === "queued") ||
          ((run.status === "preparing" || run.status === "starting") &&
            run.ordinal > (started?.ordinal ?? 0))) &&
        !isScheduledFresh(run),
    )
  ) {
    return null;
  }
  const from = started?.modelSelection;
  if (from === undefined || selection == null) return null;
  const source = providers.find((provider) => provider.instanceId === from.instanceId);
  const target = providers.find((provider) => provider.instanceId === selection.instanceId);
  const needsHandoff =
    from.instanceId !== selection.instanceId &&
    (source?.continuation?.groupKey === undefined ||
      source.driver !== target?.driver ||
      source.continuation.groupKey !== target.continuation?.groupKey);
  if (needsHandoff) return { from: [from], to: selection };
  // The next turn delivers a merged-back fork's context; the fork's model is
  // not in this projection, so only its provider is shown.
  const mergedFrom = (projection.contextTransfers ?? []).flatMap((transfer) =>
    transfer.type === "merge_back" &&
    transfer.status === "pending" &&
    transfer.targetThreadId === projection.thread.id &&
    transfer.sourceProviderInstanceId !== null
      ? [{ instanceId: transfer.sourceProviderInstanceId }]
      : [],
  );
  return mergedFrom.length > 0 ? { from: mergedFrom, to: selection } : null;
}

export function resolveHandoffEndpoints(
  item: Pick<
    Extract<OrchestrationV2TurnItem, { type: "handoff" }>,
    "runId" | "fromModelSelections" | "fromProviderInstanceIds" | "toModel" | "toProviderInstanceId"
  >,
  runs: ReadonlyArray<HandoffTimelineRun>,
) {
  const handoffRun = item.runId === null ? undefined : runs.find((run) => run.id === item.runId);
  const toModel =
    item.toModel ??
    (handoffRun !== undefined && handoffRun.providerInstanceId === item.toProviderInstanceId
      ? handoffRun.modelSelection.model
      : undefined);
  const fromEndpoints: ReadonlyArray<{
    readonly instanceId: ProviderInstanceId;
    readonly model?: string | undefined;
  }> =
    item.fromModelSelections !== undefined && item.fromModelSelections.length > 0
      ? item.fromModelSelections
      : item.fromProviderInstanceIds.map((instanceId) => ({
          instanceId,
          model: latestRunModelBefore(runs, instanceId, handoffRun?.ordinal),
        }));
  return { from: fromEndpoints, to: { instanceId: item.toProviderInstanceId, model: toModel } };
}

function latestRunModelBefore(
  runs: ReadonlyArray<HandoffTimelineRun>,
  instanceId: ProviderInstanceId,
  beforeOrdinal: number | undefined,
): string | undefined {
  let latest: HandoffTimelineRun | undefined;
  for (const run of runs) {
    if (run.providerInstanceId !== instanceId) continue;
    if (beforeOrdinal !== undefined && run.ordinal >= beforeOrdinal) continue;
    if (latest === undefined || run.ordinal > latest.ordinal) latest = run;
  }
  return latest?.modelSelection.model;
}

export interface ModelSwitchChange {
  readonly modelChanged: boolean;
  /** Effort labels, set only when the effort changed. */
  readonly effort: { readonly from: string; readonly to: string } | null;
}

/**
 * What a recorded model switch visibly changed, or null when it changed neither the model nor the
 * effort. The composer omits an untouched effort, so an unset effort reads as the model's default.
 */
export function resolveModelSwitchChange(
  { from, to }: OrchestrationV2ModelSwitch,
  providers: ReadonlyArray<ServerProvider>,
): ModelSwitchChange | null {
  const modelsOf = (selection: ModelSelection) =>
    providers.find((provider) => provider.instanceId === selection.instanceId)?.models;
  const fromEffort = resolveEffort(from, modelsOf(from));
  const toEffort = resolveEffort(to, modelsOf(to));
  const modelChanged = from.model !== to.model;
  const effort =
    fromEffort && toEffort && fromEffort.value !== toEffort.value
      ? { from: fromEffort.label, to: toEffort.label }
      : null;
  return modelChanged || effort ? { modelChanged, effort } : null;
}

/** The composer's reasoning control for the model; stated values only when the catalog lacks it. */
function resolveEffort(
  selection: ModelSelection,
  models: ReadonlyArray<ServerProviderModel> | undefined,
): { readonly value: string; readonly label: string } | undefined {
  const model = models?.find((candidate) => candidate.slug === selection.model);
  if (model === undefined) {
    const value = REASONING_EFFORT_OPTION_IDS.map((id) =>
      getModelSelectionStringOptionValue(selection, id),
    ).find((candidate) => candidate !== undefined);
    return value === undefined ? undefined : { value, label: statedEffortLabel(value) };
  }
  const descriptor = model.capabilities?.optionDescriptors?.find(isReasoningSelect);
  if (descriptor === undefined) return undefined;
  const value =
    getModelSelectionStringOptionValue(selection, descriptor.id) ??
    getProviderOptionCurrentValue(descriptor, selection);
  if (typeof value !== "string") return undefined;
  return {
    value,
    label:
      descriptor.options.find((option) => option.id === value)?.label ?? statedEffortLabel(value),
  };
}

const statedEffortLabel = (value: string) =>
  value === DEFAULT_VARIANT_CHOICE_ID ? "Default" : value;
