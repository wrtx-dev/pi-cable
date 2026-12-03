/**
 * 远程主机探测（AGENTS.md §4.2）。
 *
 * 连上远程机器后的**第一件事是问清它是什么系统**：会话目录、路径分隔符、
 * `stat` 的参数、默认 shell 都与此有关（例如选 `stat -f '%m'` 还是 `-c '%Y'`）。
 * 因此 `SshTransport` 启动前先跑一次 `probeRemote()`，把 OS / 架构 / pi 是否
 * 可用缓存下来，后续读取会话列表时按 OS 选命令。
 *
 * 约束（与 `pi-cli.ts` 同源）：
 * - `spawn` 而非 `exec`，参数以数组传；
 * - 一律带超时，超时 SIGKILL；
 * - **不传密码**：依赖系统 ssh-agent / key，`BatchMode=yes` 保证无交互。
 */

import { spawn } from "node:child_process";

/** 一次探测的结果。 */
export interface RemoteProbeResult {
  /** 是否探测成功（能 ssh 上去且命令返回 0）。 */
  ok: boolean;
  /** `uname -s` 的原始值，例如 `Linux` / `Darwin`。 */
  os?: string;
  /** `uname -m`，例如 `x86_64` / `arm64`。 */
  arch?: string;
  /** 远端 `pi` 的路径；为空表示不在 PATH 上。 */
  piPath?: string;
  /** 失败原因（可读文本，直接给界面用）。 */
  error?: string;
}

/** 探测用的远程脚本：三行输出，避免任何依赖。 */
const PROBE_SCRIPT = [
  "uname -s 2>/dev/null || echo unknown",
  "uname -m 2>/dev/null || echo unknown",
  "command -v pi 2>/dev/null || echo ''",
].join("; ");

/** 默认超时：ssh 建连通常 1s 内；超时说明网络/配置有问题。 */
const PROBE_TIMEOUT_MS = 8000;

/**
 * 解析探测脚本的输出。
 *
 * 纯函数，便于单测：远端可能输出空行、多余提示或 CRLF。
 *
 * @param stdout 远程命令的标准输出。
 * @returns OS / 架构 / pi 路径（字段缺失时为 undefined）。
 */
export function parseProbeOutput(stdout: string): Pick<RemoteProbeResult, "os" | "arch" | "piPath"> {
  const lines = stdout.split(/\r?\n/).map((line) => line.trim());
  const os = lines[0] && lines[0] !== "unknown" ? lines[0] : undefined;
  const arch = lines[1] && lines[1] !== "unknown" ? lines[1] : undefined;
  const pi = lines[2] ?? "";
  return { os, arch, piPath: pi === "" ? undefined : pi };
}

/**
 * 用系统 ssh 探测一台远程主机。
 *
 * @param host `~/.ssh/config` 里的别名（或 hostname）。
 * @param timeoutMs 超时毫秒数。
 * @returns 探测结果；失败时 `error` 是可直接展示的文案。
 */
export function probeRemote(host: string, timeoutMs = PROBE_TIMEOUT_MS): Promise<RemoteProbeResult> {
  return new Promise((resolvePromise) => {
    let settled = false;
    const finish = (result: RemoteProbeResult): void => {
      if (settled) return;
      settled = true;
      resolvePromise(result);
    };

    // BatchMode：禁止口令交互（没有 key 就直接失败，而不是挂在终端里等输入）。
    const child = spawn(
      "ssh",
      ["-o", "BatchMode=yes", "-o", "ConnectTimeout=5", host, PROBE_SCRIPT],
      { stdio: ["ignore", "pipe", "pipe"] },
    );

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf-8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf-8");
    });

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish({ ok: false, error: `连接超时（${Math.round(timeoutMs / 1000)}s）：${host}` });
    }, timeoutMs);

    child.on("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      finish({
        ok: false,
        error:
          error.code === "ENOENT"
            ? "找不到 ssh：请确认系统已安装 OpenSSH 客户端"
            : `无法启动 ssh：${error.message}`,
      });
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        // stderr 里是 ssh 自己的报错（权限 / 主机不可达），原样回给用户最有用。
        const detail = stderr.trim().split(/\r?\n/).slice(-3).join(" ");
        finish({ ok: false, error: detail === "" ? `ssh 退出码 ${code}` : detail });
        return;
      }
      const parsed = parseProbeOutput(stdout);
      finish({ ok: true, ...parsed });
    });
  });
}
