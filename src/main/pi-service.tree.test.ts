/**
 * `PiService.getTree()` 的归一化（AGENTS.md §7.13，`/tree`）。
 *
 * 树来自会话文件，可能包含很多 entry 类型；归一化必须：
 * - 丢掉结构不合法的节点（缺 entry / 缺 id），而不是让界面崩；
 * - 只保留展示字段（整棵树原样透传会让 IPC 载荷失控）；
 * - 文本裁成预览（工具输出可能几十万字）。
 */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { defaultSettings } from "./config-store";
import { PiService } from "./pi-service";
import type { SessionIndex } from "./session-index";
import { FakeTransport } from "./testing/fake-transport";

/** `start()` 会并发问的四个命令。 */
const startResponses: Record<string, unknown> = {
  get_state: { thinkingLevel: "off", isStreaming: false, messageCount: 0 },
  get_messages: { messages: [] },
  get_available_models: { models: [] },
  get_available_thinking_levels: { levels: ["off"] },
};

const workDir = await mkdtemp(join(tmpdir(), "pi-cable-tree-"));

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

/**
 * 起一个服务；`get_tree` 的响应由参数决定。
 *
 * @param tree `get_tree` 的响应载荷。
 * @returns 服务实例。
 */
async function createService(tree: Record<string, unknown>): Promise<PiService> {
  const fake = new FakeTransport();
  fake.handle = (command) => {
    const type = String(command.type ?? "");
    if (type === "get_tree") return { data: tree };
    return { data: startResponses[type] ?? {} };
  };

  const sessionIndex = {
    getRootDir: () => join(workDir, "sessions"),
  } as unknown as SessionIndex;
  const service = new PiService(sessionIndex, () => defaultSettings(), workDir, () => fake);
  await service.start({ cwd: workDir });
  return service;
}

describe("PiService.getTree", () => {
  it("归一化嵌套结构，保留 role / 预览 / 标签", async () => {
    const service = await createService({
      tree: [
        {
          entry: {
            type: "message",
            id: "u1",
            parentId: null,
            timestamp: "2026-01-01T00:00:00.000Z",
            message: { role: "user", content: [{ type: "text", text: "问题一" }] },
          },
          label: "起点",
          children: [
            {
              entry: {
                type: "message",
                id: "a1",
                parentId: "u1",
                message: { role: "assistant", content: [{ type: "text", text: "回答一" }] },
              },
              children: [],
            },
          ],
        },
      ],
      leafId: "a1",
    });

    const view = await service.getTree();
    expect(view.leafId).toBe("a1");
    expect(view.nodes).toHaveLength(1);
    expect(view.nodes[0]?.entryId).toBe("u1");
    expect(view.nodes[0]?.label).toBe("起点");
    expect(view.nodes[0]?.preview).toBe("问题一");
    expect(view.nodes[0]?.children[0]?.role).toBe("assistant");
  });

  it("丢掉结构不合法的节点（缺 entry / 缺 id）", async () => {
    const service = await createService({
      tree: [{ children: [] }, { entry: { type: "message" } }, { entry: { id: "ok", type: "message" } }],
      leafId: "ok",
    });

    const view = await service.getTree();
    expect(view.nodes.map((node) => node.entryId)).toEqual(["ok"]);
  });

  it("文本裁成预览（避免整棵树撑爆 IPC）", async () => {
    const long = "字".repeat(1000);
    const service = await createService({
      tree: [
        {
          entry: {
            type: "message",
            id: "u1",
            parentId: null,
            message: { role: "user", content: [{ type: "text", text: long }] },
          },
          children: [],
        },
      ],
      leafId: "u1",
    });

    const view = await service.getTree();
    expect(view.nodes[0]?.preview).toHaveLength(200);
  });

  it("压缩 / 摘要 entry 的正文进预览（不是「无文本」）", async () => {
    const service = await createService({
      tree: [
        {
          entry: { type: "compaction", id: "c1", parentId: null, summary: "这是一段压缩摘要" },
          children: [],
        },
      ],
      leafId: "c1",
    });

    const view = await service.getTree();
    expect(view.nodes[0]?.preview).toBe("这是一段压缩摘要");
  });

  it("截断按字符，不会劈开 emoji", async () => {
    const service = await createService({
      tree: [
        {
          entry: {
            type: "message",
            id: "u1",
            parentId: null,
            message: { role: "user", content: [{ type: "text", text: "🧪".repeat(300) }] },
          },
          children: [],
        },
      ],
      leafId: "u1",
    });

    const preview = (await service.getTree()).nodes[0]?.preview ?? "";
    expect(Array.from(preview)).toHaveLength(200);
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u.test(preview)).toBe(false);
  });

  it("没有文本的 entry 用块类型做占位（图片 / 工具调用也能看出是什么）", async () => {
    const service = await createService({
      tree: [
        {
          entry: {
            type: "message",
            id: "a1",
            parentId: null,
            message: { role: "assistant", content: [{ type: "image" }, { type: "toolCall" }] },
          },
          children: [],
        },
      ],
      leafId: "a1",
    });

    const view = await service.getTree();
    expect(view.nodes[0]?.preview).toBe("[image, toolCall]");
  });

  it("上层结构异常时返回空树", async () => {
    const service = await createService({ tree: "nope", leafId: 42 });
    await expect(service.getTree()).resolves.toEqual({ nodes: [], leafId: null });
  });
});
