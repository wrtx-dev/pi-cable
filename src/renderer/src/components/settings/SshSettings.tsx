/**
 * SSH 管理设置页（AGENTS.md §4.2、§7.6）。
 *
 * 两段：① `~/.ssh/config` 导入的主机（搜索/勾选由 App 的 RemoteHostsDialog 负责）；
 * ② 应用内自定义主机（主机地址 / 端口 / 用户 / 密码 / 私钥证书），可新增、编辑、删除。
 * 密码只经 `window.sshApi` 单向提交（不在此页回显）；连接状态复用 App 的 remoteSummaries。
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Server,
  Trash2,
} from "lucide-react";
import { ConfirmDialog } from "@renderer/components/ConfirmDialog";
import { SshConnectionDialog } from "@renderer/components/SshConnectionDialog";
import { SettingsGroup } from "@renderer/components/settings/SettingRow";
import { Button } from "@renderer/components/ui/button";
import { useSettings } from "@renderer/hooks/useSettings";
import { readableIpcError } from "@renderer/lib/pi-errors";
import { cn } from "@renderer/lib/utils";
import type { CustomSshHostView, RemoteHostSummary } from "@shared/types";

/**
 * 主机连接状态单元格：loading / ok(会话数) / error(原因)。
 *
 * @param props.summary 该主机的连接摘要（缺失按连接中处理）。
 * @param props.onRetry 重试 / 刷新回调。
 * @param props.retryLabel 重试按钮的可访问标签。
 */
