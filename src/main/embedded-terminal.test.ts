/**
 * 内嵌终端管理器的纯逻辑与生命周期（实验分支，AGENTS.md §7.15）。
 *
 * 用假 PTY 句柄验证目标解析、尺寸夹紧、输入 / 尺寸转发与回收，
 * 不真正 fork shell（真实 PTY 在打包产物上做端到端实测）。
 */

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { EmbeddedTerminalData, EmbeddedTerminalExit } from "../shared/types";
import {
  EmbeddedTerminalManager,
  normalizeTerminalSize,
  resolveLocalShell,
  type EmbeddedTerminalTarget,
} from "./embedded-terminal";

/** 假 PTY 句柄：记录调用并允许手动触发输出 / 退出。 */
interface FakePty {
  pid: number;
  written: string[];
  resized: Array<[number, number]>;
  killed: Array<string | undefined>;
  paused: boolean;
  emittedData: string[];
  emitData: (data: string) => void;
  emitExit: (exitCode?: number, signal?: number) => void;
  spawnArgs: { file: string; args: string[]; options: Record<string, unknown> } | null;
}

/**
 * 构造假的 node-pty.spawn。
 *
 * @returns 可检查的假句柄。
 */
function createFakeSpawn(): { fake: FakePty; spawn: unknown } {
  let dataListener: ((data: string) => void) | null = null;
  let exitListener: ((event: { exitCode: number; signal?: number }) => void) | null = null;
  const fake: FakePty = {
    // 用不可能存在的 pid：terminate 会对进程组补信号，避免误伤真实进程组。
    pid: 2_000_000_000,
    written: [],
    resized: [],
    killed: [],
    paused: false,
    emittedData: [],
    spawnArgs: null,
    emitData: (data) => dataListener?.(data),
    emitExit: (exitCode = 0, signal = 0) => exitListener?.({ exitCode, signal }),
  };
  const spawn = (file: string, args: string[], options: Record<string, unknown>) => {
    fake.spawnArgs = { file, args, options };
    return {
      pid: fake.pid,
      onData: (listener: (data: string) => void) => {
        dataListener = listener;
        return { dispose: () => undefined };
      },
      onExit: (listener: (event: { exitCode: number; signal?: number }) => void) => {
        exitListener = listener;
        return { dispose: () => undefined };
      },
      write: (data: string) => fake.written.push(data),
      resize: (cols: number, rows: number) => fake.resized.push([cols, rows]),
      kill: (signal?: string) => {
        fake.killed.push(signal);
        // node-pty 的 kill 会异步触发 onExit；这里同步触发供测试等待 dispose。
        exitListener?.({ exitCode: 0, signal: 0 });
      },
      pause: () => {
        fake.paused = true;
      },
      resume: () => {
        fake.paused = false;
      },
    };
  };
  return { fake, spawn };
}

const workspaceDir = await mkdtemp(join(tmpdir(), "pi-cable-pty-"));

afterAll(async () => {
  await rm(workspaceDir, { recursive: true, force: true });
});

describe("normalizeTerminalSize", () => {
  it("缺省 / 非法值回到 80×24，并夹到安全范围", () => {
    expect(normalizeTerminalSize(undefined, undefined)).toEqual({ cols: 80, rows: 24 });
    expect(normalizeTerminalSize(Number.NaN, Infinity)).toEqual({ cols: 80, rows: 24 });
    expect(normalizeTerminalSize(-10, 9999)).toEqual({ cols: 20, rows: 200 });
    expect(normalizeTerminalSize(120.7, 40.2)).toEqual({ cols: 121, rows: 40 });
  });
});

describe("resolveLocalShell", () => {
  it("优先使用 $SHELL，否则按平台回退", () => {
    expect(resolveLocalShell({ SHELL: "/opt/zsh" }, "darwin")).toEqual({
      file: "/opt/zsh",
      args: ["-l"],
    });
    expect(resolveLocalShell({}, "darwin")).toEqual({ file: "/bin/zsh", args: ["-l"] });
    expect(resolveLocalShell({}, "linux")).toEqual({ file: "/bin/bash", args: ["-l"] });
    expect(resolveLocalShell({ ComSpec: "C:\\Windows\\cmd.exe" }, "win32")).toEqual({
      file: "C:\\Windows\\cmd.exe",
      args: [],
    });
  });
});

