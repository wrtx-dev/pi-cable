/**
 * 会话树查看器（AGENTS.md §7.13，对齐 TUI 的 `/tree`）。
 *
 * **只读**：RPC 只有 `get_tree`，没有「移动 leaf / 切换分支」的命令，
 * 所以这里不提供「点击切换分支」——与其给一个点了没反应的按钮，
 * 不如把限制写在界面上，并提供唯一能做的事：从用户消息分叉。
 *
 * 展示规则：按先序缩进展示，当前活动分支（从 `leafId` 上溯）高亮，
 * 用户消息行带「从此分叉」。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GitBranch, Loader2 } from "lucide-react";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { useSettings } from "@renderer/hooks/useSettings";
import { flattenTree, type TreeRow } from "@renderer/lib/session-tree";
import { cn } from "@renderer/lib/utils";
import type { SessionTreeView } from "@shared/types";

/**
 * 会话树弹窗。
 *
 * @param props.open 是否打开。
 * @param props.onOpenChange 开关变化。
 * @param props.load 拉取会话树（打开时调用）。
 * @param props.onFork 从某个用户消息分叉。
 */
export function TreeDialog({
  open,
  onOpenChange,
  load,
  onFork,
  forkDisabled = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  load: () => Promise<SessionTreeView>;
  onFork: (entryId: string) => Promise<void>;
  /**
   * 禁止分叉（生成中）。
   *
   * 与面板动作同一道护栏：分叉会换掉会话文件并整体回填，把在途的流丢掉。
   */
  forkDisabled?: boolean;
}): JSX.Element {
  const { t } = useSettings();
  /** 当前树；未加载时为 null。 */
  const [tree, setTree] = useState<SessionTreeView | null>(null);
  /** 正在拉取。 */
  const [loading, setLoading] = useState(true);
  /** 正在执行分叉（防止连点）。 */
  const [busy, setBusy] = useState(false);
  /** 读取失败的原因；与「空会话」区分开。 */
  const [error, setError] = useState<string | null>(null);
  /** 键盘高亮的行下标（roving tabindex 的落点）。 */
  const [cursor, setCursor] = useState(0);
  /** 行容器：键盘处理与焦点都挂在它上面。 */
  const listRef = useRef<HTMLUListElement>(null);

  // 关闭即清空：放在「关闭」这一拍，重开时第一帧就不会闪上一份树
  // （在 effect 里清是绘制之后，用户已经看到旧内容了）。
  useEffect(() => {
    if (open) return;
    setTree(null);
    setError(null);
    setLoading(true);
    setCursor(0);
    setBusy(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setBusy(false);
    void load()
      .then((next) => {
        if (!cancelled) setTree(next);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        // 与「空会话」区分：读取失败要能看出是失败，而不是「没有内容」。
        setError(reason instanceof Error ? reason.message : String(reason));
        setTree({ nodes: [], leafId: null });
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
   * 从某条用户消息分叉（由调用方关闭对话框并回填原文）。
   *
   * @param entryId 目标 entry id。
   */
  const fork = useCallback(
    async (entryId: string): Promise<void> => {
      if (busy || forkDisabled) return;
      setBusy(true);
      try {
        await onFork(entryId);
      } catch {
        // `onFork` 内部已把错误写进横幅；这里只保证不产生未处理的 rejection。
      } finally {
        setBusy(false);
      }
    },
    [busy, forkDisabled, onFork],
  );

  // 记忆化：父组件任何状态变化（例如流式）都会重渲染，重跑一次扁平化不必。
  const rows: TreeRow[] = useMemo(() => (tree ? flattenTree(tree) : []), [tree]);

  // 行就绪后把焦点交给列表：否则 Radix 聚焦在关闭按钮上，↑↓ 无法操作。
  useEffect(() => {
    if (!open || loading || rows.length === 0) return;
    listRef.current?.focus();
  }, [loading, open, rows.length]);

  // 缩进封顶：线性会话的深度等于消息数，不封顶会把预览挤成 0 宽。
  const indent = (depth: number): string => `${Math.min(depth, 6) * 14}px`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl" closeLabel={t("common.close")} data-tree-dialog="">
        <DialogTitle className="flex items-center gap-2 pr-8 text-sm">
          <GitBranch className="size-4 shrink-0 text-muted-foreground" />
          {t("tree.title")}
        </DialogTitle>
        <DialogDescription className="mt-1 text-2xs">{t("tree.desc")}</DialogDescription>

        {loading ? (
          <p className="mt-3 flex items-center gap-1.5 text-2xs text-muted-foreground" role="status">
            <Loader2 className="size-3 animate-spin" />
            {t("common.loading")}
          </p>
        ) : error ? (
          <p className="mt-3 text-2xs text-destructive" role="status">
            {t("tree.loadFailed", { detail: error })}
          </p>
        ) : rows.length === 0 ? (
          <p className="mt-3 text-2xs text-muted-foreground" role="status">
            {t("tree.empty")}
          </p>
        ) : (
          <ul
            ref={listRef}
            tabIndex={0}
            role="tree"
            aria-label={t("tree.title")}
            aria-activedescendant={rows[cursor] ? `tree-row-${cursor}` : undefined}
            className="mt-3 max-h-[55vh] space-y-0.5 overflow-y-auto pr-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
            data-tree-rows=""
            onKeyDown={(event) => {
              // roving 光标：↑↓ 移动、Enter 在用户消息上分叉、Esc 关闭。
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setCursor((previous) => Math.min(rows.length - 1, previous + 1));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setCursor((previous) => Math.max(0, previous - 1));
              } else if (event.key === "Enter") {
                const row = rows[cursor];
                if (!row?.canFork || forkDisabled) return;
                event.preventDefault();
                onOpenChange(false);
                void fork(row.entryId);
              }
            }}
          >
            {rows.map((row, index) => (
              <li
                key={row.entryId}
                id={`tree-row-${index}`}
                role="treeitem"
                aria-level={row.depth + 1}
                aria-selected={index === cursor}
                aria-current={row.isLeaf ? "true" : undefined}
                // 缩进表现层级（封顶 6 层）；`min-w-0` 保证长文本能截断。
                style={{ paddingLeft: indent(row.depth) }}
                onMouseEnter={() => setCursor(index)}
                onFocus={() => setCursor(index)}
                className={cn(
                  "flex items-start gap-1.5 rounded px-1.5 py-1",
                  row.onActiveBranch ? "bg-accent/40" : "opacity-70",
                  index === cursor && "ring-1 ring-inset ring-ring/30",
                )}
                data-tree-row={row.entryId}
              >
                <span
                  className={cn(
                    "mt-0.5 size-1.5 shrink-0 rounded-full",
                    row.isLeaf
                      ? "bg-foreground"
                      : row.onActiveBranch
                        ? "bg-foreground/50"
                        : "bg-muted-foreground/40",
                  )}
                  aria-hidden
                />
                <span className="t-meta mt-0.5 w-14 shrink-0 truncate font-mono">
                  {row.role ?? row.type}
                </span>
                {row.label ? (
                  <span className="mt-0.5 shrink-0 rounded bg-foreground/10 px-1 text-2xs">
                    {row.label}
                  </span>
                ) : null}
                <span
                  className="selectable min-w-0 flex-1 truncate text-2xs"
                  title={row.preview}
                >
                  {row.preview || t("tree.noText")}
                </span>
                {row.isLeaf ? (
                  <span className="shrink-0 rounded bg-foreground/10 px-1 text-2xs">
                    {t("tree.leaf")}
                  </span>
                ) : null}
                {row.canFork ? (
                  <button
                    type="button"
                    disabled={busy || forkDisabled}
                    onClick={() => {
                      onOpenChange(false);
                      void fork(row.entryId);
                    }}
                    aria-label={`${t("tree.fork")}: ${row.preview}`}
                    className="shrink-0 rounded border border-border/70 px-1.5 text-2xs text-foreground/80 transition-colors hover:bg-accent disabled:opacity-50"
                    title={forkDisabled ? t("error.branchWhileStreaming") : t("tree.forkHint")}
                    data-tree-fork=""
                  >
                    {t("tree.fork")}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-3 flex items-center justify-between gap-2">
          {/* 明确写出限制：分支导航没有 RPC，点击切换做不到。 */}
          <span className="text-2xs text-muted-foreground">{t("tree.readOnly")}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
