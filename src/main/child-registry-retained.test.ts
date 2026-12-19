/**
 * 组长先退出、孙进程仍在时的进程组保留（AGENTS.md §16 错误路径）。
 *
 * 真实场景：包装脚本 `pi` / `ssh` / `npx` 先退出，但它派生的后台子进程还在。
 * 如果组长 exit 时就把登记条目删掉，之后 Cmd+Q 清理找不到这个孙进程。
 * 本文件独立成册是因为 Vitest 按文件隔离模块，可以让 child-registry
 * 从「未进入退出清理」的干净状态开始。
 */

import { spawn, type ChildProcess } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  killChildProcessTree,
  terminateTrackedChildren,
  trackChild,
} from "./child-registry";

/** 判断某个 pid 是否仍存在（POSIX）。 */
function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** 判断子进程句柄是否还活着。 */
function alive(child: ChildProcess): boolean {
  return child.exitCode === null && child.signalCode === null;
}

describe("child-registry 进程组保留", () => {
  it("组长先退出但孙进程仍存活时，退出清理仍能杀掉整组", async () => {
    // 父进程派生一个忽略 SIGTERM 的孙进程后立刻正常退出。
    const parentScript = [
      'const { spawn } = require("node:child_process");',
      'const gc = spawn(process.execPath, ["-e", "process.on(\'SIGTERM\', () => {}); setInterval(() => {}, 1000);"], { stdio: "ignore" });',
      "console.log(gc.pid);",
      "process.exit(0);",
    ].join("\n");
    const parent = spawn(process.execPath, ["-e", parentScript], {
      stdio: ["ignore", "pipe", "ignore"],
      detached: process.platform !== "win32",
    });
    // 必须在父进程退出前登记，否则测不到「组长退出后保留条目」。
    trackChild(parent, { group: process.platform !== "win32" });

    const grandchildPid = await new Promise<number>((resolve, reject) => {
      let text = "";
      parent.stdout?.on("data", (chunk: Buffer) => {
        text += chunk.toString("utf-8");
        const line = text.split(/\r?\n/u)[0];
        if (line) resolve(Number(line));
      });
      parent.once("error", reject);
    });

    try {
      // 等父进程退出：此时登记条目应因「进程组仍存活」被保留。
      await new Promise<void>((resolve) => {
        if (!alive(parent)) {
          resolve();
          return;
        }
        parent.once("exit", () => resolve());
      });
      expect(alive(parent)).toBe(false);
      if (process.platform !== "win32") expect(pidAlive(grandchildPid)).toBe(true);

      await terminateTrackedChildren(100);
      if (process.platform !== "win32") expect(pidAlive(grandchildPid)).toBe(false);
    } finally {
      if (process.platform !== "win32") {
        try {
          process.kill(grandchildPid, "SIGKILL");
        } catch {
          // 已清理。
        }
        killChildProcessTree(parent, "SIGKILL");
      }
    }
  });
});
