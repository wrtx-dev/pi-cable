/**
 * 用户消息快速导航的纯逻辑（AGENTS.md §7.1）。
 *
 * 把消息渲染块映射成「用户输入的提问」列表，供右侧悬浮导航器
 * 少量时显示纵向指示块、大量时显示数字上下排列（当前 / 分隔线 / 总数）的窄胶囊与提问目录。
 *
 * 只处理可见的 user 消息（`splitIntoSections` 后 user 消息永远是 `visible`）；
 * 不依赖 React / DOM，便于单测。
 */

import type { ChatSection } from "./chat-sections";
import type { ChatEntry } from "./chat-state";
import type { UserMessage } from "@shared/types";

/** 指示块单个命中区高度（与 `UserMessageNav.tsx` 的 `size-6` 对应）。 */
export const USER_NAV_TICK_SIZE = 24;
/** 指示块之间的竖向间距（与 `gap-0.5` 对应）。 */
export const USER_NAV_TICK_GAP = 2;
/** 指示块轨道上下内边距之和（与 `py-1` 对应）。 */
export const USER_NAV_TICK_PADDING_Y = 8;
/** 轨道与对话区上下边缘的呼吸留白之和（避免贴边）。 */
export const USER_NAV_TICK_EDGE_MARGIN = 16;

/**
 * 纵向窄胶囊在聊天内容区右侧需要预留的最小宽度（CSS 像素）。
 *
 * 计数改为上下排列（上：当前第几个；分隔线；下：总数），宽度只取决于较大的那个数
 * （即总数的位数，不再按「当前/总数」两颗数 + 斜杠估算）。
 * 胶囊宽度构成：边框 2 + 左右内边距 4 + 内容列宽度 `max(24, 总位数 × 7px)`，
 * 再取 `min-w-8`（32px 胶囊宽度）为下限；加右侧偏移 8 与最小间距 12。
 * 4 位以上总数时胶囊与预留随位数增长，避免压到气泡。
 *
 * @param total 用户消息总数。
 * @returns 内容区右侧预留像素。
 */
export function userNavCapsuleReservePx(total: number): number {
  const digits = String(Math.max(0, Math.floor(total))).length;
  // 胶囊宽度至少 32（min-w-8）；7px/字符 + 6px（边框与左右内边距）覆盖更长计数。
  const pillWidth = Math.max(32, 6 + 7 * digits);
  return pillWidth + 20;
}

/** 用户消息导航器的呈现形态。 */
export type UserNavVariant = "hidden" | "ticks" | "capsule";

/**
 * 按对话区高度计算能完整容纳多少条纵向指示块。
 *
 * 轨道高度 = n × 24 + (n − 1) × 2 + 8（上下 4px 内边距），
 * 再给上下边缘留出共 16px 呼吸空间；放不下的条数改用胶囊。
 *
 * @param viewportHeight 对话区可用高度（CSS 像素）；0 表示尚未测量。
 * @returns 可容纳的指示块数量（0 表示一个也放不下）。
 */
export function userNavTickCapacity(viewportHeight: number): number {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) return 0;
  const available =
    viewportHeight - USER_NAV_TICK_PADDING_Y - USER_NAV_TICK_EDGE_MARGIN;
  if (available < USER_NAV_TICK_SIZE) return 0;
  return Math.max(
    0,
    Math.floor(
      (available + USER_NAV_TICK_GAP) / (USER_NAV_TICK_SIZE + USER_NAV_TICK_GAP),
    ),
  );
}

/**
 * 根据用户消息数量与对话区高度选择导航器形态。
 *
 * - <2 条：不渲染（没有可跳转的多个提问）；
 * - 能以纵向指示块完整放下（数量 ≤ 当前高度容量）：指示块；
 * - 放不下：纵向窄胶囊（上一条 / 当前第几个与总数上下排列的目录按钮 / 下一条）；
 * - 视口高度尚未测量（null / undefined）时先按指示块渲染，首帧测量后立即按实际高度切换；
 *   测量结果就是 0（对话区被压到 0 / 处于隐藏页）时按容量 0 判定，≥2 条直接走胶囊，
 *   避免为不可见区域挂载大量指示块。
 *
 * @param count 用户消息条数。
 * @param viewportHeight 对话区可用高度（CSS 像素）；null 表示尚未测量。
 * @returns 呈现形态。
 */
export function userNavVariant(
  count: number,
  viewportHeight: number | null = null,
): UserNavVariant {
  if (count < 2) return "hidden";
  if (viewportHeight !== null && count > userNavTickCapacity(viewportHeight)) {
    return "capsule";
  }
  return "ticks";
}

/** 导航目录中的一个用户消息目标。 */
export interface UserMessageTarget {
  /** 从 0 开始的用户消息序号（与界面 `1/N` 对应 +1）。 */
  ordinal: number;
  /** 虚拟列表的 section 行下标（`virtualizer.scrollToIndex` 用）。 */
  sectionIndex: number;
  /** 稳定条目 key（React key）。 */
  key: string;
  /** 单行化后的预览文本（最多 120 字符，已折叠空白）。 */
  preview: string;
}

