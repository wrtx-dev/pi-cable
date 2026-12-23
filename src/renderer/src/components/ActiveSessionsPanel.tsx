/**
 * 侧边栏「活动会话」快捷面板（AGENTS.md §7.7）。
 *
 * 解决多运行时（本机 + 多台远程主机）并行时的定位痛点：活动会话可能藏在
 * 折叠的机器分区或工作区分组里。本面板固定在侧边栏列表上方，把所有
 * 「运行中 / 当前活动」的会话平铺出来（带主机与 workspace 标识），点一下直接
 * `activate(runtimeId)` 切过去 —— 不依赖对应主机的会话列表是否已加载。
 *
 * 只在至少 2 条活动会话时由 `Sidebar` 渲染（只有一个当前空闲会话时不占位）。
 */

import { useSettings } from "@renderer/hooks/useSettings";
import { sessionLabel } from "@renderer/components/SessionItem";
import { baseName, cn } from "@renderer/lib/utils";
import type { RemoteHostSummary, RuntimeInfo, SessionSummary } from "@shared/types";

/**
 * 找到某个运行时对应的会话摘要（优先精确路径，其次按文件名兜底符号链接差异）。
 *
 * @param runtime 运行时描述。
 * @param sessions 本机会话列表。
 * @param remoteHosts 远程主机摘要列表。
 * @returns 匹配的会话摘要；尚未落盘的新会话返回 undefined。
 */
function findSession(
  runtime: RuntimeInfo,
  sessions: SessionSummary[],
  remoteHosts: RemoteHostSummary[],
): SessionSummary | undefined {
  if (!runtime.sessionFile) return undefined;
  const list = runtime.host
    ? remoteHosts.find((item) => item.host === runtime.host)?.sessions ?? []
    : sessions;
  const exact = list.find((item) => item.path === runtime.sessionFile);
  if (exact) return exact;
  const file = baseName(runtime.sessionFile);
  return list.find((item) => baseName(item.path) === file);
}

/**
 * 工作区显示名：家目录显示 `~`，其余取末段目录名。
 *
 * @param workspace 工作区绝对路径。
 * @param homeDir 本机家目录；远程不传（家目录未知）。
 * @returns 单行短名。
 */
function workspaceShortName(workspace: string, homeDir: string | undefined): string {
  if (homeDir && workspace === homeDir) return "~";
  return baseName(workspace) || workspace;
}

/**
 * 活动会话快捷面板。
 *
 * @param props.items 已由 `selectActiveRuntimes` 排序的活动会话。
 * @param props.activeRuntimeId 当前活动运行时 id。
 * @param props.sessions 本机会话摘要（用来取会话显示名）。
 * @param props.remoteHosts 远程主机摘要（用来取远程会话显示名）。
 * @param props.homeDir 本机家目录（仅用于 workspace 显示名）。
 * @param props.multiMachine 是否存在多台机器（决定是否显示主机徽标）。
 * @param props.onSelect 切换到某个运行时。
 */
export function ActiveSessionsPanel({
  items,
  activeRuntimeId,
  sessions,
  remoteHosts,
  homeDir,
  multiMachine,
  onSelect,
}: {
  items: RuntimeInfo[];
  activeRuntimeId: string | undefined;
  sessions: SessionSummary[];
  remoteHosts: RemoteHostSummary[];
  homeDir: string | undefined;
  multiMachine: boolean;
  onSelect: (runtimeId: string) => void;
}): JSX.Element {
  const { t, language } = useSettings();

  return (
    <div
      data-active-sessions-panel=""
      role="region"
      className="mx-1.5 mb-1.5 rounded-md bg-muted/60 p-1"
      aria-label={t("sidebar.activeSessions")}
    >
      <div className="flex items-center justify-between px-1 pb-0.5 pt-0.5">
        <span className="text-2xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          {t("sidebar.activeSessions")}
        </span>
        <span className="font-mono text-2xs tabular-nums text-muted-foreground/60">
          {items.length}
        </span>
      </div>

      {/* 多条活动会话时内部滚动，避免把侧边栏列表挤没。 */}
      <div className="max-h-36 space-y-0.5 overflow-y-auto">
        {items.map((runtime) => {
          const active = runtime.id === activeRuntimeId;
          const session = findSession(runtime, sessions, remoteHosts);
          const label = session
            ? sessionLabel(session, t, language)
            : runtime.title?.trim() || t("sidebar.newSessionBadge");
          const hostLabel = runtime.host ?? t("sidebar.localHost");
          const workspaceName = workspaceShortName(runtime.workspace, runtime.host ? undefined : homeDir);
          const detail = `${hostLabel} · ${runtime.workspace}`;
          return (
            <button
              key={runtime.id}
              type="button"
              onClick={() => onSelect(runtime.id)}
              aria-current={active ? "page" : undefined}
              data-active-session={runtime.id}
              data-active-session-current={active ? "" : undefined}
              title={`${detail}\n${session?.path ?? runtime.sessionFile ?? label}`}
              className={cn(
                "relative flex w-full min-w-0 items-start gap-2 rounded-md py-1.5 pl-2 pr-1.5 text-left transition-colors",
                "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                active
                  ? "bg-accent text-accent-foreground before:absolute before:left-0.5 before:top-1.5 before:bottom-1.5 before:w-[2px] before:rounded-full before:bg-foreground/70"
                  : "hover:bg-accent",
              )}
            >
              <span
                className={cn(
                  "mt-1.5 size-1.5 shrink-0 rounded-full",
                  runtime.busy ? "bg-emerald-500" : "bg-foreground/60",
                )}
                title={runtime.busy ? t("sidebar.runningHint") : undefined}
              />
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-1">
                  {multiMachine ? (
                    <span className="max-w-20 shrink-0 truncate rounded bg-muted px-1 font-mono text-2xs leading-tight text-muted-foreground">
                      {hostLabel}
                    </span>
                  ) : null}
                  <span
                    className={cn(
                      "min-w-0 truncate text-xs leading-snug",
                      active ? "font-medium text-foreground" : "text-foreground/90",
                    )}
                  >
                    {label}
                  </span>
                </span>
                <span className="t-meta mt-0.5 flex min-w-0 items-center gap-1">
                  <span className="truncate">{workspaceName}</span>
                  {runtime.busy ? (
                    <span className="shrink-0 text-emerald-600 dark:text-emerald-400">
                      {t("sidebar.runningHint")}
                    </span>
                  ) : null}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
