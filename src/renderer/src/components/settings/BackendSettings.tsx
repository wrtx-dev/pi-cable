/**
 * 后端设置（AGENTS.md §7.6）：`pi` 路径、会话目录、工作目录。
 *
 * 这三项都在启动子进程时才生效，因此表单采用「本地草稿 + 显式保存」：
 * 用户改到一半不会立刻打断正在跑的会话。
 */

import { AlertTriangle, ChevronDown, Loader2, RefreshCw, Server } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  SettingRow,
  SettingsGroup,
} from "@renderer/components/settings/SettingRow";
import { Button } from "@renderer/components/ui/button";
import { Input } from "@renderer/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@renderer/components/ui/dropdown-menu";
import { useSettings } from "@renderer/hooks/useSettings";
import { readableIpcError } from "@renderer/lib/pi-errors";
import { cn } from "@renderer/lib/utils";
import type {
  BackendSettings as BackendSettingsModel,
  HealthReport,
  RemoteHostSummary,
  TerminalCandidate,
} from "@shared/types";

/**
 * 后端设置表单。
 *
 * @param props.remoteHosts 已导入远程主机的连接状态（来自 App 的 remoteSummaries）。
 * @param props.onManageRemoteHosts 打开「选择远程主机」对话框。
 * @param props.onRetryRemote 重试 / 刷新某台远程主机。
 * @param props.onRestartPi 保存后重启 Pi 子进程。
 */
