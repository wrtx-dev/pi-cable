/**
 * Pi RPC 子进程的传输层。
 *
 * 本模块刻意与传输方式无关：`PiService` 只依赖 `PiTransport` 接口，
 * 从不直接接触 `child_process`。这正是后续 SSH 传输可以无缝替换的原因
 * （AGENTS.md §4.2）：`jsonl.ts` 里的 JSONL 分帧与通道无关，
 * 因此把 `ssh <host> pi --mode rpc` 接进同一个解码器，
 * 无需改动服务层、事件归并逻辑或渲染进程。
 */

import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { Target } from "../shared/types";
import { JsonlDecoder, encodeRecord } from "./jsonl";
import { isTerminating, killChildProcessTree, trackChild } from "./child-registry";
import { buildSshInvocation } from "./ssh-targets";
import { isWindowsRemotePath, quoteCmdArg } from "./remote-platform";
import { tm } from "./i18n";
import { spawnExecutable } from "./windows-spawn";

/**
 * 从子进程 stdout 解码出的一条记录。
 *
 * 要么是命令的 `response`（带 `id`），要么是会话事件（通常不带 `id`）。
 * 传输层不解释记录内容；关联与归一化是 `PiService` 的职责。
 * 参见 docs/rpc.md（"Protocol records"）。
 */
export type PiRecord = Record<string, unknown>;

/** 转发给 `PiTransport.onExit` 监听者的进程退出信息。 */
export interface ExitInfo {
  /** 退出码；被信号杀死时为 null。 */
  code: number | null;
  /** 终止进程的信号；正常退出时为 null。 */
  signal: string | null;
}

/**
 * 启动选项。与 `Target` 分开：`Target` 描述「在哪里跑」，
 * 这里描述「怎么跑」。将来 SSH 实现把同样的参数映射到远端命令行即可。
 */
export interface TransportStartOptions {
  /** `pi` 可执行文件；空或未传时走 `PI_GUI_PI_PATH` / PATH。 */
  piPath?: string;
  /**
   * 远端 `pi` 的绝对路径（仅 `kind: "ssh"` 使用）。
   *
   * 非交互 ssh 的 PATH 常常看不到远端安装的 pi（nvm 不加载、`.bashrc` 不执行），
   * 所以远端优先用探测到的绝对路径，探测不到才退回裸 `pi`。
   */
  remotePiPath?: string;
  /**
   * 前置到远端 PATH 的目录（冒号分隔）。
   *
   * 远端 pi 的启动器 / nvm 装的 pi 需要 `node`，而非交互 ssh 的 PATH 里没有它
   * （见 ssh-probe 的注释）。
   */
  remotePathPrefix?: string;
  /** 追加在 `--mode rpc` 之后的参数（如 `--session-dir`、`--append-system-prompt`）。 */
  extraArgs?: string[];
  /**
   * 解析前的行过滤器：返回 false 时**不解析**这一行（直接丢弃）。
   *
   * 用于丢弃工具输出的中间累计快照（§6.2、§7.9）：10MB 输出分 100 次推送时，
   * 逐条 `JSON.parse` 要解析约 500MB 的 JSON，而最终结果由 `tool_execution_end` 给出。
   * 默认不设，即逐条解析。
   */
  acceptLine?: (line: string) => boolean;
}

/**
 * 通往 Pi RPC 进程的双向 JSONL 通道。
 *
 * 实现必须遵守 docs/rpc.md（"Framing"）中的三条不变量：
 *
 * 1. 必须持续读取记录。一旦停止排空管道，OS 管道缓冲区写满后 Pi 就会被卡住。
 * 2. 只按 LF 切分记录，绝不按 Unicode 行分隔符切分。
 * 3. 必须遵守 stdin 背压：子进程读取缓慢时，`send` 不能丢弃命令。
 */
