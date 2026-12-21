import {
  DEFAULT_SERVER_SETTINGS,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  type ServerSettings,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  DEFAULT_RESOLVED_KEYBINDINGS,
  compileResolvedKeybindingsConfig,
  mergeWithDefaultKeybindings,
} from "./keybindings.ts";
import { planMasterSettingsInherit } from "./masterSettingsInherit.ts";

const emptyProviders: ReadonlyArray<ServerProvider> = [];

function settings(patch: Partial<ServerSettings>): ServerSettings {
  return { ...DEFAULT_SERVER_SETTINGS, ...patch };
}

describe("planMasterSettingsInherit", () => {
  it("copies master customizations the destination still has at default, and skips secrets, paths, and destination edits", () => {
    const master = settings({
      threadGroupsEnabled: true,
      snoozePresets: [{ kind: "after", minutes: 15 }],
      worktreesDirectory: "/master/worktrees",
      environmentName: "Master",
      cloudSpeechCredentials: {
        openai: "sk-secret",
        xai: "",
        openrouter: "",
        elevenlabs: "",
      },
      defaultModelSelection: {
        instanceId: ProviderInstanceId.make("codex"),
        model: "gpt-5.4",
      },
      mcpServers: {
        notes: {
          enabled: true,
          transport: {
            type: "stdio",
            command: "notes-mcp",
            args: [],
            env: [
              { name: "NOTES_HOME", value: "/tmp/notes", sensitive: false },
              { name: "NOTES_TOKEN", value: "", sensitive: true, valueRedacted: true },
            ],
          },
        },
      },
      providerInstances: {
        [ProviderInstanceId.make("codex")]: {
          driver: ProviderDriverKind.make("codex"),
          displayName: "Work Codex",
          config: { binaryPath: "/opt/codex", launchArgs: "--fast" },
          environment: [
            { name: "CODEX_HOME", value: "/home/me/.codex", sensitive: false },
            { name: "OPENAI_API_KEY", value: "", sensitive: true, valueRedacted: true },
          ],
        },
      },
    });
    const destination = settings({
      snoozePresets: [{ kind: "after", minutes: 45 }],
    });
    const destProviders = [
      {
        instanceId: ProviderInstanceId.make("codex"),
        models: [{ slug: "gpt-5.3", name: "GPT-5.3", isCustom: false }],
      },
    ] as unknown as ReadonlyArray<ServerProvider>;

    const plan = planMasterSettingsInherit({
      master,
      destination,
      destinationProviders: destProviders,
      masterKeybindings: mergeWithDefaultKeybindings(
        compileResolvedKeybindingsConfig([{ key: "mod+j", command: "thread.stop" }]),
      ),
      destinationKeybindings: DEFAULT_RESOLVED_KEYBINDINGS,
    });

    expect(plan.patch.threadGroupsEnabled).toBe(true);
    expect(plan.patch.snoozePresets).toBeUndefined();
    expect(plan.patch.worktreesDirectory).toBeUndefined();
    expect(plan.patch.environmentName).toBeUndefined();
    expect(plan.patch.cloudSpeechCredentials).toBeUndefined();
    expect(plan.patch.defaultModelSelection).toBeUndefined();
    expect(plan.patch.mcpServers?.notes?.transport).toMatchObject({
      type: "stdio",
      command: "notes-mcp",
      env: [
        { name: "NOTES_HOME", value: "/tmp/notes", sensitive: false },
        { name: "NOTES_TOKEN", value: "", sensitive: true },
      ],
    });
    expect(plan.patch.providerInstances?.[ProviderInstanceId.make("codex")]).toMatchObject({
      displayName: "Work Codex",
      config: { launchArgs: "--fast" },
      environment: [{ name: "CODEX_HOME", value: "/home/me/.codex", sensitive: false }],
    });
    expect(plan.keybindings).toEqual(
      expect.arrayContaining([{ key: "mod+j", command: "thread.stop" }]),
    );
  });

  it("leaves destination keybindings alone when they are already customized", () => {
    const plan = planMasterSettingsInherit({
      master: DEFAULT_SERVER_SETTINGS,
      destination: DEFAULT_SERVER_SETTINGS,
      destinationProviders: emptyProviders,
      masterKeybindings: mergeWithDefaultKeybindings(
        compileResolvedKeybindingsConfig([{ key: "mod+j", command: "thread.stop" }]),
      ),
      destinationKeybindings: mergeWithDefaultKeybindings(
        compileResolvedKeybindingsConfig([{ key: "mod+k", command: "thread.stop" }]),
      ),
    });
    expect(plan.keybindings).toEqual([]);
  });
});
