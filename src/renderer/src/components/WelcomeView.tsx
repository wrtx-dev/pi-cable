/**
 * 启动欢迎页（AGENTS.md §7.10.1）。
 *
 * 出现时机：**每次启动都没有活动运行时**（以及用户「结束运行」掉最后一个会话之后）。
 * 页面只给三个显式入口，不替用户做决定：
 * 1. 继续上次会话 —— 全局最近活动过的那条（含远程主机上的会话）；
 * 2. 最近工作区卡片 —— 本机与已导入远程主机混排，点一张直接载入该工作区最新的会话；
 * 3. 新建工作区 —— 可选择本机或已导入远程主机，在目标目录里开一个新会话。
 *
 * 为什么不自动载入上次会话：启动时静默恢复会让人以为昨天那轮还在跑，
 * 也可能在一个他并没选过的目录里起进程（§7.10 的 workspace 决议规则）。
 * 没有历史会话时，主入口保持可见并说明原因，而不是隐藏 —— 隐藏会让用户以为这个能力不存在。
 */

import {
  AlertTriangle,
  ArrowRight,
  ChevronRight,
  Folder,
  History,
  Loader2,
  Plus,
  Server,
} from "lucide-react";
import { AppMark } from "@renderer/components/BrandBar";
import { useSettings } from "@renderer/hooks/useSettings";
import { sessionLabel } from "@renderer/components/SessionItem";
import { baseName, cn, formatRelativeTime } from "@renderer/lib/utils";
import { tildePath } from "@renderer/lib/session-groups";
import type { WelcomeSessionRef, WelcomeWorkspace } from "@renderer/lib/welcome";
import type { RemoteHostSummary } from "@shared/types";

/**
 * 机器徽标（本机 / 远程主机）。
 *
 * 远程卡片必须带主机名 + `SSH`；本机卡片只在用户配置了远程主机（多机）时显示
 * 「本机」，单机时省略（与侧栏「单机不画机器分区」同一规则，§7.7）。
 *
 * @param props.host 远程主机别名；本机为 undefined。
 */
function MachineBadge({ host }: { host: string | undefined }): JSX.Element {
  const { t } = useSettings();

  if (!host) {
    return (
      <span className="inline-flex h-[17px] shrink-0 items-center rounded bg-accent px-1.5 text-[9.5px] font-medium text-muted-foreground">
        {t("sidebar.localHost")}
      </span>
    );
  }

  return (
    <span className="inline-flex h-[17px] shrink-0 items-center gap-1 rounded bg-accent px-1.5 text-muted-foreground">
      <Server className="size-2.5 shrink-0" />
      <span className="font-mono text-[9.5px] font-medium text-foreground/80">{host}</span>
      <span className="font-mono text-[9px] font-semibold tracking-[0.08em] text-muted-foreground/70">
        SSH
      </span>
    </span>
  );
}

/**
 * 工作区卡片。
 *
 * 整张卡片是一个按钮：点击后载入该工作区**最新的会话**（`ensure` 带 host /
 * workspace / sessionFile，目录不存在时不重建）。
 *
 * @param props.workspace 工作区模型（含会话组与主机归属）。
 * @param props.homeDir 本机家目录（本机路径缩写 `~`；远程不缩写）。
 * @param props.multiMachine 是否配置了远程主机（决定本机卡片是否显示「本机」徽标）。
 * @param props.busy 正在启动运行时（禁用点击）。
 * @param props.onSelect 点击回调。
 */
function WorkspaceCard({
  workspace,
  homeDir,
  multiMachine,
  busy,
  onSelect,
}: {
  workspace: WelcomeWorkspace;
  homeDir: string | undefined;
  multiMachine: boolean;
  busy: boolean;
  onSelect: () => void;
}): JSX.Element {
  const { t, language } = useSettings();
  const latest = workspace.latest;
  // 远程路径是远端 POSIX 路径，不能拿本机家目录去缩写（§7.10.1）。
  const pathText = tildePath(workspace.fullPath, workspace.host ? undefined : homeDir);
  const showMachine = Boolean(workspace.host) || multiMachine;

  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={busy}
      title={workspace.fullPath}
      data-welcome-workspace={workspace.key}
      className={cn(
        "flex h-[116px] w-full flex-col items-stretch rounded-xl bg-muted px-5 py-3 text-left transition-colors",
        "hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        "disabled:pointer-events-none disabled:opacity-60",
      )}
    >
      {/* 第一行：工作区名 + 会话数 */}
      <span className="flex min-w-0 items-center gap-2">
        <Folder className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="t-label min-w-0 flex-1 truncate text-xs text-foreground">
          {workspace.label}
        </span>
        <span className="t-meta shrink-0">
          {t("welcome.sessionCount", { count: workspace.sessions.length })}
        </span>
      </span>

      {/* 第二行：机器徽标 + 路径（远程为完整远端路径） */}
      <span className="mt-1.5 flex min-w-0 items-center gap-1.5">
        {showMachine ? <MachineBadge host={workspace.host} /> : null}
        <span className="min-w-0 truncate font-mono text-2xs text-muted-foreground" title={pathText}>
          {pathText}
        </span>
      </span>

      {/* 第三行：该工作区最新会话 + 相对时间 */}
      <span className="mt-auto flex min-w-0 items-center gap-3">
        <span className="min-w-0 flex-1 truncate text-xs text-foreground/90">
          {sessionLabel(latest, t, language)}
        </span>
        <span className="t-meta shrink-0">
          {formatRelativeTime(latest.updatedAt ?? latest.timestamp, t, language)}
        </span>
      </span>
    </button>
  );
}