export interface PiTransport {
  /**
   * 启动或绑定子进程。
   *
   * @param target 进程运行位置。目前只实现 `local`。
   * @param options 启动参数（可执行文件位置、附加 CLI 参数）。
   * @throws 可执行文件不存在，或进程在启动阶段就退出时抛出。
   */
  start(target: Target, options?: TransportStartOptions): Promise<void>;

  /** 关闭子进程，依次从 stdin EOF 升级到 SIGTERM，最后到 SIGKILL。 */
  stop(): Promise<void>;

  /**
   * 把一条命令写成单行、以 LF 结尾的 JSON。
   *
   * @param command 命令对象，已带有 `id`。
   * @throws 没有进程在运行时抛出。
   */
  send(command: Record<string, unknown>): void;

  /**
   * 订阅解码后的 stdout 记录。
   * @returns 取消订阅的函数。
   */
  onRecord(listener: (record: PiRecord) => void): () => void;

  /**
   * 订阅进程退出。每个已启动的进程最多触发一次。
   * @returns 取消订阅的函数。
   */
  onExit(listener: (info: ExitInfo) => void): () => void;

  /**
   * 订阅原始 stderr 数据块。
   *
   * stderr 仅承载诊断信息，绝不当作协议数据解析（docs/rpc.md "Framing"）。
   * @returns 取消订阅的函数。
   */
  onStderr(listener: (chunk: string) => void): () => void;

  /** 迄今为止写入 stderr 的全部内容，用于崩溃报告。 */
  getStderr(): string;

  /** 当前是否有进程在运行。 */
  isRunning(): boolean;
}

/**
 * RPC 模式的基础命令行参数。
 *
 * **刻意不带 `--no-session`**：该选项表示「内存会话、不持久化」
 * （docs/cli.md「Uses an in-memory session that is not persisted」），
 * 用了它 GUI 里新建的会话在子进程退出后就不复存在，
 * 也就无法在侧边栏列出或恢复，与 AGENTS.md §2.1 的会话管理目标冲突。
 *
 * 不带它时 Pi 每次启动都是一个新会话并自动落盘到
 * `<sessionDir>/<encoded-cwd>/`，正是我们要的行为。
 * 参见 docs/rpc.md（"Start RPC mode"）与 docs/sessions.md。
 */
const RPC_ARGS = ["--mode", "rpc"] as const;

/** `stop()` 等待优雅退出的时长，超时后升级为 SIGKILL。 */
const STOP_GRACE_MS = 2_000;

/** `start()` 判定进程健康的等待时长。 */
const STARTUP_GRACE_MS = 300;

/** 保留的 stderr 上限，避免崩溃进程刷屏耗尽内存。 */
const STDERR_LIMIT = 64 * 1024;

/**
 * 以本地子进程方式运行 Pi 的 `PiTransport` 实现。
 *
 * 启动器按名称（而非绝对路径）spawn，以便运行官方 `pi` 启动脚本。
 * 该脚本会把 Pi 自带的 Node 加入子进程的 `PATH`，
 * 而 `bash` 工具与 `pi update` 都依赖这一点。
 */
export class LocalProcessTransport implements PiTransport {
  /** 正在运行的子进程；停止后为 null。 */
  private child: ChildProcessWithoutNullStreams | null = null;

  /** stdout 字节流的解码器，每次启动时重置。 */
  private decoder = new JsonlDecoder();

  /** 累积的 stderr 尾部内容，受 `STDERR_LIMIT` 约束。 */
  private stderrBuffer = "";

  /** spawn 直接失败（例如可执行文件不存在）时记录的错误。 */
  private spawnError: Error | null = null;

  /** 通过 `onRecord` 注册的记录监听者。 */
  private readonly recordListeners = new Set<(record: PiRecord) => void>();

  /** 通过 `onExit` 注册的退出监听者。 */
  private readonly exitListeners = new Set<(info: ExitInfo) => void>();

  /** 通过 `onStderr` 注册的 stderr 监听者。 */
  private readonly stderrListeners = new Set<(chunk: string) => void>();

