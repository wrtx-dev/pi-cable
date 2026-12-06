/**
 * 输入框左上方的工作状态指示（AGENTS.md §7.1）。
 *
 * 由两部分组成，缺一不可：
 * - **方形进度环**：对齐 Pi TUI 的做法 —— 一个圆角方框的**边框**上有一段高亮
 *   绕着四边走（SVG `stroke-dasharray` + `stroke-dashoffset` 动画）。不需要百分比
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
    // 左边缘与输入框卡片对齐：外层由 App 提供与 Composer 相同的 px-6 + max-w-[46rem]，
    // 这里**不能再加水平内边距**（早先的 px-1 让它比输入框右移了 4px，用户实测发现）。
    <div className="flex items-center gap-2 pb-1.5" data-work-indicator="">
      {/* 方形进度环：高亮段绕方框四边走一圈（`.square-orbit`，见 globals.css）。
          尺寸 14px，与输入框左侧留白同起点。 */}
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        className="size-3.5 shrink-0 overflow-visible text-foreground"
        fill="none"
      >
        {/* 轨道：整圈弱色，保证「空」的时候也能看出这是个方框。 */}
        <rect
          x="1.25"
          y="1.25"
          width="13.5"
          height="13.5"
          rx="2.5"
          stroke="currentColor"
          strokeOpacity="0.16"
          strokeWidth="1.6"
        />
        {/* 高亮段：dash 长度 8 / 间隙 42（周长约 50），靠 dashoffset 动画绕行。 */}
        <rect
          x="1.25"
          y="1.25"
          width="13.5"
          height="13.5"
          rx="2.5"
          className="square-orbit"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeDasharray="8 42"
        />
      </svg>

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
