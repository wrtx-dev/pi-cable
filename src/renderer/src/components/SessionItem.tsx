/**
 * 组内单个会话条目（AGENTS.md §7.7）。
 *
 * 展示会话名（缺失时回退到首条消息摘要）、相对时间与当前态。
 * 文案经 i18n 字典，避免「界面英文 + 时间中文」（§18）。
 */

import { Copy, MessageSquare, MoreHorizontal, Pencil } from "lucide-react";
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
}: {
  session: SessionSummary;
  active: boolean;
  onSelect: () => void;
  onRename?: () => void;
  onCopyPath: () => void;
}): JSX.Element {
  const { t, language } = useSettings();

  return (
    <button
      type="button"
      onClick={onSelect}
      title={`${session.cwd}\n${session.path}`}
      className={cn(
        "flex w-full items-start gap-2 rounded-md py-1.5 pl-6 pr-2 text-left transition-colors",
        active ? "bg-accent text-accent-foreground" : "hover:bg-accent/50",
      )}
    >
      {/* 当前会话用实心点标记，与悬停高亮区分开。 */}
      {active ? (
        <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-foreground" />
      ) : (
        <MessageSquare className="mt-0.5 size-3 shrink-0 text-muted-foreground/60" />
      )}

      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs leading-snug">
          {sessionLabel(session, t, language)}
        </span>
        <span className="mt-0.5 block truncate text-[0.6875rem] text-muted-foreground">
          {formatRelativeTime(session.timestamp, t, language)}
        </span>
      </span>

      {/*
        ⋯ 菜单：包在一个 span 里而不是 button 里 —— 外层是 button，
        嵌套 button 不合法；阻止事件冒泡避免点菜单时顺带切换会话。
      */}
      <span
        className="shrink-0"
        onClick={(event) => {
          event.stopPropagation();
          event.preventDefault();
        }}
      >
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={t("sidebar.moreActions")}
            title={t("sidebar.moreActions")}
            className={cn(
              "rounded p-0.5 text-muted-foreground opacity-0 transition-opacity",
              "hover:bg-accent hover:text-foreground group-hover:opacity-100",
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
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
    </button>
  );
}
