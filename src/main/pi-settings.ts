/**
 * Pi 自身设置的业务层（AGENTS.md §19）。
 *
 * 把「配置文件里的一堆键」映射成界面能用的结构化视图，并提供两类操作：
 * - **第一层**：运行时开关，走 RPC，立即生效、不落盘；
 * - **第二/三层**：写入 `settings.json` / `models.json`，重启 Pi 后生效。
 *
 * 所有写入都经 `writePreserving`，由它负责保留未知字段、原子写、备份与权限。
 */

import { agentDir, modelsFilePath, readConfigFile, settingsFilePath, writePreserving } from "./pi-agent-config";
import { tm } from "./i18n";
import type {
  PiAgentSettingsView,
  PiProviderEntry,
  PiProviderInput,
  PiProviderProbeResult,
  PiRuntimeSettings,
} from "../shared/types";

/** Pi 内置工具的默认集（`defaultTools` 未配置时生效，来自 Pi 文档）。 */
const BUILTIN_DEFAULT_TOOLS = ["read", "bash", "edit", "write"] as const;

/**
 * 读取字符串数组。
 *
 * @param value 任意值。
 * @returns 仅保留字符串项的数组。
 */
function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/**
 * 读取布尔值。
 *
 * @param value 任意值。
 * @returns 布尔值；非布尔时返回 undefined（保留「未配置」语义）。
 */
