/**
 * 内嵌终端后端（实验分支，AGENTS.md §7.15）。
 *
 * 一个终端 = 一个 `node-pty` 伪终端进程：
 * - 本机：在当前 workspace 里启动登录 shell（`$SHELL -l`），拥有完整 TTY
 *   （提示符、颜色、方向键、Ctrl+C、交互式程序都可用）；
 * - 远程：在伪终端里运行 `ssh -t <host> <cd workspace && login shell>`，复用
 *   `ssh-targets` 的端口 / 用户 / 密钥 / askpass / 保活参数（§4.2）。
 *
 * 安全边界（§10）：渲染层**不能**指定路径、shell、命令或 ssh 主机；
 * 目标只从主进程的当前活动运行时解析。渲染层只能向已创建的 PTY 写输入、
 * 调整尺寸或关闭它。应用退出时统一回收进程，避免留下孤儿进程。
 */

import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename } from "node:path";
import * as pty from "node-pty";
import type {
  EmbeddedTerminalCreateOptions,
  EmbeddedTerminalData,
  EmbeddedTerminalExit,
  EmbeddedTerminalInfo,
} from "../shared/types";
import { forceKillProcessTreeByPid, signalProcessGroupByPid } from "./child-registry";
import { tm } from "./i18n";
import { isValidSshAlias } from "./ssh-config";
import { buildSshInvocation } from "./ssh-targets";
import { remoteTerminalCommand } from "./terminal";

/** 终端应当运行在哪个目录 / 机器（由主进程从活动运行时解析）。 */
export interface EmbeddedTerminalTarget {
  /** 远端主机别名；省略表示本机。 */
  host?: string;
  /** 本地绝对路径或远端 POSIX 工作目录。 */
  workspace: string;
}

/** 终端管理器向主进程推送事件的回调。 */
export interface EmbeddedTerminalEvents {
  /** 收到 PTY 输出文本块。 */
  onData: (payload: EmbeddedTerminalData) => void;
  /** 终端进程自行退出（不是应用主动 dispose）。 */
  onExit: (payload: EmbeddedTerminalExit) => void;
}

/** 单条终端会话。 */
interface TerminalEntry {
  /** 会话 id（关联渲染层）。 */
  id: string;
  /** node-pty 句柄（含 pid / write / resize / kill）。 */
  pty: pty.IPty;
  /** 所属工作区（仅展示 / 排障）。 */
  workspace: string;
  /** 远端主机（如有）。 */
  host?: string;
  /** 进程是否已经退出。 */
  exited: boolean;
  /** 等待退出的回调（`dispose` 收尾用）。 */
  waiters: Array<() => void>;
  /** 尚未合帧发送的输出片段。 */
  pendingOutput: string[];
  /** 待发送输出字符数（高水位判断）。 */
  pendingOutputChars: number;
  /** 合帧定时器（约 16ms）。 */
  flushTimer: NodeJS.Timeout | null;
  /** 是否因输出超过高水位而暂停了 PTY（等待渲染层 ack）。 */
  paused: boolean;
  /** 等待渲染层 ack 的超时兜底定时器（渲染层重载 / 丢失 ack 时自动恢复）。 */
  ackTimer: NodeJS.Timeout | null;
}

/** 输出合帧窗口（ms）：逐字符输出合并成一批，避免逐帧 IPC。 */
const OUTPUT_COALESCE_MS = 16;

/** 输出高水位（字符数）：达到后立即 flush 并暂停 PTY，等 xterm 消费完再恢复。 */
const OUTPUT_HIGH_WATER = 64 * 1024;

/**
 * 高水位暂停后等待渲染层 `ack` 的最长时间。
 *
 * 渲染层重载 / 崩溃 / IPC 丢失会让 ack 永远不来；没有这个兜底 PTY 会一直
 * 处于 pause，终端表现为彻底卡死。超时后先恢复输出，再次超过高水位会重新暂停。
 */
const ACK_TIMEOUT_MS = 5_000;

/** 允许的单次 IPC 写入上限（1MiB UTF-8 字节）：防止一次 IPC 塞入异常巨大的字符串。 */
export const MAX_TERMINAL_WRITE_BYTES = 1_048_576;

/** 默认终端尺寸（字符列 / 行）。 */
const DEFAULT_COLS = 80;
const DEFAULT_ROWS = 24;

/**
 * 把列 / 行夹到安全整数范围。
 *
 * 渲染层传来的值不可信（可能缺失、NaN、负数或 1e9）；夹紧后交给 node-pty。
 *
 * @param cols 原始列数。
 * @param rows 原始行数。
 * @returns 规范化后的尺寸。
 */
