/**
 * 分叉 / 复制（`get_fork_messages`、`fork`、`clone`）的归一化（AGENTS.md §7.13）。
 *
 * 这三个命令的响应都参与了「会话文件会变」这条副作用，界面必须拿到可靠结果：
 * - `get_fork_messages` 的条目缺 `entryId` 时不能进入选择列表（点了会报错）；
 * - `fork` 的 `text` 要原样保留（它会预填进输入框）；
 * - `clone` 的 `cancelled` 不能被当成成功。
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

const workDir = await mkdtemp(join(tmpdir(), "pi-cable-fork-"));

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

/**
 * 起一个服务；分叉相关命令的响应由参数决定。
 *
 * @param responses 命令名 → 响应载荷。
 * @returns 服务与假传输层。
 */
async function createService(
  responses: Record<string, unknown>,
): Promise<{ service: PiService; fake: FakeTransport }> {
  const fake = new FakeTransport();
  fake.handle = (command) => {
    const type = String(command.type ?? "");
    if (type in responses) return { data: responses[type] };
    return { data: startResponses[type] ?? {} };
  };

  const sessionIndex = {
    getRootDir: () => join(workDir, "sessions"),
  } as unknown as SessionIndex;
  const service = new PiService(sessionIndex, () => defaultSettings(), workDir, () => fake);
  await service.start({ cwd: workDir });
  return { service, fake };
}

describe("PiService.getForkMessages", () => {
  it("保留顺序与文本，丢弃缺 entryId 的条目", async () => {
    const { service } = await createService({
      get_fork_messages: {
        messages: [
          { entryId: "a1", text: "第一个问题" },
          { text: "没有 id" },
          { entryId: "" },
          { entryId: "b2", text: "" },
        ],
      },
    });

    await expect(service.getForkMessages()).resolves.toEqual([
      { entryId: "a1", text: "第一个问题" },
      { entryId: "b2", text: "" },
    ]);
  });

  it("上游结构异常时返回空数组（不崩）", async () => {
    const { service } = await createService({ get_fork_messages: { messages: "nope" } });
    await expect(service.getForkMessages()).resolves.toEqual([]);
  });
});

describe("PiService.fork / clone", () => {
  it("fork 返回原文（会预填进输入框）", async () => {
    const { service, fake } = await createService({ fork: { text: "第一个问题", cancelled: false } });
    await expect(service.fork("a1")).resolves.toEqual({ text: "第一个问题", cancelled: false });
    // entryId 必须原样带上，不能被改写成下标。
    expect(fake.sent.find((item) => item.type === "fork")?.payload.entryId).toBe("a1");
  });

  it("fork 被扩展否决时 cancelled 为 true", async () => {
    const { service } = await createService({ fork: { cancelled: true } });
    await expect(service.fork("a1")).resolves.toEqual({ text: "", cancelled: true });
  });

  it("cancelled 只认真正的 true（其它真值不算取消）", async () => {
    const { service } = await createService({ fork: { text: "x", cancelled: "yes" } });
    await expect(service.fork("a1")).resolves.toEqual({ text: "x", cancelled: false });
  });

  it("clone 的 cancelled 原样透出", async () => {
    const cancelled = await createService({ clone: { cancelled: true } });
    await expect(cancelled.service.clone()).resolves.toEqual({ cancelled: true });

    const ok = await createService({ clone: { cancelled: false } });
    await expect(ok.service.clone()).resolves.toEqual({ cancelled: false });
  });
});
