/**
 * 远程主机选择对话框（AGENTS.md §4.2、§7.7）。
 *
 * ssh 配置里常有一堆内部地址、跳板机与临时主机，全量列进侧栏既吵又会在
 * 启动时对每台都发起连接探测。因此**由用户显式勾选要导入哪些主机**，
 * 选择结果写进本应用自己的 `config.json`（§9.2），下次启动照旧。
 */

import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Button } from "@renderer/components/ui/button";
import { Input } from "@renderer/components/ui/input";
import { useSettings } from "@renderer/hooks/useSettings";

/**
 * 主机选择对话框。
 *
 * @param props.open 是否打开。
 * @param props.hosts `~/.ssh/config` 里的全部别名；`null` 表示还在读取。
 * @param props.selected 当前已导入的主机。
 * @param props.error 读取 ssh 配置失败时的原因。
 * @param props.onOpenChange 开关变化。
 * @param props.onSave 保存新的选择（空数组表示一台都不要）。
 */
export function RemoteHostsDialog({
  open,
  hosts,
  selected,
  error,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  hosts: string[] | null;
  selected: string[];
  error: string | null;
  onOpenChange: (open: boolean) => void;
  onSave: (hosts: string[]) => Promise<void>;
}): JSX.Element {
  const { t } = useSettings();
  const [draft, setDraft] = useState<string[]>(selected);
  const [busy, setBusy] = useState(false);
  /** 搜索词：主机多时（ssh config 常几十项）只按别名子串过滤。 */
  const [query, setQuery] = useState("");

  // 每次打开都以「当前配置」为准：上一次未保存的勾选与搜索词不应留下来
  // （与压缩框同规则）。
  useEffect(() => {
    if (!open) return;
    setDraft(selected);
    setBusy(false);
    setQuery("");
  }, [open, selected]);

  /**
   * 切换某台主机的勾选状态。
   *
   * 已导入但已从 ssh 配置里消失的主机也要能取消勾选，因此这里不依赖 `hosts` 内容，
   * 直接按别名增删。
   *
   * @param host 主机别名。
   */
  const toggle = (host: string): void => {
    setDraft((previous) =>
      previous.includes(host) ? previous.filter((item) => item !== host) : [...previous, host],
    );
  };

  // 展示集合 = ssh 配置里的主机 + 已导入但配置里已不存在的（后者标灰，提示失效）。
  const all = [...(hosts ?? []), ...draft.filter((host) => !(hosts ?? []).includes(host))];
  const keyword = query.trim().toLowerCase();
  const visible = keyword === ""
    ? all
    : all.filter((host) => host.toLowerCase().includes(keyword));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogTitle>{t("remoteHosts.title")}</DialogTitle>
        <DialogDescription>{t("remoteHosts.hint")}</DialogDescription>

        <div className="mt-3 flex items-center gap-2">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("remoteHosts.searchPlaceholder")}
            aria-label={t("remoteHosts.searchPlaceholder")}
            spellCheck={false}
            className="h-8 flex-1 font-mono text-xs"
            data-remote-hosts-search=""
          />
          <span className="shrink-0 text-2xs text-muted-foreground" data-remote-hosts-selected="">
            {t("remoteHosts.selectedCount", { count: draft.length })}
          </span>
        </div>

        <div className="mt-2 max-h-64 overflow-y-auto rounded-md bg-muted/40 p-1">
          {error ? (
            <p className="px-2 py-3 text-2xs leading-relaxed text-destructive selectable">{error}</p>
          ) : hosts === null ? (
            <p className="px-2 py-3 text-2xs text-muted-foreground">{t("remoteHosts.reading")}</p>
          ) : all.length === 0 ? (
            <p className="px-2 py-3 text-2xs leading-relaxed text-muted-foreground">
              {t("remoteHosts.empty")}
            </p>
          ) : visible.length === 0 ? (
            <p className="px-2 py-3 text-2xs leading-relaxed text-muted-foreground">
              {t("remoteHosts.noMatch")}
            </p>
          ) : (
            visible.map((host) => {
              const missing = !(hosts ?? []).includes(host);
              return (
                <label
                  key={host}
                  className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-accent"
                >
                  <input
                    type="checkbox"
                    className="size-3.5 accent-[hsl(var(--primary))]"
                    checked={draft.includes(host)}
                    onChange={() => toggle(host)}
                  />
                  <span className="min-w-0 flex-1 truncate font-mono text-xs">{host}</span>
                  {missing ? (
                    <span className="shrink-0 text-2xs text-destructive/80">
                      {t("remoteHosts.missing")}
                    </span>
                  ) : null}
                </label>
              );
            })
          )}
        </div>

        <div className="mt-3 flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>
            {t("common.cancel")}
          </Button>
          <Button
            size="sm"
            disabled={busy || hosts === null}
            onClick={() => {
              setBusy(true);
              void onSave(draft)
                .catch(() => undefined) // 保存失败由配置层的错误横幅提示，这里只负责关闭
                .finally(() => {
                  setBusy(false);
                  onOpenChange(false);
                });
            }}
          >
            {t("remoteHosts.save")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
