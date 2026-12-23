/**
 * Pi 安装的预检探针。
 *
 * 界面在承诺「对话可用」之前，需要先知道 `pi` 是否可执行。
 * 为此专门启动一个完整的 RPC 会话过于浪费，因此这里只运行一次
 * `pi --version` 并汇报结果。
 */

import type { ChildProcess } from "node:child_process";
import { homedir } from "node:os";
import { isTerminating, killChildProcessTree, trackChild } from "./child-registry";
import { tm } from "./i18n";
import type { HealthReport } from "../shared/types";
import { spawnExecutable } from "./windows-spawn";

/** `pi --version` 的允许耗时，超过则判定探针失败。 */
const PROBE_TIMEOUT_MS = 5_000;

/**
 * 解析 `pi` 可执行文件，遵循与传输层相同的覆盖规则。
 *
 * @returns 用于执行的可执行文件名或绝对路径。
 */
export function resolvePiExecutable(): string {
  return process.env.PI_GUI_PI_PATH?.trim() || "pi";
}

/**
 * 运行 `pi --version` 并构造健康报告。
 *
 * @param sessionDir 默认会话目录，原样回传给界面展示。
 * @param cwd 实际生效的工作目录，同样回传给界面。
 * @returns 成功时为 `ok: true` 并带版本号，否则带失败原因。
 */
export async function runPiVersion(
  sessionDir: string,
  cwd: string,
  piPathOverride?: string,
): Promise<HealthReport> {
  const exe = piPathOverride?.trim() || resolvePiExecutable();
  // 一次读取并复用：家目录在整个进程生命周期内不会变。
  const homeDir = homedir();

  /** 复用的失败报告骨架。 */
  const failure = (detail: string | undefined, missing = false): HealthReport => ({
    ok: false,
    piPath: missing ? undefined : exe,
    sessionDir,
    cwd,
    homeDir,
    // 由 PiService.health() 覆盖为真实决议结果；probe 本身不读配置。
    workspace: { path: null, source: "none" },
    message: missing
      ? tm("main.piPathMissing", { exe })
      : tm("main.piVersionFailed", { exe, detail: detail ?? "" }),
  });

  // 退出清理已开始：不再 spawn 新的探测进程。
  if (isTerminating()) return failure(tm("main.appQuitting"));

  return new Promise<HealthReport>((resolve) => {
    // 改用 spawn 并设置独立进程组：`pi --version` 若是会派生子进程的包装器，
    // 退出清理 / 超时也能用整组信号终止（execFile 类型不支持 detached）。
    // Windows 上 `pi` 是 `pi.cmd`，需经 windows-spawn 解析并走 cmd.exe（否则 EINVAL）。
    let child: ChildProcess;
    try {
      child = spawnExecutable(exe, ["--version"], {
        stdio: ["ignore", "pipe", "pipe"],
        env: process.env,
        detached: process.platform !== "win32",
      });
    } catch (error) {
      resolve(failure(error instanceof Error ? error.message : String(error), false));
      return;
    }
    // 登记到退出清理表：退出时仍在跑的 `pi --version` 也要被终止。
    trackChild(child, { group: true });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let settled = false;
    let timer: NodeJS.Timeout | undefined;

    /** 输出上限，避免异常包装器刷屏撑爆内存。 */
    const LIMIT = 256 * 1024;

    /**
     * 只结算一次。
     * @param error 失败原因；成功为 null。
     * @param timedOut 是否因超时强杀。
     */
    const finish = (error: Error | null, timedOut = false): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      if (error) {
        const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
        const stderr = Buffer.concat(stderrChunks).toString("utf-8");
        resolve(
          failure(
            timedOut ? "timeout" : (stderr || error.message).trim(),
            missing,
          ),
        );
        return;
      }
      const stdout = Buffer.concat(stdoutChunks).toString("utf-8");
      resolve({
        ok: true,
        piPath: exe,
        version: stdout.trim().split("\n")[0] || "unknown",
        sessionDir,
        cwd,
        homeDir,
        // 同上：真实决议由调用方覆盖。
        workspace: { path: null, source: "none" },
      });
    };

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
    child.on("error", (error) => finish(error));
    child.on("close", (code) => {
      if (code === 0) finish(null);
      else finish(new Error(`exit ${code ?? "null"}`));
    });
    timer = setTimeout(() => {
      // 整组强杀：不让包装器派生的子进程在超时 / 退出后成为孤儿。
      killChildProcessTree(child, "SIGKILL");
      finish(new Error("timeout"), true);
    }, PROBE_TIMEOUT_MS);
  });
}
