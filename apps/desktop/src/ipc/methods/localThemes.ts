import { EnvironmentTheme, EnvironmentThemeId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Electron from "electron";

import * as DesktopLocalThemes from "../../theme/DesktopLocalThemes.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";

const LocalThemeBackground = Schema.NullOr(
  Schema.Struct({
    mime: Schema.String,
    base64: Schema.String,
  }),
);

export const getLocalEnvironmentThemes = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.GET_LOCAL_ENVIRONMENT_THEMES_CHANNEL,
  payload: Schema.Void,
  result: Schema.Array(EnvironmentTheme),
  handler: Effect.fn("desktop.ipc.localThemes.get")(function* () {
    const themes = yield* DesktopLocalThemes.DesktopLocalThemes;
    return yield* themes.current;
  }),
});

export const getLocalThemeBackground = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.GET_LOCAL_THEME_BACKGROUND_CHANNEL,
  payload: EnvironmentThemeId,
  result: LocalThemeBackground,
  handler: Effect.fn("desktop.ipc.localThemes.getBackground")(function* (themeId) {
    const themes = yield* DesktopLocalThemes.DesktopLocalThemes;
    return yield* themes.readBackground(themeId);
  }),
});

export const installLocalThemeUpdates = Effect.fn("desktop.ipc.localThemes.installUpdates")(
  function* () {
    const themes = yield* DesktopLocalThemes.DesktopLocalThemes;
    yield* Stream.runForEach(themes.changes, (next) =>
      Effect.sync(() => {
        for (const window of Electron.BrowserWindow.getAllWindows()) {
          if (!window.isDestroyed()) {
            window.webContents.send(IpcChannels.LOCAL_ENVIRONMENT_THEMES_CHANNEL, next);
          }
        }
      }),
    ).pipe(Effect.forkScoped);
  },
);