/**
 * 欢迎页。
 *
 * @param props.lastSession 全局最近活动过的会话（含主机）；没有历史会话时为 undefined。
 * @param props.workspaces 最近工作区卡片（最多 4 张，已按最近活动倒序）。
 * @param props.totalWorkspaces 截断前的工作区总数。
 * @param props.multiMachine 是否配置了远程主机。
 * @param props.remoteHosts 已导入远程主机的摘要（用于显示连接中 / 失败状态与重试入口）。
 * @param props.sessionsError 本机会话列表读取失败的原因（与「没有历史会话」区分）。
 * @param props.sessionsLoading 本机会话列表是否仍在读取。
 * @param props.homeDir 本机家目录（路径缩写用）。
 * @param props.busy 正在启动运行时（禁用入口并显示转圈）。
 * @param props.error 上一次尝试的失败原因（可读文本）。
 * @param props.onLoadLast 载入全局上次会话。
 * @param props.onLoadSession 载入某个工作区的最新会话（带主机信息）。
 * @param props.onNewWorkspace 打开「新建工作区」对话框。
 * @param props.onRetryRemote 重试某台远程主机的会话列表。
 * @param props.footer 底部环境信息（pi 版本与会话目录），由 App 传入。
 */
export function WelcomeView({
  lastSession,
  workspaces,
  totalWorkspaces,
  multiMachine,
  remoteHosts,
  sessionsError,
  sessionsLoading = false,
  homeDir,
  busy,
  error,
  onLoadLast,
  onLoadSession,
  onNewWorkspace,
  onRetryRemote,
  footer,
}: {
  lastSession: WelcomeSessionRef | undefined;
  workspaces: WelcomeWorkspace[];
  totalWorkspaces: number;
  multiMachine: boolean;
  remoteHosts: RemoteHostSummary[];
  sessionsError?: string | null;
  sessionsLoading?: boolean;
  homeDir: string | undefined;
  busy: boolean;
  error: string | null;
  onLoadLast: () => void;
  onLoadSession: (target: WelcomeSessionRef) => void;
  onNewWorkspace: () => void;
  onRetryRemote: (host: string) => void;
  footer?: React.ReactNode;
}): JSX.Element {
  const { t, language } = useSettings();

  const loadingRemotes = remoteHosts.filter((item) => item.loading === true);
  // 远程主机的会话也要读取（可能比本机扫描慢）：本机读完但远程还在连时，
  // 不能把「还没有历史会话」当成结论（§7.10.1 的三态口径）。
  const anyLoading = sessionsLoading || loadingRemotes.length > 0;

  // 主入口三态：读取失败 / 正在读取 / 没有历史（有历史时显示会话名）。
  // 优先级与旧版一致：读取失败优先于加载中（避免刷新瞬间把旧错误吞掉）。
  const primaryState = sessionsError
    ? t("welcome.historyFailed")
    : anyLoading
      ? t("welcome.historyLoading")
      : t("welcome.noHistory");
  const lastSessionName = lastSession ? sessionLabel(lastSession.session, t, language) : "";
  const lastWorkspaceName = lastSession
    ? baseName(lastSession.session.cwd) || t("sidebar.unknownWorkspace")
    : "";
  const lastWhen = lastSession
    ? formatRelativeTime(
        lastSession.session.updatedAt ?? lastSession.session.timestamp,
        t,
        language,
      )
    : "";
  const showLastMachine = lastSession ? Boolean(lastSession.host) || multiMachine : false;

  const workspaceCountLabel =
    totalWorkspaces > workspaces.length
      ? t("welcome.workspaceCountOverflow", {
          shown: workspaces.length,
          total: totalWorkspaces,
        })
      : t("welcome.workspaceCount", { count: totalWorkspaces });

  const failedRemotes = remoteHosts.filter((item) => item.ok === false);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" data-welcome="">
      {/* 内容区可滚动：880×600 的最小窗口放不下固定间距时，整块从顶部开始滚动，
          不会把品牌或新建入口截在视口外；空间充足时 `m-auto` 自动上下居中。 */}
      <div className="flex min-h-0 flex-1 overflow-y-auto px-8">
        <div className="m-auto w-full max-w-[720px] py-6">
          {/* 品牌：32px 图标 + 名称同行居中（§7.10.1） */}
          <div className="flex flex-col items-center text-center">
            <div className="flex items-center gap-2.5">
              <AppMark size={32} />
              <h1 className="t-display text-lg leading-none">Pi Cable</h1>
            </div>
            <p className="mt-2 text-2xs text-muted-foreground">{t("welcome.tagline")}</p>
          </div>

          {/* 主入口：继续上次会话（整卡可点，右侧「继续」为视觉靶心） */}
          <button
            type="button"
            onClick={onLoadLast}
            disabled={busy || !lastSession || anyLoading}
            data-welcome-load-last=""
            className={cn(
              "mt-6 flex w-full items-center gap-4 rounded-[14px] border border-border bg-card px-6 py-4 text-left transition-colors",
              "shadow-[0_2px_6px_rgba(24,20,16,0.08)]",
              "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              "disabled:cursor-default",
              (anyLoading || !lastSession) && "opacity-70",
            )}
          >
            {busy || anyLoading ? (
              <Loader2 className="size-[18px] shrink-0 animate-spin text-muted-foreground" />
            ) : (
              <History className="size-[18px] shrink-0 text-muted-foreground" />
            )}
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-2xs text-muted-foreground">{t("welcome.continueLast")}</span>
              <span className="mt-0.5 truncate text-sm font-medium">
                {lastSession && !anyLoading ? lastSessionName : primaryState}
              </span>
              {lastSession && !anyLoading ? (
                <span className="mt-1 flex min-w-0 items-center gap-1.5 text-2xs text-muted-foreground">
                  {showLastMachine ? <MachineBadge host={lastSession.host} /> : null}
                  <span className="min-w-0 truncate">{lastWorkspaceName}</span>
                  <span className="shrink-0">·</span>
                  <span className="t-meta shrink-0">{lastWhen}</span>
                </span>
              ) : null}
            </span>
            <span
              className={cn(
                "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md px-4 text-xs font-medium transition-colors",
                lastSession && !anyLoading && !busy
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {t("welcome.continue")}
              <ChevronRight className="size-3.5" />
            </span>
          </button>

          {sessionsError ? (
            <p role="alert" className="selectable mt-2 text-2xs text-muted-foreground">
              {sessionsError}
            </p>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="selectable mt-3 whitespace-pre-wrap break-words text-xs text-destructive"
            >
              {error}
            </p>
          ) : null}

          {/* 最近工作区（本机 + 已导入远程主机混排） */}
          {workspaces.length > 0 ? (
            <>
              <div className="mt-10 flex items-baseline justify-between gap-3">
                <h2 className="t-section text-muted-foreground">
                  {t("welcome.recentWorkspaces")}
                </h2>
                <span className="t-meta shrink-0">{workspaceCountLabel}</span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4">
                {workspaces.map((workspace) => (
                  <WorkspaceCard
                    key={workspace.key}
                    workspace={workspace}
                    homeDir={homeDir}
                    multiMachine={multiMachine}
                    busy={busy || anyLoading}
                    onSelect={() =>
                      onLoadSession({ session: workspace.latest, host: workspace.host })
                    }
                  />
                ))}
              </div>
            </>
          ) : null}

          {/* 次入口：新建工作区（可选择本机或已导入远程主机） */}
          <button
            type="button"
            onClick={onNewWorkspace}
            disabled={busy}
            data-welcome-new-workspace=""
            className={cn(
              "mt-4 flex h-16 w-full items-center gap-3 rounded-xl bg-muted px-5 text-left transition-colors",
              "hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              "disabled:pointer-events-none disabled:opacity-60",
            )}
          >
            <Plus className="size-4 shrink-0 text-muted-foreground" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-xs font-medium">{t("welcome.newWorkspace")}</span>
              <span className="mt-0.5 truncate text-2xs text-muted-foreground">
                {t("welcome.newWorkspaceDesc")}
              </span>
            </span>
            <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
          </button>

          {/* 远程主机连接状态：加载中 / 失败原因 + 重试。都载入成功时不占位。 */}
          {loadingRemotes.length > 0 || failedRemotes.length > 0 ? (
            <div className="mt-3 space-y-1 text-2xs text-muted-foreground">
              {loadingRemotes.map((item) => (
                <p key={`loading-${item.host}`} className="flex min-w-0 items-center gap-1.5">
                  <Loader2 className="size-3 shrink-0 animate-spin" />
                  <span className="min-w-0 truncate">
                    {t("ssh.connecting", { host: item.host })}
                  </span>
                </p>
              ))}
              {failedRemotes.map((item) => (
                <p
                  key={`failed-${item.host}`}
                  role="alert"
                  className="flex min-w-0 items-start gap-1.5"
                >
                  <AlertTriangle className="mt-0.5 size-3 shrink-0 text-destructive/80" />
                  <span className="selectable min-w-0 flex-1 whitespace-pre-wrap break-words text-destructive/90">
                    {t("welcome.remoteFailed", {
                      host: item.host,
                      error: item.error ?? t("main.sshUnreachable"),
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRetryRemote(item.host)}
                    className="shrink-0 rounded px-1 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    {t("welcome.remoteRetry")}
                  </button>
                </p>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {/* 环境信息：pi 版本与会话目录。固定在底部，不抢三个入口的注意力。 */}
      {footer ? (
        <div className="shrink-0 px-8 pb-4 text-center font-mono text-2xs text-muted-foreground/70">
          {footer}
        </div>
      ) : null}
    </div>
  );
}
