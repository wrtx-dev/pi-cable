/**
 * 分叉会话的选择框（AGENTS.md §7.13，对齐 TUI 的 `/fork`）。
 *
 * 列表来自 RPC `get_fork_messages`（每条历史用户消息的 `entryId` + 文本）。
 * 选中一条后 `fork` 会**新建一个空会话**并把原文返回 —— TUI 把原文放回编辑器
 * 让用户改完再发，这里同样把原文预填进输入框。
 *
 * 为什么用对话框而不是下拉菜单：消息可能很长，需要多行预览与滚动。
 */

import { useEffect, useRef, useState } from "react";
import { GitBranch, Loader2 } from "lucide-react";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";

/** 一条可分叉的消息。 */
export interface ForkTarget {
  /** Pi 的 entry id。 */
  entryId: string;
  /** 消息文本（可能为空）。 */
  text: string;
}

/**
 * 分叉选择框。
 *
 * @param props.open 是否打开。
 * @param props.onOpenChange 开关变化。
 * @param props.load 拉取候选（打开时调用）。
 * @param props.onPick 选中一条后执行分叉。
 */
export function ForkDialog({
  open,
  onOpenChange,
  load,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  load: () => Promise<ForkTarget[]>;
  onPick: (entryId: string) => Promise<void>;
}): JSX.Element {
  const { t } = useSettings();
  /** 候选消息。 */
  const [items, setItems] = useState<ForkTarget[]>([]);
  /** 正在拉取候选（初值为 true：首帧不该先闪一行「没有可分叉的消息」）。 */
  const [loading, setLoading] = useState(true);
  /** 当前高亮的条目（键盘与鼠标共用）。 */
  const [selected, setSelected] = useState(0);
  /** 正在执行分叉（防止连点）。 */
  const [busy, setBusy] = useState(false);

  /** 列表容器：键盘处理与自动聚焦都挂在它上面。 */
  const listRef = useRef<HTMLUListElement>(null);

  // 每次打开都重新拉：会话可能刚发过几条消息。
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setSelected(0);
    // 先清掉上一次的候选：否则重开时会先闪一帧「别的会话」的消息。
    setItems([]);
    // 上一次的 fork 可能还在途；重开时不能因此静默丢弃本次点击。
    setBusy(false);
    void load()
      .then((next) => {
        if (!cancelled) setItems(next);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      setLoading(false);
    };
  }, [load, open]);

  /**
   * 执行分叉（关闭对话框由调用方负责）。
   *
   * @param entryId 目标消息 id。
   */
  const pick = async (entryId: string): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      await onPick(entryId);
    } finally {
      setBusy(false);
    }
  };

  // 候选就绪或选中项变化时把焦点放到列表上：Radix 默认把焦点给页脚按钮，
  // 那样 `↑↓` 不会冒泡到列表，`fork.hint` 里写的键盘操作实际上用不了（实测）。
  useEffect(() => {
    if (!open || loading || items.length === 0) return;
    listRef.current?.focus();
  }, [items.length, loading, open]);

  // 选中项滚动到可视区内（列表可能很长）。
  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-fork-index="${selected}"]`);
    node?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-lg"
        closeLabel={t("common.close")}
        data-fork-dialog=""
        // 键盘处理挂在内容区而不是列表：焦点初始落在页脚按钮上时，
        // 列表上的 onKeyDown 根本收不到事件（实测键盘完全失效）。
        onKeyDown={(event) => {
          if (items.length === 0) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setSelected((previous) => (previous + 1) % items.length);
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setSelected((previous) => (previous - 1 + items.length) % items.length);
          } else if (event.key === "Enter") {
            event.preventDefault();
            const target = items[selected];
            if (!target) return;
            onOpenChange(false);
            void pick(target.entryId);
          }
        }}
      >
        <DialogTitle className="flex items-center gap-2 pr-8 text-sm">
          <GitBranch className="size-4 shrink-0 text-muted-foreground" />
          {t("fork.title")}
        </DialogTitle>
        <DialogDescription className="mt-1 text-2xs">{t("fork.desc")}</DialogDescription>

        {loading ? (
          <p className="mt-3 flex items-center gap-1.5 text-2xs text-muted-foreground" role="status">
            <Loader2 className="size-3 animate-spin" />
            {t("common.loading")}
          </p>
        ) : items.length === 0 ? (
          <p className="mt-3 text-2xs text-muted-foreground" role="status">
            {t("fork.none")}
          </p>
        ) : (
          <ul
            ref={listRef}
            // 可聚焦 + 由 `aria-activedescendant` 指向当前项：读屏器会在移动时播报。
            tabIndex={0}
            aria-activedescendant={items[selected] ? `fork-option-${selected}` : undefined}
            className="mt-3 max-h-[50vh] space-y-1 overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
            role="listbox"
            aria-label={t("fork.title")}
          >
            {items.map((item, index) => (
              <li key={item.entryId} role="presentation">
                <button
                  type="button"
                  id={`fork-option-${index}`}
                  role="option"
                  aria-selected={index === selected}
                  data-fork-index={index}
                  onMouseEnter={() => setSelected(index)}
                  onClick={() => {
                    onOpenChange(false);
                    void pick(item.entryId);
                  }}
                  className={cn(
                    "w-full rounded-md border border-transparent px-2.5 py-1.5 text-left transition-colors",
                    index === selected
                      ? "border-border bg-accent/60"
                      : "hover:bg-accent/40",
                  )}
                  data-fork-item=""
                >
                  <span className="line-clamp-2 break-words text-xs">{item.text || t("fork.empty")}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-2xs text-muted-foreground">{t("fork.hint")}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
