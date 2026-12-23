import type { PreviewSessionSnapshot } from "@t3tools/contracts";
import { previewPdfAssetUrl } from "@t3tools/shared/preview";
import { useGT } from "gt-react";
import { useEffect } from "react";
import { createPortal } from "react-dom";

import { ServerBrowserSurface } from "~/browser/ServerBrowserSurface";
import {
  closeServerPictureInPicture,
  type ServerPictureInPictureSession,
  useServerPictureInPictureSession,
} from "~/browser/serverPictureInPicture";
import { PortalContainerContext } from "~/components/ui/portal-container";
import { OwnerWindowContext } from "~/lib/ownerWindow";
import { useThreadPreviewState } from "~/previewStateStore";
import { useEnvironmentHttpBaseUrl } from "~/state/environments";

import { showPreviewPopup } from "./showPreviewPopup";
import { usePreviewSession } from "./usePreviewSession";

const previewPopoutTitle = (
  snapshot: PreviewSessionSnapshot | undefined,
  fallback: string,
): string => {
  if (!snapshot || snapshot.navStatus._tag === "Idle") return fallback;
  const pageTitle = snapshot.navStatus.title.trim();
  if (pageTitle.length > 0) return pageTitle;
  return URL.parse(snapshot.navStatus.url)?.host || fallback;
};

const syncPopoutTitle = (targetWindow: Window, title: string): void => {
  if (!targetWindow.closed) targetWindow.document.title = title;
};

function PreviewPopoutSession({ session }: { readonly session: ServerPictureInPictureSession }) {
  const gt = useGT();
  const threadRef = { environmentId: session.environmentId, threadId: session.threadId };
  usePreviewSession(threadRef);
  const preview = useThreadPreviewState(threadRef);
  const httpBaseUrl = useEnvironmentHttpBaseUrl(session.environmentId);
  const snapshot = preview.sessions[session.tabId];
  const gone = preview.listLoaded && !snapshot;
  const title = previewPopoutTitle(snapshot, gt`Browser`);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the pop-out once its tab is gone
  useEffect(() => {
    if (gone) closeServerPictureInPicture();
  }, [gone]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the popped-out window title in sync with the preview tab
  useEffect(() => {
    syncPopoutTitle(session.window, title);
  }, [session.window, title]);

  if (!snapshot) return null;
  const pdfUrl =
    snapshot.navStatus._tag === "Success"
      ? previewPdfAssetUrl(snapshot.navStatus.url, httpBaseUrl)
      : null;

  return createPortal(
    <OwnerWindowContext value={session.window}>
      <PortalContainerContext value={session.mount}>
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
      </PortalContainerContext>
    </OwnerWindowContext>,
    session.mount,
  );
}

/** Draws the interactive server preview into the popped-out window. */
export function PreviewPopoutHost() {
  const session = useServerPictureInPictureSession();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the popped-out preview window if the host unmounts
  useEffect(() => closeServerPictureInPicture, []);
  return session ? <PreviewPopoutSession session={session} /> : null;
}
