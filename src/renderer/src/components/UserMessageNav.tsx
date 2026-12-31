/**
 * 用户消息快速导航器（AGENTS.md §7.1）。
 *
 * 参考 ChatGPT / DeepSeek 的历史定位体验：悬浮在对话区右侧。
 * 当前对话区高度放得下时用纵向指示块（每条一个可点小块，当前项拉长），
 * 放不下时切换为纵向窄胶囊（上一条 / 当前第几个与总数上下排列的目录按钮 / 下一条），
 * 点击立即定位。
 */

import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { memo, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@renderer/components/ui/dropdown-menu";
import { Tooltip } from "@renderer/components/ui/tooltip";
import { useSettings } from "@renderer/hooks/useSettings";
import {
  steppingUserOrdinal,
  userNavVariant,
  type UserMessageTarget,
} from "@renderer/lib/user-message-nav";
import { cn } from "@renderer/lib/utils";

/**
 * 纵向窄胶囊形态（当前对话区高度放不下全部指示块时使用）。
 *
 * 抽成独立子组件是为了让 `menuOpen` 状态随形态切换自然卸载重置：
 * 胶囊 → 指示块时目录组件卸载，再回到胶囊不会自动弹出上次打开的菜单。
 *
 * @param props.targets 用户消息目标列表。
 * @param props.current 当前激活的用户消息序号。
 * @param props.rightOffset 距对话区右缘的像素偏移（含经典滚动条宽度）。
 * @param props.onJump 跳转到指定序号（0-based）。
 */
function CapsuleNav({
  targets,
  current,
  rightOffset,
  onJump,
}: {
  targets: UserMessageTarget[];
  current: number;
  rightOffset: number;
  onJump: (ordinal: number) => void;
}): JSX.Element {
  const { t } = useSettings();
  const [menuOpen, setMenuOpen] = useState(false);
  const prevOrdinal = steppingUserOrdinal(current, targets.length, -1);
  const nextOrdinal = steppingUserOrdinal(current, targets.length, 1);
  const navLabel = t("chat.userNavMenu", { current: current + 1, total: targets.length });
  const edgeButton =
    "flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors " +
    "hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div
      data-user-message-nav=""
      data-user-message-nav-variant="capsule"
      style={{ right: rightOffset }}
      className="pointer-events-none absolute inset-y-0 z-20 flex items-center"
    >
      {/*
       * 纵向窄胶囊：宽度 `min-w-8`（约 32px）+ 左右 2px 内边距，数字上下排列
       * （当前第几个 / 细分隔线 / 总数），比单行「当前/总数」再窄一档；
       * 4 位以上总数时按内容自然变宽，正文预留由 `userNavCapsuleReservePx` 跟随。
       * 对话区极矮时自身纵向滚动访问按钮。
       */}
      <div
        data-user-message-nav-rail=""
        className="pointer-events-auto flex max-h-full min-w-8 flex-col items-center gap-0.5 overflow-x-hidden overflow-y-auto rounded-full border border-border bg-card/95 px-0.5 py-1 shadow-md backdrop-blur-sm [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <Tooltip label={t("chat.prevUser")} align="end" className="shrink-0">
          <button
            type="button"
            onClick={() => {
              if (prevOrdinal !== null) onJump(prevOrdinal);
            }}
            aria-disabled={prevOrdinal === null}
            aria-label={t("chat.prevUser")}
            className={cn(
              edgeButton,
              prevOrdinal === null &&
                "cursor-not-allowed opacity-30 hover:bg-transparent hover:text-muted-foreground",
            )}
          >
            <ChevronUp className="size-3.5" aria-hidden />
          </button>
        </Tooltip>

        <Tooltip label={navLabel} align="end" className="w-full">
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={navLabel}
                data-user-message-nav-count=""
                className={cn(
                  "flex w-full flex-col items-center justify-center rounded-full px-0 py-0",
                  "font-mono text-2xs leading-none tabular-nums text-muted-foreground",
                  "transition-colors hover:bg-accent hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                )}
              >
                <span className="leading-none">{current + 1}</span>
                <span
                  aria-hidden="true"
                  className="my-px h-px w-3 rounded-full bg-border"
                />
                <span className="leading-none">{targets.length}</span>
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

        <Tooltip label={t("chat.nextUser")} align="end" className="shrink-0">
          <button
            type="button"
            onClick={() => {
              if (nextOrdinal !== null) onJump(nextOrdinal);
            }}
            aria-disabled={nextOrdinal === null}
            aria-label={t("chat.nextUser")}
            className={cn(
              edgeButton,
              nextOrdinal === null &&
                "cursor-not-allowed opacity-30 hover:bg-transparent hover:text-muted-foreground",
            )}
          >
            <ChevronDown className="size-3.5" aria-hidden />
          </button>
        </Tooltip>
      </div>
    </div>
  );
}

/**
 * 用户消息导航器。
 *
 * @param props.targets 用户消息目标列表（至少 2 条才会渲染；放得下时为纵向指示块）。
 * @param props.activeOrdinal 当前视口 / 跳转命中的用户消息序号。
 * @param props.rightOffset 距对话区右缘的像素偏移（已包含经典滚动条宽度）。
 * @param props.viewportHeight 对话区可用高度（null 表示尚未测量；0 按容量 0 走胶囊）。
 * @param props.onJump 跳转到指定序号（0-based）。
 */
function UserMessageNavImpl({
  targets,
  activeOrdinal,
  rightOffset = 8,
  viewportHeight = null,
  onJump,
}: {
  targets: UserMessageTarget[];
  activeOrdinal: number;
  rightOffset?: number;
  viewportHeight?: number | null;
  onJump: (ordinal: number) => void;
}): JSX.Element | null {
  const { t } = useSettings();
  const variant = userNavVariant(targets.length, viewportHeight);
  if (variant === "hidden") return null;

  const current =
    activeOrdinal >= 0 && activeOrdinal < targets.length ? activeOrdinal : targets.length - 1;

  if (variant === "ticks") {
    return (
      <div
        data-user-message-nav=""
        data-user-message-nav-variant="ticks"
        style={{ right: rightOffset }}
        className="pointer-events-none absolute inset-y-0 z-20 flex items-center"
      >
        {/*
         * 纵向指示块：不带卡片 / 边框 / 阴影，逐条可点击；当前项通过高度与颜色双重强调。
         * 外层撑满对话区高度并居中；内层 `max-h-full + overflow-y-auto`（滚动条隐藏）
         * 保证极端高度变化时首尾项仍可滚动到、可点击（正常情况下容量计算已确保放得下）。
         */}
        <div
          data-user-message-nav-rail=""
          className="pointer-events-auto flex max-h-full flex-col items-center gap-0.5 overflow-x-hidden overflow-y-auto overscroll-contain py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {targets.map((target) => {
            const isCurrent = target.ordinal === current;
            const preview = target.preview || t("chat.userNavEmpty");
            const label = t("chat.userNavTick", {
              index: target.ordinal + 1,
              preview,
            });
            return (
              <Tooltip key={target.key} label={label} side="top" align="end" wrap>
                <button
                  type="button"
                  data-user-message-nav-tick={target.ordinal}
                  onClick={() => onJump(target.ordinal)}
                  aria-label={label}
                  aria-current={isCurrent ? "true" : undefined}
                  className="group flex size-6 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span
                    className={cn(
                      "block w-1 rounded-full transition-all duration-150",
                      isCurrent
                        ? "h-4 bg-foreground/70 group-hover:bg-foreground/85"
                        : "h-1.5 bg-muted-foreground/35 group-hover:bg-muted-foreground/65",
                    )}
                  />
                </button>
              </Tooltip>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <CapsuleNav
      targets={targets}
      current={current}
      rightOffset={rightOffset}
      onJump={onJump}
    />
  );
}

/** 用户消息导航器（memo：滚动仅 activeOrdinal 变化时重渲染，流式输出不重建菜单）。 */
export const UserMessageNav = memo(UserMessageNavImpl);
