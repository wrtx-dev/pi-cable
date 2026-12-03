/**
 * 启动欢迎页（AGENTS.md §7.10）。
 *
 * 出现时机：**每次启动都没有活动运行时**（以及用户「结束运行」掉最后一个会话之后）。
 * 这里只给两个显式入口，不替用户做决定：
 * 1. 载入上次会话 —— 上次真正活动过的那条（按会话文件 mtime）；
 * 2. 从新工作区开始 —— 选一个目录，在它里面开一个新会话。
 *
 * 为什么不自动载入上次会话：启动时静默恢复会让人以为昨天那轮还在跑，
 * 也可能在一个他并没选过的目录里起进程（§7.10 的 workspace 决议规则）。
 * 没有历史会话时，「载入上次会话」保持禁用并说明原因，而不是隐藏 ——
 * 隐藏会让用户以为这个能力不存在。
 */

import { FolderPlus, History, Loader2 } from "lucide-react";
import { AppMark } from "@renderer/components/BrandBar";
import { Button } from "@renderer/components/ui/button";
import { useSettings } from "@renderer/hooks/useSettings";
import { sessionLabel } from "@renderer/components/SessionItem";
import { formatRelativeTime } from "@renderer/lib/utils";
import { tildePath } from "@renderer/lib/session-groups";
import type { SessionSummary } from "@shared/types";

/**
 * 欢迎页。
 *
 * @param props.lastSession 上次活动过的会话；没有历史会话时为 undefined。
 * @param props.sessionsError 会话列表读取失败的原因（与「没有历史会话」区分）。
 * @param props.sessionsLoading 会话列表是否仍在读取。
 * @param props.homeDir 家目录（路径缩写用）。
 * @param props.busy 正在启动运行时（禁用两个入口并显示转圈）。
 * @param props.error 上一次尝试的失败原因（可读文本）。
 * @param props.onLoadLast 载入上次会话。
 * @param props.onNewWorkspace 打开「新建工作区」对话框。
 * @param props.platform 当前平台（品牌行给 macOS 红绿灯让位）。
 * @param props.footer 底部环境信息（pi 版本与会话目录），由 App 传入。
 */
export function WelcomeView({
  lastSession,
  sessionsError,
  sessionsLoading = false,
  homeDir,
  busy,
  error,
  onLoadLast,
  onNewWorkspace,
  platform,
  footer,
}: {
  lastSession: SessionSummary | undefined;
  sessionsError?: string | null;
  sessionsLoading?: boolean;
  homeDir: string | undefined;
  busy: boolean;
  error: string | null;
  onLoadLast: () => void;
  onNewWorkspace: () => void;
  platform: string | undefined;
  footer?: React.ReactNode;
}): JSX.Element {
  const { t, language } = useSettings();

  // 与会话条目用同一套命名规则，免得「侧边栏叫 A、欢迎页叫 B」。
  const sessionName = lastSession ? sessionLabel(lastSession, t, language) : "";
  const workspaceName = lastSession?.cwd ? tildePath(lastSession.cwd, homeDir) : "";
  const when = lastSession
    ? formatRelativeTime(lastSession.updatedAt ?? lastSession.timestamp, t, language)
    : "";

  return (
    // 欢迎页占满整窗：侧栏与状态卡都不渲染（§7.10.1），品牌只能在这里出现，
    // 因此用「大标 + 名称 + 一句话」代替左上角的品牌行（截图对照原型后补的）。
    <div className="relative flex min-h-0 flex-1 items-center justify-center px-8 py-10">
      <div className="w-full max-w-lg" data-welcome="">
        <div className="mb-8 flex flex-col items-center text-center">
          <AppMark size={56} />
          <h1 className="t-display mt-4 text-lg">Pi Cable</h1>
          <p className="mt-1.5 text-2xs text-muted-foreground">{t("welcome.tagline")}</p>
        </div>

        {/* ① 载入上次会话：默认主入口。禁用时给出原因，不隐藏。 */}
        <Button
          className="h-auto w-full justify-start gap-3 px-3 py-2.5 text-left"
          onClick={onLoadLast}
          disabled={busy || !lastSession}
          data-welcome-load-last=""
        >
          {busy ? (
            <Loader2 className="size-4 shrink-0 animate-spin" />
          ) : (
            <History className="size-4 shrink-0" />
          )}
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-medium">{t("welcome.loadLast")}</span>
            <span className="mt-0.5 block truncate text-2xs font-normal opacity-80">
              {lastSession
                ? `${sessionName} · ${workspaceName} · ${when}`
                : sessionsError
                  ? t("welcome.historyFailed")
                  : sessionsLoading
                    ? t("welcome.historyLoading")
                    : t("welcome.noHistory")}
            </span>
          </span>
        </Button>

        {/* ② 从新工作区开始：次要入口。目录不存在会创建（对话框里会说明）。 */}
        <Button
          variant="outline"
          className="mt-2 h-auto w-full justify-start gap-3 px-3 py-2.5 text-left"
          onClick={onNewWorkspace}
          disabled={busy}
          data-welcome-new-workspace=""
        >
          <FolderPlus className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-medium">{t("welcome.newWorkspace")}</span>
            <span className="mt-0.5 block truncate text-2xs font-normal text-muted-foreground">
              {t("welcome.newWorkspaceDesc")}
            </span>
          </span>
        </Button>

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
      </div>

      {/* 环境信息：pi 版本与会话目录。放在底部居中，不抢两个入口的注意力。 */}
      {footer ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 text-center font-mono text-2xs text-muted-foreground/70">
          {footer}
        </div>
      ) : null}
    </div>
  );
}
