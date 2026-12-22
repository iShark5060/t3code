import { previewPdfAssetUrl } from "@t3tools/shared/preview";
import { useEffect } from "react";
import { createPortal } from "react-dom";

import { ServerBrowserSurface } from "~/browser/ServerBrowserSurface";
import {
  closeServerPictureInPicture,
  type ServerPictureInPictureSession,
  useServerPictureInPictureSession,
} from "~/browser/serverPictureInPicture";
import { OwnerWindowContext } from "~/lib/ownerWindow";
import { useThreadPreviewState } from "~/previewStateStore";
import { useEnvironmentHttpBaseUrl } from "~/state/environments";

import { showPreviewPopup } from "./showPreviewPopup";
import { usePreviewSession } from "./usePreviewSession";

function PreviewPopoutSession({ session }: { readonly session: ServerPictureInPictureSession }) {
  const threadRef = { environmentId: session.environmentId, threadId: session.threadId };
  usePreviewSession(threadRef);
  const preview = useThreadPreviewState(threadRef);
  const httpBaseUrl = useEnvironmentHttpBaseUrl(session.environmentId);
  const snapshot = preview.sessions[session.tabId];
  const gone = preview.listLoaded && !snapshot;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the pop-out once its tab is gone
  useEffect(() => {
    if (gone) closeServerPictureInPicture();
  }, [gone]);

  if (!snapshot) return null;
  const pdfUrl =
    snapshot.navStatus._tag === "Success"
      ? previewPdfAssetUrl(snapshot.navStatus.url, httpBaseUrl)
      : null;

  return createPortal(
    <OwnerWindowContext value={session.window}>
      <ServerBrowserSurface
        environmentId={session.environmentId}
        threadId={session.threadId}
        tabId={session.tabId}
        pdfUrl={pdfUrl}
        visible
        followSize
        className="h-full w-full"
        onPopup={(popupTabId) => showPreviewPopup(threadRef, popupTabId, "floating")}
      />
    </OwnerWindowContext>,
    session.mount,
  );
}

/** Draws the interactive server preview into the popped-out window. */
export function PreviewPopoutHost() {
  const session = useServerPictureInPictureSession();
  return session ? <PreviewPopoutSession session={session} /> : null;
}
