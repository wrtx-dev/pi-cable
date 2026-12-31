/**
 * 手动压缩上下文的确认框（AGENTS.md §7.9）。
 *
 * 为什么不放进 ctx 浮层菜单：用户反馈「压缩不要放在菜单里」——
 * 这是个**主动的空间管理动作**，藏在明细浮层里等于不可发现。
 * 入口只有 `/` 面板的应用动作「压缩上下文」（状态栏按钮已按 §7.9 删除）。
 *
 * 为什么还要确认一次：压缩会把较早的消息换成摘要（内容不丢，但模型看不到原文），
 * 误触的代价是模型突然忘记前文，所以不做一键直跑。
 */

import { Archive } from "lucide-react";
import { useEffect, useState } from "react";
import { Textarea } from "@renderer/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { formatCompact } from "@renderer/lib/format";
import { useSettings } from "@renderer/hooks/useSettings";
import type { SessionStats } from "@shared/types";

/**
 * 压缩确认框。
 *
 * @param props.open 是否打开。
 * @param props.stats 当前统计（用于展示压缩前的上下文占用）。
 * @param props.compacting 是否已经 在压缩（按钮置灰）。
 * @param props.initialInstructions 打开时预填的自定义指令（`/compact <说明>` 用）。
 * @param props.onOpenChange 开关变化。
 * @param props.onConfirm 确认压缩（带回自定义指令；空串表示不指定）。
 */
export function CompactDialog({
  open,
  stats,
  compacting,
  initialInstructions = "",
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  stats: SessionStats | null;
  compacting: boolean;
  initialInstructions?: string;
  onOpenChange: (open: boolean) => void;
  onConfirm: (customInstructions: string) => void;
}): JSX.Element {
  const { t } = useSettings();
  const context = stats?.contextUsage;
  /** 自定义压缩指令（对应 TUI `/compact <instructions>`）。 */
  const [instructions, setInstructions] = useState(initialInstructions);

  // 打开时按预填值（`/compact <说明>`）或空白初始化；关闭时清空，
  // 下一次普通打开不会沿用上一次的指令。放在「打开/关闭」双分支，
  // 避免预填文本第一帧被旧值覆盖。
  useEffect(() => {
    setInstructions(open ? initialInstructions : "");
  }, [initialInstructions, open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("common.close")} className="max-w-md">
        <DialogTitle className="flex items-start gap-2 pr-8 text-sm">
          <Archive className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          {t("compact.title")}
        </DialogTitle>
        <DialogDescription className="mt-1 pl-6 text-2xs">
          {t("compact.desc")}
        </DialogDescription>

        {context ? (
          <div className="mt-3 flex items-center justify-between rounded-md border border-border bg-muted/40 px-3 py-1.5 pl-6 text-2xs">
            <span className="text-muted-foreground">{t("compact.current")}</span>
            <span className="font-mono">
              {context.tokens === null
                ? "—"
                : `${formatCompact(context.tokens)} / ${formatCompact(context.contextWindow)}`}
            </span>
          </div>
        ) : null}

        {/* 自定义指令：对齐 TUI 的 `/compact [instructions]`。留空即按 Pi 的默认摘要策略。
            `label` 用 `htmlFor` 显式关联、提示用 `aria-describedby` —— 把提示写进
            `label` 内部会让它被拼进输入框的可访问名，读屏时会念一整句说明。 */}
        <div className="mt-3 pl-6">
          <label
            htmlFor="compact-instructions"
            className="block text-2xs text-muted-foreground"
          >
            {t("compact.instructions")}
          </label>
          <div className="mt-1 rounded-md border border-border bg-background px-1.5 py-1 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20">
            <Textarea
              id="compact-instructions"
              value={instructions}
              onChange={(event) => setInstructions(event.target.value)}
              placeholder={t("compact.instructionsPlaceholder")}
              rows={2}
              // 压缩进行中时和确认按钮一起禁用：语义一致，不会让人以为还能改。
              disabled={compacting}
              aria-describedby="compact-instructions-hint"
              className="font-mono text-2xs"
              // 语言无关锚点：CDP 回归脚本与快捷键都靠它定位（与扩展抽屉同一约定）。
              data-compact-instructions=""
            />
          </div>
          <span id="compact-instructions-hint" className="t-meta mt-1 block">
            {t("compact.instructionsHint")}
          </span>
        </div>

        <p className="mt-3 pl-6 text-2xs leading-relaxed text-muted-foreground">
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
              onConfirm(instructions);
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
