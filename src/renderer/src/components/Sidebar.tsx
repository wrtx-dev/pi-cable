/**
 * 侧边栏：会话列表与新建（AGENTS.md §7.7）。
 *
 * 列表按 workspace 分组：当前 workspace 置顶并自动展开，
 * 其余默认折叠。折叠状态是纯 UI 偏好，存在 localStorage（符合 §9.2 的允许范围）。
 */

import { ChevronDown, FolderPlus, FolderTree, History, Pencil, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { WorkspaceGroup } from "@renderer/components/WorkspaceGroup";
import { Button } from "@renderer/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@renderer/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Input } from "@renderer/components/ui/input";
import { useSettings } from "@renderer/hooks/useSettings";
import { groupByWorkspace, summarizeGroups } from "@renderer/lib/session-groups";
import type { SessionState, SessionSummary } from "@shared/types";

/** 折叠状态在 localStorage 中的键名（纯 UI 偏好，不属于业务配置）。 */
const COLLAPSE_KEY = "pi-gui-workspace-collapsed";

/**
 * 读取已保存的折叠集合。
 *
 * @returns 已折叠的 workspace 路径集合；损坏时返回空集。
 */
function readCollapsed(): Set<string> {
  try {
    const raw = localStorage.getItem(COLLAPSE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : []);
  } catch {
    return new Set();
  }
}

/**
 * 侧边栏。
 *
 * @param props.sessions 全部历史会话。
 * @param props.session 当前会话状态。
 * @param props.workspace 当前 workspace 绝对路径。
 * @param props.homeDir 家目录，用于分组名缩写与消歧。
 * @param props.onNew 在当前项目新建会话。
 * @param props.onSwitch 切换会话。
 * @param props.onRename 重命名当前会话。
 * @param props.onPickWorkspace 打开目录选择器，在选定目录新建会话（§7.10）。
 * @param props.onNewInWorkspace 在指定历史项目新建会话（§7.10）。
 * @param props.busy 正在切换 workspace 时禁用入口。
 */
export function Sidebar({
  sessions,
  session,
  workspace,
  homeDir,
  onNew,
  onSwitch,
  onRename,
  onPickWorkspace,
  onNewInWorkspace,
  running,
  onCloseRuntime,
  busy,
}: {
  sessions: SessionSummary[];
  session: SessionState | null;
  workspace: string | undefined;
  homeDir: string | undefined;
  onNew: () => Promise<void>;
  onSwitch: (path: string) => Promise<void>;
  onRename: (name: string) => Promise<boolean>;
  onPickWorkspace: () => Promise<void>;
  onNewInWorkspace: (path: string) => Promise<void>;
  /** 正在运行的会话（会话文件路径集合），用于圆点标记与「结束运行」。 */
  running: Set<string>;
  /** 结束某个会话的运行（先确认再中止）。 */
  onCloseRuntime: (path: string) => void;
  busy: boolean;
}): JSX.Element {
  const { t } = useSettings();
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(() => readCollapsed());

  // 折叠状态持久化：纯 UI 偏好，允许放 localStorage（§7.7）。
  useEffect(() => {
    localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...collapsed]));
  }, [collapsed]);

  const currentSessionFile = session?.sessionFile;

  const groups = useMemo(
    () => groupByWorkspace(sessions, currentSessionFile, homeDir, workspace),
    [sessions, currentSessionFile, homeDir, workspace],
  );

  const { sessionCount } = summarizeGroups(groups);

  /** 「在其他项目新建」的候选：排除当前 workspace，避免选到自己。 */
  const workspaceGroups = useMemo(
    () => groups.filter((group) => group.fullPath !== "" && group.fullPath !== workspace),
    [groups, workspace],
  );

  /**
   * 判断某组是否展开。
   *
   * 当前 workspace 强制展开：否则用户切到别的组时，
   * 自己正在工作的项目会消失，很容易迷路。
   *
   * @param key 分组键。
   * @param isCurrent 该组是否包含当前会话。
   * @returns 是否展开。
   */
  const isOpen = (key: string, isCurrent: boolean): boolean =>
    isCurrent ? true : !collapsed.has(key);

  /**
   * 切换分组折叠。
   *
   * @param key 分组键。
   */
  const toggleGroup = (key: string): void => {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  /**
   * 打开重命名对话框并预填当前名称。
   */
  const openRename = (): void => {
    setDraftName(session?.sessionName ?? "");
    setRenaming(true);
  };

  /**
   * 提交重命名。
   */
  const submitRename = async (): Promise<void> => {
    // 失败时保持对话框打开，用户可直接改一版再试。
    const ok = await onRename(draftName);
    if (ok) setRenaming(false);
  };

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-border bg-background">
      <div className="px-3 py-2">
        {/*
          「新建会话」必须展开菜单而不是直接开会话（§7.10）：
          否则用户永远不会发现「在其他项目新建」与「新建项目文件夹」两条路。
        */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="secondary"
              size="sm"
              className="w-full justify-between"
              disabled={busy}
            >
              <span className="flex items-center gap-2">
                <Plus className="size-3.5" />
                {t("sidebar.newSession")}
              </span>
              <ChevronDown className="size-3.5 opacity-60" />
            </Button>
          </DropdownMenuTrigger>

          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuLabel>{t("sidebar.newSessionInCurrent")}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => void onNew()}>
              <FolderTree className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">
                {workspace ? workspace.split("/").pop() || workspace : t("sidebar.noProjects")}
              </span>
            </DropdownMenuItem>

            <DropdownMenuSeparator />

            {/* 其他项目：按 workspace 去重后列出，排除当前项目 */}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger disabled={workspaceGroups.length === 0}>
                <History className="size-3.5 shrink-0" />
                {t("sidebar.newSessionInOther")}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-72 w-64 overflow-y-auto">
                {workspaceGroups.length === 0 ? (
                  <div className="px-2 py-1.5 text-2xs text-muted-foreground">
                    {t("sidebar.noOtherProjects")}
                  </div>
                ) : (
                  workspaceGroups.map((group) => (
                    <DropdownMenuItem
                      key={group.key}
                      onSelect={() => void onNewInWorkspace(group.fullPath)}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs">{group.label}</span>
                        <span className="block truncate font-mono text-2xs text-muted-foreground">
                          {group.fullPath}
                        </span>
                      </span>
                    </DropdownMenuItem>
                  ))
                )}
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            <DropdownMenuItem onSelect={() => void onPickWorkspace()}>
              <FolderPlus className="size-3.5 shrink-0" />
              {t("sidebar.newSessionInNewFolder")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {groups.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs leading-relaxed text-muted-foreground">
            {t("sidebar.emptyTitle")}
            <br />
            {t("sidebar.emptyHint")}
          </p>
        ) : (
          <div className="space-y-0.5">
            {/* 尚未落盘的新会话：挂在当前 workspace 组上方，避免用户以为没新建成功。 */}
            {!currentSessionFile && workspace ? (
              <div className="flex items-center gap-2 rounded-md bg-accent/60 py-1.5 pl-6 pr-2 text-xs">
                <span className="size-1.5 shrink-0 rounded-full bg-foreground" />
                <span className="truncate">{t("sidebar.newSessionBadge")}</span>
              </div>
            ) : null}

            {groups.map((group) => (
              <WorkspaceGroup
                key={group.key}
                group={group}
                open={isOpen(group.key, group.isCurrent)}
                currentSessionFile={currentSessionFile}
                onToggle={() => toggleGroup(group.key)}
                onSelectSession={(path) => void onSwitch(path)}
                onRenameCurrent={openRename}
                onCopyPath={(path) => void navigator.clipboard.writeText(path).catch(() => undefined)}
                running={running}
                onCloseRuntime={onCloseRuntime}
              />
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 border-t border-border px-2 py-2">
        <Button
          variant="ghost"
          size="sm"
          className="flex-1 justify-start text-xs text-muted-foreground"
          onClick={openRename}
          disabled={!session}
        >
          <Pencil className="size-3.5" />
          {t("sidebar.rename")}
        </Button>
        <span className="shrink-0 font-mono text-2xs text-muted-foreground/60">
          {sessionCount}
        </span>
      </div>

      <Dialog open={renaming} onOpenChange={setRenaming}>
        <DialogContent closeLabel={t("common.close")}>
          <DialogTitle>{t("sidebar.renameTitle")}</DialogTitle>
          <DialogDescription>{t("sidebar.renameDesc")}</DialogDescription>

          <form
            className="mt-4 space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void submitRename();
            }}
          >
            <Input
              autoFocus
              value={draftName}
              onChange={(event) => setDraftName(event.target.value)}
              placeholder={t("sidebar.renamePlaceholder")}
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setRenaming(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" size="sm" disabled={draftName.trim() === ""}>
                {t("common.save")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </aside>
  );
}
