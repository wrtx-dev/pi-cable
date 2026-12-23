/**
 * 执行一条远程命令（AGENTS.md §4.2）。
 *
 * 与 `pi-cli.ts` 的三条约束一致：`spawn` 不用 shell、一律带超时、超时 SIGKILL。
 * 唯一的区别是被执行的是本机 `ssh`，远端命令作为单个参数传过去
 * （ssh 会把这条字符串交给远端 shell 执行）。
 *
 * 抽成独立模块的原因：远端探测（`ssh-probe`）与会话列表（`remote-sessions`）
 * 都要它，而 `ssh` 的失败文案必须一致 —— 两处各写一遍迟早漂移。
 */

import { spawn } from "node:child_process";
import { isTerminating, killChildProcessTree, trackChild } from "./child-registry";
import {
  buildSshInvocation,
  buildSshInvocationForTarget,
  SSH_KEEPALIVE_ARGS,
  type ResolvedSshTarget,
  type SshInvocation,
} from "./ssh-targets";

export { SSH_KEEPALIVE_ARGS };

/** 一次远程命令的执行结果。 */
export interface SshExecResult {
  /** 退出码；被信号杀死或超时时为 null。 */
  code: number | null;
  /** 标准输出全文。 */
  stdout: string;
  /** 标准错误全文（ssh 自身的报错也在这里）。 */
  stderr: string;
  /** 是否因超时被 SIGKILL。 */
  timedOut: boolean;
  /** 进程无法启动时的错误（例如本机没有 ssh）。 */
  spawnError?: string;
}

/** 单条远程命令收集的 stdout 上限（64MB）：超出即截断，避免吃满内存。 */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/**
 * 解码远程输出字节：默认 UTF-8，遇非法序列时回退 GBK。
 *
 * Windows `cmd.exe` 的中文错误消息通常是活动代码页 936（GBK）；直接按 UTF-8
 * 解会变成满屏 `�`（「连接失败」截图），因此仅在 UTF-8 出现替换符时回退。
 *
 * @param buffer 原始字节。
 * @returns 解码文本。
 */
function decodeRemoteText(buffer: Buffer): string {
  const utf8 = buffer.toString("utf-8");
  if (!utf8.includes("\uFFFD")) return utf8;
  try {
    return new TextDecoder("gbk").decode(buffer);
  } catch {
    return utf8;
  }
}

/** 默认超时：一条远程命令不该拖太久。 */
const DEFAULT_TIMEOUT_MS = 15_000;

/**
 * 在远程主机上执行一条命令。
 *
 * @param host `~/.ssh/config` 里的别名（或 hostname）。
 * @param command 交给远端 shell 的完整命令字符串。
 * @param options.timeoutMs 超时毫秒数。
 * @param options.stdin 需要写入远端 stdin 的内容（可选）。
 * @returns 执行结果；任何失败都通过 `code` / `timedOut` / `spawnError` 表达，不抛异常。
 */
export function runSsh(
  host: string,
  command: string,
  options: { timeoutMs?: number; stdin?: string } = {},
): Promise<SshExecResult> {
  return executeSshInvocation(
    buildSshInvocation(host, command, { keepalive: true, connectTimeoutSec: 8 }),
    options,
  );
}

/**
 * 用已解析的目标执行一条远程命令（测试连接用：临时资料 / 凭据不写入全局配置）。
 *
 * @param target 已解析目标（可带临时密码 / 口令）。
 * @param command 交给远端 shell 的命令字符串。
 * @param options 超时 / stdin / 连接超时 / 是否保活。
 * @returns 执行结果；不抛异常。
 */
export function runSshTarget(
  target: ResolvedSshTarget,
  command: string,
  options: {
    timeoutMs?: number;
    stdin?: string;
    connectTimeoutSec?: number;
    keepalive?: boolean;
  } = {},
): Promise<SshExecResult> {
  const invocation = buildSshInvocationForTarget(target, command, {
    keepalive: options.keepalive ?? false,
    connectTimeoutSec: options.connectTimeoutSec ?? 8,
  });
  return executeSshInvocation(invocation, options);
}

/**
 * 启动 ssh 并收集输出（runSsh / runSshTarget 共用的执行内核）。
 *
 * @param invocation 完整 ssh 调用参数与环境。
 * @param options 超时与 stdin。
 * @returns 执行结果；任何失败都通过 `code` / `timedOut` / `spawnError` 表达，不抛异常。
 */
function executeSshInvocation(
  invocation: SshInvocation,
  options: { timeoutMs?: number; stdin?: string } = {},
): Promise<SshExecResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return new Promise<SshExecResult>((resolve) => {
    // 应用已在退出清理：不再 spawn 新的 ssh（调用方也不再需要结果）。
    if (isTerminating()) {
      resolve({ code: null, stdout: "", stderr: "", timedOut: false });
      return;
    }
    let settled = false;
    // 必须按 Buffer 收集：`chunk.toString("utf-8")` 逐个拼接会把跨块的多字节字符
    // 解成 U+FFFD（中文文件 / 会话文件导出都会损坏）—— 评审发现。
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;

    const finish = (result: SshExecResult): void => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const child = spawn(invocation.file, invocation.args, {
      stdio: ["pipe", "pipe", "pipe"],
      env: invocation.env,
      // 独立进程组：退出清理时能连同 ssh 派生的 ProxyCommand 等子进程一起终止。
      detached: process.platform !== "win32",
    });
    // 登记到退出清理表：应用退出时仍在飞的 ssh 探测 / 会话扫描不能变成孤儿进程。
    trackChild(child, { group: true });

    child.stdout.on("data", (chunk: Buffer) => {
      // 上限：本模块的输出会被拼成字符串交给调用方，无上限时一条 `cat` 大文件
      // 就能把主进程内存吃满。超出部分丢弃并截断（调用方按需改用流式接口）。
      if (stdoutBytes >= MAX_OUTPUT_BYTES) return;
      stdoutChunks.push(chunk);
      stdoutBytes += chunk.length;
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderrChunks.push(chunk);
    });

    // 同理：sshd 断开时写 stdin 会抛 EPIPE（异步），不监听就会崩掉主进程。
    child.stdin.on("error", () => {
      // 已在退出流程里：无需额外处理，失败通过 exit code / stderr 表达。
    });
    // 远端脚本不需要 stdin，但保持管道打开会在某些 ssh 配置下等 EOF，这里主动关掉。
    if (options.stdin !== undefined) child.stdin.write(options.stdin);
    child.stdin.end();

    const collect = (): { stdout: string; stderr: string } => ({
      stdout: decodeRemoteText(Buffer.concat(stdoutChunks)),
      stderr: decodeRemoteText(Buffer.concat(stderrChunks)),
    });

    const timer = setTimeout(() => {
      // 整组强杀：只杀组长会把 ssh 派生的 ProxyCommand 等子进程漏成孤儿。
      killChildProcessTree(child, "SIGKILL");
      finish({ code: null, ...collect(), timedOut: true });
    }, timeoutMs);

    child.on("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      finish({
        code: null,
        ...collect(),
        timedOut: false,
        spawnError:
          error.code === "ENOENT" ? "找不到 ssh：请确认系统已安装 OpenSSH 客户端" : error.message,
      });
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      finish({ code, ...collect(), timedOut: false });
    });
  });
}

/**
 * 把一段文本压成一行可读的错误摘要（最多 3 行），用于界面提示。
 *
 * @param text stderr 之类的多行文本。
 * @returns 压缩后的单行文本；空输入返回空串。
 */
export function summarizeSshError(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .slice(-3)
    .join(" ");
}
