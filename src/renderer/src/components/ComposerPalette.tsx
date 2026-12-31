/**
 * 输入框的补全面板（AGENTS.md §7.1）。
 *
 * 支撑两类触发：
 * - `/` 斜杠命令：候选来自 Pi 的 `get_commands`（扩展 / prompt 模板 / 技能），
 *   另外附上几个**应用自己的动作**（压缩上下文、新建会话…）——
 *   Pi 的内置 TUI 命令在 RPC 下不可执行，与其列出来点了没反应，不如给能用的；
 * - `@` 文件引用：候选来自主进程列举的 workspace 文件，插入相对路径，
 *   发送时由主进程读成 `<file name="…">` 附件。
 *
 * 面板贴在输入框上方，与扩展提问抽屉同一层位置（都属「正在输入」的一部分）。
 */

import { ChevronRight, File, Folder, Sparkles, Terminal } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { useSettings } from "@renderer/hooks/useSettings";
// 纯逻辑（候选构造、动作清单、过滤）在 `lib/composer-palette.ts`，这里只负责渲染。
import {
  revealPaletteItemScrollTop,
  type PaletteItem,
  type PaletteMode,
} from "@renderer/lib/composer-palette";
import { cn } from "@renderer/lib/utils";

/**
 * 每类候选的图标。
 *
 * @param kind 候选类型。
 * @returns 图标组件。
 */
function iconFor(kind: PaletteItem["kind"]): typeof File {
  switch (kind) {
    case "file":
      return File;
    case "directory":
      return Folder;
    case "action":
      return Sparkles;
    case "skill":
    case "prompt":
      return Terminal;
    default:
      return Terminal;
  }
}

/**
 * 补全面板。
 *
 * @param props.mode 当前触发类型。
 * @param props.items 已过滤的候选。
 * @param props.index 当前高亮下标。
 * @param props.onPick 选择某一项。
 * @param props.onHover 鼠标悬停时同步高亮。
 */
export function ComposerPalette({
  mode,
  items,
  index,
  onPick,
  onHover,
}: {
  mode: PaletteMode;
  items: PaletteItem[];
  index: number;
  onPick: (item: PaletteItem) => void;
  onHover: (index: number) => void;
}): JSX.Element | null {
  const { t } = useSettings();
  const listRef = useRef<HTMLDivElement>(null);

  // 方向键 / 过滤导致高亮项变化时，把选项滚进面板可视区（只滚列表自身，不带动外层）。
  // 在绘制前调整，避免高亮已经换到不可见位置时闪一帧。
  // 同时监听列表尺寸变化：扩展抽屉 dense 切换 / 窗口缩放 / 字号变化会改变可见高度，
  // 原高亮项可能瞬间落入被裁区域，需要重新滚入。
  useLayoutEffect(() => {
    const container = listRef.current;
    if (!container) return;
    const reveal = (): void => {
      const selected = container.querySelector<HTMLElement>(
        '[role="option"][aria-selected="true"]',
      );
      if (!selected) return;
      const containerRect = container.getBoundingClientRect();
      const selectedRect = selected.getBoundingClientRect();
      const next = revealPaletteItemScrollTop(
        container.scrollTop,
        containerRect.top,
        containerRect.bottom,
        selectedRect.top,
        selectedRect.bottom,
      );
      if (next !== container.scrollTop) container.scrollTop = next;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(container);
    return () => observer.disconnect();
  }, [index, items]);

  if (items.length === 0) return null;

  return (
    // 根与卡片都是纵向 flex：列表必须是受外层高度约束的 `min-h-0 flex-1` 子项，
    // 若列表仍用固定 `max-h-56`（224px），会超出 Composer 外层的 200/130px 裁剪区，
    // 造成「滚到列表底了但选项仍被外层裁掉」（M87 评审发现）。
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <div
        // 与输入框区分开：略浅一层的浮层底色 + 更强阴影，避免两块卡片「一样重」。
        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-popover shadow-md"
        // 语言无关锚点：自动化与快捷键都靠它定位（与扩展抽屉同一约定）。
        data-composer-palette={mode}
        role="listbox"
        aria-label={mode === "slash" ? t("palette.commandLabel") : t("palette.fileLabel")}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 py-1.5">
          <span className="text-2xs font-medium text-muted-foreground">
            {mode === "slash" ? t("palette.commands") : t("palette.files")}
          </span>
          <span className="ml-auto shrink-0 text-2xs text-muted-foreground">
            {t("palette.hint")}
          </span>
        </div>

        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto py-1">
          {items.map((item, itemIndex) => {
            const Icon = iconFor(item.kind);
            return (
              <button
                key={item.key}
                type="button"
                role="option"
                aria-selected={itemIndex === index}
                onMouseEnter={() => onHover(itemIndex)}
                onClick={() => onPick(item)}
                className={cn(
                  "flex w-full items-center gap-2 px-3 py-1 text-left transition-colors",
                  // 选中行除了底色，再加一条内嵌的左缘强调条：
                  // 深色下 `--accent` 与卡片底色很接近，只靠底色几乎看不出选中（实测）。
                  itemIndex === index
                    ? "bg-accent text-accent-foreground shadow-[inset_2px_0_0_hsl(var(--primary))]"
                    : "hover:bg-accent/50",
                )}
              >
                <Icon className="size-3 shrink-0 opacity-60" />
                <span className="min-w-0 shrink-0 truncate font-mono text-xs">{item.label}</span>
                {item.hint ? (
                  <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">
                    {item.hint}
                  </span>
                ) : null}
                {itemIndex === index ? (
                  <ChevronRight className="ml-auto size-3 shrink-0 opacity-40" />
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