function asBool(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

/**
 * 读取数字。
 *
 * @param value 任意值。
 * @returns 数字；非数字时返回 undefined。
 */
function asNum(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * 从 settings.json 的原始对象提取出界面需要的 Pi 设置视图。
 *
 * 只读、不写入：Pi 设置页的模型相关项一律只读（§19.6）。
 *
 * @param raw settings.json 的内容（可能为空）。
 * @returns 结构化视图。
 */
export function buildAgentSettingsView(raw: Record<string, unknown>): PiAgentSettingsView {
  const compaction = (raw.compaction ?? {}) as Record<string, unknown>;
  const notices = (raw.notices ?? {}) as Record<string, unknown>;

  return {
    // ---- 第二层：可写 ----
    tools: {
      configured: asStringArray(raw.defaultTools),
      builtinDefaults: [...BUILTIN_DEFAULT_TOOLS],
    },
    compaction: {
      enabled: asBool(compaction.enabled),
      reserveTokens: asNum(compaction.reserveTokens),
      keepRecentTokens: asNum(compaction.keepRecentTokens),
    },
    enabledModels: asStringArray(raw.enabledModels),
    notices: {
      cacheMisses: asBool(notices.cacheMisses),
      cacheWarming: asBool(notices.cacheWarming),
      compactionCosts: asBool(notices.compactionCosts),
    },

    // ---- 只读展示：Pi 的启动默认（应用随后会覆盖，§19.6）----
    startupDefaults: {
      provider: typeof raw.defaultProvider === "string" ? raw.defaultProvider : null,
      model: typeof raw.defaultModel === "string" ? raw.defaultModel : null,
      thinkingLevel: typeof raw.defaultThinkingLevel === "string" ? raw.defaultThinkingLevel : null,
    },

    // ---- 元信息：让用户知道自己在改哪个文件，以及是否损坏 ----
    settingsPath: settingsFilePath(),
    agentDir: agentDir(),
  };
}

/**
 * 读取 Pi 设置视图。
 *
 * @returns 视图；文件损坏时附带错误说明，供界面提示且禁止写入。
 */
export async function readAgentSettings(): Promise<PiAgentSettingsView> {
  const result = await readConfigFile(settingsFilePath());
  const base =
    result.status === "ok"
      ? buildAgentSettingsView(result.data)
      : buildAgentSettingsView({});

  if (result.status === "corrupt") {
    return { ...base, corrupt: { path: result.path, error: result.error } };
  }
  return base;
}

/**
 * 把界面上的工具勾选结果转成 `defaultTools` 的写法（§19.4）。
 *
 * 采用显式全量：返回勾选后的完整名字数组。
 * 相比 `+name`/`-name` 增量式，全量写在 Pi 升级改变默认集时行为更可预测。
 *
 * @param selected 勾选的工具名。
 * @returns 用于写入 `defaultTools` 的数组。
 */
export function toDefaultTools(selected: string[]): string[] {
  // 去重并保持稳定顺序，避免每次保存产生无意义的 diff。
  return [...new Set(selected.map((name) => name.trim()).filter(Boolean))].sort();
}

/** 第二层可写字段的补丁。 */
export interface AgentSettingsPatch {
  /** 工具白名单（全量）。 */
  tools?: string[];
  /** 压缩相关。 */
  compaction?: { enabled?: boolean; reserveTokens?: number; keepRecentTokens?: number };
  /** 模型范围。 */
  enabledModels?: string[];
  /** 成本提示。 */
  notices?: { cacheMisses?: boolean; cacheWarming?: boolean; compactionCosts?: boolean };
}

/**
 * 写入第二层设置（settings.json）。
 *
 * 只改补丁里出现的键；其余字段（含 Pi 自己维护的 `packages` 等）原样保留。
 *
 * @param patch 部分更新。
 * @returns 写入后的视图。
 * @throws 文件损坏或写入失败时抛出，由界面提示。
 */
export async function writeAgentSettings(patch: AgentSettingsPatch): Promise<PiAgentSettingsView> {
  const next = await writePreserving(settingsFilePath(), (current) => {
    const draft = { ...current };

    if (patch.tools !== undefined) {
      const tools = toDefaultTools(patch.tools);
      if (tools.length === 0) delete draft.defaultTools;
      else draft.defaultTools = tools;
    }

    if (patch.compaction) {
      const compaction = { ...((draft.compaction ?? {}) as Record<string, unknown>) };
      if (patch.compaction.enabled !== undefined) compaction.enabled = patch.compaction.enabled;

      // 数字字段必须显式校验：渲染层可能传来 `NaN`（输入框里写了非数字），
      // `JSON.stringify(NaN)` 会写出 `null`，等于把 Pi 的配置改成非法值（§19.3）。
      // 这里不信任渲染层：非法值直接抛可读错误，而不是悄悄写坏文件。
      const requireTokenCount = (value: number | undefined, label: string): number | undefined => {
        if (value === undefined) return undefined;
        if (!Number.isFinite(value) || value < 0) {
          throw new Error(tm("main.invalidTokenCount", { field: label }));
        }
        return Math.round(value);
      };

      const reserve = requireTokenCount(patch.compaction.reserveTokens, "reserveTokens");
      if (reserve !== undefined) compaction.reserveTokens = reserve;
      const keepRecent = requireTokenCount(patch.compaction.keepRecentTokens, "keepRecentTokens");
      if (keepRecent !== undefined) compaction.keepRecentTokens = keepRecent;
      draft.compaction = compaction;
    }

    if (patch.enabledModels !== undefined) {
      const models = patch.enabledModels.map((item) => item.trim()).filter(Boolean);
      if (models.length === 0) delete draft.enabledModels;
      else draft.enabledModels = models;
    }

    if (patch.notices) {
      const notices = { ...((draft.notices ?? {}) as Record<string, unknown>) };
      for (const [key, value] of Object.entries(patch.notices)) {
        if (typeof value === "boolean") notices[key] = value;
      }
      draft.notices = notices;
    }

    return draft;
  });

  return buildAgentSettingsView(next);
}

// ---------------------------------------------------------------------------
// 第三层：Provider（models.json）
// ---------------------------------------------------------------------------

/** Pi 支持的 API 协议枚举（`api` 字段）。 */
const KNOWN_APIS = [
  "openai-completions",
  "openai-responses",
  "anthropic-messages",
  "google-generative-ai",
] as const;

/**
 * 判断 apiKey 是否是「间接引用」而非明文。
 *
 * Pi 支持 `$VAR`、`${VAR}` 与 `!command` 三种写法（docs/models.md）。
 * 这类值不含密钥本体，可以安全回显。
 *
 * @param value apiKey 字段。
 * @returns 间接引用返回 true。
 */
export function isIndirectSecret(value: string | undefined): boolean {
  if (!value) return true;
  return /^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?$/.test(value) || value.startsWith("!");
}

/**
 * 从 models.json 提取 provider 列表。
 *
 * `apiKey` 明文一律不回传，只给出 `hasSecret` 标记（§19.5）。
 *
 * @param raw models.json 内容。
 * @returns provider 条目列表。
 */
export function buildProvidersView(raw: Record<string, unknown>): PiProviderEntry[] {
  const providers = (raw.providers ?? {}) as Record<string, unknown>;
  const entries: PiProviderEntry[] = [];

  for (const [name, value] of Object.entries(providers)) {
    if (!value || typeof value !== "object") continue;
    const config = value as Record<string, unknown>;
    const rawKey = typeof config.apiKey === "string" ? config.apiKey : undefined;

    entries.push({
      name,
      baseUrl: typeof config.baseUrl === "string" ? config.baseUrl : "",
      api: typeof config.api === "string" ? config.api : "",
      models: Array.isArray(config.models)
        ? config.models
            .map((model) =>
              model && typeof model === "object" && typeof (model as Record<string, unknown>).id === "string"
                ? String((model as Record<string, unknown>).id)
                : "",
            )
            .filter(Boolean)
        : [],
      // 明文密钥绝不回传；间接引用（$VAR / !cmd）不含密钥，可回显便于核对。
      apiKey: rawKey && isIndirectSecret(rawKey) ? rawKey : undefined,
      hasSecret: typeof rawKey === "string" && rawKey !== "",
      // 界面不认识的字段：写入时原样保留，这里只报个数与名字供提示。
      unknownKeys: Object.keys(config).filter(
        (key) => !["baseUrl", "api", "apiKey", "models"].includes(key),
      ),
    });
  }

  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * 读取 provider 列表与文件状态。
 *
 * @returns provider 列表；文件损坏时附带错误。
 */
export async function readProviders(): Promise<{
  providers: PiProviderEntry[];
  modelsPath: string;
  corrupt?: { path: string; error: string };
}> {
  const result = await readConfigFile(modelsFilePath());

  if (result.status === "corrupt") {
    return {
      providers: [],
      modelsPath: modelsFilePath(),
      corrupt: { path: result.path, error: result.error },
    };
  }

  return {
    providers: result.status === "ok" ? buildProvidersView(result.data) : [],
    modelsPath: modelsFilePath(),
  };
}

/**
 * 校验 provider 输入。
 *
 * 只做本地校验，不联网探测 —— 探测是运行时行为，由用户显式触发（§19.5）。
 *
 * @param input 表单输入。
 * @returns 错误文案；合法时返回 null。
 */
export function validateProviderInput(input: PiProviderInput): string | null {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(input.name)) {
    return tm("main.providerNameInvalid");
  }
  if (!/^https?:\/\/.+/.test(input.baseUrl)) {
    return tm("main.providerBaseUrlInvalid");
  }
  if (input.api !== "" && !(KNOWN_APIS as readonly string[]).includes(input.api)) {
    return tm("main.providerApiInvalid");
  }
  if (input.models.length === 0 || input.models.some((id) => id.trim() === "")) {
    return tm("main.providerModelsRequired");
  }
  return null;
}

/**
 * 新增或更新一个 provider。
 *
 * 更新时不覆盖已有密钥，除非显式传了 `apiKey`（空字符串表示清除）。
 *
 * @param input 表单输入。
 * @returns 写入后的 provider 列表。
 * @throws 校验失败或写入失败时抛出。
 */
export async function saveProvider(input: PiProviderInput): Promise<PiProviderEntry[]> {
  const error = validateProviderInput(input);
  if (error) throw new Error(error);

  const next = await writePreserving(modelsFilePath(), (current) => {
    const providers = { ...((current.providers ?? {}) as Record<string, unknown>) };
    const existing = (providers[input.name] ?? {}) as Record<string, unknown>;

    const entry: Record<string, unknown> = {
      ...existing,
      baseUrl: input.baseUrl.trim(),
      models: input.models.map((id) => ({ id: id.trim() })),
    };

    if (input.api.trim() !== "") entry.api = input.api.trim();

    // `undefined` 表示「保持原样」；空字符串表示「清除」。
    if (input.apiKey !== undefined) {
      if (input.apiKey === "") delete entry.apiKey;
      else entry.apiKey = input.apiKey;
    }

    providers[input.name] = entry;
    return { ...current, providers };
  });

  return buildProvidersView(next);
}

/**
 * 删除一个 provider。
 *
 * @param name provider 键名。
 * @returns 写入后的 provider 列表。
 */
export async function removeProvider(name: string): Promise<PiProviderEntry[]> {
  const next = await writePreserving(modelsFilePath(), (current) => {
    const providers = { ...((current.providers ?? {}) as Record<string, unknown>) };
    delete providers[name];
    return { ...current, providers };
  });

  return buildProvidersView(next);
}

// ---------------------------------------------------------------------------
// 第一层：运行时设置（不落盘，由 PiService 调 RPC）
// ---------------------------------------------------------------------------

/**
 * 归一化运行时设置视图。
 *
 * 这些值来自 `get_state`（Pi 的运行时真值），不是配置文件。
 *
 * @param state `get_state` 的原始 data。
 * @returns 运行时设置视图。
 */
export function buildRuntimeSettings(state: Record<string, unknown> | undefined): PiRuntimeSettings {
  const steering = state?.steeringMode === "all" ? "all" : "one-at-a-time";
  const followUp = state?.followUpMode === "all" ? "all" : "one-at-a-time";

  return {
    steeringMode: steering,
    followUpMode: followUp,
    autoCompaction: state?.autoCompactionEnabled !== false,
    autoRetry: state?.autoRetryEnabled !== false,
  };
}


/**
 * 探测一个 endpoint 是否可达（§19.5「联网探测」）。
 *
 * 只做一次 HTTP 请求判断「服务在不在」，**不发送任何模型请求**、不校验密钥：
 * 目的是让用户在保存前发现 baseUrl 写错，而不是承诺「这个 provider 可用」。
 * 401/403 也算可达 —— 说明地址对了，只是没带凭据。
 *
 * @param baseUrl 用户填写的地址。
 * @param timeoutMs 超时，默认 5 秒。
 * @returns 探测结果。
 */
export async function probeProviderEndpoint(
  baseUrl: string,
  timeoutMs = 5_000,
): Promise<{ reachable: boolean; status?: number; elapsedMs: number; detail?: string }> {
  const url = baseUrl.trim();
  if (!/^https?:\/\/.+/.test(url)) {
    return { reachable: false, elapsedMs: 0, detail: tm("main.providerBaseUrlInvalid") };
  }

  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    // 用 HEAD 减少流量；部分服务不支持 HEAD，回退到 GET（不读 body）。
    let response = await fetch(url, { method: "HEAD", signal: controller.signal }).catch(
      () => null,
    );
    if (!response) {
      response = await fetch(url, { method: "GET", signal: controller.signal });
    }

    const elapsedMs = Date.now() - started;
    // 3xx/4xx 说明主机与路径可达（401/403 尤其常见：地址对了但没带凭据）。
    const reachable = response.status < 500;
    return {
      reachable,
      status: response.status,
      elapsedMs,
      detail: reachable ? undefined : `HTTP ${response.status}`,
    };
  } catch (error) {
    return {
      reachable: false,
      elapsedMs: Date.now() - started,
      detail: controller.signal.aborted
        ? tm("main.probeTimeout")
        : error instanceof Error
          ? error.message
          : String(error),
    };
  } finally {
    clearTimeout(timer);
  }
}
