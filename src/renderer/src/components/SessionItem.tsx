/**
 * 组内单个会话条目（AGENTS.md §7.7）。
 *
 * 展示会话名（缺失时回退到首条消息预览）、相对时间与当前态。
 * 只负责一条的视觉与点击，分组逻辑在 `Sidebar` / `lib/session-groups.ts`。
 */

import { MessageSquare } from "lucide-react";
import { cn, formatRelativeTime } from "@renderer/lib/utils";
import type { SessionSummary } from "@shared/types";

/**
 * 计算条目显示名。
 *
 * 优先级：用户设置的名称 → 首条消息预览 → 时间兜底。
 *
 * @param session 会话摘要。
 * @returns 单行显示文本。
 */
export function sessionLabel(session: SessionSummary): string {
  if (session.name) return session.name;
  if (session.preview) return session.preview;
  // 两者都缺时用时间占位，至少能与其他条目区分。
  return formatRelativeTime(session.timestamp) || "未命名会话";
}

/**
 * 会话条目。
 *
 * @param props.session 会话摘要。
 * @param props.active 是否为当前会话。
 * @param props.onSelect 选中回调。
 */
export function SessionItem({
  session,
  active,
  onSelect,
}: {
  session: SessionSummary;
  active: boolean;
  onSelect: () => void;
}): JSX.Element {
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
        <span className="block truncate text-xs leading-snug">{sessionLabel(session)}</span>
        <span className="mt-0.5 block truncate text-[0.6875rem] text-muted-foreground">
          {formatRelativeTime(session.timestamp)}
        </span>
      </span>
    </button>
  );
}
