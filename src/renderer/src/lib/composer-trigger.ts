/**
 * 输入框内 `/` 命令与 `@` 文件引用的纯逻辑（AGENTS.md §7.1）。
 *
 * 两类触发词都只在「光标处、且位于行首或空白之后」生效，
 * 这样邮件地址里的 `@`、路径里的 `/` 不会被误判。
 *
 * 这里不碰 DOM 也不碰 fs：候选数据由主进程提供，插入文本由 Composer 负责，
 * 于是这些规则可以单独测试。
 */

import type { PiCommandInfo } from "@shared/types";

/** 触发词类型。 */
export type TriggerKind = "slash" | "mention";

/** 一次触发命中的结果。 */
export interface TriggerMatch {
  /** 哪一类触发词。 */
  kind: TriggerKind;
  /** 触发词在文本中的起始下标（含 `@` / `/` 本身）。 */
  start: number;
  /** 已输入的查询串（不含触发词）。 */
  query: string;
}

/**
 * 判断某个下标之前的字符是否允许触发词出现。
 *
 * @param text 全文。
 * @param index 触发词所在位置。
 * @returns 位于行首或空白之后时返回 true。
 */
function atTokenBoundary(text: string, index: number): boolean {
  if (index === 0) return true;
  return /\s/u.test(text[index - 1]);
}

/**
 * 解析光标处的触发词。
 *
 * 规则：
 * - `/` 只在**文本开头**触发（斜杠命令是整条消息，不是行内语法）；
 * - `@` 在行首或空白之后触发，查询串到下一个空白为止；
 * - 支持 `@"带空格的路径` 这种写法，查询串取引号内内容。
 *
 * @param text 输入框全文。
 * @param caret 光标位置（0..text.length）。
 * @returns 命中信息；不在触发状态时返回 null。
 */
export function detectTrigger(text: string, caret: number): TriggerMatch | null {
  const upto = text.slice(0, Math.max(0, Math.min(caret, text.length)));

  // ---- 斜杠命令：整条消息以 `/` 开头，且还没输入空格 ----
  if (upto.startsWith("/")) {
    const rest = upto.slice(1);
    // 出现空白就说明命令名已经结束，进入参数区，不再补全。
    if (!/\s/u.test(rest)) return { kind: "slash", start: 0, query: rest };
    return null;
  }

  // ---- 文件引用：从光标往回找最近的 `@` ----
  const at = upto.lastIndexOf("@");
  if (at === -1 || !atTokenBoundary(upto, at)) return null;

  const tail = upto.slice(at + 1);
  // 引号形式：`@"a b` → 查询串是 `a b`
  if (tail.startsWith('"')) {
    const body = tail.slice(1);
    if (body.includes('"')) return null;
    // 引号内允许空格，所以不能按空白截断。
    if (/\s$/u.test(body) && body.trim() === "") return { kind: "mention", start: at, query: "" };
    return { kind: "mention", start: at, query: body };
  }

  // 普通形式：遇到空白即结束。
  if (/\s/u.test(tail)) return null;
  return { kind: "mention", start: at, query: tail };
}

/**
 * 把命令列表按查询串过滤排序。
 *
 * 排序优先级：前缀命中 > 包含命中；同组内保持 Pi 给出的原顺序
 * （技能与模板的顺序在 Pi 侧有意义）。
 *
 * @param commands 全部命令。
 * @param query 已输入的查询串（不含 `/`）。
 * @returns 过滤后的命令列表。
 */
export function filterCommands(commands: PiCommandInfo[], query: string): PiCommandInfo[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return commands;

  const prefix: PiCommandInfo[] = [];
  const contains: PiCommandInfo[] = [];
  for (const command of commands) {
    const name = command.name.toLowerCase();
    if (name.startsWith(needle)) prefix.push(command);
    else if (name.includes(needle) || (command.description ?? "").toLowerCase().includes(needle)) {
      contains.push(command);
    }
  }
  return [...prefix, ...contains];
}

/** 补全列表里的一行（文件或目录）。 */
export interface FileCandidate {
  /** 相对路径（`/` 分隔）。 */
  path: string;
  /** 目录不可直接引用，回车只补全路径前缀。 */
  isDirectory: boolean;
}

/**
 * 把文件列表按查询串过滤，并按相关度排序。
 *
 * 排序：路径前缀 > 文件名前缀 > 路径包含，同组按路径长度（更短的更常用）。
 *
 * @param files 全部文件条目。
 * @param query 已输入的查询串。
 * @param limit 最多返回多少条（默认 40，够看又不卡）。
 * @returns 过滤后的候选。
 */
export function filterFiles(
  files: FileCandidate[],
  query: string,
  limit = 40,
): FileCandidate[] {
  const needle = query.trim().toLowerCase().replace(/^"|"$/gu, "");
  const scored: Array<{ item: FileCandidate; rank: number }> = [];

  for (const file of files) {
    const path = file.path.toLowerCase();
    if (needle === "") {
      scored.push({ item: file, rank: 2 });
      continue;
    }
    const base = path.slice(path.lastIndexOf("/") + 1);
    if (path.startsWith(needle)) scored.push({ item: file, rank: 0 });
    else if (base.startsWith(needle)) scored.push({ item: file, rank: 1 });
    else if (path.includes(needle)) scored.push({ item: file, rank: 2 });
  }

  scored.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.item.isDirectory !== b.item.isDirectory) return a.item.isDirectory ? -1 : 1;
    if (a.item.path.length !== b.item.path.length) return a.item.path.length - b.item.path.length;
    return a.item.path.localeCompare(b.item.path, "zh-CN");
  });

  return scored.slice(0, limit).map((entry) => entry.item);
}

/**
 * 生成插入到输入框的 `@` 文本。
 *
 * 含空格的路径要加引号 —— 解析端（主进程 `MENTION_PATTERN`）同时支持两种写法。
 *
 * @param path 相对路径。
 * @returns 形如 `@src/a.ts` 或 `@"my file.md"` 的片段。
 */
export function mentionText(path: string): string {
  return /\s/u.test(path) ? `@"${path}"` : `@${path}`;
}

/**
 * 用补全结果替换掉触发词所在的片段。
 *
 * @param text 全文。
 * @param trigger 触发信息。
 * @param replacement 替换文本（已含 `@` 或 `/` 前缀）。
 * @param suffix 追加在替换文本后的内容（例如命令后的空格）。
 * @returns 新文本与新的光标位置。
 */
export function applyCompletion(
  text: string,
  trigger: TriggerMatch,
  replacement: string,
  suffix = "",
): { text: string; caret: number } {
  const head = text.slice(0, trigger.start);
  const tail = text.slice(trigger.start + (trigger.kind === "mention" ? trigger.query.length + 1 : trigger.query.length + 1));
  const inserted = `${replacement}${suffix}`;
  return { text: `${head}${inserted}${tail}`, caret: head.length + inserted.length };
}
