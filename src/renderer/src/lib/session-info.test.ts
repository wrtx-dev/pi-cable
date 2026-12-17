/**
 * 会话信息拼装（AGENTS.md §7.13，`/session`）。
 *
 * 覆盖三类容易出错的地方：
 * 1. **缺值**：内存会话（无 sessionFile）、刚压缩完（`contextUsage.tokens` 为 null）、
 *    统计还没读到（stats 为 null）—— 都必须显示 `—` 而不是 0 或 "null"；
 * 2. **口径**：`get_state.messageCount`（当前分支）与统计的 `totalMessages`（全会话）
 *    不是同一个数，两个都要在；
 * 3. **格式化**：token 用 `k/M` 缩写、费用用美元、路径把家目录缩成 `~`。
 */

import { describe, expect, it } from "vitest";
import { translate } from "@shared/i18n";
import type { SessionState, SessionStats } from "@shared/types";
import { formatCompact, formatCost } from "./format";
import { buildSessionInfoSections, toPlainText } from "./session-info";
import { tilde } from "./utils";

/** 用真实中文字典，避免测试里另写一套文案。 */
const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>): string =>
  translate("zh-CN", key, params);

/**
 * 造一份完整的会话状态。
 *
 * @param patch 需要覆盖的字段。
 * @returns 会话状态。
 */
function makeSession(patch: Partial<SessionState> = {}): SessionState {
  return {
    thinkingLevel: "high",
    isStreaming: false,
    isCompacting: false,
    messageCount: 7,
    pendingMessageCount: 0,
    sessionId: "sess-123",
    sessionFile: "/home/me/.pi/sessions/x/sess.jsonl",
    sessionName: "需求细化",
    model: {
      provider: "anthropic",
      id: "claude-sonnet-4",
      name: "Claude Sonnet 4",
      contextWindow: 200_000,
      reasoning: true,
    },
    ...patch,
  };
}

/**
 * 造一份统计。
 *
 * @param patch 需要覆盖的字段。
 * @returns 会话统计。
 */
function makeStats(patch: Partial<SessionStats> = {}): SessionStats {
  return {
    sessionId: "sess-123",
    userMessages: 3,
    assistantMessages: 4,
    toolCalls: 5,
    toolResults: 5,
    totalMessages: 12,
    tokens: { input: 1200, output: 3400, cacheRead: 900, cacheWrite: 100, total: 5600 },
    cost: 0.0123,
    contextUsage: { tokens: 45_000, contextWindow: 1_000_000, percent: 4.5 },
    ...patch,
  };
}

/**
 * 从分区里取某一行。
 *
 * @param sections 分区列表。
 * @param rowId 行 id。
 * @returns 该行；不存在时抛错（断言失败要显式）。
 */
function row(sections: ReturnType<typeof buildSessionInfoSections>, rowId: string) {
  const found = sections.flatMap((section) => section.rows).find((item) => item.id === rowId);
  if (!found) throw new Error(`缺少行：${rowId}`);
  return found;
}

describe("共享格式化（lib/format、lib/utils）", () => {
  it("token 缩写与状态栏同口径", () => {
    expect(formatCompact(999)).toBe("999");
    expect(formatCompact(5_600)).toBe("5.6k");
    expect(formatCompact(1_000_000)).toBe("1.0M");
    // 未知值必须显示占位符，不能显示 NaN（NaN 会原样出现在界面上）。
    expect(formatCompact(Number.NaN)).toBe("—");
  });

  it("费用固定四位小数，极小值给下限提示，未知给占位符", () => {
    expect(formatCost(0)).toBe("$0.00");
    expect(formatCost(0.0123)).toBe("$0.0123");
    expect(formatCost(0.00001)).toBe("< $0.0001");
    // 「未知」不能写成 $0.00：那会让用户以为这个会话不花钱。
    expect(formatCost(null)).toBe("—");
    expect(formatCost(undefined)).toBe("—");
    expect(formatCost(Number.NaN)).toBe("—");
  });

  it("费用按界面语言输出货币符号（Intl.NumberFormat）", () => {
    expect(formatCost(0.0123, "en-US")).toBe("$0.0123");
    expect(formatCost(0.0123, "zh-CN")).toBe("US$0.0123");
    expect(formatCost(0, "zh-CN")).toBe("US$0.00");
    expect(formatCost(0.00001, "zh-CN")).toBe("< US$0.0001");
  });

  it("路径把家目录缩成 ~，其它位置原样", () => {
    expect(tilde("/home/me/project", "/home/me")).toBe("~/project");
    expect(tilde("/home/me", "/home/me")).toBe("~");
    expect(tilde("/srv/app", "/home/me")).toBe("/srv/app");
    expect(tilde("/home/melon/x", "/home/me")).toBe("/home/melon/x");
    expect(tilde("/srv/app", undefined)).toBe("/srv/app");
    // 家目录是根时不缩写（否则任何路径都会变成 `~…`）。
    expect(tilde("/srv/app", "/")).toBe("/srv/app");
  });
});

