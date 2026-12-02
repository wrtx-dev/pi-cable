/**
 * `PiService.getLastAssistantText()` 的协议边界（斜杠动作「复制最后回复」，§7.13）。
 *
 * 为什么要单独测：`get_last_assistant_text` 的 `text` 可能是
 * 字符串、`null`、甚至缺失（老版本 Pi / 自定义服务端），而界面要据此
 * 决定「复制成功」还是「没有可复制内容」。归一化放错地方会让用户复制到
 * 空字符串却看到「已复制」。
 *
 * 真实进程链路由 `pi-command-parity.smoke.test.ts` 覆盖（需要本机装 `pi`）。
 */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { defaultSettings } from "./config-store";
import { PiService } from "./pi-service";
import type { SessionIndex } from "./session-index";
import { FakeTransport } from "./testing/fake-transport";

/** 启动快照的固定响应（`start()` 会并发问四个命令）。 */
const startResponses: Record<string, unknown> = {
  get_state: { thinkingLevel: "off", isStreaming: false, messageCount: 0 },
  get_messages: { messages: [] },
  get_available_models: { models: [] },
  get_available_thinking_levels: { levels: ["off"] },
};

/**
 * 本次测试的临时根目录（Windows 上没有 `/tmp`，必须用系统临时目录）。
 */
const workDir = await mkdtemp(join(tmpdir(), "pi-cable-last-reply-"));

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

/**
 * 造一个已启动、且 `get_last_assistant_text` 回指定数据的服务。
 *
 * @param response 该命令的响应载荷；`null` 表示让该命令失败。
 * @returns 服务实例与假传输层。
 */
async function createService(
  response: Record<string, unknown> | null,
): Promise<{ service: PiService; fake: FakeTransport }> {
  const fake = new FakeTransport();
  fake.handle = (command) => {
    const type = String(command.type ?? "");
    if (type === "get_last_assistant_text") {
      return response === null ? { success: false, error: "boom" } : { data: response };
    }
    return { data: startResponses[type] ?? {} };
  };

  const sessionIndex = {
    getRootDir: () => join(workDir, "sessions"),
  } as unknown as SessionIndex;
  const service = new PiService(sessionIndex, () => defaultSettings(), workDir, () => fake);
  await service.start({ cwd: workDir });
  return { service, fake };
}

describe("PiService.getLastAssistantText", () => {
  it("返回最后一条助手消息的文本", async () => {
    const { service, fake } = await createService({ text: "已修改 3 个文件。" });

    await expect(service.getLastAssistantText()).resolves.toBe("已修改 3 个文件。");
    // 命令确实走的是协议规定的那条（不是本地从消息里猜的）。
    expect(fake.sent.map((item) => item.type)).toContain("get_last_assistant_text");
  });

  it("text 为 null 时返回 null（协议：「没有助手文本」）", async () => {
    const { service } = await createService({ text: null });
    await expect(service.getLastAssistantText()).resolves.toBeNull();
  });

  it("text 缺失或为空串时返回 null，避免复制出空内容", async () => {
    for (const payload of [{}, { text: "" }, { text: "   \n " }]) {
      const { service } = await createService(payload);
      await expect(service.getLastAssistantText()).resolves.toBeNull();
    }
  });

  it("上游返回非字符串时按「没有内容」处理，不把对象转成字符串", async () => {
    const { service } = await createService({ text: { nested: true } });
    await expect(service.getLastAssistantText()).resolves.toBeNull();
  });

  it("文本保留原始换行与缩进（不 trim 内容本身）", async () => {
    const text = "行一\n\n  缩进的行\n";
    const { service } = await createService({ text });
    await expect(service.getLastAssistantText()).resolves.toBe(text);
  });

  it("上游报错时把错误抛给调用方（界面转成错误横幅）", async () => {
    const { service } = await createService(null);
    await expect(service.getLastAssistantText()).rejects.toThrow("boom");
  });
});
