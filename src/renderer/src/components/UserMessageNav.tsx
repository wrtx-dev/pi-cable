/**
 * 用户消息快速导航器（AGENTS.md §7.1）。
 *
 * 参考 ChatGPT / DeepSeek 的历史定位体验：悬浮在对话区右侧，
 * 提供上一条 / 下一条用户消息与可点击的提问目录（`当前/总数` 按钮打开），
 * 点击后立即滚动到对应 user 消息行。
 */

import { Check, ChevronDown, ChevronUp, MessageSquare } from "lucide-react";
import { memo, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@renderer/components/ui/dropdown-menu";
import { Tooltip } from "@renderer/components/ui/tooltip";
import { useSettings } from "@renderer/hooks/useSettings";
import { steppingUserOrdinal, type UserMessageTarget } from "@renderer/lib/user-message-nav";
import { cn } from "@renderer/lib/utils";

/**
 * 用户消息导航器。
 *
 * @param props.targets 用户消息目标列表（至少 2 条才会渲染）。
 * @param props.activeOrdinal 当前视口 / 跳转命中的用户消息序号。
 * @param props.rightOffset 距对话区右缘的像素偏移（已包含经典滚动条宽度）。
 * @param props.onJump 跳转到指定序号（0-based）。
 */
function UserMessageNavImpl({
  targets,
  activeOrdinal,
  rightOffset = 8,
  onJump,
}: {
  targets: UserMessageTarget[];
  activeOrdinal: number;
  rightOffset?: number;
  onJump: (ordinal: number) => void;
}): JSX.Element | null {
  const { t } = useSettings();
  const [menuOpen, setMenuOpen] = useState(false);
  if (targets.length < 2) return null;

  const current =
    activeOrdinal >= 0 && activeOrdinal < targets.length ? activeOrdinal : targets.length - 1;
  const prevOrdinal = steppingUserOrdinal(current, targets.length, -1);
  const nextOrdinal = steppingUserOrdinal(current, targets.length, 1);
  const navLabel = t("chat.userNavMenu", { current: current + 1, total: targets.length });
  const edgeButton =
    "flex size-6 items-center justify-center rounded-full text-muted-foreground transition-colors " +
    "hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div
      data-user-message-nav=""
      style={{ right: rightOffset }}
      className="pointer-events-none absolute top-1/2 z-20 -translate-y-1/2"
    >
      {/* 固定宽度：`1/2` 到 `99/99` 不改变占用宽度；内容区固定预留右侧空间，不随位数跳动。 */}
      <div className="pointer-events-auto flex w-14 flex-col items-center gap-0.5 rounded-full border border-border bg-card/95 p-1 shadow-md backdrop-blur-sm">
        <Tooltip label={t("chat.prevUser")} align="end">
          <button
            type="button"
            onClick={() => {
              if (prevOrdinal !== null) onJump(prevOrdinal);
            }}
            aria-disabled={prevOrdinal === null}
            aria-label={t("chat.prevUser")}
            className={cn(edgeButton, prevOrdinal === null && "pointer-events-none opacity-30")}
          >
            <ChevronUp className="size-3.5" aria-hidden />
          </button>
        </Tooltip>

        <Tooltip label={navLabel} align="end">
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={navLabel}
                className={cn(
                  "flex w-full flex-col items-center justify-center rounded-full px-0 py-1",
                  "font-mono text-2xs leading-none tabular-nums text-muted-foreground",
                  "transition-colors hover:bg-accent hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                )}
              >
                <MessageSquare className="mb-0.5 size-3 opacity-60" aria-hidden />
                <span>
                  {current + 1}/{targets.length}
                </span>
              </button>
            </DropdownMenuTrigger>
            {menuOpen ? (
              <DropdownMenuContent
                side="left"
                align="center"
                sideOffset={8}
                className="max-h-[min(70vh,20rem)] w-72 overflow-y-auto"
              >
                <div className="px-2 py-1.5 text-2xs font-medium text-muted-foreground">
                  {t("chat.userNavTitle", { count: targets.length })}
                </div>
                {targets.map((target) => (
                  <DropdownMenuItem
                    key={target.key}
                    onSelect={() => onJump(target.ordinal)}
                    aria-current={target.ordinal === current ? "true" : undefined}
                    title={target.preview || t("chat.userNavEmpty")}
                    className={cn(
                      "items-start gap-2 py-1.5",
                      target.ordinal === current && "bg-accent/60",
                    )}
                  >
                    <span className="mt-0.5 w-5 shrink-0 text-right font-mono text-2xs tabular-nums text-muted-foreground">
                      {target.ordinal + 1}
                    </span>
                    <span
                      className={cn(
                        "line-clamp-2 min-w-0 flex-1 whitespace-pre-wrap break-words text-xs leading-snug",
                        target.preview === "" && "italic text-muted-foreground",
                      )}
                    >
                      {target.preview || t("chat.userNavEmpty")}
                    </span>
                    {target.ordinal === current ? (
                      <Check className="mt-0.5 size-3 shrink-0 text-muted-foreground" aria-hidden />
                    ) : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            ) : null}
          </DropdownMenu>
        </Tooltip>

        <Tooltip label={t("chat.nextUser")} align="end">
          <button
            type="button"
            onClick={() => {
              if (nextOrdinal !== null) onJump(nextOrdinal);
            }}
            aria-disabled={nextOrdinal === null}
            aria-label={t("chat.nextUser")}
            className={cn(edgeButton, nextOrdinal === null && "pointer-events-none opacity-30")}
          >
            <ChevronDown className="size-3.5" aria-hidden />
          </button>
        </Tooltip>
      </div>
    </div>
  );
}

/** 用户消息导航器（memo：滚动仅 activeOrdinal 变化时重渲染，流式输出不重建菜单）。 */
export const UserMessageNav = memo(UserMessageNavImpl);
