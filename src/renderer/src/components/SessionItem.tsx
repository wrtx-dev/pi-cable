/**
 * 组内单个会话条目（AGENTS.md §7.7）。
 *
 * 展示会话名（缺失时回退到首条消息摘要）、相对时间与当前态。
 * 文案经 i18n 字典，避免「界面英文 + 时间中文」（§18）。
 */

import { Copy, MessageSquare, MoreHorizontal, Pencil, Square } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@renderer/components/ui/dropdown-menu";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn, formatRelativeTime } from "@renderer/lib/utils";
import type { SessionSummary } from "@shared/types";

/**
 * 计算条目显示名。
 *
 * 优先级：用户设置的名称 → 首条消息摘要 → 相对时间兜底。
 *
 * @param session 会话摘要。
 * @param t 翻译函数。
 * @param locale 日期 locale。
 * @returns 单行显示文本。
 */
export function sessionLabel(
  session: SessionSummary,
  t: ReturnType<typeof useSettings>["t"],
  locale?: string,
): string {
  if (session.name) return session.name;
  if (session.preview) return session.preview;
  return formatRelativeTime(session.timestamp, t, locale) || t("sidebar.untitled");
}

/**
 * 会话条目。
 *
 * @param props.session 会话摘要。
 * @param props.active 是否为当前会话。
 * @param props.onSelect 选中回调。
 * @param props.onRename 重命名回调；只有当前会话可重命名（Pi 的命令作用于已加载会话）。
 * @param props.onCopyPath 复制会话文件路径。
 */
export function SessionItem({
  session,
  active,
  onSelect,
  onRename,
  onCopyPath,
  running = false,
  onCloseRuntime,
}: {
  session: SessionSummary;
  active: boolean;
  onSelect: () => void;
  onRename?: () => void;
  onCopyPath: () => void;
  /** 该会话是否正在运行（有独立进程）。 */
  running?: boolean;
  /** 结束该会话的运行（先确认）。 */
  onCloseRuntime?: () => void;
}): JSX.Element {
  const { t, language } = useSettings();

  return (
    // 外层是 div：⋯ 菜单本身会渲染成 <button>，嵌在行按钮里属于非法 HTML
    // （React 会报 validateDOMNesting，键盘焦点也会乱）。行与菜单是兄弟节点。
    <div
      data-current-session={active ? "" : undefined}
      data-session-path={session.path}
      className={cn(
        "group/session relative flex items-start rounded-md transition-colors",
        // 当前会话用左侧竖条 + 底色双重标记：只靠底色在深色主题下几乎看不出来。
        // 竖条内缩 6px：与 workspace 组标题那条（贴左缘、3px、更淡）不同列，
        // 展开时不会连成一条粗细不匀的线（§7.7）。
        active
          ? "bg-accent text-accent-foreground before:absolute before:left-1.5 before:top-1.5 before:bottom-1.5 before:w-[2px] before:rounded-full before:bg-foreground/70"
          : "hover:bg-accent",
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        // 当前会话要让读屏能取到（分组标题已用 aria-current，这里同样是 page）。
        aria-current={active ? "page" : undefined}
        title={`${session.cwd}\n${session.path}`}
        className="flex min-w-0 flex-1 items-start gap-2 py-1.5 pl-6 pr-2 text-left"
      >
        {/* 运行中的会话用圆点标记（多会话并行时能一眼看到谁在跑）；当前会话实心。 */}
        {running ? (
          <span
            className="mt-1.5 size-1.5 shrink-0 rounded-full bg-emerald-500"
            title={t("sidebar.runningHint")}
          />
        ) : active ? (
          <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-foreground" />
        ) : (
          <MessageSquare className="mt-0.5 size-3 shrink-0 text-muted-foreground/60" />
        )}

        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "block truncate text-xs leading-snug",
              active ? "font-medium text-foreground" : "text-foreground/90",
            )}
          >
            {sessionLabel(session, t, language)}
          </span>
          <span className="t-meta mt-0.5 block truncate">
            {formatRelativeTime(session.updatedAt ?? session.timestamp, t, language)}
          </span>
        </span>
      </button>

      {/* ⋯ 菜单：与行按钮同级，不再嵌套。 */}
      <div className="shrink-0 pr-1 pt-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={t("sidebar.moreActions")}
            title={t("sidebar.moreActions")}
            className={cn(
              "rounded p-0.5 text-muted-foreground opacity-0 transition-opacity",
              "hover:bg-accent hover:text-foreground group-hover/session:opacity-100",
              active && "opacity-100",
            )}
          >
            <MoreHorizontal className="size-3.5" />
          </DropdownMenuTrigger>

          <DropdownMenuContent align="start" side="right">
            <DropdownMenuItem onSelect={onRename} disabled={!onRename}>
              <Pencil className="size-3.5" />
              {t("sidebar.rename")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onCopyPath}>
              <Copy className="size-3.5" />
              {t("sidebar.copyPath")}
            </DropdownMenuItem>
            {/* 只为「正在跑」的会话提供：结束它才能释放一个 pi 子进程。 */}
            {running && onCloseRuntime ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onCloseRuntime}>
                  <Square className="size-3.5" />
                  {t("sidebar.closeRuntime")}
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
