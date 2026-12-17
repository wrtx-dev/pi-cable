/**
 * 应用配置的读写与校验。
 *
 * 配置的唯一真源是 `userData/config.json`（AGENTS.md §9.2）：
 * 渲染层不接触文件，只通过 `config:get` / `config:set` 访问，
 * 主进程在启动 Pi 之前先读它，决定可执行路径、会话目录与工作目录。
 *
 * 三条硬性要求：
 *
 * 1. **逐字段校验 + 合并默认值**：旧版本配置缺字段、字段类型错、出现多余键，
 *    都不能导致启动失败，只能被静默纠正。
 * 2. **原子写入**：临时文件 + `rename`，避免崩溃时留下半截 JSON。
 * 3. **损坏时保现场**：无法解析的文件重命名为 `config.json.bak` 再回退默认值。
 */

import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { resolveLanguage, type Language } from "../shared/i18n";
import { setMainLanguage } from "./i18n";
import { normalizeCustomSshHost } from "./ssh-connections";
import type {
  AppSettings,
  AppSettingsPatch,
  ConfigSnapshot,
  SettingsOverride,
  SettingsSection,
} from "../shared/types";

/** 配置文件在 userData 下的文件名。 */
const CONFIG_FILE = "config.json";

/** 内容损坏时的备份后缀。 */
const BACKUP_SUFFIX = ".bak";

/** 主题的合法取值，用于校验。 */
const THEME_MODES = ["light", "dark", "system"] as const;

/** 发送键的合法取值。 */
const SEND_KEYS = ["enter", "ctrlEnter"] as const;

/** 生成中发送语义的合法取值。 */
const STREAMING_MODES = ["steer", "followUp"] as const;

/** 字号允许范围的上下界（与设置页控件保持一致）。 */
const FONT_SIZE_RANGE = { min: 12, max: 18 } as const;
const CODE_FONT_SIZE_RANGE = { min: 11, max: 16 } as const;

/**
 * 内置默认配置。
 *
 * 每次 `load()` 都基于它构造结果，因此这里的值就是「重置本页」的目标值。
 * 返回新对象而非共享常量，避免调用方意外修改默认值。
 *
 * @returns 一份全新的默认配置。
 */
export function defaultSettings(): AppSettings {
  return {
    appearance: {
      // 默认跟随系统，符合 AGENTS.md §7.2。
      theme: "system",
      // 语言同样默认跟随系统（§18）。
      language: "system",
      fontSize: 14,
      codeFontSize: 13,
    },
    backend: {
      // 空字符串统一表示「走默认」：PATH / ~/.pi/agent/sessions / 应用 cwd。
      piPath: "",
      sessionDir: "",
      cwd: "",
      terminal: "",
      // 程序维护：首次启动时为空，成功切换 workspace 后由主进程写入（§7.10）。
      lastWorkspace: "",
    },
    model: {
      defaultModel: null,
      defaultThinkingLevel: null,
    },
    remote: {
      // 默认不导入任何远程主机：由用户在「主机」对话框里显式勾选（§4.2）。
      hosts: [],
      // 应用内自定义 SSH 主机（主机/用户/端口/证书；密码单独加密存储）。
      customHosts: [],
    },
    interaction: {
      sendKey: "enter",
      escStops: true,
      // 默认 steer：用户在本轮进行中发指令，多半是想让它立刻改方向。
      streamingSendMode: "steer",
      toolsExpanded: false,
      thinkingExpanded: false,
    },
  };
}

/**
 * 把任意值收窄为字符串。
 *
 * @param value 待校验的值。
 * @param fallback 类型不符时使用（通常是默认值）。
 * @returns 字符串或回退值。
 */
