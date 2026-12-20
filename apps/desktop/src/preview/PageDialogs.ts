import type { DesktopPreviewDialog } from "@t3tools/contracts";

type DialogCallback = (accept: boolean, userInput: string) => void;

interface RunDialogInfo {
  readonly dialogType: string;
  readonly messageText: string;
  readonly defaultPromptText: string;
}

export interface PageDialogHold {
  readonly answer: (accept: boolean, id?: number) => boolean;
  readonly closed: () => void;
  readonly current: () => DesktopPreviewDialog | null;
}

let nextDialogId = 0;

export function holdPageDialogs(
  contents: NodeJS.EventEmitter,
  changed: (dialog: DesktopPreviewDialog | null) => void,
): PageDialogHold {
  let pending: DialogCallback | null = null;
  let shown: DesktopPreviewDialog | null = null;
  const clear = () => {
    if (pending === null) return;
    pending = null;
    shown = null;
    changed(null);
  };
  const deliver = (callback: DialogCallback, accept: boolean, userInput: string) => {
    try {
      callback(accept, userInput);
      return true;
    } catch {
      return false;
    }
  };
  const run = (info: RunDialogInfo, callback: DialogCallback) => {
    if (info.dialogType === "prompt") {
      deliver(callback, false, "");
      return;
    }
    const previous = pending;
    if (previous !== null) deliver(previous, false, "");
    pending = callback;
    nextDialogId += 1;
    shown = {
      id: nextDialogId,
      type: info.dialogType,
      message: info.messageText,
      defaultValue: info.defaultPromptText,
    };
    changed(shown);
  };
  for (const listener of contents.listeners("-run-dialog")) {
    contents.off("-run-dialog", listener as (...args: unknown[]) => void);
  }
  contents.on("-run-dialog", run);
  const answer = (accept: boolean, id?: number) => {
    const callback = pending;
    if (callback === null || (id !== undefined && shown?.id !== id)) return false;
    clear();
    return deliver(callback, accept, "");
  };
  contents.on("-cancel-dialogs", clear);
  contents.on(
    "did-start-navigation",
    (event: { readonly isMainFrame: boolean; readonly isSameDocument: boolean }) => {
      if (event.isMainFrame && !event.isSameDocument) answer(false);
    },
  );
  return { answer, closed: clear, current: () => shown };
}