function HostStatus({
  summary,
  onRetry,
  retryLabel,
}: {
  summary: RemoteHostSummary | undefined;
  onRetry?: () => void;
  retryLabel?: string;
}): JSX.Element {
  const { t } = useSettings();
  const loading = !summary || summary.loading === true || (summary.ok !== true && summary.ok !== false);
  const failed = summary?.ok === false;
  return (
    <div className="flex min-w-0 items-start gap-1.5">
      {loading ? (
        <span className="flex items-center gap-1 text-2xs text-muted-foreground">
          <Loader2 className="size-3 shrink-0 animate-spin" />
          {t("remoteHosts.statusLoading")}
        </span>
      ) : failed ? (
        <span className="flex min-w-0 items-start gap-1 text-2xs text-destructive/90">
          <AlertTriangle className="mt-0.5 size-3 shrink-0" />
          <span className="selectable min-w-0 break-words">
            {summary?.error ?? t("main.sshUnreachable")}
          </span>
        </span>
      ) : (
        <span className="text-2xs text-muted-foreground">
          {t("remoteHosts.sessionCount", { count: summary?.sessions?.length ?? 0 })}
        </span>
      )}
      {onRetry && !loading ? (
        <button
          type="button"
          onClick={onRetry}
          aria-label={retryLabel}
          title={retryLabel}
          className={cn(
            "grid h-5 shrink-0 place-items-center rounded px-1 text-2xs font-medium transition-colors",
            "hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
            failed ? "text-destructive" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {failed ? t("remoteHosts.retry") : <RefreshCw className="size-3" />}
        </button>
      ) : null}
    </div>
  );
}

/**
 * SSH 设置页。
 *
 * @param props.remoteHosts 全部已配置主机（ssh config 别名 + 自定义）的连接摘要。
 * @param props.onRetryRemote 重试 / 刷新某台主机。
 * @param props.onOpenHostImport 打开「导入远程主机」对话框（App 持有）。
 */
export function SshSettings({
  remoteHosts,
  onRetryRemote,
  onOpenHostImport,
}: {
  remoteHosts: RemoteHostSummary[];
  onRetryRemote: (host: string) => void;
  onOpenHostImport: () => void;
}): JSX.Element {
  const { settings, t } = useSettings();
  const importedLoops = settings?.remote.hosts ?? [];
  const configuredCustom = settings?.remote.customHosts ?? [];

  const [customViews, setCustomViews] = useState<CustomSshHostView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** undefined=关闭；null=新增；对象=编辑。 */
  const [editing, setEditing] = useState<CustomSshHostView | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<CustomSshHostView | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const customSignature = useMemo(
    () => JSON.stringify(configuredCustom),
    [configuredCustom],
  );

  /** 读取自定义主机的密码状态（密码本身不回传）。 */
  const refreshCustom = useCallback(async (): Promise<void> => {
    try {
      const list = await window.sshApi.list();
      setCustomViews(list);
      setLoadError(null);
    } catch (cause) {
      setCustomViews(
        configuredCustom.map((item) => ({ ...item, hasPassword: false, hasPassphrase: false })),
      );
      setLoadError(readableIpcError(cause));
    }
  }, [configuredCustom]);

  useEffect(() => {
    void refreshCustom();
  }, [refreshCustom, customSignature]);

  const summaryFor = (host: string): RemoteHostSummary | undefined =>
    remoteHosts.find((item) => item.host === host);

  /**
   * 保存后刷新列表并立刻强制重连该主机（有密码 / 新配置立刻生效）。
   *
   * @param name 保存的主机键。
   */
  const handleSaved = (name: string): void => {
    void refreshCustom();
    onRetryRemote(name);
  };

  /** 确认删除后：删资料与密码，刷新列表。 */
  const handleDelete = async (target: CustomSshHostView): Promise<void> => {
    setActionError(null);
    try {
      const result = await window.sshApi.remove(target.name);
      if (!result.ok) {
        setActionError(result.error);
        return;
      }
      await refreshCustom();
    } catch (cause) {
      setActionError(readableIpcError(cause));
    }
  };

  const views =
    customViews ??
    configuredCustom.map((item) => ({ ...item, hasPassword: false, hasPassphrase: false }));

  return (
    <div>
      <SettingsGroup title={t("settings.ssh.group")} description={t("settings.ssh.groupDesc")} />

      {/* ① ~/.ssh/config 导入的别名 */}
      <SettingsGroup title={t("settings.ssh.imported")} description={t("settings.ssh.importedDesc")} />
      <div data-ssh-imported="">
        {importedLoops.length === 0 ? (
          <div className="rounded-lg bg-muted/40 px-3 py-2.5">
            <p className="text-xs font-medium">{t("settings.ssh.importedEmpty")}</p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {importedLoops.map((host) => (
              <div
                key={host}
                data-remote-host-row={host}
                data-remote-host-state={
                  summaryFor(host)?.ok === false
                    ? "error"
                    : summaryFor(host)?.ok === true
                      ? "ok"
                      : "loading"
                }
                className="flex items-start gap-2 rounded-md bg-muted/50 px-2.5 py-2"
              >
                <Server className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-xs font-medium">{host}</div>
                  <HostStatus
                    summary={summaryFor(host)}
                    onRetry={() => onRetryRemote(host)}
                    retryLabel={t("remoteHosts.refresh", { host })}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="mt-2">
          <Button type="button" variant="outline" size="sm" onClick={onOpenHostImport} data-manage-remote-hosts="">
            {t("settings.ssh.manageImported")}
          </Button>
        </div>
      </div>

      {/* ② 应用内自定义主机 */}
      <SettingsGroup title={t("settings.ssh.custom")} description={t("settings.ssh.customDesc")} />
      <div data-ssh-custom="">
        {loadError ? (
          <p role="alert" className="mb-2 text-2xs text-destructive selectable">
            {loadError}
          </p>
        ) : null}
        {actionError ? (
          <p role="alert" className="mb-2 text-2xs text-destructive selectable">
            {actionError}
          </p>
        ) : null}
        {views.length === 0 ? (
          <div className="rounded-lg bg-muted/40 px-3 py-2.5">
            <p className="text-xs font-medium">{t("settings.ssh.customEmpty")}</p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {views.map((profile) => {
              const summary = summaryFor(profile.name);
              const address = `${profile.username ? `${profile.username}@` : ""}${profile.hostname}${
                profile.port !== undefined ? `:${profile.port}` : ""
              }`;
              return (
                <div
                  key={profile.name}
                  data-custom-ssh-row={profile.name}
                  data-custom-ssh-state={
                    summary?.ok === false ? "error" : summary?.ok === true ? "ok" : "loading"
                  }
                  className="flex items-start gap-2 rounded-md bg-muted/50 px-2.5 py-2"
                >
                  <Server className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="truncate font-mono text-xs font-medium">{profile.name}</span>
                      <span className="rounded bg-accent px-1 text-[9px] font-medium text-muted-foreground">
                        {t("settings.ssh.customBadge")}
                      </span>
                      <span className="truncate font-mono text-2xs text-muted-foreground">
                        {address}
                      </span>
                    </div>
                    <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-muted-foreground">
                      <span>
                        {profile.hasPassword
                          ? t("settings.ssh.passwordSaved")
                          : t("settings.ssh.passwordNone")}
                      </span>
                      <span>
                        {profile.hasPassphrase
                          ? t("settings.ssh.passphraseSaved")
                          : t("settings.ssh.passphraseNone")}
                      </span>
                      {profile.identityFile ? (
                        <span className="min-w-0 truncate font-mono" title={profile.identityFile}>
                          {profile.identityFile}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1">
                      <HostStatus
                        summary={summary}
                        onRetry={() => onRetryRemote(profile.name)}
                        retryLabel={t("remoteHosts.refresh", { host: profile.name })}
                      />
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => setEditing(profile)}
                      aria-label={`${t("settings.ssh.edit")} ${profile.name}`}
                      title={t("settings.ssh.edit")}
                      data-custom-ssh-edit={profile.name}
                      className="grid size-7 place-items-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      <Pencil className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleting(profile)}
                      aria-label={`${t("settings.ssh.delete")} ${profile.name}`}
                      title={t("settings.ssh.delete")}
                      data-custom-ssh-delete={profile.name}
                      className="grid size-7 place-items-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-destructive focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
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
            onClick={() => setEditing(null)}
            data-add-custom-ssh=""
          >
            <Plus className="size-3.5" />
            {t("settings.ssh.addCustom")}
          </Button>
        </div>
      </div>

      {editing !== undefined ? (
        <SshConnectionDialog
          initial={editing}
          onOpenChange={(open) => {
            if (!open) setEditing(undefined);
          }}
          onSaved={handleSaved}
        />
      ) : null}

      <ConfirmDialog
        open={deleting !== null}
        title={t("settings.ssh.deleteTitle")}
        description={
          deleting ? t("settings.ssh.deleteDesc", { name: deleting.name }) : ""
        }
        confirmLabel={t("settings.ssh.deleteConfirm")}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        onConfirm={() => {
          const target = deleting;
          setDeleting(null);
          if (target) void handleDelete(target);
        }}
      />
    </div>
  );
}