export function normalizeTerminalSize(
  cols: unknown,
  rows: unknown,
): { cols: number; rows: number } {
  /** 夹紧单个维度；非有限数字回退默认值。 */
  const clamp = (value: unknown, min: number, max: number, fallback: number): number => {
    if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, Math.round(value)));
  };
  return {
    cols: clamp(cols, 20, 400, DEFAULT_COLS),
    rows: clamp(rows, 5, 200, DEFAULT_ROWS),
  };
}

/**
 * 解析本机登录 shell。
 *
 * @param env 当前环境变量（优先 `$SHELL`）。
 * @param platform Node 平台标识。
 * @returns 可执行文件与参数。
 */
export function resolveLocalShell(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
): { file: string; args: string[] } {
  if (platform === "win32") {
    return { file: env.ComSpec?.trim() || "cmd.exe", args: [] };
  }
  const shell = env.SHELL?.trim() || (platform === "darwin" ? "/bin/zsh" : "/bin/bash");
  return { file: shell, args: ["-l"] };
}

/**
 * 把环境变量过滤成 node-pty 需要的 `Record<string, string>`。
 *
 * @param source 原始环境变量（可能含 undefined）。
 * @returns 只保留字符串值的副本。
 */
function toPtyEnv(source: NodeJS.ProcessEnv): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === "string") env[key] = value;
  }
  return env;
}

/**
 * 内嵌终端管理器。
 *
 * 不直接依赖 Electron / IPC：目标解析与事件广播由入口注入，便于复用与测试。
 */
export class EmbeddedTerminalManager {
  private readonly entries = new Map<string, TerminalEntry>();
  private nextId = 1;
  /**
   * 清理代际：`disposeAll` / `killAllSync` 递增它。
   *
   * `create()` 在 `await stat` 前记下代际，恢复后若已变化就放弃 spawn ——
   * 否则关窗 / 重载清理看到空表返回后，慢盘的 create 会继续起一个没人管的 shell。
   */
  private generation = 0;

  /**
   * @param resolveTarget 当前活动 workspace / host 的解析函数；无目标时返回 null。
   * @param events 输出与退出回调。
   * @param spawnPty PTY 创建函数（默认 node-pty；测试可注入假实现）。
   */
  constructor(
    private readonly resolveTarget: () => EmbeddedTerminalTarget | null,
    private readonly events: EmbeddedTerminalEvents,
    private readonly spawnPty: typeof pty.spawn = pty.spawn,
  ) {}

  /**
   * 在当前 workspace 创建 PTY。
   *
   * @param options 初始列 / 行（缺省 80×24，夹到安全范围）。
   * @returns 终端会话信息。
   * @throws 没有可用 workspace、目录不存在或 PTY 启动失败时抛出可读错误。
   */
  async create(options: EmbeddedTerminalCreateOptions = {}): Promise<EmbeddedTerminalInfo> {
    const generation = this.generation;
    const target = this.resolveTarget();
    if (!target || target.workspace.trim() === "") throw new Error(tm("terminal.noWorkspace"));

    const { cols, rows } = normalizeTerminalSize(options.cols, options.rows);
    const workspace = target.workspace.trim();
    const host = target.host?.trim() || undefined;

    let file: string;
    let args: string[];
    let cwd: string;
    let env: Record<string, string>;
    let shell: string;

    if (host) {
      // 远程：复用统一 ssh 目标解析（端口 / 用户 / 证书 / 密码 askpass / 保活）。
      if (!isValidSshAlias(host)) throw new Error(tm("main.sshHostInvalid", { host }));
      const invocation = buildSshInvocation(host, remoteTerminalCommand(workspace), {
        tty: true,
        keepalive: true,
      });
      file = invocation.file;
      args = invocation.args;
      cwd = homedir();
      env = toPtyEnv(invocation.env);
      shell = "ssh";
    } else {
      let info: Awaited<ReturnType<typeof stat>> | null = null;
      try {
        info = await stat(workspace);
      } catch (cause) {
        if (this.generation !== generation) throw new Error(tm("terminal.createCancelled"));
        const code = (cause as NodeJS.ErrnoException).code;
        if (code === "ENOENT" || code === "ENOTDIR") {
          throw new Error(tm("main.termDirMissing", { path: workspace }));
        }
        // 权限 / I/O 等错误必须保留真实原因，不能统一说「目录不存在」误导用户。
        throw new Error(
          tm("terminal.dirAccessFailed", {
            path: workspace,
            detail: code ?? (cause instanceof Error ? cause.message : String(cause)),
          }),
        );
      }
      if (this.generation !== generation) throw new Error(tm("terminal.createCancelled"));
      if (!info.isDirectory()) {
        throw new Error(tm("terminal.dirNotDirectory", { path: workspace }));
      }
      const spec = resolveLocalShell(process.env, process.platform);
      file = spec.file;
      args = spec.args;
      cwd = workspace;
      env = toPtyEnv(process.env);
      shell = basename(spec.file);
    }

    // 终端程序依赖这两个变量识别 xterm 能力（颜色 / 光标键 / bracketed paste）。
    env.TERM = "xterm-256color";
    env.COLORTERM = env.COLORTERM || "truecolor";

    let child: pty.IPty;
    try {
      child = this.spawnPty(file, args, {
        name: "xterm-256color",
        cols,
        rows,
        cwd,
        env,
      });
    } catch (cause) {
      throw new Error(
        tm("terminal.spawnFailed", {
          detail: cause instanceof Error ? cause.message : String(cause),
        }),
      );
    }

    const id = `term-${this.nextId++}`;
    const entry: TerminalEntry = {
      id,
      pty: child,
      workspace,
      host,
      exited: false,
      waiters: [],
      pendingOutput: [],
      pendingOutputChars: 0,
      flushTimer: null,
      paused: false,
      ackTimer: null,
    };
    this.entries.set(id, entry);

    child.onData((data) => {
      // 主动 dispose 后条目已从表里移除：迟到数据不再推给渲染层。
      if (this.entries.get(id) !== entry) return;
      entry.pendingOutput.push(data);
      entry.pendingOutputChars += data.length;
      if (entry.pendingOutputChars >= OUTPUT_HIGH_WATER) {
        this.flushOutput(entry);
      } else if (entry.flushTimer === null) {
        entry.flushTimer = setTimeout(() => {
          entry.flushTimer = null;
          this.flushOutput(entry);
        }, OUTPUT_COALESCE_MS);
      }
    });
    child.onExit(({ exitCode, signal }) => {
      entry.exited = true;
      this.clearAckTimer(entry);
      for (const wake of entry.waiters.splice(0)) wake();
      // 主动 dispose 已摘除条目：不把「自己关掉的终端」当成异常退出通知。
      if (this.entries.get(id) !== entry) {
        this.clearPendingOutput(entry);
        return;
      }
      // 退出前先把最后一批输出送给界面，再发 exit（顺序不能反）。
      this.flushOutput(entry);
      this.entries.delete(id);
      this.events.onExit({ id, exitCode, signal: typeof signal === "number" ? signal : 0 });
    });

    return { id, workspace, host, shell };
  }

