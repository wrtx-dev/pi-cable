/**
 * 工作状态文案池（AGENTS.md §7.1）。
 *
 * 输入框左上方那句「正在努力工作」每轮随机取一句：同一个人盯着同一句话
 * 等待几十秒会格外焦躁，换着花样至少能让等待有点生气。
 *
 * 约定：
 * - 这里只放**消息键**，文案本身在 `shared/i18n.ts`（§18 禁止硬编码界面文案）；
 * - 选句时避开上一轮用过的那句，避免连着两轮重复。
 */

/** 全部可选文案的键（顺序即展示顺序，与文案池一一对应）。 */
export const WORK_PHRASE_KEYS = [
  "work.phrase1",
  "work.phrase2",
  "work.phrase3",
  "work.phrase4",
  "work.phrase5",
  "work.phrase6",
  "work.phrase7",
  "work.phrase8",
  "work.phrase9",
  "work.phrase10",
  "work.phrase11",
  "work.phrase12",
  "work.phrase13",
  "work.phrase14",
  "work.phrase15",
  "work.phrase16",
  "work.phrase17",
  "work.phrase18",
  "work.phrase19",
  "work.phrase20",
  "work.phrase21",
  "work.phrase22",
  "work.phrase23",
  "work.phrase24",
  "work.phrase25",
  "work.phrase26",
  "work.phrase27",
  "work.phrase28",
] as const;

/** 文案键类型。 */
export type WorkPhraseKey = (typeof WORK_PHRASE_KEYS)[number];

/**
 * 随机挑一句，尽量不与上一句重复。
 *
 * @param previous 上一轮用过的下标；首次调用传 undefined。
 * @param random 随机源（测试注入，便于断言）。
 * @returns 选中的下标。
 */
export function pickWorkPhraseIndex(
  previous: number | undefined,
  random: () => number = Math.random,
): number {
  const total = WORK_PHRASE_KEYS.length;
  const raw = Math.floor(random() * total);
  const index = Math.min(Math.max(raw, 0), total - 1);
  if (previous === undefined || index !== previous) return index;
  // 撞上了就往后挪一格（环回），比反复重抽更可预测。
  return (index + 1) % total;
}
