/**
 * 应用配置的 React 上下文。
 *
 * 配置真源在主进程的 `config.json`（AGENTS.md §9.2），本 hook 只做三件事：
 * 1. 启动时拉取快照，并订阅主进程的变更广播；
 * 2. 把外观类配置下发到 DOM（`dark` 类、字号 CSS 变量），组件不直接碰 DOM；
 * 3. 暴露 `update` / `reset`，写回主进程。
 *
 * 任何组件都不得自行读写 localStorage 存业务配置。
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { translate, type Language, type MessageKey, type MessageParams } from "@shared/i18n";
import type {
  AppSettings,
  AppSettingsPatch,
  ConfigSnapshot,
  LanguageSetting,
  SettingsOverride,
  SettingsSection,
} from "@shared/types";

/** 上下文值。 */
interface SettingsContextValue {
  /** 当前生效配置。加载完成前为 null。 */
  settings: AppSettings | null;
  /** 被环境变量强制覆盖的字段（这些字段在 UI 中只读）。 */
  overrides: SettingsOverride[];
  /** 是否已完成首次加载。 */
  ready: boolean;
  /** 判断某字段是否被环境变量覆盖。 */
  isOverridden: (field: string) => boolean;
  /** 局部更新配置并持久化；失败时写入 `error`。 */
  update: (patch: AppSettingsPatch) => Promise<void>;
  /** 把某一分类重置为默认值。 */
  reset: (section: SettingsSection) => Promise<void>;
  /** 最近一次写配置失败的原因（成功一次即清空），供错误横幅展示。 */
  error: string | null;
  /** 清空错误。 */
  clearError: () => void;
  /** 已解析的生效语言（主进程已把 `system` 解析为具体语言，§18）。 */
  language: Language;
  /** 翻译一条文案；参数用 `{name}` 插值。 */
  t: (key: MessageKey, params?: MessageParams) => string;
}

/** 上下文；默认值仅在 Provider 缺失时兜底，正常路径不会用到。 */
const SettingsContext = createContext<SettingsContextValue>({
  settings: null,
  overrides: [],
  ready: false,
  isOverridden: () => false,
  update: async () => undefined,
  reset: async () => undefined,
  error: null,
  clearError: () => undefined,
  language: "en-US",
  t: (key) => key,
});

/**
 * 把外观配置应用到根元素。
 *
 * 用 CSS 变量而非逐组件传值，这样字号调整能即时影响所有已渲染内容，
 * 不需要 React 重新渲染整棵消息树。
 *
 * @param settings 当前配置。
 */
function applyAppearance(settings: AppSettings, resolvedLanguage: string): void {
  const root = document.documentElement;
  const { theme, fontSize, codeFontSize } = settings.appearance;

  // 主题：`system` 交给媒体查询，其余直接决定 dark 类。
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const dark = theme === "dark" || (theme === "system" && prefersDark);
  root.classList.toggle("dark", dark);
  // 同步原生控件（滚动条、输入框）的配色方案。
  root.style.colorScheme = dark ? "dark" : "light";

  // 语言：写到 <html lang>，供系统朗读与表单行为使用（§18）。
  // 直接用主进程解析好的语言：渲染层不自行判断 system，避免与错误文案不一致。
  root.lang = resolvedLanguage;

  // 字号：组件通过 var(--font-size-*) 读取（§7.2）。
  root.style.setProperty("--font-size-message", `${fontSize}px`);
  root.style.setProperty("--font-size-code", `${codeFontSize}px`);
}

/**
 * 配置提供者，应包裹整个应用。
 *
 * @param props.children 被包裹的组件树。
 */
export function SettingsProvider({ children }: { children: React.ReactNode }): JSX.Element {
  const [snapshot, setSnapshot] = useState<ConfigSnapshot | null>(null);
  /** 最近一次写配置失败的原因；成功一次即清空。 */
  const [error, setError] = useState<string | null>(null);

  // 首次加载 + 订阅变更（可能来自其它窗口或外部改文件）。
  useEffect(() => {
    let cancelled = false;

    void window.configApi.get().then((next) => {
      if (!cancelled) setSnapshot(next);
    });

    const unsubscribe = window.configApi.onChanged((next) => {
      if (!cancelled) setSnapshot(next);
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  // 外观变化时立即下发到 DOM。
  useEffect(() => {
    if (snapshot) applyAppearance(snapshot.settings, snapshot.language);
  }, [snapshot]);

  // 「跟随系统」时，系统主题切换也要即时反映。
  useEffect(() => {
    if (snapshot?.settings.appearance.theme !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    /** 系统偏好变化时重新应用，无需等配置变更。 */
    const onChange = (): void => applyAppearance(snapshot.settings, snapshot.language);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [snapshot]);

  /**
   * 局部更新配置。
   * @param patch 部分更新。
   */
  const update = useCallback(async (patch: AppSettingsPatch) => {
    try {
      const next = await window.configApi.set(patch);
      setSnapshot(next);
      setError(null);
    } catch (caught) {
      // 主题 / 字号这类「立即生效」的开关如果写文件失败，界面会自己弹回，
      // 不提示的话用户只会以为开关坏了。存进上下文，由 App 的横幅统一展示。
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, []);

  /**
   * 重置某一分类。
   * @param section 分类名。
   */
  const reset = useCallback(async (section: SettingsSection) => {
    try {
      const next = await window.configApi.reset(section);
      setSnapshot(next);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, []);

  /**
   * 判断字段是否被环境变量覆盖。
   * @param field 字段路径，例如 `backend.piPath`。
   */
  const isOverridden = useCallback(
    (field: string) => (snapshot?.overrides ?? []).some((item) => item.field === field),
    [snapshot],
  );

  // 语言以主进程解析结果为准：主进程的错误文案与界面必须一致（§18）。
  const language: Language = snapshot?.language ?? "en-US";

  /**
   * 翻译函数的引用随语言变化，保证切换语言后组件重新渲染出新文案。
   */
  const t = useCallback(
    (key: MessageKey, params?: MessageParams) => translate(language, key, params),
    [language],
  );

  const value = useMemo<SettingsContextValue>(
    () => ({
      settings: snapshot?.settings ?? null,
      overrides: snapshot?.overrides ?? [],
      ready: snapshot !== null,
      isOverridden,
      update,
      reset,
      error,
      clearError: () => setError(null),
      language,
      t,
    }),
    [snapshot, isOverridden, update, reset, language, t],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

/**
 * 读取配置上下文。
 *
 * @returns 配置值、覆盖信息与写操作。
 */
export function useSettings(): SettingsContextValue {
  return useContext(SettingsContext);
}