  /**
   * 向终端写入键盘输入。
   *
   * @param id 终端会话 id。
   * @param data 输入文本（单次 IPC 限制 1MiB UTF-8 字节，空串忽略；渲染层负责对超长粘贴分片）。
   */
  write(id: string, data: string): void {
    const entry = this.entries.get(id);
    if (!entry || entry.exited) return;
    if (typeof data !== "string" || data.length === 0) return;
    if (Buffer.byteLength(data, "utf8") > MAX_TERMINAL_WRITE_BYTES) return;
    try {
      entry.pty.write(data);
    } catch {
      // PTY 刚好退出：由 onExit 负责通知界面，这里不抛给 IPC 主线程。
    }
  }

  /**
   * 渲染层消费完一批输出后恢复被流控暂停的 PTY。
   *
   * @param id 终端会话 id。
   */
  ack(id: string): void {
    const entry = this.entries.get(id);
    if (!entry || entry.exited || !entry.paused) return;
    this.resumeEntry(entry);
  }

  /**
   * 恢复被 ack 流控暂停的 PTY，并清掉 ack 超时兜底。
   *
   * @param entry 终端条目。
   */
  private resumeEntry(entry: TerminalEntry): void {
    this.clearAckTimer(entry);
    entry.paused = false;
    try {
      entry.pty.resume();
    } catch {
      // 已退出。
    }
    // 暂停期间仍可能收到数据并已经挂了合帧定时器：已有定时器就让它照常触发，
    // 不再覆盖（否则旧定时器泄漏且两轮回调重复 flush）。
    if (entry.pendingOutput.length > 0 && entry.flushTimer === null) {
      entry.flushTimer = setTimeout(() => {
        entry.flushTimer = null;
        this.flushOutput(entry);
      }, OUTPUT_COALESCE_MS);
    }
  }

  /**
   * 清掉 ack 超时兜底定时器。
   *
   * @param entry 终端条目。
   */
  private clearAckTimer(entry: TerminalEntry): void {
    if (entry.ackTimer === null) return;
    clearTimeout(entry.ackTimer);
    entry.ackTimer = null;
  }

  /**
   * 调整终端尺寸。
   *
   * @param id 终端会话 id。
   * @param cols 列数（夹紧）。
   * @param rows 行数（夹紧）。
   */
  resize(id: string, cols: number, rows: number): void {
    const entry = this.entries.get(id);
    if (!entry || entry.exited) return;
    const size = normalizeTerminalSize(cols, rows);
    try {
      entry.pty.resize(size.cols, size.rows);
    } catch {
      // 终端已退出 / 尺寸不被接受：忽略，不让渲染层的 resize 变成主进程异常。
    }
  }

