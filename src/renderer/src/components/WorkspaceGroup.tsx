/**
 * 一个 workspace 的折叠分组（AGENTS.md §7.7）。
 *
 * 组标题承载：目录名、会话数、折叠箭头、以及当前 workspace 的强调态。
 * 点击标题只切换折叠，不切换会话 —— 用户点标题多半是想收起这一组。
 */

import { ChevronRight, Folder, Plus } from "lucide-react";
import { SessionItem } from "@renderer/components/SessionItem";
import { Tooltip } from "@renderer/components/ui/tooltip";
import { useSettings } from "@renderer/hooks/useSettings";
import { UNKNOWN_WORKSPACE } from "@renderer/lib/session-groups";
import { cn } from "@renderer/lib/utils";
import type { WorkspaceGroup as WorkspaceGroupModel } from "@renderer/lib/session-groups";

/**
 * Workspace 分组。
 *
 * @param props.group 分组数据。
 * @param props.open 是否展开。
 * @param props.currentSessionFile 当前会话文件路径，用于组内高亮。
 * @param props.onToggle 切换折叠。
 * @param props.onNewSession 在该工作区新建会话（组标题右侧的 +）。
 * @param props.busy 正在切换 workspace 时禁用入口。
 * @param props.newSessionPending 当前 workspace 有一条尚未落盘的新会话（组内占位）。
 * @param props.currentAnchor 是否当前分组（供侧边栏滚动定位）。
 * @param props.onSelectSession 选中会话。
 * @param props.onRenameCurrent 重命名当前会话（只有当前会话可改名）。
 * @param props.onCopyPath 复制会话文件路径。
 */
export function WorkspaceGroup({
  group,
  open,
  currentSessionFile,
  onToggle,
  onNewSession,
  busy,
  newSessionPending,
  currentAnchor,
  onSelectSession,
  onRenameCurrent,
  onCopyPath,
  running,
  onCloseRuntime,
}: {
  group: WorkspaceGroupModel;
  open: boolean;
  currentSessionFile: string | undefined;
  onToggle: () => void;
  onNewSession: () => void;
  /** 正在切换 / 启动运行时：此时不允许再新建，避免并发启动。 */
  busy: boolean;
  /** 该组是否当前 workspace 且有「尚未落盘的新会话」，用于组内占位。 */
  newSessionPending: boolean;
  /** 是否当前分组：侧边栏据此把它滚进可视区（`data-current-workspace`）。 */
  currentAnchor: boolean;
  onSelectSession: (path: string) => void;
  onRenameCurrent: () => void;
  onCopyPath: (path: string) => void;
  /** 正在运行的会话文件集合。 */
  running: Set<string>;
  /** 结束某个会话的运行。 */
  onCloseRuntime: (path: string) => void;
}): JSX.Element {
  const { t } = useSettings();
  return (
    <div
      className={cn(
        "rounded-md",
        // 组之间一条极细分隔线：列表再长也能一眼看出「换项目了」。
        "border-t border-border/60 first:border-t-0 pt-1 first:pt-0",
        group.isCurrent && "bg-accent/30",
      )}
      data-current-workspace={currentAnchor ? "" : undefined}
    >
      {/* 头部拆成两个按钮：折叠区 + 右侧「新建会话」。
          不能把 + 套进折叠按钮里 —— 嵌套 <button> 是非法 DOM，点击也会互相吞事件。 */}
      <div className="flex items-center gap-1">
        <Tooltip
          label={group.fullPath || t("sidebar.unknownWorkspace")}
          side="top"
          align="start"
          wrap
          className="min-w-0 flex-1"
        >
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 py-1.5 text-left transition-colors hover:bg-accent/50"
          >
            <ChevronRight
              className={cn(
                "size-3 shrink-0 text-muted-foreground transition-transform",
                open && "rotate-90",
              )}
            />
            <Folder className="size-3 shrink-0 text-muted-foreground" />

            {/* 当前 workspace 用更实的字重强调，但不改色，保持克制。 */}
            <span
              className={cn(
                "t-label min-w-0 flex-1 truncate text-xs tracking-wide",
                group.isCurrent ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {group.label === UNKNOWN_WORKSPACE ? t("sidebar.unknownWorkspace") : group.label}
            </span>

            <span className="shrink-0 rounded border border-border/70 px-1 font-mono text-2xs text-muted-foreground">
              {group.sessions.length}
            </span>
          </button>
        </Tooltip>

        {/* 历史工作区的新建会话入口：图标 + tooltip（§7.7）。
            未知 workspace（没有绝对路径）不能开会话，直接不渲染该入口。 */}
        {group.fullPath === "" ? null : (
          <Tooltip
            label={t("sidebar.newSessionInWorkspace")}
            side="top"
            align="end"
            className="shrink-0"
          >
            <button
              type="button"
              onClick={onNewSession}
              disabled={busy}
              aria-label={t("sidebar.newSessionInWorkspace")}
              className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent"
              data-new-session-in-workspace=""
            >
              <Plus className="size-3.5" />
            </button>
          </Tooltip>
        )}
      </div>

      {open ? (
        <div className="pb-1">
          {/* 尚未落盘的新会话：放在当前组顶部，避免用户以为没新建成功（§7.7）。 */}
          {newSessionPending ? (
            <div className="ml-4 flex items-center gap-2 rounded-md bg-accent/60 py-1.5 pl-2 pr-2 text-xs">
              <span className="size-1.5 shrink-0 rounded-full bg-foreground" />
              <span className="truncate">{t("sidebar.newSessionBadge")}</span>
            </div>
          ) : null}

          {group.sessions.map((session) => (
            <SessionItem
              key={session.path}
              session={session}
              active={session.path === currentSessionFile}
              onSelect={() => onSelectSession(session.path)}
              // 只有当前会话能被 Pi 重命名（set_session_name 作用于已加载会话）。
              onRename={session.path === currentSessionFile ? onRenameCurrent : undefined}
              onCopyPath={() => onCopyPath(session.path)}
              running={running.has(session.path.slice(session.path.lastIndexOf("/") + 1))}
              onCloseRuntime={() => onCloseRuntime(session.path)}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