describe("EmbeddedTerminalManager", () => {
  it("本机 workspace：以登录 shell 启动，转发输入 / 输出 / 尺寸并在 dispose 回收", async () => {
    const { fake, spawn } = createFakeSpawn();
    const events: { data: EmbeddedTerminalData[]; exit: EmbeddedTerminalExit[] } = {
      data: [],
      exit: [],
    };
    const target: EmbeddedTerminalTarget = { workspace: workspaceDir };
    const manager = new EmbeddedTerminalManager(
      () => target,
      {
        onData: (payload) => events.data.push(payload),
        onExit: (payload) => events.exit.push(payload),
      },
      spawn as never,
    );

    const expectedShell = resolveLocalShell(process.env, process.platform);
    const info = await manager.create({ cols: 100, rows: 30 });
    expect(info).toMatchObject({ workspace: workspaceDir, shell: basename(expectedShell.file) });
    expect(fake.spawnArgs?.file).toBe(expectedShell.file);
    expect(fake.spawnArgs?.args).toEqual(expectedShell.args);
    expect(fake.spawnArgs?.options).toMatchObject({ cols: 100, rows: 30, cwd: workspaceDir });
    expect((fake.spawnArgs?.options.env as Record<string, string>).TERM).toBe("xterm-256color");

    manager.write(info.id, "echo hi\r");
    manager.write(info.id, "");
    manager.resize(info.id, 200, 50);
    expect(fake.written).toEqual(["echo hi\r"]);
    expect(fake.resized).toEqual([[200, 50]]);

    fake.emitData("hello");
    // 输出按 16ms 合帧：等待一个窗口后在一次事件里收到。
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(events.data).toEqual([{ id: info.id, data: "hello" }]);

    const disposed = manager.dispose(info.id);
    await expect(disposed).resolves.toBeUndefined();
    expect(fake.killed.length).toBeGreaterThan(0);
    // 主动 dispose 不应触发「异常退出」事件。
    expect(events.exit).toEqual([]);
  });

  it("进程自行退出时推送 exit；无 workspace / 目录不存在给出可读错误", async () => {
    const { fake, spawn } = createFakeSpawn();
    const exits: EmbeddedTerminalExit[] = [];
    let target: EmbeddedTerminalTarget | null = { workspace: workspaceDir };
    const manager = new EmbeddedTerminalManager(
      () => target,
      {
        onData: () => undefined,
        onExit: (payload) => exits.push(payload),
      },
      spawn as never,
    );

    const info = await manager.create();
    fake.emitExit(7, 0);
    expect(exits).toEqual([{ id: info.id, exitCode: 7, signal: 0 }]);

    target = null;
    await expect(manager.create()).rejects.toThrow(/workspace|工作目录/i);
    target = { workspace: join(workspaceDir, "does-not-exist") };
    await expect(manager.create()).rejects.toThrow(/Directory does not exist|目录不存在/i);
    const filePath = join(workspaceDir, "not-a-dir.txt");
    await writeFile(filePath, "x", "utf8");
    target = { workspace: filePath };
    await expect(manager.create()).rejects.toThrow(/not a directory|不是文件夹/i);
  });

  it("创建在 await stat 期间被 disposeAll 取消：不再 spawn", async () => {
    const { fake, spawn } = createFakeSpawn();
    const manager = new EmbeddedTerminalManager(
      () => ({ workspace: workspaceDir }),
      { onData: () => undefined, onExit: () => undefined },
      spawn as never,
    );
    const creating = manager.create();
    const disposing = manager.disposeAll();
    await expect(creating).rejects.toThrow(/cancelled|取消/i);
    await disposing;
    expect(fake.spawnArgs).toBeNull();
  });

  it("高水位输出暂停 PTY，收到 ack 后恢复；合帧把连续输出并成一批", async () => {
    const { fake, spawn } = createFakeSpawn();
    const batches: string[] = [];
    const manager = new EmbeddedTerminalManager(
      () => ({ workspace: workspaceDir }),
      {
        onData: (payload) => batches.push(payload.data),
        onExit: () => undefined,
      },
      spawn as never,
    );
    const info = await manager.create();
    fake.emitData("a");
    fake.emitData("b");
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(batches).toEqual(["ab"]);
    expect(fake.paused).toBe(false);

    const large = "x".repeat(70_000);
    fake.emitData(large);
    // 高水位立即 flush 并暂停 PTY，等 xterm 消费完 ack 再恢复。
    expect(batches[batches.length - 1]).toBe(large);
    expect(fake.paused).toBe(true);
    manager.ack(info.id);
    expect(fake.paused).toBe(false);
    await manager.dispose(info.id);
  });

  it("write 按 UTF-8 字节限制 1MiB：恰好 1MiB ASCII 接受，中文超限整条忽略", async () => {
    const { fake, spawn } = createFakeSpawn();
    const manager = new EmbeddedTerminalManager(
      () => ({ workspace: workspaceDir }),
      { onData: () => undefined, onExit: () => undefined },
      spawn as never,
    );
    const info = await manager.create();
    const ascii = "a".repeat(1_048_576);
    manager.write(info.id, ascii);
    expect(fake.written).toEqual([ascii]);
    const over = "你".repeat(Math.floor(1_048_576 / 3) + 1);
    manager.write(info.id, over);
    expect(fake.written).toHaveLength(1);
    await manager.dispose(info.id);
  });

  it("高水位暂停后渲染层不 ack：超时自动恢复 PTY", async () => {
    const { fake, spawn } = createFakeSpawn();
    const manager = new EmbeddedTerminalManager(
      () => ({ workspace: workspaceDir }),
      { onData: () => undefined, onExit: () => undefined },
      spawn as never,
    );
    const info = await manager.create();
    vi.useFakeTimers();
    try {
      fake.emitData("x".repeat(70_000));
      expect(fake.paused).toBe(true);
      vi.advanceTimersByTime(5_000);
      expect(fake.paused).toBe(false);
      // 正常 ack 仍然有效（再次暂停后立即恢复）。
      fake.emitData("y".repeat(70_000));
      expect(fake.paused).toBe(true);
      manager.ack(info.id);
      expect(fake.paused).toBe(false);
    } finally {
      vi.useRealTimers();
    }
    await manager.dispose(info.id);
  });

  it("ack 恢复时已有合帧定时器：不覆盖、不重复注册", async () => {
    const { fake, spawn } = createFakeSpawn();
    const batches: string[] = [];
    const manager = new EmbeddedTerminalManager(
      () => ({ workspace: workspaceDir }),
      { onData: (payload) => batches.push(payload.data), onExit: () => undefined },
      spawn as never,
    );
    const info = await manager.create();
    vi.useFakeTimers();
    try {
      fake.emitData("x".repeat(70_000));
      expect(batches).toHaveLength(1);
      fake.emitData("tail");
      // 1 个 ack 兜底 + 1 个合帧定时器。
      expect(vi.getTimerCount()).toBe(2);
      manager.ack(info.id);
      // ack 清掉兜底，但保留已有合帧定时器，不额外新建。
      expect(vi.getTimerCount()).toBe(1);
      vi.advanceTimersByTime(16);
      expect(batches).toEqual(["x".repeat(70_000), "tail"]);
    } finally {
      vi.useRealTimers();
    }
    await manager.dispose(info.id);
  });

  it("dispose 快速退出：不遗留 600ms / 1.5s 定时器", async () => {
    const { spawn } = createFakeSpawn();
    const manager = new EmbeddedTerminalManager(
      () => ({ workspace: workspaceDir }),
      { onData: () => undefined, onExit: () => undefined },
      spawn as never,
    );
    const info = await manager.create();
    vi.useFakeTimers();
    try {
      await manager.dispose(info.id);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("远程目标：走 ssh -t 到 workspace，不暴露本机 shell", async () => {
    const { fake, spawn } = createFakeSpawn();
    const manager = new EmbeddedTerminalManager(
      () => ({ host: "thinkpad", workspace: "/srv/app" }),
      { onData: () => undefined, onExit: () => undefined },
      spawn as never,
    );
    const info = await manager.create({ cols: 80, rows: 24 });
    expect(info).toMatchObject({ host: "thinkpad", workspace: "/srv/app", shell: "ssh" });
    expect(fake.spawnArgs?.file).toBe("ssh");
    expect(fake.spawnArgs?.args).toContain("-t");
    expect(fake.spawnArgs?.args).toContain("thinkpad");
    expect(fake.spawnArgs?.args.join(" ")).toContain("cd '/srv/app'");
    await manager.disposeAll();
  });
});