  /**
   * 主动结束一个终端（幂等）。
   *
   * @param id 终端会话 id。
   */
  async dispose(id: string): Promise<void> {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.entries.delete(id);
    await this.terminate(entry);
  }

  /**
   * 关闭所有终端（窗口关闭 / 应用退出）。
   *
   * @returns 全部终止尝试完成后 resolve。
   */
  async disposeAll(): Promise<void> {
    // 先递增代际：在途 create（等 stat）恢复后会发现已变化并放弃 spawn。
    this.generation += 1;
    const entries = [...this.entries.values()];
    this.entries.clear();
    await Promise.all(entries.map((entry) => this.terminate(entry)));
  }

  /** 退出硬兜底：同步强杀所有仍存在的 PTY（不走异步等待）。 */
  killAllSync(): void {
    this.generation += 1;
    for (const entry of this.entries.values()) {
      this.clearPendingOutput(entry);
      try {
        // node-pty 的 Windows 实现不支持带信号 kill；只传信号会被静默拒绝。
        if (process.platform === "win32") entry.pty.kill();
        else entry.pty.kill("SIGKILL");
      } catch {
        // 已退出。
      }
      forceKillProcessTreeByPid(entry.pty.pid);
    }
    this.entries.clear();
  }

  /**
   * 把某条终端积压的输出合并成一次推送。
   *
   * @param entry 终端条目。
   */
  private flushOutput(entry: TerminalEntry): void {
    if (entry.flushTimer !== null) {
      clearTimeout(entry.flushTimer);
      entry.flushTimer = null;
    }
    if (entry.pendingOutput.length === 0) return;
    const data = entry.pendingOutput.join("");
    const chars = entry.pendingOutputChars;
    entry.pendingOutput = [];
    entry.pendingOutputChars = 0;
    if (this.entries.get(entry.id) !== entry) return;
    // 高水位输出先暂停 PTY，等渲染层 xterm 消费完回调 ack 再恢复。
    if (chars >= OUTPUT_HIGH_WATER && !entry.paused) {
      entry.paused = true;
      this.clearAckTimer(entry);
      entry.ackTimer = setTimeout(() => {
        entry.ackTimer = null;
        if (!entry.paused || entry.exited || this.entries.get(entry.id) !== entry) return;
        this.resumeEntry(entry);
      }, ACK_TIMEOUT_MS);
      entry.ackTimer.unref?.();
      try {
        entry.pty.pause();
      } catch {
        // 已退出。
      }
    }
    this.events.onData({ id: entry.id, data });
  }

  /**
   * 清掉尚未发送的输出与定时器（主动关闭 / 硬兜底时无需再交付）。
   *
   * @param entry 终端条目。
   */
  private clearPendingOutput(entry: TerminalEntry): void {
    this.clearAckTimer(entry);
    if (entry.flushTimer !== null) {
      clearTimeout(entry.flushTimer);
      entry.flushTimer = null;
    }
    entry.pendingOutput = [];
    entry.pendingOutputChars = 0;
  }

  /**
   * 终止一个 PTY，并等待其退出（带升级到 SIGKILL 的超时）。
   *
   * 先 `pty.kill()`（关闭 PTY 并给 shell 发信号），再向整个进程组补 SIGHUP，
   * 防止前台子进程没有收到关闭；600ms 内未退出就用 SIGKILL 兜底。
   *
   * @param entry 待终止条目。
   */
  private async terminate(entry: TerminalEntry): Promise<void> {
    this.clearPendingOutput(entry);
    if (entry.exited) return;
    const finished = new Promise<void>((resolve) => {
      entry.waiters.push(resolve);
    });
    const pid = entry.pty.pid;
    try {
      // Windows：node-pty 的 kill() 无参数并自行清理进程列表；不能传 signal。
      entry.pty.kill();
    } catch {
      // 已退出。
    }
    if (process.platform !== "win32") {
      signalProcessGroupByPid(pid, "SIGHUP");
    }
    const force = setTimeout(() => {
      if (entry.exited) return;
      if (process.platform === "win32") {
        forceKillProcessTreeByPid(pid);
        return;
      }
      try {
        entry.pty.kill("SIGKILL");
      } catch {
        // 已退出。
      }
      signalProcessGroupByPid(pid, "SIGKILL");
    }, 600);
    force.unref?.();
    let deadline: NodeJS.Timeout | null = null;
    const deadlineReached = new Promise<void>((resolve) => {
      deadline = setTimeout(resolve, 1_500);
      deadline.unref?.();
    });
    try {
      await Promise.race([finished, deadlineReached]);
    } finally {
      clearTimeout(force);
      if (deadline !== null) clearTimeout(deadline);
    }
  }
}
