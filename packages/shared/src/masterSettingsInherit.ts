import {
  ClientServerSettingsPatch,
  encodeSparseServerSettings,
  type McpServerConfig,
  type McpServerOAuth,
  type McpServerVariable,
  type KeybindingRule,
  type KeybindingShortcut,
  type KeybindingWhenNode,
  type ModelSelection,
  type ProviderInstanceConfig,
  type ResolvedKeybindingsConfig,
  type ServerProvider,
  type ServerSettings,
} from "@t3tools/contracts";
import { extractKeybindingOverrides } from "./keybindings.ts";
import * as Schema from "effect/Schema";

const SKIP_SETTING_KEYS = new Set<string>([
  "environmentName",
  "environmentIcon",
  "worktreesDirectory",
  "previousWorktreesDirectories",
  "addProjectBaseDirectory",
  "fastWorktreeCheckout",
  "deviceHosts",
  "easDeviceHosts",
  "simlockDeviceHosts",
  "cloudSpeechCredentials",
  "secretProviders",
  "sourceControlHosts",
  "usageLimitSources",
  "textGenerators",
  "observability",
  "projectSettingsOverrides",
  "projectAgentBrowserAccessOverrides",
  "projectAutoPullOverrides",
  "projectScriptOverrides",
  "projectSettingsFolded",
  "providerDisplayNamesMigrated",
  "deviceOnboardingCompleted",
  "githubStarPromptDismissed",
  "requireConnectDeviceApproval",
  "guestSharingEnabled",
  "defaultTheme",
  "defaultThemeSetAt",
  "defaultAppearance",
  "defaultAppearanceSetAt",
  "defaultSidebarRowLayout",
  "defaultSidebarRowLayoutSetAt",
  "dismissedMcpSignIns",
  "codexMcpToolApprovals",
  "compactIdleThreads",
  "usageModelFilter",
  "providerInstances",
  "mcpServers",
]);

const MODEL_SELECTION_KEYS = [
  "defaultModelSelection",
  "fallbackModelSelection",
  "textGenerationModelSelection",
  "sourceControlWriterModelSelection",
  "reviewGuideModelSelection",
  "speechPostProcessingModelSelection",
] as const;

const PROVIDER_PATH_KEYS = new Set(["binaryPath", "homePath", "shadowHomePath"]);

const decodePatch = Schema.decodeUnknownSync(ClientServerSettingsPatch);

export interface MasterSettingsInheritPlan {
  readonly patch: typeof ClientServerSettingsPatch.Type;
  readonly keybindings: ReadonlyArray<KeybindingRule>;
}

function encodeShortcut(shortcut: KeybindingShortcut): string | null {
  const modifiers: string[] = [];
  if (shortcut.modKey) modifiers.push("mod");
  if (shortcut.metaKey) modifiers.push("meta");
  if (shortcut.ctrlKey) modifiers.push("ctrl");
  if (shortcut.altKey) modifiers.push("alt");
  if (shortcut.shiftKey) modifiers.push("shift");
  if (!shortcut.key) return null;
  if (shortcut.key !== "+" && shortcut.key.includes("+")) return null;
  const key = shortcut.key === " " ? "space" : shortcut.key;
  return [...modifiers, key].join("+");
}

function encodeWhenAst(node: KeybindingWhenNode): string {
  switch (node.type) {
    case "identifier":
      return node.name;
    case "not":
      return `!(${encodeWhenAst(node.node)})`;
    case "and":
      return `(${encodeWhenAst(node.left)} && ${encodeWhenAst(node.right)})`;
    case "or":
      return `(${encodeWhenAst(node.left)} || ${encodeWhenAst(node.right)})`;
  }
}

function destKeyIsDefault(destination: ServerSettings, key: string): boolean {
  return !Object.hasOwn(encodeSparseServerSettings(destination), key);
}

function destinationHasModel(
  providers: ReadonlyArray<ServerProvider>,
  selection: ModelSelection,
): boolean {
  const provider = providers.find((entry) => entry.instanceId === selection.instanceId);
  if (provider === undefined) return false;
  if (provider.models.length === 0) return true;
  return provider.models.some(
    (model) => model.slug === selection.model || model.aliases?.includes(selection.model) === true,
  );
}

function sanitizeMcpVariable(variable: McpServerVariable): McpServerVariable {
  if (!variable.sensitive && variable.valueRedacted !== true) {
    const { valueRedacted: _redacted, storedAs: _storedAs, ...rest } = variable;
    return rest;
  }
  return { name: variable.name, value: "", sensitive: true };
}

function sanitizeMcpOAuth(oauth: McpServerOAuth): McpServerOAuth {
  const { clientSecret, ...rest } = oauth;
  if (clientSecret === undefined) return rest;
  if (!clientSecret.sensitive && clientSecret.valueRedacted !== true) {
    const { valueRedacted: _redacted, storedAs: _storedAs, ...secret } = clientSecret;
    return { ...rest, clientSecret: secret };
  }
  return { ...rest, clientSecret: { value: "", sensitive: true } };
}