function asString(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

/**
 * 把任意值收窄为布尔值。
 *
 * @param value 待校验的值。
 * @param fallback 类型不符时使用。
 * @returns 布尔值或回退值。
 */
function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/**
 * 把任意值收窄为限定范围内的数字。
 *
 * 超界时钳制到边界而不是回退默认值：用户把配置手改成 999 时，
 * 钳制到 18 比悄悄变回 15 更符合直觉。
 *
 * @param value 待校验的值。
 * @param fallback 类型不符时使用。
 * @param range 允许的闭区间。
 * @returns 校验后的数字。
 */
function asNumber(
  value: unknown,
  fallback: number,
  range: { min: number; max: number },
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(range.max, Math.max(range.min, Math.round(value)));
}

/**
 * 从任意对象中安全读取子对象。
 *
 * @param value 父对象。
 * @param key 子对象键名。
 * @returns 子对象；不存在或类型不符时返回空对象。
 */
function subObject(value: unknown, key: string): Record<string, unknown> {
  if (!value || typeof value !== "object") return {};
  const child = (value as Record<string, unknown>)[key];
  return child && typeof child === "object" ? (child as Record<string, unknown>) : {};
}

/**
 * 校验并合并一份原始配置。
 *
 * @param raw 从磁盘解析出的原始值（可能是任意形状）。
 * @returns 保证合法的完整配置。
 */
export function normalizeSettings(raw: unknown): AppSettings {
  const defaults = defaultSettings();

  const appearance = subObject(raw, "appearance");
  const backend = subObject(raw, "backend");
  const model = subObject(raw, "model");
  const interaction = subObject(raw, "interaction");
  const remote = subObject(raw, "remote");

  // 默认模型的校验比其它字段稍严：provider 与 id 必须都是非空字符串，
  // 否则会把一个无法 `set_model` 的对象塞进启动流程。
  const rawModel = model.defaultModel;
  const defaultModel =
    rawModel &&
    typeof rawModel === "object" &&
    typeof (rawModel as Record<string, unknown>).provider === "string" &&
    typeof (rawModel as Record<string, unknown>).id === "string" &&
    (rawModel as Record<string, string>).provider !== "" &&
    (rawModel as Record<string, string>).id !== ""
      ? {
          provider: (rawModel as Record<string, string>).provider,
          id: (rawModel as Record<string, string>).id,
        }
      : null;

  return {
    appearance: {
      theme: THEME_MODES.includes(appearance.theme as never)
        ? (appearance.theme as AppSettings["appearance"]["theme"])
        : defaults.appearance.theme,
      language:
        appearance.language === "zh-CN" ||
        appearance.language === "en-US" ||
        appearance.language === "system"
          ? appearance.language
          : defaults.appearance.language,
      fontSize: asNumber(appearance.fontSize, defaults.appearance.fontSize, FONT_SIZE_RANGE),
      codeFontSize: asNumber(
        appearance.codeFontSize,
        defaults.appearance.codeFontSize,
        CODE_FONT_SIZE_RANGE,
      ),
    },
    backend: {
      piPath: asString(backend.piPath, defaults.backend.piPath).trim(),
      sessionDir: asString(backend.sessionDir, defaults.backend.sessionDir).trim(),
      cwd: asString(backend.cwd, defaults.backend.cwd).trim(),
      terminal: asString(backend.terminal, defaults.backend.terminal).trim(),
      lastWorkspace: asString(backend.lastWorkspace, defaults.backend.lastWorkspace).trim(),
    },
    model: {
      defaultModel,
      defaultThinkingLevel:
        typeof model.defaultThinkingLevel === "string" ? model.defaultThinkingLevel : null,
    },
    remote: {
      // 只接受字符串数组并去重：损坏的配置不能让侧栏崩掉。
      hosts: Array.isArray(remote?.hosts)
        ? [
            ...new Set(
              remote.hosts
                .filter((host): host is string => typeof host === "string")
                .map((host) => host.trim())
                .filter((host) => host !== ""),
            ),
          ]
        : defaults.remote.hosts,
      // 自定义主机：逐条归一化；与 ssh config 导入别名冲突 / 互相重复的条目丢弃
      // （§4.2：统一以 name 作为连接键，解析器优先自定义会掩盖别名）。
      customHosts: (() => {
        const imported = new Set(
          Array.isArray(remote?.hosts)
            ? remote.hosts
                .filter((host): host is string => typeof host === "string")
                .map((host) => host.trim())
                .filter((host) => host !== "")
            : [],
        );
        const seen = new Set<string>();
        const list = [];
        const raw = Array.isArray(remote?.customHosts) ? remote.customHosts : [];
        for (const item of raw) {
          const profile = normalizeCustomSshHost(item);
          if (!profile || imported.has(profile.name) || seen.has(profile.name)) continue;
          seen.add(profile.name);
          list.push(profile);
        }
        return list;
      })(),
    },
    interaction: {
      sendKey: SEND_KEYS.includes(interaction.sendKey as never)
        ? (interaction.sendKey as AppSettings["interaction"]["sendKey"])
        : defaults.interaction.sendKey,
      escStops: asBoolean(interaction.escStops, defaults.interaction.escStops),
      streamingSendMode: STREAMING_MODES.includes(interaction.streamingSendMode as never)
        ? (interaction.streamingSendMode as AppSettings["interaction"]["streamingSendMode"])
        : defaults.interaction.streamingSendMode,
      toolsExpanded: asBoolean(interaction.toolsExpanded, defaults.interaction.toolsExpanded),
      thinkingExpanded: asBoolean(
        interaction.thinkingExpanded,
        defaults.interaction.thinkingExpanded,
      ),
    },
  };
}

/**
 * 按补丁合并配置。
 *
 * 采用「按分类浅合并」而不是深递归：每个分类里的字段都是原始值，
 * 不存在需要递归合并的嵌套结构（`defaultModel` 整体替换即可）。
 *
 * @param current 当前配置。
 * @param patch 待应用的补丁。
 * @returns 合并后的新配置（已重新校验）。
 */
export function mergePatch(current: AppSettings, patch: AppSettingsPatch): AppSettings {
  return normalizeSettings({
    appearance: { ...current.appearance, ...(patch.appearance ?? {}) },
    backend: { ...current.backend, ...(patch.backend ?? {}) },
    model: { ...current.model, ...(patch.model ?? {}) },
    interaction: { ...current.interaction, ...(patch.interaction ?? {}) },
    // 数组整体替换：`remote.hosts` 是「当前选择」，不能与旧值合并。
    remote: { ...current.remote, ...(patch.remote ?? {}) },
  });
}

/**
 * 配置存储：负责加载、合并、持久化与变更通知。
 */
export class ConfigStore {
  /**
   * 系统 locale，由主进程在构造时注入（`app.getLocale()`）。
   * 语言设置为 `system` 时用它解析实际语言。
   */
  private readonly systemLocale: string;

  /** 配置文件绝对路径。 */
  private readonly filePath: string;

  /**
   * 写入串行化：多个 `persist()` 并发时共用一个固定临时文件名会互相踩
   * （一个 rename 成功、另一个 rename ENOENT）。用一个 Promise 链排队，
   * 写盘次数不变、顺序确定。
   */
  private persistChain: Promise<void> = Promise.resolve();

  /** 备份文件绝对路径。 */
  private readonly backupPath: string;

  /** 当前生效配置。 */
  private settings: AppSettings;

  /** 当前是否存在环境变量覆盖（仅用于 UI 展示）。 */
  private overrides: SettingsOverride[];

  /** 变更监听者。 */
  private readonly listeners = new Set<(snapshot: ConfigSnapshot) => void>();

  /**
   * @param userDataDir Electron 的 `app.getPath("userData")`。
   */
  constructor(userDataDir: string, systemLocale: string = "en-US") {
    this.systemLocale = systemLocale;
    this.filePath = join(userDataDir, CONFIG_FILE);
    this.backupPath = this.filePath + BACKUP_SUFFIX;
    this.settings = defaultSettings();
    this.overrides = [];
  }

  /**
   * 从磁盘加载配置。
   *
   * 文件缺失时静默使用默认值（首次启动的正常情况）；
   * 文件损坏时先备份再回退，让用户还能找回原内容。
   *
   * @returns 加载后的快照。
   */
  async load(): Promise<ConfigSnapshot> {
    try {
      const text = await readFile(this.filePath, "utf-8");
      this.settings = normalizeSettings(JSON.parse(text) as unknown);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        // 首次启动：不写盘，等用户真正修改时再创建，避免留下无意义文件。
        this.settings = defaultSettings();
      } else {
        // 解析失败或读权限异常：保留现场后回退默认值。
        await this.backUpCorruptedFile();
        this.settings = defaultSettings();
      }
    }

    this.overrides = describeEnvOverrides();
    // 主进程文案跟随界面语言，否则会出现「界面英文 + 报错中文」。
    setMainLanguage(this.language());
    return this.snapshot();
  }

  /**
   * 把损坏的配置文件改名保留，避免下次启动再次触发同样的解析失败。
   *
   * 备份失败不影响主流程：回退默认值仍然可用。
   */
  private async backUpCorruptedFile(): Promise<void> {
    try {
      await rename(this.filePath, this.backupPath);
    } catch {
      // 备份失败（权限等）时放弃保留现场，继续用默认值运行。
    }
  }

  /**
   * 读取当前快照。
   * @returns 配置本体与环境变量覆盖说明。
   */
  snapshot(): ConfigSnapshot {
    return {
      settings: structuredClone(this.settings),
      overrides: this.overrides,
      language: this.language(),
    };
  }

  /**
   * 当前生效语言（已把 `system` 解析为具体语言）。
   * @returns 用于文案翻译的语言标识。
   */
  language(): Language {
    return resolveLanguage(this.settings.appearance.language, this.systemLocale);
  }

  /**
   * 读取当前生效配置（内部使用，返回引用，调用方不得修改）。
   * @returns 当前配置。
   */
  current(): AppSettings {
    return this.settings;
  }

  /**
   * 应用补丁、持久化并广播。
   *
   * @param patch 部分更新。
   * @returns 更新后的快照。
   * @throws 写入磁盘失败时抛出，让调用方能看到「保存失败」。
   */
  async update(patch: AppSettingsPatch): Promise<ConfigSnapshot> {
    // `lastWorkspace` 由程序维护（§7.10）：渲染层即使传了也要丢掉，
    // 否则界面上的一个笔误就能把「上次使用的项目」改到任意路径。
    const sanitized: AppSettingsPatch = {
      ...patch,
      backend: patch.backend ? { ...patch.backend, lastWorkspace: undefined } : undefined,
    };
    if (sanitized.backend && sanitized.backend.lastWorkspace === undefined) {
      delete (sanitized.backend as { lastWorkspace?: unknown }).lastWorkspace;
    }

    this.settings = mergePatch(this.settings, sanitized);
    setMainLanguage(this.language());
    await this.persist();
    const snapshot = this.snapshot();
    for (const listener of this.listeners) listener(snapshot);
    return snapshot;
  }

  /**
   * 记录「上次成功使用的 workspace」。
   *
   * 只由主进程在 workspace 切换成功后调用，属于程序维护字段（§7.10）。
   *
   * @param path 已校验的绝对路径。
   * @returns 无。
   */
  async setLastWorkspace(path: string): Promise<void> {
    if (this.settings.backend.lastWorkspace === path) return;
    this.settings = mergePatch(this.settings, { backend: { lastWorkspace: path } });
    await this.persist();
    const snapshot = this.snapshot();
    for (const listener of this.listeners) listener(snapshot);
  }

  /**
   * 把某一分类重置为默认值。
   *
   * @param section 要重置的分类。
   * @returns 更新后的快照。
   */
  async reset(section: SettingsSection): Promise<ConfigSnapshot> {
    const defaults = defaultSettings();
    this.settings = { ...this.settings, [section]: defaults[section] };
    setMainLanguage(this.language());
    await this.persist();
    const snapshot = this.snapshot();
    for (const listener of this.listeners) listener(snapshot);
    return snapshot;
  }

  /**
   * 订阅配置变化。
   * @returns 取消订阅函数。
   */
  onChange(listener: (snapshot: ConfigSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * 原子写入配置文件。
   *
   * 先写 `<file>.tmp` 再 `rename` 覆盖：POSIX 上 rename 是原子的，
   * 因此进程在任意时刻被杀都不会留下半截 JSON。
   */
  private persist(): Promise<void> {
    // 串行：`setLastWorkspace` 与用户在设置页保存可能同时触发（§9.2）。
    const next = this.persistChain.then(() => this.writeToDisk());
    // 链本身不能因为一次失败而永久拒绝，否则后续写入全部跳过。
    this.persistChain = next.catch(() => undefined);
    return next;
  }

  /**
   * 真正落盘（由 `persist` 串行调用）。
   *
   * @throws 写入或改名失败时抛出，由调用方提示「保存失败」。
   */
  private async writeToDisk(): Promise<void> {
    const tempPath = `${this.filePath}.tmp`;
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(tempPath, `${JSON.stringify(this.settings, null, 2)}\n`, "utf-8");
    await rename(tempPath, this.filePath);
  }

  /**
   * 删除临时文件与配置文件（仅测试与「彻底重置」使用）。
   *
   * @returns 无。
   */
  async clear(): Promise<void> {
    await rm(this.filePath, { force: true });
    await rm(`${this.filePath}.tmp`, { force: true });
    this.settings = defaultSettings();
  }
}

/**
 * 列出被环境变量覆盖的配置字段。
 *
 * 优先级是「环境变量 > 配置文件 > 默认值」（§9.2）；
 * 这里只负责把覆盖情况告诉 UI，真正的取值由 `resolveBackend` 完成。
 *
 * @returns 覆盖说明列表；没有覆盖时为空数组。
 */
export function describeEnvOverrides(): SettingsOverride[] {
  const overrides: SettingsOverride[] = [];
  if (process.env.PI_GUI_PI_PATH?.trim()) {
    overrides.push({ field: "backend.piPath", envVar: "PI_GUI_PI_PATH" });
  }
  if (process.env.PI_GUI_SESSION_DIR?.trim()) {
    overrides.push({ field: "backend.sessionDir", envVar: "PI_GUI_SESSION_DIR" });
  }
  return overrides;
}

/**
 * 解析后端实际使用的参数，应用「环境变量 > 配置 > 默认」的优先级。
 *
 * 这是配置与 Pi 进程之间唯一的翻译层：`PiService` 与 `SessionIndex`
 * 都从这里取值，避免两处各自判断环境变量导致行为分叉。
 *
 * @param settings 当前配置。
 * @returns 三个已解析的参数；空字符串仍保持「交由 Pi 自行决定」的语义。
 */
export function resolveBackend(settings: AppSettings): {
  piPath: string;
  sessionDir: string;
  cwd: string;
} {
  return {
    piPath: process.env.PI_GUI_PI_PATH?.trim() || settings.backend.piPath,
    sessionDir: process.env.PI_GUI_SESSION_DIR?.trim() || settings.backend.sessionDir,
    cwd: settings.backend.cwd,
  };
}
