/**
 * `PiService.cycleModel()` / `cycleThinkingLevel()` 的归一化（AGENTS.md §7.13）。
 *
 * 两个命令的响应形状都有「没有可切换项」的形态：
 * - `cycle_model` 只有一个模型时返回 `data: null`；
 * - `cycle_thinking_level` 在模型不支持思考时返回 `data: null`。
 * 界面据此提示「没有其它模型 / 只有一个思考等级」，因此不能把 null 当成错误。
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

const workDir = await mkdtemp(join(tmpdir(), "pi-cable-cycle-"));

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

/**
 * 起一个服务；两个循环命令的响应由参数决定。
 *
 * @param responses 命令名 → 响应载荷（`null` 表示 `data: null`）。
 * @returns 服务与假传输层。
 */
async function createService(
  responses: Record<string, unknown>,
): Promise<{ service: PiService; fake: FakeTransport }> {
  const fake = new FakeTransport();
  fake.handle = (command) => {
    const type = String(command.type ?? "");
    if (type in responses) {
      const value = responses[type];
      // `{ data: null }` 用来模拟协议里「没有可切换项」的形态。
      return value === null ? { data: null } : { data: value };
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

describe("PiService.cycleModel", () => {
  it("返回新模型的 provider / id 与调整后的思考等级", async () => {
    const { service, fake } = await createService({
      cycle_model: {
        model: { provider: "opencode-go", id: "glm-5.3" },
        thinkingLevel: "high",
        isScoped: false,
      },
    });

    await expect(service.cycleModel()).resolves.toEqual({
      provider: "opencode-go",
      id: "glm-5.3",
      thinkingLevel: "high",
    });
    expect(fake.sent.map((item) => item.type)).toContain("cycle_model");
  });

  it("只有一个模型时（data: null）返回 null，而不是抛错", async () => {
    const { service } = await createService({ cycle_model: null });
    await expect(service.cycleModel()).resolves.toBeNull();
  });

  it("模型字段缺失时返回 null（不构造半个模型）", async () => {
    const { service } = await createService({ cycle_model: { thinkingLevel: "low" } });
    await expect(service.cycleModel()).resolves.toBeNull();
  });
});

describe("PiService.cycleThinkingLevel", () => {
  it("返回循环后的等级", async () => {
    const { service, fake } = await createService({ cycle_thinking_level: { level: "max" } });
    await expect(service.cycleThinkingLevel()).resolves.toBe("max");
    expect(fake.sent.map((item) => item.type)).toContain("cycle_thinking_level");
  });

  it("模型不支持思考时（data: null）返回 null", async () => {
    const { service } = await createService({ cycle_thinking_level: null });
    await expect(service.cycleThinkingLevel()).resolves.toBeNull();
  });

  it("等级缺失时返回 null", async () => {
    const { service } = await createService({ cycle_thinking_level: {} });
    await expect(service.cycleThinkingLevel()).resolves.toBeNull();
  });
});
