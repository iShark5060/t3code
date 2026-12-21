// oxlint-disable effecttsgo/node-builtin-import -- theme files are read with the same symlink and size guards as the server publisher.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import {
  EnvironmentTheme,
  EnvironmentThemeFile,
  EnvironmentThemeId,
  environmentThemeFileHasColors,
  THEME_CSS_MAX_LENGTH,
} from "@t3tools/contracts";
import { UNPUBLISHABLE_THEME_IDS } from "@t3tools/shared/themePalettes";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as Stream from "effect/Stream";

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as HostProcess from "@t3tools/shared/HostProcess";

const THEME_FILE_SUFFIX = ".json";
const MAX_THEME_FILES = 32;
const MAX_THEME_FILE_BYTES = 6 * THEME_CSS_MAX_LENGTH + 16 * 1024;
const MAX_THEME_TOTAL_BYTES = 2 * 1024 * 1024;
const THEME_BACKGROUND_EXTENSIONS = ["webp", "png", "jpg", "jpeg"] as const;
const MAX_THEME_BACKGROUND_BYTES = 16 * 1024 * 1024;
const BACKGROUND_MIME = {
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
} as const;

const decodeThemeFile = Schema.decodeUnknownExit(Schema.fromJsonString(EnvironmentThemeFile));
const isThemeId = Schema.is(EnvironmentThemeId);

export interface DesktopLocalThemeBackground {
  readonly mime: string;
  readonly base64: string;
}

export class DesktopLocalThemes extends Context.Service<
  DesktopLocalThemes,
  {
    readonly current: Effect.Effect<ReadonlyArray<EnvironmentTheme>>;
    readonly changes: Stream.Stream<ReadonlyArray<EnvironmentTheme>>;
    readonly readBackground: (themeId: string) => Effect.Effect<DesktopLocalThemeBackground | null>;
  }
>()("@t3tools/desktop/theme/DesktopLocalThemes") {}

function readGuarded(filePath: string, maxBytes: number): Buffer | null {
  let fd: number;
  try {
    if (NodeFS.lstatSync(filePath).isSymbolicLink()) return null;
    fd = NodeFS.openSync(filePath, NodeFS.constants.O_RDONLY);
  } catch {
    return null;
  }
  try {
    const info = NodeFS.fstatSync(fd);
    if (!info.isFile() || info.size > maxBytes) return null;
    const contents = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < contents.length) {
      const read = NodeFS.readSync(fd, contents, offset, contents.length - offset, offset);
      if (read <= 0) break;
      offset += read;
    }
    return contents.subarray(0, offset);
  } catch {
    return null;
  } finally {
    NodeFS.closeSync(fd);
  }
}

function findBackground(themesDir: string, themeId: string, entries: ReadonlySet<string>) {
  for (const extension of THEME_BACKGROUND_EXTENSIONS) {
    const name = `${themeId}.${extension}`;
    if (!entries.has(name)) continue;
    const filePath = NodePath.join(themesDir, name);
    let info: NodeFS.Stats;
    try {
      info = NodeFS.lstatSync(filePath);
    } catch {
      continue;
    }
    if (!info.isFile() || info.size > MAX_THEME_BACKGROUND_BYTES) continue;
    return {
      path: filePath,
      mime: BACKGROUND_MIME[extension],
      revision: [info.ino, info.size, info.mtimeMs].map((part) => part.toString(36)).join("-"),
    };
  }
  return null;
}

export function readLocalThemes(themesDir: string): ReadonlyArray<EnvironmentTheme> {
  let entries: Array<string>;
  try {
    entries = NodeFS.readdirSync(themesDir);
  } catch {
    return [];
  }
  const entryNames = new Set(entries);
  const themes: Array<EnvironmentTheme> = [];
  let examined = 0;
  let totalBytes = 0;
  for (const entry of entries.toSorted()) {
    if (!entry.endsWith(THEME_FILE_SUFFIX)) continue;
    const id = entry.slice(0, -THEME_FILE_SUFFIX.length);
    if (!isThemeId(id) || UNPUBLISHABLE_THEME_IDS.has(id)) continue;
    examined += 1;
    if (examined > MAX_THEME_FILES) break;
    const raw = readGuarded(NodePath.join(themesDir, entry), MAX_THEME_FILE_BYTES);
    if (raw === null) continue;
    const text = new TextDecoder().decode(raw);
    if (text.trim().length === 0) continue;
    const decoded = decodeThemeFile(text);
    if (decoded._tag === "Failure" || !environmentThemeFileHasColors(decoded.value)) continue;
    totalBytes += raw.byteLength;
    if (totalBytes > MAX_THEME_TOTAL_BYTES) break;
    const background = findBackground(themesDir, id, entryNames);
    themes.push({
      id,
      ...decoded.value,
      ...(background ? { background: background.revision } : {}),
    });
  }
  return themes;
}

export function readLocalThemeBackground(
  themesDir: string,
  themeId: string,
): DesktopLocalThemeBackground | null {
  if (!isThemeId(themeId)) return null;
  let entries: Array<string>;
  try {
    entries = NodeFS.readdirSync(themesDir);
  } catch {
    return null;
  }
  const background = findBackground(themesDir, themeId, new Set(entries));
  if (background === null) return null;
  const bytes = readGuarded(background.path, MAX_THEME_BACKGROUND_BYTES);
  if (bytes === null) return null;
  return { mime: background.mime, base64: bytes.toString("base64") };
}

export const layer = Layer.effect(
  DesktopLocalThemes,
  Effect.gen(function* () {
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    const platform = yield* HostProcess.Platform;
    const fileSystem = yield* FileSystem.FileSystem;
    const themesDir = environment.path.join(environment.stateDir, "themes");
    const published = yield* SubscriptionRef.make(readLocalThemes(themesDir));

    if (platform === "win32") {
      yield* fileSystem.makeDirectory(themesDir, { recursive: true }).pipe(Effect.ignore);
      yield* fileSystem.watch(themesDir).pipe(
        Stream.debounce("100 millis"),
        Stream.runForEach(() => SubscriptionRef.set(published, readLocalThemes(themesDir))),
        Effect.ignoreCause({ log: true }),
        Effect.forkScoped,
      );
    }

    return DesktopLocalThemes.of({
      current: SubscriptionRef.get(published),
      changes: SubscriptionRef.changes(published),
      readBackground: Effect.fn("DesktopLocalThemes.readBackground")((themeId) =>
        Effect.sync(() => readLocalThemeBackground(themesDir, themeId)),
      ),
    });
  }),
);