/** 预览文本最大字符数。 */
export const USER_NAV_PREVIEW_LIMIT = 120;

/** 预览缓存：按 entry 对象引用复用（流式期间历史用户消息对象保持不变）。 */
const previewCache = new WeakMap<ChatEntry, string>();

/**
 * 生成用户消息预览：折叠空白、截断到 120 个 code point。
 *
 * 用 `for...of` 逐字符扫描并在到上限时立刻停止，避免 `Array.from(全文)`
 * 在超长历史消息上每次流式 delta 都展开整个字符串。
 *
 * @param text 用户消息原文。
 * @returns 预览文本。
 */
function buildPreview(text: string): string {
  let preview = "";
  let count = 0;
  let pendingSpace = false;
  let started = false;
  for (const char of text) {
    if (/\s/u.test(char)) {
      if (started) pendingSpace = true;
      continue;
    }
    if (pendingSpace) {
      if (count >= USER_NAV_PREVIEW_LIMIT) break;
      preview += " ";
      count += 1;
      pendingSpace = false;
    }
    if (count >= USER_NAV_PREVIEW_LIMIT) break;
    preview += char;
    count += 1;
    started = true;
  }
  return preview;
}

/**
 * 提取用户消息纯文本。
 *
 * @param message 用户消息。
 * @returns 拼接后的文本（图片块不参与；可能是空串）。
 */
export function userMessageText(message: UserMessage): string {
  if (typeof message.content === "string") return message.content;
  return message.content
    .filter((block): block is Extract<(typeof message.content)[number], { type: "text" }> =>
      block.type === "text",
    )
    .map((block) => block.text)
    .join("\n");
}

/**
 * 把 section 列表映射成可供导航的用户消息条目。
 *
 * @param sections `splitIntoSections` 的结果。
 * @returns 用户消息目标列表（按出现顺序）。
 */
export function buildUserMessageTargets(sections: ChatSection[]): UserMessageTarget[] {
  const targets: UserMessageTarget[] = [];
  sections.forEach((section, sectionIndex) => {
    if (section.kind !== "visible") return;
    const entry = section.entries[0];
    if (!entry || entry.message.role !== "user") return;
    let preview = previewCache.get(entry);
    if (preview === undefined) {
      preview = buildPreview(userMessageText(entry.message));
      previewCache.set(entry, preview);
    }
    targets.push({
      ordinal: targets.length,
      sectionIndex,
      key: entry.key,
      preview,
    });
  });
  return targets;
}

/**
 * 根据虚拟列表布局偏移判断当前激活的用户消息序号。
 *
 * 取「最后一条起点在滚动位置之上（`start <= scrollOffset`）」的用户消息，
 * 这样当用户滚到两条提问之间的超长助手回答中段、视口里没有 user 行时，
 * 激活项仍停在这一轮对应的提问，而不是停留在旧值或提前跳到下一轮。
 * 视口位于第一条提问之前时回退到第一条。
 *
 * @param targets 用户消息目标列表（按 sectionIndex 升序）。
 * @param rows 虚拟列表测量项（`measurementsCache`：index / start / end）。
 * @param scrollOffset 当前滚动偏移。
 * @returns 激活的用户消息 ordinal；没有任何可定位目标时为 null。
 */
export function activeUserOrdinalAtScroll(
  targets: UserMessageTarget[],
  rows: Array<{ index: number; start: number; end: number }>,
  scrollOffset: number,
): number | null {
  if (targets.length === 0) return null;
  const rowBySection = new Map<number, { start: number; end: number }>();
  for (const row of rows) rowBySection.set(row.index, { start: row.start, end: row.end });
  let above: number | null = null;
  let firstAvailable: number | null = null;
  for (const target of targets) {
    const row = rowBySection.get(target.sectionIndex);
    if (!row) continue;
    if (firstAvailable === null) firstAvailable = target.ordinal;
    if (row.start <= scrollOffset + 1) {
      above = target.ordinal;
    } else if (above === null) {
      // 还在第一条提问之前：按即将到来的第一条标记。
      return target.ordinal;
    } else {
      break;
    }
  }
  return above ?? firstAvailable;
}

/**
 * 上一条 / 下一条用户消息的边界夹紧。
 *
 * @param current 当前序号（可能为 -1）。
 * @param count 用户消息总数。
 * @param delta -1 上一条 / +1 下一条。
 * @returns 目标序号；没有可跳转目标时返回 null。
 */
export function steppingUserOrdinal(current: number, count: number, delta: -1 | 1): number | null {
  if (count <= 0 || !Number.isFinite(current)) return null;
  if (current === -1) return delta === 1 ? 0 : null;
  if (current < 0) return null;
  // 越过末尾（脏状态）：上一条钳到末条，下一条无目标。
  if (current >= count) return delta === -1 ? count - 1 : null;
  const next = current + delta;
  if (next < 0 || next >= count) return null;
  return next;
}
