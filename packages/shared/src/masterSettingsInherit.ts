import {
  ClientServerSettingsPatch,
  encodeSparseServerSettings,
  isSecretReference,
  ProviderInstanceConfigMap,
  type McpServerConfig,
  type McpServerOAuth,
  type McpServerVariable,
  type KeybindingRule,
  type KeybindingShortcut,
  type KeybindingWhenNode,
  type ModelSelection,
  type ProviderInstanceConfig,
  type ProviderInstanceId,
  type ResolvedKeybindingsConfig,
  type ServerProvider,
  type ServerSettings,
} from "@t3tools/contracts";
import { DEFAULT_RESOLVED_KEYBINDINGS, extractKeybindingOverrides } from "./keybindings.ts";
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
const encodeProviderInstances = Schema.encodeSync(ProviderInstanceConfigMap);

export type MasterKeybindingInheritOperation =
  | {
      readonly kind: "upsert";
      readonly rule: KeybindingRule;
      readonly replace?: KeybindingRule;
    }
  | {
      readonly kind: "remove";
      readonly rule: KeybindingRule;
    };

export interface MasterSettingsInheritPlan {
  readonly patch: typeof ClientServerSettingsPatch.Type;
  readonly keybindings: ReadonlyArray<KeybindingRule>;
  readonly keybindingOperations: ReadonlyArray<MasterKeybindingInheritOperation>;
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

function encodeResolvedKeybindingRule(
  binding: ResolvedKeybindingsConfig[number],
): KeybindingRule | null {
  const key = encodeShortcut(binding.shortcut);
  if (key === null) return null;
  return binding.whenAst === undefined
    ? { key, command: binding.command }
    : { key, command: binding.command, when: encodeWhenAst(binding.whenAst) };
}

function keybindingRuleIdentity(rule: KeybindingRule): string {
  return JSON.stringify([rule.command, rule.key, rule.when ?? null]);
}

const DEFAULT_KEYBINDING_IDENTITIES_BY_COMMAND = (() => {
  const grouped = new Map<string, Set<string>>();
  for (const binding of DEFAULT_RESOLVED_KEYBINDINGS) {
    const rule = encodeResolvedKeybindingRule(binding);
    if (rule === null) continue;
    const set = grouped.get(rule.command) ?? new Set<string>();
    set.add(keybindingRuleIdentity(rule));
    grouped.set(rule.command, set);
  }
  return grouped;
})();

function planKeybindingInherit(
  masterKeybindings: ResolvedKeybindingsConfig,
  destinationKeybindings: ResolvedKeybindingsConfig,
): {
  readonly keybindings: ReadonlyArray<KeybindingRule>;
  readonly keybindingOperations: ReadonlyArray<MasterKeybindingInheritOperation>;
} {
  const masterOverrides = extractKeybindingOverrides(masterKeybindings);
  if (masterOverrides.length === 0) {
    return { keybindings: [], keybindingOperations: [] };
  }

  const masterByCommand = new Map<string, Array<KeybindingRule>>();
  const masterIdentitiesByCommand = new Map<string, Set<string>>();
  for (const binding of masterOverrides) {
    const rule = encodeResolvedKeybindingRule(binding);
    if (rule === null) continue;
    const rules = masterByCommand.get(rule.command) ?? [];
    rules.push(rule);
    masterByCommand.set(rule.command, rules);
    const identities = masterIdentitiesByCommand.get(rule.command) ?? new Set<string>();
    identities.add(keybindingRuleIdentity(rule));
    masterIdentitiesByCommand.set(rule.command, identities);
  }
  if (masterByCommand.size === 0) {
    return { keybindings: [], keybindingOperations: [] };
  }

  const destinationOverrides = extractKeybindingOverrides(destinationKeybindings);
  if (destinationOverrides.length > 0) {
    const destinationOverridesByCommand = new Map<string, Array<KeybindingRule>>();
    for (const binding of destinationOverrides) {
      const rule = encodeResolvedKeybindingRule(binding);
      if (rule === null) {
        return { keybindings: [], keybindingOperations: [] };
      }
      const rules = destinationOverridesByCommand.get(rule.command) ?? [];
      rules.push(rule);
      destinationOverridesByCommand.set(rule.command, rules);
    }
    for (const [command, rules] of destinationOverridesByCommand) {
      const masterIdentities = masterIdentitiesByCommand.get(command);
      if (masterIdentities === undefined) {
        return { keybindings: [], keybindingOperations: [] };
      }
      const defaultIdentities = DEFAULT_KEYBINDING_IDENTITIES_BY_COMMAND.get(command);
      let hasMasterRule = false;
      for (const rule of rules) {
        const id = keybindingRuleIdentity(rule);
        if (masterIdentities.has(id)) {
          hasMasterRule = true;
          continue;
        }
        if (defaultIdentities?.has(id) !== true) {
          return { keybindings: [], keybindingOperations: [] };
        }
      }
      if (!hasMasterRule) {
        return { keybindings: [], keybindingOperations: [] };
      }
    }
  }

  const destinationByCommand = new Map<string, Array<KeybindingRule>>();
  for (const binding of destinationKeybindings) {
    const rule = encodeResolvedKeybindingRule(binding);
    if (rule === null) continue;
    const rules = destinationByCommand.get(rule.command) ?? [];
    rules.push(rule);
    destinationByCommand.set(rule.command, rules);
  }

  const keybindings: Array<KeybindingRule> = [];
  const keybindingOperations: Array<MasterKeybindingInheritOperation> = [];
  for (const [command, desired] of masterByCommand) {
    const current = destinationByCommand.get(command) ?? [];
    const desiredIds = new Set(desired.map(keybindingRuleIdentity));
    const currentIds = new Set(current.map(keybindingRuleIdentity));
    const toAdd = desired.filter((rule) => !currentIds.has(keybindingRuleIdentity(rule)));
    const toRemove = current.filter((rule) => !desiredIds.has(keybindingRuleIdentity(rule)));
    if (toAdd.length === 0 && toRemove.length === 0) continue;

    keybindings.push(...desired);
    if (toAdd.length > 0) {
      const pairedCount = Math.min(toAdd.length, toRemove.length);
      for (let i = 0; i < pairedCount; i += 1) {
        keybindingOperations.push({
          kind: "upsert",
          rule: toAdd[i]!,
          replace: toRemove[i]!,
        });
      }
      for (let i = pairedCount; i < toAdd.length; i += 1) {
        keybindingOperations.push({ kind: "upsert", rule: toAdd[i]! });
      }
      for (let i = pairedCount; i < toRemove.length; i += 1) {
        keybindingOperations.push({ kind: "remove", rule: toRemove[i]! });
      }
    } else if (desired[0] !== undefined && toRemove[0] !== undefined) {
      keybindingOperations.push({
        kind: "upsert",
        rule: desired[0],
        replace: toRemove[0],
      });
      for (let i = 1; i < toRemove.length; i += 1) {
        keybindingOperations.push({ kind: "remove", rule: toRemove[i]! });
      }
    }
  }

  return { keybindings, keybindingOperations };
}

function destKeyIsDefault(destination: ServerSettings, key: string): boolean {
  return !Object.hasOwn(encodeSparseServerSettings(destination), key);
}

function destinationHasModel(
  providers: ReadonlyArray<ServerProvider>,
  inheritedInstances: Readonly<Record<string, ProviderInstanceConfig>>,
  selection: ModelSelection,
): boolean {
  const provider = providers.find((entry) => entry.instanceId === selection.instanceId);
  if (provider === undefined) {
    const inherited = Object.hasOwn(inheritedInstances, selection.instanceId)
      ? inheritedInstances[selection.instanceId]
      : undefined;
    return inherited !== undefined && inherited.enabled !== false;
  }
  if (!provider.enabled || !provider.installed) return false;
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

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isExactSecretReference(value: unknown): boolean {
  return isPlainRecord(value) && Object.keys(value).length === 2 && isSecretReference(value);
}

function sanitizeProviderConfigValue(value: unknown, topLevel: boolean): unknown {
  if (Array.isArray(value)) {
    return value
      .filter((entry) => !isExactSecretReference(entry))
      .map((entry) => sanitizeProviderConfigValue(entry, false));
  }
  if (!isPlainRecord(value)) return value;
  const next: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (topLevel && PROVIDER_PATH_KEYS.has(key)) continue;
    if (typeof entry === "string" && ((topLevel && entry === "") || entry.includes("•"))) continue;
    if (isExactSecretReference(entry)) continue;
    if (isPlainRecord(entry)) {
      const sanitized = sanitizeProviderConfigValue(entry, false);
      if (
        isPlainRecord(sanitized) &&
        Object.keys(sanitized).length === 0 &&
        Object.keys(entry).length > 0
      ) {
        continue;
      }
      next[key] = sanitized;
      continue;
    }
    next[key] = sanitizeProviderConfigValue(entry, false);
  }
  return next;
}

function sanitizeProviderConfig(config: unknown): unknown {
  if (isExactSecretReference(config)) return undefined;
  return sanitizeProviderConfigValue(config, true);
}

function sanitizeProviderInstance(instance: ProviderInstanceConfig): ProviderInstanceConfig {
  const environment = instance.environment
    ?.filter(
      (variable) =>
        !variable.sensitive &&
        variable.valueRedacted !== true &&
        !isSecretReference(variable.value),
    )
    .map((variable) => {
      const { valueRedacted: _redacted, ...rest } = variable;
      return rest;
    });
  const sanitizedConfig =
    instance.config === undefined ? undefined : sanitizeProviderConfig(instance.config);
  const config =
    sanitizedConfig === undefined ||
    (isPlainRecord(sanitizedConfig) && Object.keys(sanitizedConfig).length === 0)
      ? undefined
      : sanitizedConfig;
  return {
    driver: instance.driver,
    ...(instance.displayName === undefined ? {} : { displayName: instance.displayName }),
    ...(instance.accentColor === undefined ? {} : { accentColor: instance.accentColor }),
    ...(instance.enabled === undefined ? {} : { enabled: instance.enabled }),
    ...(environment === undefined || environment.length === 0 ? {} : { environment }),
    ...(config === undefined ? {} : { config }),
  };
}

function instanceLooksDefault(instance: ProviderInstanceConfig | undefined): boolean {
  if (instance === undefined) return true;
  const sanitized = sanitizeProviderInstance(instance);
  return (
    sanitized.displayName === undefined &&
    sanitized.accentColor === undefined &&
    sanitized.enabled === undefined &&
    sanitized.environment === undefined &&
    (sanitized.config === undefined ||
      (isPlainRecord(sanitized.config) && Object.keys(sanitized.config).length === 0))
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

  const inheritedInstances: Record<ProviderInstanceId, ProviderInstanceConfig> = {
    ...input.destination.providerInstances,
  };
  let instancesChanged = false;
  for (const [instanceId, instance] of Object.entries(input.master.providerInstances) as Array<
    [ProviderInstanceId, ProviderInstanceConfig]
  >) {
    if (instanceLooksDefault(instance)) continue;
    const destInstance = Object.hasOwn(input.destination.providerInstances, instanceId)
      ? input.destination.providerInstances[instanceId]
      : undefined;
    if (!instanceLooksDefault(destInstance)) continue;
    const sanitized = sanitizeProviderInstance(instance);
    inheritedInstances[instanceId] =
      destInstance?.usageAccess === undefined
        ? sanitized
        : { ...sanitized, usageAccess: destInstance.usageAccess };
    instancesChanged = true;
  }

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
        !destinationHasModel(
          input.destinationProviders,
          inheritedInstances,
          value as ModelSelection,
        )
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

  if (instancesChanged) {
    patch.providerInstances = encodeProviderInstances(inheritedInstances);
  }

  const { keybindings, keybindingOperations } = planKeybindingInherit(
    input.masterKeybindings,
    input.destinationKeybindings,
  );

  return {
    patch: Object.keys(patch).length === 0 ? {} : decodePatch(patch),
    keybindings,
    keybindingOperations,
  };
}

export function masterSettingsInheritIsEmpty(plan: MasterSettingsInheritPlan): boolean {
  return (
    Object.keys(plan.patch).length === 0 &&
    plan.keybindings.length === 0 &&
    plan.keybindingOperations.length === 0
  );
}
