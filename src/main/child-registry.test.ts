/**
 * 子进程登记表的单元测试（AGENTS.md §16 错误路径与退出清理）。
 *
 * 重点验证「应用退出时不会留下孤儿进程」的几条保证：
 * - 组长忽略 SIGTERM 时，宽限期后整组 SIGKILL，连同它的孙进程一起清掉；
 * - 退出清理开始后才登记的子进程会被强杀，且清理会等它被回收；
 * - 普通（非进程组）子进程也会被终止。
 *
 * 这里用 Node 自己起子进程，不依赖平台的 sleep 命令。
 */

import { spawn, type ChildProcess } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  isTerminating,
  killChildProcessTree,
  terminateTrackedChildren,
  trackChild,
} from "./child-registry";

/** 起一个只挂着、忽略 SIGTERM 的子进程（用来验证退出清理的升级路径）。 */
function spawnSleeper(): ChildProcess {
  return spawn(
    process.execPath,
    ["-e", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);"],
    {
      stdio: "ignore",
      // 与生产代码一致：POSIX 下用独立进程组，验证整组终止。
      detached: process.platform !== "win32",
    },
  );
}

/** 判断子进程是否还活着。 */
function alive(child: ChildProcess): boolean {
  return child.exitCode === null && child.signalCode === null;
}

/** 判断某个 pid 是否仍存在（仅 POSIX 测试用）。 */
function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe("child-registry", () => {
  it("退出清理终止整棵进程树，并等待清理期间新登记的子进程被回收", async () => {
    // 组长与孙进程都忽略 SIGTERM：必须能升级到 SIGKILL，且不能漏掉孙进程。
    const parentScript = [
      'const { spawn } = require("node:child_process");',
      'process.on("SIGTERM", () => {});',
      'const gc = spawn(process.execPath, ["-e", "process.on(\'SIGTERM\', () => {}); setInterval(() => {}, 1000);"], { stdio: "ignore" });',
      "console.log(gc.pid);",
      "setInterval(() => {}, 1000);",
    ].join("\n");
    const parent = spawn(process.execPath, ["-e", parentScript], {
      stdio: ["ignore", "pipe", "ignore"],
      detached: process.platform !== "win32",
    });
    const grandchildPid = await new Promise<number>((resolve, reject) => {
      let text = "";
      parent.stdout?.on("data", (chunk: Buffer) => {
        text += chunk.toString("utf-8");
        const line = text.split(/\r?\n/u)[0];
        if (line) resolve(Number(line));
      });
      parent.once("error", reject);
    });

    // 再放一个非进程组的普通子进程（例如 PATH 探测）：也要被清理。
    const plain = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
      stdio: "ignore",
    });

    trackChild(parent, { group: process.platform !== "win32" });
    trackChild(plain);

    try {
      expect(isTerminating()).toBe(false);
      expect(alive(parent)).toBe(true);
      expect(alive(plain)).toBe(true);
      if (process.platform !== "win32") expect(pidAlive(grandchildPid)).toBe(true);

      // 开始清理；清理期间（在宽限期内）再登记一个迟到子进程，清理必须等它被回收。
      // 立刻登记而不是等 40ms：Windows 上 taskkill /F 瞬间完成，等一下就错过了清理窗口，
      // 迟到进程会在清理函数返回后才登记（测试会因事件循环时序假失败）。
      const terminating = terminateTrackedChildren(200);
      const late = spawnSleeper();
      trackChild(late, { group: process.platform !== "win32" });

      await terminating;

      expect(isTerminating()).toBe(true);
      expect(alive(parent)).toBe(false);
      expect(alive(plain)).toBe(false);
      expect(alive(late)).toBe(false);
      if (process.platform !== "win32") expect(pidAlive(grandchildPid)).toBe(false);
    } finally {
      // 断言失败时也不把测试子进程留在机器上。
      killChildProcessTree(parent, "SIGKILL");
      killChildProcessTree(plain, "SIGKILL");
      if (process.platform !== "win32") {
        try {
          process.kill(-(parent.pid as number), "SIGKILL");
        } catch {
          // 已清理。
        }
        try {
          process.kill(grandchildPid, "SIGKILL");
        } catch {
          // 已清理。
        }
      }
    }
  });
});
