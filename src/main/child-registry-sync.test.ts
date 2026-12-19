/**
 * `killTrackedChildrenSync()`：硬退出兜底必须在主进程退出前同步强杀全部子进程，
 * 且退出清理开始后新登记的子进程也不能存活（AGENTS.md §16）。
 *
 * 独立成册是因为 Vitest 按文件隔离模块，保证 child-registry 初始状态干净。
 */

import { spawn, type ChildProcess } from "node:child_process";
import { describe, expect, it } from "vitest";
import { killTrackedChildrenSync, trackChild } from "./child-registry";

/** 判断子进程句柄是否还活着。 */
function alive(child: ChildProcess): boolean {
  return child.exitCode === null && child.signalCode === null;
}

/** 等待子进程退出（带超时）。 */
function waitExit(child: ChildProcess, timeoutMs = 3000): Promise<void> {
  if (!alive(child)) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** 起一个忽略 SIGTERM 的常驻子进程。 */
function spawnSleeper(): ChildProcess {
  return spawn(
    process.execPath,
    ["-e", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);"],
    { stdio: "ignore", detached: process.platform !== "win32" },
  );
}

describe("child-registry 同步强杀", () => {
  it("可同步强杀已登记进程，并使之后登记的子进程立刻退出", async () => {
    const first = spawnSleeper();
    trackChild(first, { group: process.platform !== "win32" });
    expect(alive(first)).toBe(true);

    killTrackedChildrenSync();
    await waitExit(first);
    expect(alive(first)).toBe(false);

    // 退出清理已置位：之后才登记的子进程立刻被强杀。
    const late = spawnSleeper();
    trackChild(late, { group: process.platform !== "win32" });
    await waitExit(late);
    expect(alive(late)).toBe(false);
  });
});