export function BackendSettings({
  onRestartPi,
  remoteHosts,
  onManageRemoteHosts,
  onRetryRemote,
}: {
  remoteHosts: RemoteHostSummary[];
  onManageRemoteHosts: () => void;
  onRetryRemote: (host: string) => void;
  onRestartPi: () => Promise<void>;
}): JSX.Element {
  const { settings, update, isOverridden, t } = useSettings();

  /** 本地草稿；null 表示尚未从配置初始化。 */
  const [draft, setDraft] = useState<BackendSettingsModel | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  /** 已探测到的终端（null = 还没探测过，空数组 = 一个都没找到）。 */
  const [terminals, setTerminals] = useState<TerminalCandidate[] | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [detectError, setDetectError] = useState<string | null>(null);

  /**
   * 探测本机已安装的终端模拟器。
   *
   * 只在用户点开下拉或点「重新检测」时执行：扫描 /Applications 与 PATH 是一次
   * 文件系统遍历，不该随设置页加载就跑。
   */
  const detect = useCallback(async (): Promise<void> => {
    if (detecting) return;
    setDetecting(true);
    setDetectError(null);
    try {
      setTerminals(await window.systemApi.detectTerminals());
    } catch (error) {
      setDetectError(readableIpcError(error));
    } finally {
      setDetecting(false);
    }
  }, [detecting]);
  const [restarting, setRestarting] = useState(false);
  /** 保存后提示需要重启。 */
  const [needsRestart, setNeedsRestart] = useState(false);

  /** 「检测」按钮的结果。 */
  const [probe, setProbe] = useState<HealthReport | null>(null);
  /**
   * 配置里的会话目录是否还没生效（由主进程判定）。
   *
   * 与「检测结果」分开：它要在打开页面时就显示（用户可能上次改完直接退出），
   * 而不是等点了「检测」。
   */
  const [sessionDirPending, setSessionDirPending] = useState(false);
  const [probing, setProbing] = useState(false);
  /** 最近一次操作的错误。 */
  const [error, setError] = useState<string | null>(null);

  /** 读一次健康状态，刷新「会话目录待生效」标志。 */
  const refreshSessionDirPending = useCallback(async (): Promise<void> => {
    const report = await window.piApi.health().catch(() => null);
    setSessionDirPending(report?.sessionDirPending === true);
  }, []);

  // 打开页面时刷新一次：用户可能上次改完直接退出，提示必须仍在。
  useEffect(() => {
    void refreshSessionDirPending();
  }, [refreshSessionDirPending, settings?.backend.sessionDir]);

  // 配置首次到位或外部变更时同步草稿，但不在用户编辑中覆盖。
  useEffect(() => {
    if (!settings) return;
    setDraft((previous) => previous ?? settings.backend);
  }, [settings]);

  // 配置被外部改写时（例如另一个窗口），以配置为准。
  useEffect(() => {
    if (!settings || dirty) return;
    setDraft(settings.backend);
  }, [settings, dirty]);

  if (!settings || !draft) {
    return <p className="text-xs text-muted-foreground">{t("common.loading")}</p>;
  }

  /**
   * 修改一个字段并标记为脏。
   *
   * @param key 字段名。
   * @param value 新值。
   */
  const patchDraft = (key: keyof BackendSettingsModel, value: string): void => {
    setDraft((previous) => (previous ? { ...previous, [key]: value } : previous));
    setDirty(true);
    setNeedsRestart(false);
    setError(null);
  };

  /**
   * 保存草稿。
   */
  const save = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    try {
      await update({ backend: draft });
      setDirty(false);
      setNeedsRestart(true);
      // 会话目录是否已生效由主进程判定（见 HealthReport.sessionDirPending），
      // 不能只看「这次改了什么」：之后再改别的字段保存一次也不能把提示清掉。
      await refreshSessionDirPending();
    } catch (caught) {
      setError(readableIpcError(caught));
    } finally {
      setSaving(false);
    }
  };

  /**
   * 检测**当前填写的**路径是否可用。
   *
   * 用草稿值而不是已保存配置：否则用户得先把错路径存下来才能发现它错（§7.6）。
   */
  const probePi = async (): Promise<void> => {
    setProbing(true);
    try {
      setProbe(await window.piApi.probePi(draft.piPath));
    } finally {
      setProbing(false);
    }
  };

  /**
   * 重启 Pi 让后端设置生效。
   */
  const restart = async (): Promise<void> => {
    setRestarting(true);
    setError(null);
    try {
      // 重启会重建运行时（新 id），`usePiAgent` 因此重新拉一次模型与思考等级，
      // 这里不需要再单独刷新（早前那个空回调就是「以为要做、其实没人做」的残留）。
      await onRestartPi();
      setNeedsRestart(false);
      // 重启 Pi 只让 piPath / cwd 生效；会话目录仍需重启应用（pending 标志由主进程给）。
      await refreshSessionDirPending();
      setProbe(await window.piApi.health());
    } catch (caught) {
      setError(readableIpcError(caught));
    } finally {
      setRestarting(false);
    }
  };

  return (
    <div>
      <SettingsGroup
        title={t("settings.backend.group")}
        description={t("settings.backend.groupDesc")}
      />

      <SettingRow
        label={t("settings.backend.piPath")}
        description={t("settings.backend.piPathDesc")}
        overridden={isOverridden("backend.piPath") ? "PI_GUI_PI_PATH" : undefined}
      >
        <Input
          value={draft.piPath}
          onChange={(event) => patchDraft("piPath", event.target.value)}
          placeholder={t("settings.backend.piPathPlaceholder")}
          disabled={isOverridden("backend.piPath")}
          className="w-64 font-mono text-xs"
          spellCheck={false}
        />
      </SettingRow>

      <SettingRow
        label={t("settings.backend.sessionDir")}
        description={t("settings.backend.sessionDirDesc")}
        overridden={isOverridden("backend.sessionDir") ? "PI_GUI_SESSION_DIR" : undefined}
      >
        <Input
          value={draft.sessionDir}
          onChange={(event) => patchDraft("sessionDir", event.target.value)}
          placeholder={t("settings.backend.sessionDirPlaceholder")}
          disabled={isOverridden("backend.sessionDir")}
          className="w-64 font-mono text-xs"
          spellCheck={false}
        />
      </SettingRow>

      <SettingRow
        label={t("settings.backend.cwd")}
        description={t("settings.backend.cwdDesc")}
      >
        <Input
          value={draft.cwd}
          onChange={(event) => patchDraft("cwd", event.target.value)}
          placeholder={t("settings.backend.cwdPlaceholder")}
          className="w-64 font-mono text-xs"
          spellCheck={false}
        />
      </SettingRow>

      <SettingRow
        label={t("settings.backend.terminal")}
        description={t("settings.backend.terminalDesc")}
      >
        <div className="flex items-center gap-1.5">
          <Input
            value={draft.terminal}
            onChange={(event) => patchDraft("terminal", event.target.value)}
            placeholder={t("settings.backend.terminalPlaceholder")}
            className="w-56 font-mono text-xs"
            spellCheck={false}
          />
          {/* 检测入口：列出本机真实存在的终端，点一项就填进输入框（仍可手改）。 */}
          <DropdownMenu
            onOpenChange={(open) => {
              if (open && terminals === null && !detecting) void detect();
            }}
          >
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="shrink-0 gap-1 px-2 text-xs"
                aria-label={t("settings.backend.terminalDetect")}
              >
                {detecting ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="size-3.5" />
                )}
                <span className="hidden sm:inline">{t("settings.backend.terminalDetect")}</span>
                <ChevronDown className="size-3 opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-72 w-72 overflow-y-auto">
              <DropdownMenuItem onSelect={() => patchDraft("terminal", "")}>
                <span className="truncate">{t("settings.backend.terminalAuto")}</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {detectError ? (
                <div className="px-2 py-1.5 text-2xs text-destructive selectable">{detectError}</div>
              ) : terminals === null ? (
                <div className="px-2 py-1.5 text-2xs text-muted-foreground">
                  {t("settings.backend.terminalScanning")}
                </div>
              ) : terminals.length === 0 ? (
                <div className="px-2 py-1.5 text-2xs leading-relaxed text-muted-foreground">
                  {t("settings.backend.terminalNone")}
                </div>
              ) : (
                terminals.map((item) => (
                  <DropdownMenuItem
                    key={item.value}
                    onSelect={() => patchDraft("terminal", item.value)}
                    className="flex-col items-start gap-0.5"
                  >
                    <span className="text-xs font-medium">{item.name}</span>
                    <span className="w-full truncate font-mono text-2xs text-muted-foreground">
                      {item.value}
                    </span>
                  </DropdownMenuItem>
                ))
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void detect()}>
                {t("settings.backend.terminalRescan")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </SettingRow>

      {/* 操作区：保存 / 检测 / 重启 */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => void save()} disabled={!dirty || saving}>
          {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
          {t("settings.backend.save")}
        </Button>

        <Button size="sm" variant="ghost" onClick={() => void probePi()} disabled={probing}>
          {probing ? <Loader2 className="size-3.5 animate-spin" /> : null}
          {t("settings.backend.probe")}
        </Button>

        {needsRestart ? (
          <Button size="sm" variant="secondary" onClick={() => void restart()} disabled={restarting}>
            {restarting ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {t("settings.backend.saveAndRestart")}
          </Button>
        ) : null}
      </div>

      {/* 提示区：需要重启 / 检测结果 / 错误 */}
      {sessionDirPending ? (
        <p
          className="mt-2 text-2xs leading-relaxed text-amber-600 dark:text-amber-500"
          data-session-dir-pending=""
        >
          {t("settings.backend.sessionDirNeedsAppRestart")}
        </p>
      ) : null}

      {needsRestart ? (
        <p className="mt-2 text-2xs leading-relaxed text-amber-600 dark:text-amber-500">
          {t("settings.backend.needsRestart")}
        </p>
      ) : null}

      {probe ? (
        <p
          className={cn(
            "mt-2 break-all font-mono text-2xs leading-relaxed",
            probe.ok ? "text-muted-foreground" : "text-destructive",
          )}
        >
          {probe.ok ? `pi ${probe.version} · ${probe.piPath ?? "PATH"}` : probe.message}
        </p>
      ) : null}

      {error ? (
        <p className="mt-2 text-2xs leading-relaxed text-destructive">{error}</p>
      ) : null}

      {/* 远程主机管理（§7.6、§7.10.1）：与 Pi 进程配置不同，连接状态实时变化，
          这里直接读 App 的 remoteSummaries；失败行就地重试（不等 30s 轮询）。 */}
      <SettingsGroup
        title={t("settings.backend.remoteGroup")}
        description={t("settings.backend.remoteGroupDesc")}
      />
      <div data-remote-hosts-settings="">
        {remoteHosts.length === 0 ? (
          <div className="rounded-lg bg-muted/40 px-3 py-2.5">
            <p className="text-xs font-medium">{t("settings.backend.remoteEmpty")}</p>
            <p className="mt-1 text-2xs leading-relaxed text-muted-foreground">
              {t("settings.backend.remoteEmptyDesc")}
            </p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {remoteHosts.map((item) => {
              const loading = item.loading === true || (item.ok !== true && item.ok !== false);
              const failed = item.ok === false;
              return (
                <div
                  key={item.host}
                  data-remote-host-row={item.host}
                  data-remote-host-state={loading ? "loading" : failed ? "error" : "ok"}
                  className="flex items-start gap-2 rounded-md bg-muted/50 px-2.5 py-2"
                >
                  <Server className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="truncate font-mono text-xs font-medium">{item.host}</span>
                      {loading ? (
                        <span className="flex items-center gap-1 text-2xs text-muted-foreground">
                          <Loader2 className="size-3 shrink-0 animate-spin" />
                          {t("remoteHosts.statusLoading")}
                        </span>
                      ) : failed ? (
                        <span className="flex items-center gap-1 text-2xs text-destructive/90">
                          <AlertTriangle className="size-3 shrink-0" />
                          {t("welcome.remoteFailed", {
                            host: item.host,
                            error: item.error ?? t("main.sshUnreachable"),
                          })}
                        </span>
                      ) : (
                        <span className="text-2xs text-muted-foreground">
                          {t("remoteHosts.sessionCount", { count: item.sessions?.length ?? 0 })}
                        </span>
                      )}
                    </div>
                  </div>
                  {loading ? null : (
                    <button
                      type="button"
                      onClick={() => onRetryRemote(item.host)}
                      aria-label={t("remoteHosts.refresh", { host: item.host })}
                      title={t("remoteHosts.refresh", { host: item.host })}
                      data-retry-remote-host={item.host}
                      className={cn(
                        "grid h-7 shrink-0 place-items-center rounded px-1.5 text-2xs font-medium transition-colors",
                        "hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                        failed ? "text-destructive" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {failed ? t("remoteHosts.retry") : <RefreshCw className="size-3.5" />}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onManageRemoteHosts}
            data-manage-remote-hosts=""
          >
            {t("settings.backend.manageRemoteHosts")}
          </Button>
          {remoteHosts.length === 0 ? (
            <span className="text-2xs leading-relaxed text-muted-foreground">
              {t("settings.backend.remoteEmptyDesc")}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
