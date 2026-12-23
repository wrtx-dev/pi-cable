/**
 * `PiService.health()` 的缓存行为（AGENTS.md §7.9 性能）。
 *
 * 为什么要专门测：`health()` 会真实 spawn 一次 `pi --version`，
 * 而渲染层在多会话并行下**每次切会话都要问一次**（`ensure` 收尾 + 运行时载入）。
 * 不缓存时，切一个会话就多付一次进程启动的延迟 —— 这是「多会话」特有的成本，
 * 单会话时几乎看不出来（只在启动时问一次）。
 */

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { defaultSettings } from "./config-store";
import type { PiService } from "./pi-service";
import { PiService as Service } from "./pi-service";
import type { SessionIndex } from "./session-index";

/** 临时目录：放假 `pi` 可执行文件与它的调用日志。 */
const workDir = mkdtempSync(join(process.cwd(), "node_modules/.vitest-health-"));
/** 一个标记文件：存在时假 pi 以失败退出（跨平台的「暂时不可用」模拟）。 */
const failFlag = join(workDir, "fail.flag");
/** 假 `pi` 的路径。Windows 必须是 `.cmd`（Node 22 不能直接 spawn `.sh`）。 */
const fakePi = join(workDir, process.platform === "win32" ? "fake-pi.cmd" : "fake-pi");
/** 每次被调用就往里追加一行。 */
const callLog = join(workDir, "calls.log");

beforeAll(() => {
  if (process.platform === "win32") {
    // Windows 批处理：追加调用日志；fail.flag 存在时以非零退出。
    writeFileSync(
      fakePi,
      [
        "@echo off",
        `echo call>>"${callLog}"`,
        `if exist "${failFlag}" exit /b 1`,
        "echo 9.9.9",
      ].join("\r\n"),
    );
  } else {
    // POSIX：最小可执行 sh 脚本。
    writeFileSync(
      fakePi,
      `#!/bin/sh\necho call >> "${callLog}"\nif [ -f "${failFlag}" ]; then exit 1; fi\necho "9.9.9"\n`,
      { mode: 0o755 },
    );
  }
});

afterAll(() => rmSync(workDir, { recursive: true, force: true }));

/**
 * 造一个只够 `health()` 用的服务实例。
 *
 * @param piPath 配置里的可执行路径。
 * @param sessionDir 会话目录（进入探测缓存键）。
 * @returns 服务实例。
 */
function createService(piPath: string, sessionDir: string): PiService {
  const sessionIndex = {
    getRootDir: () => sessionDir,
  } as unknown as SessionIndex;
  const settings = defaultSettings();
  settings.backend.piPath = piPath;
  return new Service(sessionIndex, () => settings, workDir);
}

/**
 * 读取假 `pi` 被调用的次数。
 *
 * @returns 调用次数。
 */
function callCount(): number {
  if (!existsSync(callLog)) return 0;
  return readFileSync(callLog, "utf8").trim().split("\n").filter(Boolean).length;
}

describe("PiService.health", () => {
  it("同一个可执行路径重复调用只 spawn 一次 pi --version", async () => {
    rmSync(callLog, { force: true });
    const service = createService(fakePi, join(workDir, "sessions-a"));

    const first = await service.health();
    const second = await service.health();

    expect(first.ok).toBe(true);
    expect(first.version).toBe("9.9.9");
    expect(second.version).toBe("9.9.9");
    expect(callCount()).toBe(1);
  });

  it("设置页「检测」通过后，health() 不再拿旧的失败结果", async () => {
    rmSync(callLog, { force: true });
    const sessionDir = join(workDir, "sessions-c");
    const service = createService(fakePi, sessionDir);

    // 让第一次 health() 记住一次失败：放上 fail.flag（跨平台；chmod 在 Windows 上无效）。
    writeFileSync(failFlag, "1");
    try {
      expect((await service.health()).ok).toBe(false);
    } finally {
      rmSync(failFlag, { force: true });
    }

    // 用户修好之后点「检测」：成功结果要顺手写进缓存，
    // 否则 `health()` 可能还拿着 30 秒内的旧失败，界面继续显示安装引导页。
    const report = await service.probePath(fakePi);
    if (!report.ok) throw new Error(`probePath 失败: ${JSON.stringify(report)}`);
    expect((await service.health()).ok).toBe(true);
  });

  it("可执行路径变化时重新探测", async () => {
    rmSync(callLog, { force: true });
    const first = createService(fakePi, join(workDir, "sessions-b"));
    await first.health();

    // 换一个（不存在的）可执行文件：缓存键变了，必须重新探测并如实报错。
    const other = createService(join(workDir, "missing-pi"), join(workDir, "sessions-b"));
    const report = await other.health();

    expect(report.ok).toBe(false);
    // 失败结果也缓存：ENOENT 不该每次切会话都重跑一遍。
    await other.health();
    expect(callCount()).toBe(1);
  });
});
