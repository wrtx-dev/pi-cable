/**
 * `PiService.compact(customInstructions?)` 的载荷与响应（AGENTS.md §7.13）。
 *
 * TUI 的 `/compact [instructions]` 对应 RPC 的 `compact` + `customInstructions`。
 * 这里验证三件事：
 * 1. 空 / 纯空白的指令**不得**出现在载荷里（Pi 会当成「按这段要求重写摘要」）；
 * 2. 有指令时字段名与文档一致（`customInstructions`），且去掉首尾空白；
 * 3. 上游失败（会话还短）时错误原样抛出，交给界面映射成可读文案。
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

const workDir = await mkdtemp(join(tmpdir(), "pi-cable-compact-"));

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

/**
 * 起一个服务；`compact` 的响应由参数决定。
 *
 * @param response `compact` 的响应载荷；`null` 表示让该命令失败。
 * @returns 服务与假传输层。
 */
async function createService(
  response: Record<string, unknown> | null,
): Promise<{ service: PiService; fake: FakeTransport }> {
  const fake = new FakeTransport();
  fake.handle = (command) => {
    const type = String(command.type ?? "");
    if (type === "compact") {
      return response === null
        ? { success: false, error: "Nothing to compact (session too small)" }
        : { data: response };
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

/**
 * 取最近一条 compact 命令的载荷。
 *
 * @param fake 假传输层。
 * @returns 命令对象。
 */
function lastCompact(fake: FakeTransport): Record<string, unknown> {
  const sent = [...fake.sent].reverse().find((item) => item.type === "compact");
  if (!sent) throw new Error("没有发出 compact 命令");
  return sent.payload;
}

describe("PiService.compact", () => {
  it("不带指令时不发送 customInstructions 字段", async () => {
    const { service, fake } = await createService({ tokensBefore: 1000 });
    await service.compact();

    expect(lastCompact(fake)).not.toHaveProperty("customInstructions");
  });

  it("纯空白指令同样不发送（否则摘要会被要求「按空要求重写」）", async () => {
    const { service, fake } = await createService({ tokensBefore: 1000 });
    await service.compact("   \n\t ");
    expect(lastCompact(fake)).not.toHaveProperty("customInstructions");
  });

  it("有指令时去掉首尾空白后发送", async () => {
    const { service, fake } = await createService({ tokensBefore: 1000 });
    await service.compact("  只保留结论  ");
    expect(lastCompact(fake).customInstructions).toBe("只保留结论");
  });

  it("返回压缩前后的 token 估算", async () => {
    const { service } = await createService({ tokensBefore: 150_000, estimatedTokensAfter: 32_000 });
    await expect(service.compact()).resolves.toEqual({
      tokensBefore: 150_000,
      estimatedTokensAfter: 32_000,
    });
  });

  it("上游没给估算时字段为 undefined，不编造数字", async () => {
    const { service } = await createService({});
    const summary = await service.compact();

    // `toEqual` 会忽略值为 undefined 的键：用键名断言钉住字段本身。
    expect(summary).not.toBeNull();
    expect(Object.keys(summary ?? {}).sort()).toEqual([
      "estimatedTokensAfter",
      "tokensBefore",
    ]);
    expect(summary?.tokensBefore).toBeUndefined();
    expect(summary?.estimatedTokensAfter).toBeUndefined();
  });

  it("会话太短时把上游错误原样抛出（界面映射成「暂时不需要压缩」）", async () => {
    const { service } = await createService(null);
    await expect(service.compact()).rejects.toThrow("Nothing to compact");
  });
});
