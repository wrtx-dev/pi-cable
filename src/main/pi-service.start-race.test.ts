/**
 * `PiService.start()` 与 `stop()` 的竞态（退出清理 / 重启时的孤儿进程）。
 *
 * 复现路径：`start()` 在 spawn 之前要经过若干 await（附加指令检查、
 * 工作目录 / 会话目录校验），随后还要等 `transport.start()`。若 `stop()` 恰好
 * 落在这些窗口里，旧实现看到 `transport === null`（或没恢复代际检查）就返回，
 * 之后 `start()` 继续 spawn 出 pi 子进程；它在应用退出后成为 PPID=1 的孤儿，
 * macOS 26/27 会提示应用仍在后台运行。
 */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { defaultSettings } from "./config-store";
import { PiService } from "./pi-service";
import type { SessionIndex } from "./session-index";
import { FakeTransport } from "./testing/fake-transport";

const workDir = await mkdtemp(join(tmpdir(), "pi-cable-start-race-"));

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

/** `start()` 会并发问的四个命令。 */
const startResponses: Record<string, unknown> = {
  get_state: { thinkingLevel: "off", isStreaming: false, messageCount: 0 },
  get_messages: { messages: [] },
  get_available_models: { models: [] },
  get_available_thinking_levels: { levels: ["off"] },
};

/**
 * 造一个服务并记录它创建过的假传输层。
 *
 * @returns 服务实例与创建顺序数组（每次 createTransport 一个）。
 */
function createService(): { service: PiService; transports: FakeTransport[] } {
  const transports: FakeTransport[] = [];
  const sessionIndex = {
    getRootDir: () => join(workDir, "sessions"),
  } as unknown as SessionIndex;
  const service = new PiService(sessionIndex, () => defaultSettings(), workDir, () => {
    const fake = new FakeTransport();
    fake.handle = (command) => ({ data: startResponses[String(command.type ?? "")] ?? {} });
    transports.push(fake);
    return fake;
  });
  return { service, transports };
}

describe("PiService.start/stop 竞态", () => {
  it("start() 停在 await 期间被 stop()：不再 spawn 传输层", async () => {
    const { service, transports } = createService();

    // 把第一个 await 点变成可控闸门：模拟「文件系统校验还没回来」的窗口。
    let releaseGate: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    (
      service as unknown as { appendPromptArgs: () => Promise<string[]> }
    ).appendPromptArgs = async () => {
      await gate;
      return [];
    };

    const starting = service.start({ cwd: workDir });
    // 让 start() 走到闸门并停在那里，再模拟退出清理调用 stop()。
    await new Promise((resolve) => setTimeout(resolve, 20));
    await service.stop();
    releaseGate?.();

    await expect(starting).rejects.toThrow();
    expect(transports).toHaveLength(0);
  });

  it("已有传输层时再次 start：停旧进程的 await 期间被 stop() 也不得继续 spawn", async () => {
    const { service, transports } = createService();
    await service.start({ cwd: workDir });
    expect(transports).toHaveLength(1);

    const first = transports[0] as FakeTransport;
    const originalStop = first.stop.bind(first);
    let releaseStop: (() => void) | undefined;
    let enteredStop: (() => void) | undefined;
    const stopGate = new Promise<void>((resolve) => {
      releaseStop = resolve;
    });
    const stopEntered = new Promise<void>((resolve) => {
      enteredStop = resolve;
    });
    // 让 start() 内部的停旧进程卡在 await 上，模拟并发 stop() 落在窗口里。
    first.stop = async () => {
      enteredStop?.();
      await stopGate;
      await originalStop();
    };

    const starting = service.start({ cwd: workDir });
    await stopEntered;
    await service.stop();
    releaseStop?.();

    await expect(starting).rejects.toThrow();
    // 没有新建第二个传输层（旧实现会在停完旧进程后继续 spawn）。
    expect(transports).toHaveLength(1);
  });

  it("transport.start() 期间被 stop()：不进入 ready，也不残留运行态", async () => {
    let releaseStart: (() => void) | undefined;
    let enteredStart: (() => void) | undefined;
    const startGate = new Promise<void>((resolve) => {
      releaseStart = resolve;
    });
    const startEntered = new Promise<void>((resolve) => {
      enteredStart = resolve;
    });
    const fakeTransports: FakeTransport[] = [];
    const sessionIndex = {
      getRootDir: () => join(workDir, "sessions"),
    } as unknown as SessionIndex;
    const service = new PiService(
      sessionIndex,
      () => defaultSettings(),
      workDir,
      () => {
        const transport = new FakeTransport();
        transport.handle = (command) => ({
          data: startResponses[String(command.type ?? "")] ?? {},
        });
        const originalStart = transport.start.bind(transport);
        transport.start = async (target, options) => {
          enteredStart?.();
          await startGate;
          return originalStart(target, options);
        };
        fakeTransports.push(transport);
        return transport;
      },
    );

    const starting = service.start({ cwd: workDir });
    await startEntered;
    await service.stop();
    releaseStart?.();

    await expect(starting).rejects.toThrow();
    expect(fakeTransports).toHaveLength(1);
    // 状态停留在 stop() 写入的 idle（而不是 ready）。
    const statuses: string[] = [];
    service.onStatus((status) => statuses.push(status.phase));
    expect(statuses.at(-1)).toBe("idle");
  });
});
