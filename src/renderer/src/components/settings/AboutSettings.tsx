/**
 * 关于页（AGENTS.md §7.6）。
 *
 * 只读展示应用与运行环境信息（版本号来自主进程，渲染层在 sandbox 中拿不到
 * `process` / `app`）：应用版本、Electron / Chromium / Node.js、平台架构与
 * Pi 版本；以及项目主页地址与一键复制诊断信息。
 */

import { Check, Copy, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AppMark } from "@renderer/components/BrandBar";
import { SettingRow, SettingsGroup } from "@renderer/components/settings/SettingRow";
import { Button } from "@renderer/components/ui/button";
import { useSettings } from "@renderer/hooks/useSettings";
import { readableIpcError } from "@renderer/lib/pi-errors";
import type { AppInfo, HealthReport } from "@shared/types";

/** 项目主页地址（只读展示 / 复制，不直接打开外部页面）。 */
const HOMEPAGE = "https://github.com/wrtx-dev/pi-cable";

/** 复制反馈的类别。 */
type CopyKind = "homepage" | "diagnostics";

/**
 * 把 `process.platform` 映射成易读名称。
 *
 * @param platform Node 平台标识。
 * @returns 展示名；未知平台原样返回。
 */
function platformLabel(platform: string): string {
  if (platform === "darwin") return "macOS";
  if (platform === "win32") return "Windows";
  if (platform === "linux") return "Linux";
  return platform;
}

/**
 * 关于设置页。
 */
