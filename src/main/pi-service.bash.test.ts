/**
 * `PiService.runBash()` / `abortBash()` 的归一化（AGENTS.md §7.13，`!command`）。
 *
 * 界面要区分三种结束形态：正常（可能有非零退出码）、被中止、输出被截断。
 * 这些标记全部来自响应字段，写错会让卡片显示成「执行成功」。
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

const workDir = await mkdtemp(join(tmpdir(), "pi-cable-bash-"));

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

/**
 * 起一个服务；`bash` 的响应由参数决定。
 *
 * @param response `bash` 的响应载荷。
 * @returns 服务与假传输层。
 */
async function createService(
  response: Record<string, unknown> | null,
): Promise<{
  service: PiService;
  fake: FakeTransport;
}> {
  const fake = new FakeTransport();
  fake.handle = (command) => {
    const type = String(command.type ?? "");
    if (type === "bash") {
      // `null` 表示让该命令失败（协议允许 `success: false`，例如运行时被打断）。
      return response === null ? { success: false, error: "interrupted" } : { data: response };
    }
    if (type === "abort_bash") return { data: {} };
    return { data: startResponses[type] ?? {} };
  };

  const sessionIndex = {
    getRootDir: () => join(workDir, "sessions"),
  } as unknown as SessionIndex;
  const service = new PiService(sessionIndex, () => defaultSettings(), workDir, () => fake);
  await service.start({ cwd: workDir });
  return { service, fake };
}

describe("PiService.runBash", () => {
  it("原样带上命令并返回输出与退出码", async () => {
    const { service, fake } = await createService({
      output: "hi\n",
      exitCode: 3,
      cancelled: false,
      truncated: false,
    });

    await expect(service.runBash("echo hi && exit 3")).resolves.toEqual({
      output: "hi\n",
      exitCode: 3,
      cancelled: false,
      truncated: false,
    });
    expect(fake.sent.find((item) => item.type === "bash")?.payload.command).toBe(
      "echo hi && exit 3",
    );
  });

  it("被中止：cancelled 为 true 且没有退出码", async () => {
    const { service } = await createService({ output: "", cancelled: true, truncated: false });
    const result = await service.runBash("sleep 5");
    expect(result.cancelled).toBe(true);
    expect(result.exitCode).toBeUndefined();
  });

  it("输出被截断时保留标记与完整输出路径", async () => {
    const { service } = await createService({
      output: "partial",
      exitCode: 0,
      cancelled: false,
      truncated: true,
      fullOutputPath: "/tmp/pi-bash-full.log",
    });
    await expect(service.runBash("seq 1 100000")).resolves.toMatchObject({
      truncated: true,
      fullOutputPath: "/tmp/pi-bash-full.log",
    });
  });

  it("runBash 期间 isBashRunning 为 true，结束后（含 stop 拒绝）复位", async () => {
    const { service, fake } = await createService({ output: "", cancelled: false, truncated: false });
    expect(service.isBashRunning()).toBe(false);
    // 不回包：模拟命令仍在跑。
    fake.handle = () => undefined;
    const pending = service.runBash("sleep 5");
    expect(service.isBashRunning()).toBe(true);
    await service.stop();
    await expect(pending).rejects.toThrow();
    expect(service.isBashRunning()).toBe(false);
  });

  it("字段缺失时给出安全的默认值（输出空串、无退出码）", async () => {
    const { service } = await createService({});
    await expect(service.runBash("true")).resolves.toEqual({
      output: "",
      exitCode: undefined,
      cancelled: false,
      truncated: false,
    });
  });

  it("非字符串输出按空串处理（不把对象转成字符串）", async () => {
    const { service } = await createService({ output: { nested: true }, exitCode: "3", truncated: "yes" });
    await expect(service.runBash("true")).resolves.toEqual({
      output: "",
      exitCode: undefined,
      cancelled: false,
      truncated: false,
    });
  });

  it("上游 success:false 时抛错（界面据此显示「执行失败」而不是「执行成功」）", async () => {
    const { service } = await createService(null);
    await expect(service.runBash("sleep 5")).rejects.toThrow("interrupted");
  });

  it("abortBash 发出对应命令", async () => {
    const { service, fake } = await createService({ output: "", cancelled: false, truncated: false });
    await service.abortBash();
    expect(fake.sent.map((item) => item.type)).toContain("abort_bash");
  });
});