describe("buildSessionInfoSections", () => {
  it("分区顺序固定：身份 → 消息 → 用量 → 上下文", () => {
    const sections = buildSessionInfoSections(
      { session: makeSession(), stats: makeStats(), workspace: "/home/me/project", homeDir: "/home/me" },
      t,
    );
    expect(sections.map((section) => section.id)).toEqual([
      "identity",
      "messages",
      "usage",
      "context",
    ]);
  });

  it("身份区给出名字 / id / 文件 / 工作目录 / 模型 / 思考等级", () => {
    const sections = buildSessionInfoSections(
      { session: makeSession(), stats: makeStats(), workspace: "/home/me/project", homeDir: "/home/me" },
      t,
    );

    expect(row(sections, "name").value).toBe("需求细化");
    expect(row(sections, "id").value).toBe("sess-123");
    expect(row(sections, "file").value).toBe("/home/me/.pi/sessions/x/sess.jsonl");
    expect(row(sections, "workspace").value).toBe("~/project");
    // 完整路径只进 tooltip（`title`），不再内联一遍：早先两者都用 `hint`，
    // 界面上会同时出现「~/project」与完整路径。
    expect(row(sections, "workspace").title).toBe("/home/me/project");
    expect(row(sections, "workspace").hint).toBeUndefined();
    expect(row(sections, "model").value).toBe("anthropic / claude-sonnet-4");
    // 思考等级是协议原始值，不翻译（§18.3）。
    expect(row(sections, "thinking").value).toBe("high");
  });

  it("未命名会话显示「未命名」，内存会话说明「尚未落盘」", () => {
    const sections = buildSessionInfoSections(
      { session: makeSession({ sessionName: undefined, sessionFile: undefined }), stats: null },
      t,
    );
    expect(row(sections, "name").value).toBe("未命名");
    expect(row(sections, "file").value).toBe("（尚未落盘）");
  });

  it("消息总数与「当前分支条数」同时给出（两个口径不同）", () => {
    const sections = buildSessionInfoSections(
      { session: makeSession({ messageCount: 7 }), stats: makeStats({ totalMessages: 12 }) },
      t,
    );
    expect(row(sections, "total").value).toBe("12");
    expect(row(sections, "total").hint).toBe("（当前分支 7）");
    expect(row(sections, "tools").value).toBe("5 / 5");
    // 值本身已含「调用 / 结果」，不再补一句同样的 hint。
    expect(row(sections, "tools").hint).toBeUndefined();
  });

  it("运行状态按流式 / 压缩 / 空闲三态显示", () => {
    const idle = buildSessionInfoSections({ session: makeSession(), stats: null }, t);
    expect(row(idle, "streaming").value).toBe("空闲");

    const streaming = buildSessionInfoSections(
      { session: makeSession({ isStreaming: true }), stats: null },
      t,
    );
    expect(row(streaming, "streaming").value).toBe("生成中");

    const compacting = buildSessionInfoSections(
      { session: makeSession({ isCompacting: true }), stats: null },
      t,
    );
    expect(row(compacting, "streaming").value).toBe("压缩中");
  });

  it("session 为 null 时不声称具体状态（未命名 / 尚未落盘 / 空闲都是断言）", () => {
    const sections = buildSessionInfoSections({ session: null, stats: null }, t);

    for (const id of ["name", "id", "file", "workspace", "model", "thinking", "streaming"]) {
      expect(row(sections, id).value).toBe("—");
    }
  });

  it("stats 为 null 时用量区全部显示占位符（不显示 0 或 NaN）", () => {
    const sections = buildSessionInfoSections({ session: makeSession(), stats: null }, t);

    for (const id of ["input", "output", "cacheRead", "cacheWrite", "totalTokens", "cost"]) {
      expect(row(sections, id).value).toBe("—");
    }
    expect(row(sections, "tokens").value).toBe("—");
    expect(row(sections, "percent").value).toBe("—");
  });

  it("刚压缩完（tokens / percent 为 null）显示占位符，窗口大小仍可见", () => {
    const sections = buildSessionInfoSections(
      {
        session: makeSession(),
        stats: makeStats({ contextUsage: { tokens: null, contextWindow: 200_000, percent: null } }),
      },
      t,
    );

    expect(row(sections, "tokens").value).toBe("—");
    expect(row(sections, "tokens").hint).toBe("/ 200.0k");
    expect(row(sections, "percent").value).toBe("—");
  });

  it("上下文占用同时给出绝对值与百分比", () => {
    const sections = buildSessionInfoSections({ session: makeSession(), stats: makeStats() }, t);
    expect(row(sections, "tokens").value).toBe("45.0k");
    expect(row(sections, "tokens").hint).toBe("/ 1.0M");
    expect(row(sections, "percent").value).toBe("5%");
  });

  it("英文界面下文案来自 en-US 字典（不漏 key）", () => {
    const sections = buildSessionInfoSections(
      { session: makeSession(), stats: makeStats() },
      (key, params) => translate("en-US", key, params),
    );
    expect(sections[0]?.title).toBe("Identity");
    expect(sections.find((section) => section.id === "messages")?.title).toBe("Messages");
    // 行标签同样来自字典：只断言分区标题会让漏翻的行标签蒙混过关。
    expect(row(sections, "name").label).toBe("Name");
    expect(row(sections, "totalTokens").label).toBe("Total tokens");
    expect(row(sections, "percent").label).toBe("Usage percent");
    // 值里不应出现中文文案（占位符与协议原始值除外）。
    expect(row(sections, "streaming").value).toBe("Idle");
  });
});

