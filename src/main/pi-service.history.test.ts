/**
 * `PiService.getMessages()` 的历史来源（AGENTS.md §6.3、§7.9）。
 *
 * 主路径用 `get_entries` 重建完整原始历史（压缩前原文 + 摘要卡），
 * 只有响应缺 `entries` 或请求失败时才退回 `get_messages`（模型当前上下文）。
 */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { defaultSettings } from "./config-store";
import { PiService } from "./pi-service";
import type { SessionIndex } from "./session-index";
import { FakeTransport } from "./testing/fake-transport";

const workDir = await mkdtemp(join(tmpdir(), "pi-cable-history-"));

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

const rawEntries = [
  { type: "message", id: "u1", parentId: null, message: { role: "user", content: "压缩前原文", timestamp: 1 } },
  {
    type: "message",
    id: "a1",
    parentId: "u1",
    message: { role: "assistant", content: [{ type: "text", text: "压缩前回答" }], timestamp: 2 },
  },
  {
    type: "compaction",
    id: "c1",
    parentId: "a1",
    timestamp: "2026-01-01T00:00:03.000Z",
    summary: "压缩摘要",
    firstKeptEntryId: "c1",
    tokensBefore: 500,
  },
  { type: "message", id: "u2", parentId: "c1", message: { role: "user", content: "压缩后原文", timestamp: 4 } },
];

const modelContextMessages = [
  { role: "compactionSummary", summary: "压缩摘要", tokensBefore: 500, timestamp: 3 },
  { role: "user", content: "压缩后原文", timestamp: 4 },
];

/**
 * 起一个可配置 `get_entries` 行为的服务。
 *
 * @param getEntries `get_entries` 的返回处理器；默认返回原始 entries + leafId。
 * @returns 服务与假传输层（start 已完成）。
 */
async function createService(
  getEntries: (command: Record<string, unknown>) => { data?: unknown; success?: boolean; error?: string } = () => ({
    data: { entries: rawEntries, leafId: "u2" },
  }),
): Promise<{ service: PiService; fake: FakeTransport }> {
  const fake = new FakeTransport();
  fake.handle = (command) => {
    const type = String(command.type ?? "");
    if (type === "get_entries") return getEntries(command);
    if (type === "get_state") return { data: { thinkingLevel: "off", isStreaming: false } };
    if (type === "get_messages") return { data: { messages: modelContextMessages } };
    if (type === "get_available_models") return { data: { models: [] } };
    if (type === "get_available_thinking_levels") return { data: { levels: ["off"] } };
    return { data: {} };
  };
  const sessionIndex = { getRootDir: () => join(workDir, "sessions") } as unknown as SessionIndex;
  const service = new PiService(sessionIndex, () => defaultSettings(), workDir, () => fake);
  await service.start({ cwd: workDir });
  return { service, fake };
}

describe("PiService.getMessages 历史来源", () => {
  it("用 get_entries 重建压缩前原文 + 摘要卡 + 压缩后消息，不调用 get_messages", async () => {
    const { service, fake } = await createService();
    try {
      const messages = await service.getMessages();
      expect(messages.map((m) => m.role)).toEqual([
        "user",
        "assistant",
        "compactionSummary",
        "user",
      ]);
      expect(JSON.stringify(messages)).toContain("压缩前原文");
      expect(JSON.stringify(messages)).toContain("压缩前回答");
      expect(JSON.stringify(messages)).toContain("压缩后原文");
      expect(JSON.stringify(messages)).toContain("压缩摘要");
      expect(fake.sent.some((item) => item.type === "get_messages")).toBe(false);
      expect(fake.sent.some((item) => item.type === "get_entries")).toBe(true);
    } finally {
      await service.stop();
    }
  });

  it("get_entries 失败时退回 get_messages 的当前上下文", async () => {
    const { service, fake } = await createService(() => ({
      success: false,
      error: "Unknown command: get_entries",
    }));
    try {
      const messages = await service.getMessages();
      expect(messages.map((m) => m.role)).toEqual(["compactionSummary", "user"]);
      expect(fake.sent.some((item) => item.type === "get_messages")).toBe(true);
    } finally {
      await service.stop();
    }
  });

  it("get_entries 响应缺少 entries 字段时退回 get_messages", async () => {
    const { service, fake } = await createService(() => ({ data: {} }));
    try {
      const messages = await service.getMessages();
      expect(messages.map((m) => m.role)).toEqual(["compactionSummary", "user"]);
      expect(fake.sent.some((item) => item.type === "get_messages")).toBe(true);
    } finally {
      await service.stop();
    }
  });

  it("普通拒绝不降级：原样抛错且不再发 get_messages", async () => {
    const { service, fake } = await createService();
    try {
      const handler = fake.handle;
      fake.handle = (command) => {
        if (command.type === "get_entries") {
          return { success: false, error: "session read failed" };
        }
        return handler(command);
      };
      const before = fake.sent.filter((item) => item.type === "get_messages").length;
      await expect(service.getMessages()).rejects.toThrow("session read failed");
      const after = fake.sent.filter((item) => item.type === "get_messages").length;
      expect(after).toBe(before);
    } finally {
      await service.stop();
    }
  });

  it("只有 Unknown command 或缺 error 字段才降级；其它 unsupported 错误原样上抛", async () => {
    const { service, fake } = await createService();
    try {
      const replace = (result: { success?: boolean; error?: string; data?: unknown }) => {
        const handler = fake.handle;
        fake.handle = (command) => (command.type === "get_entries" ? result : handler(command));
      };
      replace({ success: false, error: "unsupported locale setting" });
      const before = fake.sent.filter((item) => item.type === "get_messages").length;
      await expect(service.getMessages()).rejects.toThrow("unsupported locale setting");
      expect(fake.sent.filter((item) => item.type === "get_messages").length).toBe(before);

      replace({ success: false, error: "Unknown command: get_entries" });
      expect((await service.getMessages()).map((m) => m.role)).toEqual([
        "compactionSummary",
        "user",
      ]);

      // 极旧版响应 success:false 且完全缺 error 字段：手工推原始记录模拟。
      const handler = fake.handle;
      fake.handle = (command) => (command.type === "get_entries" ? undefined : handler(command));
      const pending = service.getMessages();
      const last = fake.sent[fake.sent.length - 1];
      fake.push({
        id: last?.payload.id as string,
        type: "response",
        command: "get_entries",
        success: false,
      });
      expect((await pending).map((m) => m.role)).toEqual(["compactionSummary", "user"]);
    } finally {
      await service.stop();
    }
  });

  it("传输层已消失时不降级，直接报未运行", async () => {
    const { service, fake } = await createService();
    await service.stop();
    const before = fake.sent.filter((item) => item.type === "get_messages").length;
    await expect(service.getMessages()).rejects.toThrow();
    expect(fake.sent.filter((item) => item.type === "get_messages").length).toBe(before);
  });
});