  /**
   * 因 stdin 缓冲区写满而排队等待写入的命令。
   *
   * `stream.write` 返回 false 表示「在 drain 之前不要再写」。
   * 此时丢弃命令会破坏协议，因此这里改为排队。
   */
  private writeQueue: string[] = [];

  /** 为 true 表示当前有排队写入在等待 stdin 的 `drain` 事件。 */
  private draining = false;

  /**
   * 以子进程方式启动 `pi --mode rpc`。
   *
   * 刻意**不带** `--no-session`：那是「内存会话、不落盘」，会让 GUI 里新建的会话
   * 在子进程退出后消失（§6.1）。
   *
   * @param target 必须是 `local` 目标；SSH 变体为预留。
   * @param options 可执行文件位置与附加 CLI 参数。
   * @throws 传入非本地目标、可执行文件缺失，或进程在启动宽限期内退出时抛出。
   */
  async start(target: Target, options: TransportStartOptions = {}): Promise<void> {
    if (this.child) {
      throw new Error(tm("main.transportAlreadyStarted"));
    }
    // 应用已在退出清理：不再 spawn 新的 pi / ssh 传输层。
    if (isTerminating()) {
      throw new Error(tm("main.transportNotRunning"));
    }

    // 重置每一轮运行的状态，确保崩溃后重启时从干净状态开始。
    this.decoder = new JsonlDecoder();
    this.stderrBuffer = "";
    this.spawnError = null;
    this.writeQueue = [];
    this.draining = false;

    // 本地 / 远程只在「拉起什么进程」上有差别：之后的 stdout 解码、stderr 收集、
    // 退出与背压处理完全共用（§4.2 的核心约束）。
    const isSsh = target.kind === "ssh";

    // 本地：显式传入 > 环境变量 > PATH 上的 `pi`。
    // 远程：可执行文件名固定为 `ssh`（连接参数统一由 ssh-targets 解析，§4.2）。
    const exe = isSsh
      ? "ssh"
      : options.piPath?.trim() || process.env.PI_GUI_PI_PATH?.trim() || "pi";

    // 附加参数紧跟基础参数：顺序对 CLI 解析无影响，
    // 但保持「基础在前」便于阅读进程列表时排查。
    let args: string[];
    let env: NodeJS.ProcessEnv = process.env;
    if (target.kind === "ssh") {
      // 远端整条命令交给远端 shell 执行：POSIX 做单引号转义；Windows OpenSSH 的
      // 默认 cmd 不支持单引号，改走 `cd /d` + 双引号参数（pi.cmd）。
      // `buildSshInvocation` 负责 BatchMode / 保活 / 自定义主机选项与 askpass 环境。
      const argv = [options.remotePiPath?.trim() || "pi", ...RPC_ARGS, ...(options.extraArgs ?? [])];
      const windowsRemote =
        isWindowsRemotePath(target.cwd ?? "") || isWindowsRemotePath(argv[0] ?? "");
      const invocation = buildSshInvocation(
        target.host,
        windowsRemote
          ? buildWindowsRemoteCommand(argv, target.cwd, options.remotePathPrefix?.trim())
          : buildRemoteCommand(argv, target.cwd, options.remotePathPrefix?.trim()),
        { keepalive: true },
      );
      args = invocation.args;
      env = invocation.env;
    } else {
      args = [...RPC_ARGS, ...(options.extraArgs ?? [])];
    }

    // 使用 `spawn`（而非 `exec`）保持 stdout 为可流式读取的流，
    // 这是协议持续排空管道的要求。
    // Windows 上 `pi` 是 `pi.cmd`，spawnExecutable 会解析到真实批处理并走 cmd.exe；
    // 直接 spawn 会因 Node 禁止无 shell 启动 .cmd 而同步抛 EINVAL。
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawnExecutable(exe, args, {
        // ssh 的 cwd 只影响本地端（无实际作用）；远端目录由命令里的 `cd` 决定。
        cwd: isSsh ? undefined : target.cwd,
        // stderr 同样接管：无人读取的 stderr 管道也会让子进程阻塞。
        stdio: ["pipe", "pipe", "pipe"],
        env,
        // 独立进程组：退出时整组终止（ssh 的 ProxyCommand、远端链路一并断开）。
        detached: process.platform !== "win32",
      }) as ChildProcessWithoutNullStreams;
    } catch (error) {
      throw new Error(
        tm("main.piStartFailed", {
          detail: error instanceof Error ? error.message : String(error),
        }),
      );
    }
    this.child = child;
    // 登记到退出清理表：即使退出清理漏掉了某个运行时，也不会留下 pi 子进程。
    trackChild(child, { group: true });

