/**
 * 输入框左上方的工作状态指示（AGENTS.md §7.1）。
 *
 * 由两部分组成，缺一不可：
 * - **方形进度块**：一个圆角小方块里反复扫过的填充条，不需要知道百分比
 *   （Pi 不提供 token 进度），只表达「在跑」；
 * - **一句话**：每轮工作随机取一句（§`work-phrases`），文字上有金属光泽左右扫过
 *   （`--metal-sheen` 动画），让等待有生气但不抢眼。
 *
 * 只在工作中有位置：空闲时整块不渲染，输入框因此不会上下跳。
 */

import { useEffect, useRef, useState } from "react";
import { cn } from "@renderer/lib/utils";
import { useSettings } from "@renderer/hooks/useSettings";
import { pickWorkPhraseIndex, WORK_PHRASE_KEYS } from "@renderer/lib/work-phrases";

/**
 * 工作状态指示。
 *
 * @param props.active 是否正在工作（生成中或压缩中）。
 */
export function WorkIndicator({ active }: { active: boolean }): JSX.Element | null {
  const { t } = useSettings();
  /** 当前这句文案的下标；每轮开始时重新随机。 */
  const [phraseIndex, setPhraseIndex] = useState<number>(() => pickWorkPhraseIndex(undefined));
  /** 上一轮用过的下标：随机时避开它，避免连着两轮同一句。 */
  const previousRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!active) return;
    // 每一轮工作**开始时**换一句：`active` 由 false 变 true 只发生一次。
    const next = pickWorkPhraseIndex(previousRef.current);
    previousRef.current = next;
    setPhraseIndex(next);
  }, [active]);

  if (!active) return null;

  return (
    <div className="flex items-center gap-2 px-1 pb-1.5" data-work-indicator="">
      {/* 方形进度：内条反复从左扫到右（`square-progress` 动画，见 globals.css）。 */}
      <span
        aria-hidden
        className="relative grid size-3.5 shrink-0 place-items-center overflow-hidden rounded-[3px] bg-muted"
      >
        <span className="absolute inset-[2px] overflow-hidden rounded-[2px]">
          <span className="square-progress block h-full w-1/3 rounded-[2px] bg-foreground/70" />
        </span>
      </span>

      <span
        role="status"
        aria-live="polite"
        className={cn("metal-sheen select-none text-2xs", "text-muted-foreground")}
      >
        {t(WORK_PHRASE_KEYS[phraseIndex] as Parameters<typeof t>[0])}
      </span>
    </div>
  );
}
