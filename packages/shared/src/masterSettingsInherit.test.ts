import {
  DEFAULT_SERVER_SETTINGS,
  ProviderDriverKind,
  ProviderInstanceEnvironmentVariableName,
  ProviderInstanceId,
  SecretProviderId,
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

function provider(
  overrides: Partial<ServerProvider> & Pick<ServerProvider, "instanceId">,
): ServerProvider {
  return {
    driver: ProviderDriverKind.make(overrides.instanceId),
    enabled: true,
    installed: true,
    models: [],
    ...overrides,
  } as unknown as ServerProvider;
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
          usageAccess: "allowed",
          config: { binaryPath: "/opt/codex", launchArgs: "--fast" },
          environment: [
            {
              name: ProviderInstanceEnvironmentVariableName.make("CODEX_HOME"),
              value: "/home/me/.codex",
              sensitive: false,
            },
            {
              name: ProviderInstanceEnvironmentVariableName.make("OPENAI_API_KEY"),
              value: "",
              sensitive: true,
              valueRedacted: true,
            },
          ],
        },
      },
    });
    const destination = settings({
      snoozePresets: [{ kind: "after", minutes: 45 }],
    });
    const destProviders = [
      provider({
        instanceId: ProviderInstanceId.make("codex"),
        models: [{ slug: "gpt-5.3", name: "GPT-5.3", isCustom: false, capabilities: null }],
      }),
    ];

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
    const codexInstance = plan.patch.providerInstances?.[ProviderInstanceId.make("codex")];
    expect(codexInstance).toMatchObject({
      displayName: "Work Codex",
      config: { launchArgs: "--fast" },
      environment: [{ name: "CODEX_HOME", value: "/home/me/.codex", sensitive: false }],
    });
    expect(codexInstance?.usageAccess).toBeUndefined();
    expect(plan.keybindings).toEqual(
      expect.arrayContaining([{ key: "mod+j", command: "thread.stop" }]),
    );
    expect(plan.keybindingOperations).toEqual([
      {
        kind: "upsert",
        rule: { key: "mod+j", command: "thread.stop" },
        replace: expect.objectContaining({ key: "escape", command: "thread.stop" }),
      },
    ]);
  });

  it("re-encodes destination providerInstances containing SecretReference without throwing", () => {
    const secretRef = {
      provider: SecretProviderId.make("onepassword"),
      reference: "op://vault/claude/api-key",
    };
    const master = settings({
      providerInstances: {
        [ProviderInstanceId.make("codex")]: {
          driver: ProviderDriverKind.make("codex"),
          displayName: "Master Codex",
        },
      },
    });
    const destination = settings({
      providerInstances: {
        [ProviderInstanceId.make("claude")]: {
          driver: ProviderDriverKind.make("claude"),
          displayName: "Local Claude",
          environment: [
            {
              name: ProviderInstanceEnvironmentVariableName.make("ANTHROPIC_API_KEY"),
              value: secretRef,
              sensitive: true,
            },
          ],
        },
      },
    });

    const plan = planMasterSettingsInherit({
      master,
      destination,
      destinationProviders: emptyProviders,
      masterKeybindings: DEFAULT_RESOLVED_KEYBINDINGS,
      destinationKeybindings: DEFAULT_RESOLVED_KEYBINDINGS,
    });

    expect(plan.patch.providerInstances?.[ProviderInstanceId.make("codex")]).toMatchObject({
      driver: "codex",
      displayName: "Master Codex",
    });
    expect(plan.patch.providerInstances?.[ProviderInstanceId.make("claude")]).toMatchObject({
      driver: "claude",
      displayName: "Local Claude",
      environment: [
        {
          name: "ANTHROPIC_API_KEY",
          value: secretRef,
          sensitive: true,
        },
      ],
    });
  });

  it("strips SecretReference objects from provider config without stripping legitimate fields", () => {
    const secretRef = {
      provider: SecretProviderId.make("onepassword"),
      reference: "op://vault/opencode/password",
    };
    const master = settings({
      providerInstances: {
        [ProviderInstanceId.make("opencode")]: {
          driver: ProviderDriverKind.make("opencode"),
          enabled: true,
          config: {
            serverUrl: "http://127.0.0.1:4096",
            serverPassword: secretRef,
            nestedSecretOnly: {
              token: secretRef,
            },
            nestedMixed: {
              token: secretRef,
              label: "keep-me",
            },
            legitMeta: {
              provider: "openai",
              reference: "docs-link",
              extra: true,
            },
          },
        },
      },
    });

    const plan = planMasterSettingsInherit({
      master,
      destination: DEFAULT_SERVER_SETTINGS,
      destinationProviders: emptyProviders,
      masterKeybindings: DEFAULT_RESOLVED_KEYBINDINGS,
      destinationKeybindings: DEFAULT_RESOLVED_KEYBINDINGS,
    });

    expect(plan.patch.providerInstances?.[ProviderInstanceId.make("opencode")]?.config).toEqual({
      serverUrl: "http://127.0.0.1:4096",
      nestedMixed: {
        label: "keep-me",
      },
      legitMeta: {
        provider: "openai",
        reference: "docs-link",
        extra: true,
      },
    });
  });

  it("drops usageAccess and skips master instances that look default after sanitization", () => {
    const secretRef = {
      provider: SecretProviderId.make("onepassword"),
      reference: "op://vault/codex/key",
    };
    const master = settings({
      providerInstances: {
        [ProviderInstanceId.make("codex")]: {
          driver: ProviderDriverKind.make("codex"),
          usageAccess: "allowed",
          config: {
            binaryPath: "/usr/local/bin/codex",
            apiKey: secretRef,
          },
        },
        [ProviderInstanceId.make("claude")]: {
          driver: ProviderDriverKind.make("claude"),
          usageAccess: "denied",
        },
      },
    });

    const plan = planMasterSettingsInherit({
      master,
      destination: DEFAULT_SERVER_SETTINGS,
      destinationProviders: emptyProviders,
      masterKeybindings: DEFAULT_RESOLVED_KEYBINDINGS,
      destinationKeybindings: DEFAULT_RESOLVED_KEYBINDINGS,
    });

    expect(plan.patch.providerInstances).toBeUndefined();
  });

  it("evaluates model selections against inherited custom instances and rejects disabled or uninstalled providers with empty model lists", () => {
    const customEnabled = ProviderInstanceId.make("codex-work");
    const customDisabled = ProviderInstanceId.make("codex-off");
    const disabledProvider = ProviderInstanceId.make("opencode");
    const uninstalledProvider = ProviderInstanceId.make("kiro");
    const readyEmptyModels = ProviderInstanceId.make("claude");

    const master = settings({
      providerInstances: {
        [customEnabled]: {
          driver: ProviderDriverKind.make("codex"),
          displayName: "Work Codex",
        },
        [customDisabled]: {
          driver: ProviderDriverKind.make("codex"),
          displayName: "Disabled Codex",
          enabled: false,
        },
      },
      defaultModelSelection: {
        instanceId: customEnabled,
        model: "gpt-5.4",
      },
      fallbackModelSelection: {
        instanceId: customDisabled,
        model: "gpt-5.4",
      },
      textGenerationModelSelection: {
        instanceId: disabledProvider,
        model: "any-model",
      },
      sourceControlWriterModelSelection: {
        instanceId: uninstalledProvider,
        model: "any-model",
      },
      reviewGuideModelSelection: {
        instanceId: readyEmptyModels,
        model: "claude-sonnet-4-6",
      },
    });

    const destProviders = [
      provider({ instanceId: disabledProvider, enabled: false, installed: true, models: [] }),
      provider({ instanceId: uninstalledProvider, enabled: true, installed: false, models: [] }),
      provider({ instanceId: readyEmptyModels, enabled: true, installed: true, models: [] }),
    ];

    const plan = planMasterSettingsInherit({
      master,
      destination: DEFAULT_SERVER_SETTINGS,
      destinationProviders: destProviders,
      masterKeybindings: DEFAULT_RESOLVED_KEYBINDINGS,
      destinationKeybindings: DEFAULT_RESOLVED_KEYBINDINGS,
    });

    expect(plan.patch.defaultModelSelection).toEqual({
      instanceId: customEnabled,
      model: "gpt-5.4",
    });
    expect(plan.patch.fallbackModelSelection).toBeUndefined();
    expect(plan.patch.textGenerationModelSelection).toBeUndefined();
    expect(plan.patch.sourceControlWriterModelSelection).toBeUndefined();
    expect(plan.patch.reviewGuideModelSelection).toEqual({
      instanceId: readyEmptyModels,
      model: "claude-sonnet-4-6",
    });
  });

  it("plans replace and remove operations for multi-default commands and resumes cleanly on partial retry", () => {
    const masterKeybindings = mergeWithDefaultKeybindings(
      compileResolvedKeybindingsConfig([
        { key: "mod+j", command: "thread.stop" },
        { key: "alt+left", command: "navigation.back" },
      ]),
    );

    const initialPlan = planMasterSettingsInherit({
      master: DEFAULT_SERVER_SETTINGS,
      destination: DEFAULT_SERVER_SETTINGS,
      destinationProviders: emptyProviders,
      masterKeybindings,
      destinationKeybindings: DEFAULT_RESOLVED_KEYBINDINGS,
    });

    expect(initialPlan.keybindingOperations).toEqual([
      {
        kind: "upsert",
        rule: { key: "mod+j", command: "thread.stop" },
        replace: expect.objectContaining({ key: "escape", command: "thread.stop" }),
      },
      {
        kind: "upsert",
        rule: { key: "alt+left", command: "navigation.back" },
        replace: expect.objectContaining({ command: "navigation.back" }),
      },
      {
        kind: "remove",
        rule: expect.objectContaining({ command: "navigation.back" }),
      },
    ]);

    // Simulate partial retry: thread.stop already applied, navigation.back still at default.
    const partialDestination = mergeWithDefaultKeybindings(
      compileResolvedKeybindingsConfig([{ key: "mod+j", command: "thread.stop" }]),
    );
    const retryPlan = planMasterSettingsInherit({
      master: DEFAULT_SERVER_SETTINGS,
      destination: DEFAULT_SERVER_SETTINGS,
      destinationProviders: emptyProviders,
      masterKeybindings,
      destinationKeybindings: partialDestination,
    });

    expect(retryPlan.keybindings).toEqual([{ key: "alt+left", command: "navigation.back" }]);
    expect(retryPlan.keybindingOperations).toEqual([
      {
        kind: "upsert",
        rule: { key: "alt+left", command: "navigation.back" },
        replace: expect.objectContaining({ command: "navigation.back" }),
      },
      {
        kind: "remove",
        rule: expect.objectContaining({ command: "navigation.back" }),
      },
    ]);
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
    expect(plan.keybindingOperations).toEqual([]);
  });
});