export function AboutSettings(): JSX.Element {
  const { t } = useSettings();
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [health, setHealth] = useState<HealthReport | null>(null);
  const [loading, setLoading] = useState(true);
  /** 应用信息读取失败（与 Pi 探测失败分开，互不吞掉）。 */
  const [error, setError] = useState<string | null>(null);
  /** Pi 探测 IPC 拒绝的原因；`health.ok=false` 时原因在 `health.message`。 */
  const [healthError, setHealthError] = useState<string | null>(null);
  /** 剪贴板写入失败原因。 */
  const [copyError, setCopyError] = useState<string | null>(null);
  const [copied, setCopied] = useState<CopyKind | null>(null);

  /**
   * 拉取应用信息与 Pi 版本（健康检查缓存 30s，不频繁 spawn）。
   *
   * 用 `allSettled` 分别落状态：其中一项失败不能连累另一项，
   * 失败原因必须保留给界面就地展示（§7.6）。
   */
  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    const [appResult, healthResult] = await Promise.allSettled([
      window.piApi.appInfo(),
      window.piApi.health(),
    ]);
    if (appResult.status === "fulfilled") {
      setInfo(appResult.value);
    } else {
      setError(readableIpcError(appResult.reason));
    }
    if (healthResult.status === "fulfilled") {
      setHealth(healthResult.value);
      setHealthError(null);
    } else {
      setHealth(null);
      setHealthError(readableIpcError(healthResult.reason));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // 复制提示 2 秒后恢复；重复点击会重新计时。
  useEffect(() => {
    if (copied === null) return;
    const timer = window.setTimeout(() => setCopied(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  /**
   * 复制文本到剪贴板。
   *
   * @param text 待复制文本。
   * @param kind 反馈类别。
   */
  const copyText = async (text: string, kind: CopyKind): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyError(null);
      setCopied(kind);
    } catch {
      setCopyError(t("error.clipboardFailed"));
    }
  };

  if (loading && !info) {
    return <p className="text-xs text-muted-foreground">{t("common.loading")}</p>;
  }

  if (!info) {
    return (
      <div className="space-y-2">
        <p className="selectable break-all text-2xs leading-relaxed text-destructive">
          {t("about.loadFailed", { detail: error ?? t("common.unknown") })}
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={loading}
          onClick={() => void load()}
        >
          <RefreshCw className="size-3" />
          {t("common.retry")}
        </Button>
      </div>
    );
  }

  const piVersion = health?.ok ? `pi ${health.version ?? t("common.unknown")}` : null;
  /** Pi 不可用的具体原因：探测返回的 message 优先，IPC 拒绝时用错误原文。 */
  const piReason =
    healthError ?? (health && !health.ok ? (health.message ?? t("about.piUnavailable")) : null);
  const platform = `${platformLabel(info.platform)} · ${info.arch}`;
  const diagnostics = [
    `Pi Cable ${info.version}`,
    `Electron ${info.electron}`,
    `Chromium ${info.chrome}`,
    `Node.js ${info.node}`,
    `Platform ${platform}`,
    `Pi ${health?.ok ? (health.version ?? "unknown") : "unavailable"}`,
  ].join("\n");

  return (
    <div data-about-page="">
      {/* 品牌头部：关于页唯一一块下沉面板，其余沿用设置页的分组行距。 */}
      <div className="flex items-start gap-4 rounded-lg bg-muted/40 px-4 py-4">
        <AppMark size={56} />
        <div className="min-w-0 flex-1">
          <h2 className="t-display text-base">Pi Cable</h2>
          <p className="mt-1 font-mono text-2xs text-muted-foreground">v{info.version} · MIT</p>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            {t("about.description")}
          </p>
        </div>
      </div>

      {error ? (
        <div className="mt-3 flex items-start justify-between gap-3">
          <p role="alert" className="selectable min-w-0 flex-1 break-all text-2xs text-destructive">
            {error}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-6 shrink-0 gap-1 px-2 text-2xs"
            disabled={loading}
            onClick={() => void load()}
          >
            <RefreshCw className="size-3" />
            {t("common.retry")}
          </Button>
        </div>
      ) : null}

      <SettingsGroup title={t("about.versionGroup")} description={t("about.versionGroupDesc")} />

      <SettingRow label={t("about.version")}>
        <span className="font-mono text-2xs text-muted-foreground">{info.version}</span>
      </SettingRow>
      <SettingRow label={t("about.electron")}>
        <span className="font-mono text-2xs text-muted-foreground">{info.electron}</span>
      </SettingRow>
      <SettingRow label={t("about.chromium")}>
        <span className="font-mono text-2xs text-muted-foreground">{info.chrome}</span>
      </SettingRow>
      <SettingRow label={t("about.node")}>
        <span className="font-mono text-2xs text-muted-foreground">{info.node}</span>
      </SettingRow>
      <SettingRow label={t("about.platform")}>
        <span className="font-mono text-2xs text-muted-foreground">{platform}</span>
      </SettingRow>
      <SettingRow label={t("about.piVersion")}>
        <div className="flex max-w-[18rem] flex-col items-end gap-1">
          <div className="flex items-center gap-2">
            {piVersion ? (
              <span className="font-mono text-2xs text-muted-foreground">{piVersion}</span>
            ) : (
              <span className="text-2xs text-muted-foreground">
                {loading
                  ? t("common.loading")
                  : healthError
                    ? t("about.piCheckFailed")
                    : t("about.piUnavailable")}
              </span>
            )}
            {!piVersion ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-6 gap-1 px-2 text-2xs"
                disabled={loading}
                onClick={() => void load()}
              >
                <RefreshCw className={loading ? "size-3 animate-spin" : "size-3"} />
                {t("common.retry")}
              </Button>
            ) : null}
          </div>
          {piReason && !loading ? (
            <span className="selectable max-w-full break-all text-right text-2xs text-destructive">
              {piReason}
            </span>
          ) : null}
        </div>
      </SettingRow>

      <SettingsGroup title={t("about.projectGroup")} description={t("about.projectGroupDesc")} />

      <SettingRow label={t("about.homepage")} description={t("about.homepageDesc")}>
        <div className="flex max-w-[16rem] flex-col items-end gap-1.5">
          <code className="selectable max-w-full truncate font-mono text-2xs text-muted-foreground">
            {HOMEPAGE}
          </code>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1.5 px-2 text-2xs"
            onClick={() => void copyText(HOMEPAGE, "homepage")}
          >
            {copied === "homepage" ? (
              <Check className="size-3" aria-hidden />
            ) : (
              <Copy className="size-3" aria-hidden />
            )}
            {copied === "homepage" ? t("common.copied") : t("common.copy")}
          </Button>
        </div>
      </SettingRow>

      <div className="mt-4 flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void copyText(diagnostics, "diagnostics")}
        >
          {copied === "diagnostics" ? (
            <Check className="size-3" aria-hidden />
          ) : (
            <Copy className="size-3" aria-hidden />
          )}
          {copied === "diagnostics" ? t("about.copied") : t("about.copyDiagnostics")}
        </Button>
        <span role="status" aria-live="polite" className="sr-only">
          {copied ? t("about.copied") : ""}
        </span>
      </div>
      {copyError ? (
        <p role="alert" className="selectable mt-2 break-all text-2xs text-destructive">
          {copyError}
        </p>
      ) : null}
    </div>
  );
}