    // stdin 必须挂 error 监听：子进程在我们「检查 writable → 写入」之间退出时，
    // 内核会异步抛 EPIPE，未监听就是**未捕获异常**，直接崩溃整个主进程
    // （实测：远端 ssh 断开 / pi 崩溃后按回车，200 次内必现）。
    child.stdin.on("error", (error: Error) => {
      this.appendStderr(`[stdin] ${error.message}\n`);
    });

    // --- stdout：解码 JSONL 并分发记录 --------------------------------
    child.stdout.on("data", (chunk: Buffer) => {
      // 即使没有任何监听者也要持续排空，确保 OS 管道永不写满。
      for (const line of this.decoder.push(chunk)) {
        // 解析前先过一遍过滤器：被丢弃的行同样已经从管道读走，不会造成背压。
        if (options.acceptLine && !options.acceptLine(line)) continue;
        let record: PiRecord;
        try {
          record = JSON.parse(line) as PiRecord;
        } catch {
          // 无法解析的行属于 Pi 侧的协议违约。
          // 这里作为诊断记录，而不是让 GUI 的读取循环崩溃。
          this.appendStderr(`[无法解析的协议记录] ${line}\n`);
          continue;
        }
        for (const listener of this.recordListeners) listener(record);
      }
    });

    // --- stderr：仅作诊断，绝不作为协议数据 ----------------------------
    child.stderr.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf-8");
      this.appendStderr(text);
      for (const listener of this.stderrListeners) listener(text);
    });

    // --- 失败与退出 ----------------------------------------------------
    child.on("error", (error: Error) => {
      // 最常见的原因是 `pi` 不在 PATH 上；这里给出可操作的提示。
      this.spawnError =
        (error as NodeJS.ErrnoException).code === "ENOENT"
          ? new Error(
              // cwd 不存在时 spawn 也报 ENOENT，因此提示两种可能，避免误判。
              tm("main.piStartNotFound", { exe }),
            )
          : new Error(tm("main.piStartFailed", { detail: error.message }));
      this.handleExit(null, null);
    });

    child.on("exit", (code, signal) => {
      this.handleExit(code, signal);
    });

    await this.waitForStartup(child, exe);
  }

  /**
   * 确认子进程挺过了启动阶段。
   *
   * RPC 模式没有「就绪」握手，因此把就绪定义为「短暂宽限期后仍然存活」。
   * 可执行文件缺失或启动即崩溃会在这一步暴露，而不是等到第一条命令才失败。
   *
   * @param child 刚启动的进程。
   * @param exe 可执行文件名，用于错误信息。
   * @throws spawn 失败或进程在启动期间退出时抛出。
   */
  private async waitForStartup(
    child: ChildProcessWithoutNullStreams,
    exe: string,
  ): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      let settled = false;

      /** 只结算一次，同时防止定时器与退出事件的竞态。 */
      const settle = (error?: Error): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        child.off("exit", onEarlyExit);
        if (error) reject(error);
        else resolve();
      };

      /** 汇报启动期崩溃，并附带已捕获的诊断信息。 */
      const onEarlyExit = (code: number | null, signal: string | null): void => {
        settle(
          this.spawnError ??
            new Error(
              tm("main.piExitedDuringStartupSignal", {
                code: code ?? "null",
                signal: signal ?? "null",
                stderr: this.stderrBuffer,
              }),
            ),
        );
      };

      child.once("exit", onEarlyExit);

      const timer = setTimeout(() => {
        // 多数平台上 spawn 失败会先以 `error` 事件到达，这里两个来源都检查。
        if (this.spawnError) {
          settle(this.spawnError);
          return;
        }
        if (child.exitCode !== null) {
          settle(
            new Error(
              tm("main.piExitedDuringStartup", {
                code: child.exitCode ?? "?",
                exe,
                stderr: this.stderrBuffer,
              }),
            ),
          );
          return;
        }
        settle();
      }, STARTUP_GRACE_MS);
    });
  }

  /**
   * 关闭子进程。
   *
   * 依据 docs/rpc.md（"Shutdown"），关闭 stdin 会请求有序退出，
   * 且与 SIGTERM 同时发出是安全的。第二个信号会强制立即退出，
   * 因此只有在宽限期结束后才使用 SIGKILL。
   */
  async stop(): Promise<void> {
    const child = this.child;
    if (!child) return;
    this.child = null;

    // 丢弃待写队列：会话即将结束，重放这些命令是错误的。
    this.writeQueue = [];
    this.draining = false;

    await new Promise<void>((resolve) => {
      let resolved = false;

      /** 无论优雅退出还是强制结束，都只 resolve 一次。 */
      const finish = (): void => {
        if (resolved) return;
        resolved = true;
        clearTimeout(killTimer);
        resolve();
      };

      child.once("exit", finish);

      // 第 1 步：通过 stdin EOF 请求有序退出。
      try {
        child.stdin.end();
      } catch {
        // 流可能已被销毁；下面的信号仍然有效。
      }

      // 第 2 步：礼貌信号，同样会启动有序退出流程。
      // 用整组信号：只杀组长会把 ssh 的本地子进程漏成孤儿。
      killChildProcessTree(child, "SIGTERM");

      // 第 3 步：强制结束。挂死的进程不能把应用退出流程卡住。
      const killTimer = setTimeout(() => {
        killChildProcessTree(child, "SIGKILL");
        finish();
      }, STOP_GRACE_MS);
    });
  }

  /**
   * 把一条命令写入子进程 stdin。
   *
   * @param command 命令对象，已带有 `id`。
   * @throws 没有进程在运行时抛出。
   */
  send(command: Record<string, unknown>): void {
    const child = this.child;
    if (!child || !child.stdin.writable) {
      throw new Error(tm("main.cannotSend"));
    }

    this.writeQueue.push(encodeRecord(command));
    this.flushWrites();
  }

  /**
   * 排空写队列，直到流施加背压为止。
   *
   * 每次 `write` 的返回值都会被检查；管道写满时，剩余内容等待 `drain` 事件，
   * 而不是在内存中无界缓冲。
   */
  private flushWrites(): void {
    const child = this.child;
    if (!child || this.draining) return;

    while (this.writeQueue.length > 0) {
      const line = this.writeQueue[0];

      let accepted: boolean;
      try {
        accepted = child.stdin.write(line);
      } catch {
        // 进程已死导致 stdin 被销毁。直接丢弃排队内容，
        // 而不是从事件处理函数里抛出异常。
        this.writeQueue = [];
        return;
      }

      this.writeQueue.shift();

      if (!accepted) {
        this.draining = true;
        child.stdin.once("drain", () => {
          this.draining = false;
          this.flushWrites();
        });
        return;
      }
    }
  }

  /** @inheritdoc */
  onRecord(listener: (record: PiRecord) => void): () => void {
    this.recordListeners.add(listener);
    return () => {
      this.recordListeners.delete(listener);
    };
  }

  /** @inheritdoc */
  onExit(listener: (info: ExitInfo) => void): () => void {
    this.exitListeners.add(listener);
    return () => {
      this.exitListeners.delete(listener);
    };
  }

  /** @inheritdoc */
  onStderr(listener: (chunk: string) => void): () => void {
    this.stderrListeners.add(listener);
    return () => {
      this.stderrListeners.delete(listener);
    };
  }

  /** @inheritdoc */
  getStderr(): string {
    return this.stderrBuffer;
  }

  /** @inheritdoc */
  isRunning(): boolean {
    return this.child !== null;
  }

  /**
   * 追加到 stderr 尾部缓冲区，超过上限时丢弃最旧的内容。
   *
   * @param text 解码后的 stderr 文本块。
   */
  private appendStderr(text: string): void {
    this.stderrBuffer += text;
    if (this.stderrBuffer.length > STDERR_LIMIT) {
      this.stderrBuffer = this.stderrBuffer.slice(-STDERR_LIMIT);
    }
  }

  /**
   * 摘除子进程，并且只向退出监听者通知一次。
   *
   * @param code 退出码；被信号杀死或 spawn 失败时为 null。
   * @param signal 终止信号；正常退出时为 null。
   */
  private handleExit(code: number | null, signal: string | null): void {
    if (this.child === null && this.exitListeners.size === 0) {
      // `stop()` 已经摘除子进程，且没有监听者需要通知。
      return;
    }
    this.child = null;

    const info: ExitInfo = { code, signal };
    for (const listener of this.exitListeners) listener(info);
  }
}

