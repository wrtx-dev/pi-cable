/**
 * Pi CLI 调用封装（AGENTS.md §20.3）。
 *
 * 有些能力不适合在 GUI 里复刻（包安装、MCP 连接探测、OAuth 登录），
 * 一律调用官方 CLI，保证与 Pi 自己的行为一致。
 *
 * 三条硬约束：
 * - **不用 shell**：参数以数组传给 `spawn`，避免注入；
 * - **一律带超时**：超时后 SIGKILL，不留孤儿进程；
 * - **不给子命令加 `--agent-dir`**：实测（Pi 1.7.0）该参数会被
 *   `install` / `remove` / `mcp list` / `mcp login` 一律判为未知选项，
 *   尽管文档写着「Works with subcommands too」。因此子命令只能操作真实
 *   agent 目录；`PI_GUI_AGENT_DIR` 仅影响本应用的文件读写与 RPC 主会话（§19.1）。
 */

import type { ChildProcess } from "node:child_process";
import { isTerminating, killChildProcessTree, trackChild } from "./child-registry";
import { tm } from "./i18n";
import { spawnExecutable } from "./windows-spawn";

/** 一次 CLI 调用的结果。 */
export interface PiCliResult {
  /** 退出码；超时为 null。 */
  code: number | null;
  /** 标准输出。 */
  stdout: string;
  /** 标准错误。 */
  stderr: string;
  /** 是否因超时被终止。 */
  timedOut: boolean;
  /** 是否被调用方取消（与超时区分：用户主动取消不是错误）。 */
  cancelled?: boolean;
}

/** 调用选项。 */
export interface PiCliOptions {
  /** 可执行文件；空则走环境变量或 PATH。 */
  piPath?: string;
  /** 工作目录；MCP 探测需要项目级配置时传 workspace。 */
  cwd?: string;
  /** 超时毫秒数，默认 30s。 */
  timeoutMs?: number;
  /** 外部取消信号（用于「取消登录」按钮）。 */
  signal?: AbortSignal;
}

/** 默认超时：与 Pi 文档的探测行为匹配，避免界面长时间无反馈。 */
const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * 执行一次 `pi` 子命令。
 *
 * @param args 子命令与参数（不含可执行文件）。
 * @param options 可执行文件、cwd、超时与取消信号。
 * @returns 退出码与输出。
 */
export function runPi(args: string[], options: PiCliOptions = {}): Promise<PiCliResult> {
  const exe = options.piPath?.trim() || process.env.PI_GUI_PI_PATH?.trim() || "pi";

  // 注意：这里**不加** `--agent-dir`。实测子命令不接受它（见文件头注释）。
  const fullArgs = args;

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return new Promise<PiCliResult>((resolve) => {
    // 已经取消（例如用户在对话框里点了取消后才走到这里）：直接返回，不 spawn。
    // 应用退出清理中也一样：退出后不再起新的 pi 子命令。
    if (options.signal?.aborted === true || isTerminating()) {
      resolve({ code: null, stdout: "", stderr: "", timedOut: false, cancelled: true });
      return;
    }
    // Windows 上 pi 是 `pi.cmd`：需经 windows-spawn 解析并走 cmd.exe（否则 EINVAL）。
    let child: ChildProcess;
    try {
      child = spawnExecutable(exe, fullArgs, {
        cwd: options.cwd,
        // 环境沿用当前进程：CLI 依赖 PI_* 与各 provider 的密钥变量。
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
        // 独立进程组：killing 整组时能带上 npm / 浏览器回调服务等孙进程。
        detached: process.platform !== "win32",
      });
    } catch (error) {
      resolve({
        code: null,
        stdout: "",
        stderr: tm("main.cliFailed", {
          detail: error instanceof Error ? error.message : String(error),
        }),
        timedOut: false,
      });
      return;
    }
    // 登记到退出清理表：`pi mcp login` 可以等待 300s，退出时不能把它留成孤儿。
    trackChild(child, { group: true });

    // 与 ssh-exec 同一课：逐块 `toString("utf8")` 拼接会在块边界把多字节字符
    // 解成 U+FFFD，`mcp list --json` 会因此 JSON.parse 失败（评审发现）。
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    /** 已收集的字节数（上限按字节而不是字符算，避免多字节字符被截半）。 */
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let timedOut = false;
    let cancelled = false;
    let settled = false;

    /** 输出上限，避免探测输出撑爆内存。 */
    const LIMIT = 256 * 1024;

    /**
     * 结算一次。
     * @param code 退出码；超时为 null。
     */
    const finish = (code: number | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (graceTimer !== null) clearTimeout(graceTimer);
      options.signal?.removeEventListener("abort", onAbort);
      // 统一在收尾时解码：跨块的多字节字符因此不会变成 U+FFFD。
      resolve({
        code,
        stdout: Buffer.concat(stdoutChunks).toString("utf-8"),
        stderr: Buffer.concat(stderrChunks).toString("utf-8"),
        timedOut,
        cancelled,
      });
    };

    /** 超时或取消：整组强杀（连同 npm / 浏览器回调服务等孙进程）。 */
    const kill = (): void => {
      killChildProcessTree(child, "SIGKILL");
    };

    const timer = setTimeout(() => {
      timedOut = true;
      kill();
      // 不给子进程再拖延的机会：立刻结算，后续 exit 事件被 settled 拦住。
      finish(null);
    }, timeoutMs);

    /** 外部取消（用户点「取消登录」）。 */
    const onAbort = (): void => {
      cancelled = true;
      kill();
      finish(null);
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdoutBytes < LIMIT) {
        stdoutChunks.push(chunk);
        stdoutBytes += chunk.length;
      }
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderrBytes < LIMIT) {
        stderrChunks.push(chunk);
        stderrBytes += chunk.length;
      }
    });

    child.on("error", (error) => {
      // 可执行文件缺失等情况：转成可读错误，避免界面只看到空输出。
      stderrChunks.push(Buffer.from(tm("main.cliFailed", { detail: error.message }), "utf-8"));
      finish(null);
    });

    // `close` 保证 stdio 已排空，但**祖孙进程**（npm / 浏览器回调服务）继承了管道时
    // 会拖到超时才触发；`exit` 及时却可能丢尾部。折中：`exit` 后给 300ms 排空宽限，
    // `close` 到达则立即结算。
    let graceTimer: NodeJS.Timeout | null = null;
    child.on("exit", (code) => {
      graceTimer = setTimeout(() => finish(code), 300);
    });
    child.on("close", (code) => {
      if (graceTimer !== null) clearTimeout(graceTimer);
      finish(code);
    });
  });
}