function sanitizeMcpServer(config: McpServerConfig): McpServerConfig {
  if (config.transport.type === "stdio") {
    return {
      ...config,
      transport: {
        ...config.transport,
        env: config.transport.env.map(sanitizeMcpVariable),
      },
    };
  }
  return {
    ...config,
    transport: {
      ...config.transport,
      headers: config.transport.headers.map(sanitizeMcpVariable),
      ...(config.transport.oauth === undefined
        ? {}
        : { oauth: sanitizeMcpOAuth(config.transport.oauth) }),
    },
  };
}

function sanitizeProviderConfig(config: unknown): unknown {
  if (config === null || typeof config !== "object" || Array.isArray(config)) return config;
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (PROVIDER_PATH_KEYS.has(key)) continue;
    if (typeof value === "string" && (value === "" || value.includes("•"))) continue;
    next[key] = value;
  }
  return next;
}

function sanitizeProviderInstance(instance: ProviderInstanceConfig): ProviderInstanceConfig {
  const environment = instance.environment
    ?.filter((variable) => !variable.sensitive && variable.valueRedacted !== true)
    .map((variable) => {
      const { valueRedacted: _redacted, ...rest } = variable;
      return rest;
    });
  return {
    driver: instance.driver,
    ...(instance.displayName === undefined ? {} : { displayName: instance.displayName }),
    ...(instance.accentColor === undefined ? {} : { accentColor: instance.accentColor }),
    ...(instance.enabled === undefined ? {} : { enabled: instance.enabled }),
    ...(instance.usageAccess === undefined ? {} : { usageAccess: instance.usageAccess }),
    ...(environment === undefined || environment.length === 0 ? {} : { environment }),
    ...(instance.config === undefined ? {} : { config: sanitizeProviderConfig(instance.config) }),
  };
}

function instanceLooksDefault(instance: ProviderInstanceConfig | undefined): boolean {
  if (instance === undefined) return true;
  const sanitized = sanitizeProviderInstance(instance);
  return (
    sanitized.displayName === undefined &&
    sanitized.accentColor === undefined &&
    sanitized.enabled === undefined &&
    sanitized.usageAccess === undefined &&
    sanitized.environment === undefined &&
    (sanitized.config === undefined ||
      (typeof sanitized.config === "object" &&
        sanitized.config !== null &&
        !Array.isArray(sanitized.config) &&
        Object.keys(sanitized.config).length === 0))
  );
}

export function planMasterSettingsInherit(input: {
  readonly master: ServerSettings;
  readonly destination: ServerSettings;
  readonly destinationProviders: ReadonlyArray<ServerProvider>;
  readonly masterKeybindings: ResolvedKeybindingsConfig;
  readonly destinationKeybindings: ResolvedKeybindingsConfig;
}): MasterSettingsInheritPlan {
  const masterSparse = encodeSparseServerSettings(input.master);
  const patch: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(masterSparse)) {
    if (SKIP_SETTING_KEYS.has(key)) continue;
    if (!destKeyIsDefault(input.destination, key)) continue;
    if ((MODEL_SELECTION_KEYS as ReadonlyArray<string>).includes(key)) {
      if (value === null) {
        patch[key] = value;
        continue;
      }
      if (
        value !== null &&
        typeof value === "object" &&
        "instanceId" in value &&
        "model" in value &&
        typeof value.instanceId === "string" &&
        typeof value.model === "string" &&
        !destinationHasModel(input.destinationProviders, value as ModelSelection)
      ) {
        continue;
      }
    }
    patch[key] = value;
  }

  if (
    destKeyIsDefault(input.destination, "mcpServers") &&
    Object.keys(input.master.mcpServers).length > 0
  ) {
    patch.mcpServers = Object.fromEntries(
      Object.entries(input.master.mcpServers).map(([name, config]) => [
        name,
        sanitizeMcpServer(config),
      ]),
    );
  }

  const inheritedInstances: Record<string, ProviderInstanceConfig> = {
    ...input.destination.providerInstances,
  };
  let instancesChanged = false;
  for (const [instanceId, instance] of Object.entries(input.master.providerInstances)) {
    const destInstance =
      input.destination.providerInstances[
        instanceId as keyof typeof input.destination.providerInstances
      ];
    if (!instanceLooksDefault(destInstance)) continue;
    inheritedInstances[instanceId] = sanitizeProviderInstance(instance);
    instancesChanged = true;
  }
  if (instancesChanged) {
    patch.providerInstances = inheritedInstances;
  }

  const destinationOverrides = extractKeybindingOverrides(input.destinationKeybindings);
  const masterOverrides = extractKeybindingOverrides(input.masterKeybindings);
  const keybindings =
    destinationOverrides.length === 0 && masterOverrides.length > 0
      ? masterOverrides.flatMap((binding) => {
          const key = encodeShortcut(binding.shortcut);
          if (key === null) return [];
          return [
            {
              key,
              command: binding.command,
              ...(binding.whenAst === undefined ? {} : { when: encodeWhenAst(binding.whenAst) }),
            },
          ];
        })
      : [];

  return {
    patch: Object.keys(patch).length === 0 ? {} : decodePatch(patch),
    keybindings,
  };
}

export function masterSettingsInheritIsEmpty(plan: MasterSettingsInheritPlan): boolean {
  return Object.keys(plan.patch).length === 0 && plan.keybindings.length === 0;
}
