/**
 * 会话信息面板的内容拼装（AGENTS.md §7.13，对齐 TUI 的 `/session`）。
 *
 * TUI 的 `/session` 会打印「当前会话是谁、在哪个目录、用了多少」。
 * 这里的数据全部来自已有 RPC：`get_state`（身份）与 `get_session_stats`（用量），
 * 不引入任何新命令 —— 所以这一条命令是**纯展示层**的复刻。
 *
 * 拆成纯函数是为了可回归：字段缺失（内存会话、刚压缩完、stats 尚未读取）
 * 与格式化规则都必须能被单测覆盖。
 */

import { formatCompact, formatCost } from "@renderer/lib/format";
import { tilde } from "@renderer/lib/utils";
import type { MessageKey, MessageParams, SessionState, SessionStats } from "@shared/types";

/** 一行的标签与值（都已翻译好，组件直接渲染）。 */
export interface SessionInfoRow {
  /** 稳定 key，用于 React 列表。 */
  id: string;
  /** 指标名。 */
  label: string;
  /** 指标值；缺失时为 `—`。 */
  value: string;
  /** 可选补充说明（单位、来源），会内联显示在值后面。 */
  hint?: string;
  /**
   * 悬停提示的完整值（例如被缩写成 `~` 的绝对路径）。
   *
   * 与 `hint` 分开：早先把完整路径塞进 `hint`，结果路径被显示两遍
   * （一次缩写、一次完整），既难读又撑宽了一行。
   */
  title?: string;
}

/** 一个分区。 */
export interface SessionInfoSection {
  /** 稳定 key。 */
  id: "identity" | "messages" | "usage" | "context";
  /** 分区标题。 */
  title: string;
  /** 分区内的行。 */
  rows: SessionInfoRow[];
}

/** 拼装所需的输入。 */
export interface SessionInfoInput {
  /** 当前会话状态；未加载时为 null。 */
  session: SessionState | null;
  /** 会话统计；尚未读取时为 null。 */
  stats: SessionStats | null;
  /** 当前 workspace 绝对路径。 */
  workspace?: string;
  /** 用于把路径缩写为 `~` 的家目录。 */
  homeDir?: string;
  /** 界面语言（用于格式化费用等 locale 相关数字）；省略按英文。 */
  language?: string;
}

/** 缺值占位符：与状态栏的约定一致（不写 0，避免把「未知」读成「零」）。 */
const EMPTY = "—";

/**
 * 拼装四个分区的展示内容。
 *
 * @param input 会话状态、统计与路径。
 * @param t 翻译函数（标签与占位文案都要本地化）。
 * @returns 分区列表；顺序固定为 身份 → 消息 → 用量 → 上下文。
 */