/**
 * 把一段命令与参数转成可以安全交给远端 shell 的单引号形式。
 *
 * 单引号里除单引号本身都是字面量，因此只需处理 `'` → `'\''`。
 * 这样 `--session-dir "/path with space"` 在远端不会被拆成两个参数。
 *
 * @param value 单个参数。
 * @returns 加好引号的片段。
 */
function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * 构造远端命令：`cd <cwd> && exec <pi> <args...>`。
 *
 * 用 `exec` 让远端 shell 被 pi 替换掉，这样从本地 `ssh` 发 SIGTERM 时
 * 信号能直接到 pi 本身（否则会先杀 shell，pi 变成孤儿）。
 *
 * @param argv 远端要执行的命令与参数（第一个是命令名）。
 * @param cwd 远端工作目录；缺省表示用登录目录。
 * @returns 供 `ssh <host> <command>` 使用的单条命令字符串。
 */
function buildRemoteCommand(
  argv: string[],
  cwd: string | undefined,
  pathPrefix: string | undefined,
): string {
  // PATH 前缀放在最前面：远端 pi（或其启动器）靠 PATH 找 node，
  // 非交互 ssh 不会加载 nvm / .bashrc（`ser` 上实测 code=127）。
  const prefix =
    pathPrefix === undefined || pathPrefix === ""
      ? ""
      : `PATH=${shellQuote(pathPrefix)}:"$PATH" `;
  const command = `${prefix}exec ${argv.map(shellQuote).join(" ")}`;
  return cwd ? `cd ${shellQuote(cwd)} && ${command}` : command;
}

/**
 * 构造 Windows 远端命令：`cd /d "cwd" && "pi.cmd" "--mode" "rpc" ...`。
 *
 * cmd 没有 POSIX 单引号语义，统一用双引号参数；PATH 前缀若存在用 `set "PATH=...;%PATH%"`。
 *
 * @param argv 远端要执行的命令与参数。
 * @param cwd 远端工作目录（Windows 路径）。
 * @param pathPrefix 远端 PATH 前缀（Windows 用分号分隔；为空省略）。
 * @returns 供 `ssh <host> <command>` 使用的命令字符串。
 */
function buildWindowsRemoteCommand(
  argv: string[],
  cwd: string | undefined,
  pathPrefix: string | undefined,
): string {
  const prefix = pathPrefix
    ? `set "PATH=${pathPrefix.replace(/"/gu, "").replace(/%/gu, "%%")};%PATH%" && `
    : "";
  const command = `${prefix}${argv.map(quoteCmdArg).join(" ")}`;
  return cwd ? `cd /d ${quoteCmdArg(cwd)} && ${command}` : command;
}