describe("toPlainText", () => {
  it("带上内联说明与完整值（路径、窗口大小、分支条数）", () => {
    const sections = buildSessionInfoSections(
      {
        session: makeSession({ messageCount: 7 }),
        stats: makeStats(),
        workspace: "/home/me/project",
        homeDir: "/home/me",
      },
      t,
    );
    const text = toPlainText(sections);

    expect(text).toContain("身份");
    expect(text).toContain("工作目录: ~/project  (/home/me/project)");
    expect(text).toContain("消息总数: 12  (（当前分支 7）)");
    // 上下文窗口大小只存在于 hint 里：漏掉它等于复制了一份不完整的信息。
    expect(text).toContain("当前占用: 45.0k  (/ 1.0M)");
    expect(text).toContain("会话 ID: sess-123");
  });

  it("分区之间空一行，行内用 `标签: 值`", () => {
    const sections = buildSessionInfoSections({ session: makeSession(), stats: null }, t);
    const text = toPlainText(sections);

    expect(text.split("\n\n").length).toBeGreaterThanOrEqual(4);
    expect(text).toContain("名称: 需求细化");
  });
});

describe("行 id 唯一性", () => {
  it("每个分区内行 id 不重复（跨分区重名会让断言取错行）", () => {
    const sections = buildSessionInfoSections(
      { session: makeSession(), stats: makeStats(), workspace: "/home/me/p", homeDir: "/home/me" },
      t,
    );
    for (const section of sections) {
      const ids = section.rows.map((row) => row.id);
      expect(new Set(ids).size, `${section.id} 存在重复行 id：${ids.join(",")}`).toBe(ids.length);
    }
  });
});
