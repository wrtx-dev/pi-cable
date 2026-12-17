/**
 * 自定义 SSH 主机编辑对话框（AGENTS.md §4.2、§7.6）。
 *
 * 用于 `~/.ssh/config` 之外的主机：名称、地址、端口、用户、密码与私钥/证书。
 * 密码只单向提交给主进程加密存储，界面从不回读；编辑时留空表示保持原密码。
 */

import { useState } from "react";
import { FolderOpen, Loader2 } from "lucide-react";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Input } from "@renderer/components/ui/input";
import { useSettings } from "@renderer/hooks/useSettings";
import { readableIpcError } from "@renderer/lib/pi-errors";
import { cn } from "@renderer/lib/utils";
import type { CustomSshHost, CustomSshHostView } from "@shared/types";

/**
 * 自定义 SSH 主机对话框（打开时挂载，关闭即卸载，状态自然重置）。
 *
 * @param props.initial 编辑对象；null 表示新建。
 * @param props.onOpenChange 开关变化。
 * @param props.onSaved 保存成功后回调（参数是主机键，用于触发连接刷新）。
 */
export function SshConnectionDialog({
  initial,
  onOpenChange,
  onSaved,
}: {
  initial: CustomSshHostView | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (name: string) => void;
}): JSX.Element {
  const { t } = useSettings();
  const editing = initial !== null;
  const hadPassword = initial?.hasPassword === true;

  const [name, setName] = useState(initial?.name ?? "");
  const [hostname, setHostname] = useState(initial?.hostname ?? "");
  const [port, setPort] = useState(initial?.port !== undefined ? String(initial.port) : "");
  const [username, setUsername] = useState(initial?.username ?? "");
  const [identityFile, setIdentityFile] = useState(initial?.identityFile ?? "");
  const [password, setPassword] = useState("");
  const [clearPassword, setClearPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  /** 打开文件选择器挑选私钥 / 证书。 */
  const pickIdentity = async (): Promise<void> => {
    if (picking || busy) return;
    setPicking(true);
    setError(null);
    try {
      const picked = await window.sshApi.pickIdentityFile();
      if (picked) setIdentityFile(picked);
    } catch (cause) {
      setError(readableIpcError(cause));
    } finally {
      setPicking(false);
    }
  };

  /** 提交保存（校验在主进程；失败就地显示可读原因）。 */
  const submit = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const profile: CustomSshHost = {
        name: name.trim(),
        hostname: hostname.trim(),
      };
      const portTrimmed = port.trim();
      if (portTrimmed !== "") profile.port = Number(portTrimmed);
      if (username.trim() !== "") profile.username = username.trim();
      if (identityFile.trim() !== "") profile.identityFile = identityFile.trim();

      let passwordChange: string | null | undefined;
      if (editing && hadPassword && clearPassword) {
        passwordChange = null;
      } else if (password !== "") {
        passwordChange = password;
      }

      const result = await window.sshApi.save({
        profile,
        password: passwordChange,
        editing,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onSaved(result.name);
      onOpenChange(false);
    } catch (cause) {
      setError(readableIpcError(cause));
    } finally {
      setBusy(false);
    }
  };

  const canSubmit =
    name.trim() !== "" && hostname.trim() !== "" && !busy && !picking;

  return (
    <Dialog open onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-lg" closeLabel={t("common.close")} data-ssh-connection-dialog="">
        <DialogTitle className="text-sm">
          {editing ? t("sshConn.titleEdit") : t("sshConn.titleNew")}
        </DialogTitle>
        <DialogDescription className="mt-1 text-2xs leading-relaxed">
          {t("sshConn.desc")}
        </DialogDescription>

        <form
          className="mt-3 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
            <label htmlFor="ssh-conn-name" className="text-2xs text-muted-foreground">
              {t("sshConn.name")}
            </label>
            <div className="min-w-0">
              <Input
                id="ssh-conn-name"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setError(null);
                }}
                placeholder={t("sshConn.namePlaceholder")}
                disabled={editing || busy}
                spellCheck={false}
                className="h-8 font-mono text-xs"
                autoFocus={!editing}
                data-ssh-name=""
              />
              <p className="mt-1 text-2xs text-muted-foreground">{t("sshConn.nameDesc")}</p>
            </div>

            <label htmlFor="ssh-conn-hostname" className="text-2xs text-muted-foreground">
              {t("sshConn.hostname")}
            </label>
            <Input
              id="ssh-conn-hostname"
              value={hostname}
              onChange={(event) => {
                setHostname(event.target.value);
                setError(null);
              }}
              placeholder={t("sshConn.hostnamePlaceholder")}
              disabled={busy}
              spellCheck={false}
              className="h-8 font-mono text-xs"
              data-ssh-hostname=""
            />

            <label htmlFor="ssh-conn-port" className="text-2xs text-muted-foreground">
              {t("sshConn.port")}
            </label>
            <Input
              id="ssh-conn-port"
              value={port}
              onChange={(event) => {
                setPort(event.target.value);
                setError(null);
              }}
              placeholder={t("sshConn.portPlaceholder")}
              disabled={busy}
              inputMode="numeric"
              className="h-8 w-24 font-mono text-xs"
              data-ssh-port=""
            />

            <label htmlFor="ssh-conn-username" className="text-2xs text-muted-foreground">
              {t("sshConn.username")}
            </label>
            <Input
              id="ssh-conn-username"
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                setError(null);
              }}
              placeholder={t("sshConn.usernamePlaceholder")}
              disabled={busy}
              spellCheck={false}
              className="h-8 font-mono text-xs"
              data-ssh-username=""
            />

            <label htmlFor="ssh-conn-password" className="text-2xs text-muted-foreground">
              {t("sshConn.password")}
            </label>
            <div className="min-w-0 space-y-1">
              <Input
                id="ssh-conn-password"
                type="password"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  setError(null);
                }}
                placeholder={
                  editing
                    ? hadPassword
                      ? t("sshConn.passwordPlaceholderEdit")
                      : t("sshConn.passwordPlaceholderNone")
                    : t("sshConn.passwordPlaceholderNew")
                }
                disabled={busy || (editing && hadPassword && clearPassword)}
                autoComplete="new-password"
                className="h-8 text-xs"
                data-ssh-password=""
              />
              {editing && hadPassword ? (
                <label className="flex cursor-pointer items-center gap-1.5 text-2xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={clearPassword}
                    onChange={(event) => {
                      setClearPassword(event.target.checked);
                      if (event.target.checked) setPassword("");
                      setError(null);
                    }}
                    disabled={busy}
                    className="size-3 accent-[hsl(var(--primary))]"
                    data-ssh-clear-password=""
                  />
                  {t("sshConn.clearPassword")}
                </label>
              ) : null}
              <p className="text-2xs leading-relaxed text-muted-foreground">
                {t("sshConn.passwordHint")}
              </p>
            </div>

            <label htmlFor="ssh-conn-identity" className="text-2xs text-muted-foreground">
              {t("sshConn.identityFile")}
            </label>
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5">
                <Input
                  id="ssh-conn-identity"
                  value={identityFile}
                  onChange={(event) => {
                    setIdentityFile(event.target.value);
                    setError(null);
                  }}
                  placeholder={t("sshConn.identityFilePlaceholder")}
                  disabled={busy}
                  spellCheck={false}
                  className="h-8 min-w-0 flex-1 font-mono text-xs"
                  data-ssh-identity=""
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void pickIdentity()}
                  disabled={busy || picking}
                  className="h-8 shrink-0 gap-1 px-2 text-2xs"
                  data-ssh-pick-identity=""
                >
                  {picking ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <FolderOpen className="size-3.5" />
                  )}
                  {t("sshConn.pickIdentity")}
                </Button>
              </div>
              <p className="text-2xs leading-relaxed text-muted-foreground">
                {t("sshConn.identityDesc")}
              </p>
            </div>
          </div>

          {error ? (
            <p
              role="alert"
              className="selectable rounded-md bg-destructive/5 px-2.5 py-2 text-2xs leading-relaxed text-destructive"
              data-ssh-error=""
            >
              {error}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={busy}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={!canSubmit}
              className={cn(!canSubmit && "opacity-60")}
              data-ssh-save=""
            >
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {busy ? t("sshConn.saving") : t("sshConn.save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