export function buildSessionInfoSections(
  input: SessionInfoInput,
  t: (key: MessageKey, params?: MessageParams) => string,
): SessionInfoSection[] {
  const { session, stats, workspace, homeDir, language } = input;
  const model = session?.model;
  const context = stats?.contextUsage;

  const identity: SessionInfoSection = {
    id: "identity",
    title: t("sessionInfo.identity"),
    rows: [
      {
        id: "name",
        label: t("sessionInfo.name"),
        // `session` 为 null 表示「还没加载到」，不能声称「未命名」或「空闲」。
        value: session ? session.sessionName?.trim() || t("sessionInfo.untitled") : EMPTY,
      },
      { id: "id", label: t("sessionInfo.id"), value: session?.sessionId ?? EMPTY },
      {
        id: "file",
        // 内存会话没有落盘文件（`--no-session` 或刚新建还没写）：明确说明，
        // 否则用户会以为「会话丢了」。
        label: t("sessionInfo.file"),
        value: session ? (session.sessionFile ?? t("sessionInfo.inMemory")) : EMPTY,
      },
      {
        id: "workspace",
        label: t("sessionInfo.workspace"),
        value: workspace ? tilde(workspace, homeDir) : EMPTY,
        title: workspace,
      },
      {
        id: "model",
        label: t("sessionInfo.model"),
        value: model ? `${model.provider} / ${model.id}` : EMPTY,
      },
      {
        id: "thinking",
        label: t("sessionInfo.thinking"),
        // 思考等级是协议原始值（`off` / `high`…），按 §18.3 不翻译。
        value: session?.thinkingLevel ?? EMPTY,
      },
    ],
  };

  const messages: SessionInfoSection = {
    id: "messages",
    title: t("sessionInfo.messages"),
    rows: [
      {
        id: "total",
        label: t("sessionInfo.totalMessages"),
        value: stats ? String(stats.totalMessages) : EMPTY,
        // `get_state` 的 messageCount 与统计口径不同（前者是内存里的当前分支），
        // 两个都给出来，用户对不上时也能自查。
        hint: session ? t("sessionInfo.stateMessages", { n: session.messageCount }) : undefined,
      },
      {
        id: "user",
        label: t("sessionInfo.userMessages"),
        value: stats ? String(stats.userMessages) : EMPTY,
      },
      {
        id: "assistant",
        label: t("sessionInfo.assistantMessages"),
        value: stats ? String(stats.assistantMessages) : EMPTY,
      },
      {
        id: "tools",
        label: t("sessionInfo.toolCalls"),
        value: stats ? `${stats.toolCalls} / ${stats.toolResults}` : EMPTY,
      },
      {
        id: "streaming",
        label: t("sessionInfo.state"),
        value: !session
          ? EMPTY
          : session.isStreaming
            ? t("sessionInfo.stateStreaming")
            : session.isCompacting
              ? t("sessionInfo.stateCompacting")
              : t("sessionInfo.stateIdle"),
      },
    ],
  };

  const usage: SessionInfoSection = {
    id: "usage",
    title: t("sessionInfo.usage"),
    rows: [
      { id: "input", label: t("sessionInfo.input"), value: tokenValue(stats, "input") },
      { id: "output", label: t("sessionInfo.output"), value: tokenValue(stats, "output") },
      { id: "cacheRead", label: t("sessionInfo.cacheRead"), value: tokenValue(stats, "cacheRead") },
      {
        id: "cacheWrite",
        label: t("sessionInfo.cacheWrite"),
        value: tokenValue(stats, "cacheWrite"),
      },
      { id: "totalTokens", label: t("sessionInfo.totalTokens"), value: tokenValue(stats, "total") },
      {
        id: "cost",
        label: t("sessionInfo.cost"),
        // 未知费用显示占位符：`formatCost` 只把真正的 0 写成 $0.00。
        value: stats ? formatCost(stats.cost, language) : EMPTY,
      },
    ],
  };

  const contextSection: SessionInfoSection = {
    id: "context",
    title: t("sessionInfo.context"),
    rows: [
      {
        id: "tokens",
        label: t("sessionInfo.contextTokens"),
        // 刚压缩完 `tokens` 为 null（尚无有效用量）：显示 `—`，不显示 0。
        value: context?.tokens == null ? EMPTY : formatCompact(context.tokens),
        hint: context
          ? t("sessionInfo.contextWindow", { n: formatCompact(context.contextWindow) })
          : undefined,
      },
      {
        id: "percent",
        label: t("sessionInfo.contextPercent"),
        value: context?.percent == null ? EMPTY : `${Math.round(context.percent)}%`,
      },
    ],
  };

  return [identity, messages, usage, contextSection];
}

/**
 * 取某个 token 分项并格式化（`stats` 缺失时给占位符）。
 *
 * @param stats 会话统计。
 * @param key token 分项。
 * @returns 展示用字符串。
 */
function tokenValue(
  stats: SessionStats | null,
  key: keyof SessionStats["tokens"],
): string {
  return stats ? formatCompact(stats.tokens[key]) : EMPTY;
}

/**
 * 把分区拼成可复制的纯文本（`指标: 值` 一行一条，便于贴进 issue）。
 *
 * 内联补充说明（`hint`）与完整值（`title`）都会带上：
 * 只拼 `label: value` 会丢掉「上下文窗口大小」「当前分支条数」与完整路径 ——
 * 而这些恰好是排查问题时最需要的部分。
 *
 * @param sections 已拼装的分区。
 * @returns 纯文本。
 */
export function toPlainText(sections: SessionInfoSection[]): string {
  return sections
    .map((section) =>
      [
        section.title,
        ...section.rows.map((row) => {
          // `title` 是完整值（例如被缩写的路径），与内联 hint 一起附在行尾。
          const extras = [row.hint, row.title && row.title !== row.value ? row.title : undefined]
            .filter((item): item is string => Boolean(item));
          return `${row.label}: ${row.value}${extras.length > 0 ? `  (${extras.join(" · ")})` : ""}`;
        }),
      ].join("\n"),
    )
    .join("\n\n");
}
