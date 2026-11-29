/**
 * 手动压缩上下文的确认框（AGENTS.md §7.9）。
 *
 * 为什么不放进 ctx 浮层菜单：用户反馈「压缩不要放在菜单里」——
 * 这是个**主动的空间管理动作**，藏在明细浮层里等于不可发现。
 * 现在状态栏有独立按钮，点开就是这个确认框。
 *
 * 为什么还要确认一次：压缩会把较早的消息换成摘要（内容不丢，但模型看不到原文），
 * 误触的代价是模型突然忘记前文，所以不做一键直跑。
 */

import { Archive } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { formatCompact } from "@renderer/components/UsagePopover";
import { useSettings } from "@renderer/hooks/useSettings";
import type { SessionStats } from "@shared/types";

/**
 * 压缩确认框。
 *
 * @param props.open 是否打开。
 * @param props.stats 当前统计（用于展示压缩前的上下文占用）。
 * @param props.compacting 是否已经 在压缩（按钮置灰）。
 * @param props.onOpenChange 开关变化。
 * @param props.onConfirm 确认压缩。
 */
export function CompactDialog({
  open,
  stats,
  compacting,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  stats: SessionStats | null;
  compacting: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}): JSX.Element {
  const { t } = useSettings();
  const context = stats?.contextUsage;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("common.close")} className="max-w-md">
        <DialogTitle className="flex items-start gap-2 pr-8 text-sm">
          <Archive className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          {t("compact.title")}
        </DialogTitle>
        <DialogDescription className="mt-1 pl-6 text-[0.6875rem]">
          {t("compact.desc")}
        </DialogDescription>

        {context ? (
          <div className="mt-3 flex items-center justify-between rounded-md border border-border bg-muted/40 px-3 py-1.5 pl-6 text-[0.6875rem]">
            <span className="text-muted-foreground">{t("compact.current")}</span>
            <span className="font-mono">
              {context.tokens === null
                ? "—"
                : `${formatCompact(context.tokens)} / ${formatCompact(context.contextWindow)}`}
            </span>
          </div>
        ) : null}

        <p className="mt-3 pl-6 text-[0.6875rem] leading-relaxed text-muted-foreground">
          {t("compact.warning")}
        </p>

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-md border border-border px-3 py-1.5 text-xs transition-colors hover:bg-accent"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            disabled={compacting}
            onClick={() => {
              onOpenChange(false);
              onConfirm();
            }}
            className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
          >
            {compacting ? t("status.compacting") : t("compact.confirm")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
