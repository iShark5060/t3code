import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts";
import { useMessages, msg } from "gt-react";

import { stackedThreadToast, toastManager } from "../components/ui/toast";
import { environmentCatalog } from "../connection/catalog";
import { useAtomCommand } from "../state/use-atom-command";

export function useSetSettingsMaster() {
  const m = useMessages();
  const setSettingsMaster = useAtomCommand(environmentCatalog.setSettingsMaster, {
    reportFailure: false,
  });
  return (environmentId: EnvironmentId | null) => {
    void setSettingsMaster(environmentId).then((result) => {
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: m(msg("Could not set the settings master")),
            description:
              error instanceof Error
                ? (errorDisplayMessage(error, m) ?? error.message)
                : m(msg("Failed to set the settings master.")),
          }),
        );
      }
    });
  };
}
