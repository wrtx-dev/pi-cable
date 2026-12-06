/**
 * 远程主机探测（AGENTS.md §4.2）。
 *
 * 连上远程机器后的**第一件事是问清它是什么系统**：`stat` 的方言、路径分隔符、
 * 默认 shell 都与此有关（例如 `stat -f '%m'` 还是 `-c '%Y'`）。因此远程会话列表
 * 之前先跑一次 `probeRemote()`，把 OS / 架构 / pi 是否可用拿到手。
 *
 * 执行逻辑复用 `ssh-exec.ts`：超时、`BatchMode=yes`、错误摘要三处只写一遍。
 */

import { runSsh, summarizeSshError } from "./ssh-exec";

/** 一次探测的结果。 */
export interface RemoteProbeResult {
  /** 是否探测成功（能 ssh 上去且命令返回 0）。 */
  ok: boolean;
  /** `uname -s` 的原始值，例如 `Linux` / `Darwin`。 */
  os?: string;
  /** `uname -m`，例如 `x86_64` / `arm64`。 */
  arch?: string;
  /** 远端 `pi` 的路径；为空表示探测不到可用的安装。 */
  piPath?: string;
  /**
   * 启动远端 pi 时需要前置到 PATH 的目录（冒号分隔，可能为空）。
   *
   * 为什么需要：非交互 ssh 不加载 nvm / .bashrc，`pi` 的启动器与 nvm 装的 pi
   * 都要靠 PATH 找 `node`，不带这份前缀就会出现
   * `env: 'node': No such file or directory`（`ser` 上实测）。
   */
  pathPrefix?: string;
  /** 失败原因（可读文本，直接给界面用）。 */
  error?: string;
}

/**
 * 探测用的远程脚本：四行输出（OS / 架构 / pi 路径 / PATH 前缀）。
 *
 * 第三行**优先找 Pi 自己的启动器** `~/.pi/agent/bin/pi`：
 * 非交互 ssh（BatchMode）不会加载 `.bashrc` / nvm，PATH 上常常没有 `pi`，
 * 而 nvm 装的 `pi` 又因为 shebang 是 `#!/usr/bin/env node` 而找不到 node
 * （实测：`env: 'node': No such file or directory`）。Pi 的启动器自带 node，
 * 因此它是远端最可靠的入口；找不到才回退到 PATH 与常见安装位置。
 */
const PROBE_SCRIPT = [
  "uname -s 2>/dev/null || echo unknown",
  "uname -m 2>/dev/null || echo unknown",
  // 候选 PATH 目录：非交互 ssh 不加载 nvm / .bashrc，`node` 常常不在 PATH 上，
  // 而 pi 的启动器与 nvm 装的 pi 都要靠 PATH 找 node（`ser` 上实测 code=127）。
  'pref=""',
  'for d in "$HOME"/.nvm/versions/node/*/bin "$HOME/.local/bin" "$HOME/.npm-global/bin" "$HOME/.bun/bin" /usr/local/bin /opt/homebrew/bin; do',
  '  [ -d "$d" ] && pref="$pref:$d"',
  "done",
  'pref="${pref#:}"',
  'found=""',
  'for c in "$HOME/.pi/agent/bin/pi" "$(command -v pi 2>/dev/null)" "$HOME/.local/bin/pi" /usr/local/bin/pi; do',
  '  if [ -n "$c" ] && [ -x "$c" ] && PATH="$pref:$PATH" "$c" --version >/dev/null 2>&1; then',
  '    found="$c"',
  "    break",
  "  fi",
  "done",
  // 兜底：nvm 里装的 pi（`#!/usr/bin/env node`，必须配合上面的 PATH 前缀）。
  'if [ -z "$found" ]; then',
  '  for c in "$HOME"/.nvm/versions/node/*/bin/pi; do',
  '    if [ -x "$c" ] && PATH="$pref:$PATH" "$c" --version >/dev/null 2>&1; then',
  '      found="$c"',
  "      break",
  "    fi",
  "  done",
  "fi",
  'echo "$found"',
  'echo "$pref"',
].join("\n");

/** 默认超时：ssh 建连通常 1s 内；超时说明网络 / 配置有问题。 */
const PROBE_TIMEOUT_MS = 8000;

/**
 * 解析探测脚本的输出。
 *
 * 纯函数，便于单测：远端可能输出空行、`unknown` 占位或 CRLF。
 *
 * @param stdout 远程命令的标准输出。
 * @returns OS / 架构 / pi 路径（字段缺失时为 undefined）。
 */
export function parseProbeOutput(
  stdout: string,
): Pick<RemoteProbeResult, "os" | "arch" | "piPath" | "pathPrefix"> {
  const lines = stdout.split(/\r?\n/u).map((line) => line.trim());
  const os = lines[0] && lines[0] !== "unknown" ? lines[0] : undefined;
  const arch = lines[1] && lines[1] !== "unknown" ? lines[1] : undefined;
  const pi = lines[2] ?? "";
  // 第 4 行是能让 pi 跑起来的 PATH 前缀（可能为空）。
  const prefix = lines[3] ?? "";
  return {
    os,
    arch,
    piPath: pi === "" ? undefined : pi,
    pathPrefix: prefix === "" ? undefined : prefix,
  };
}

/**
 * 用系统 ssh 探测一台远程主机。
 *
 * @param host `~/.ssh/config` 里的别名（或 hostname）。
 * @param timeoutMs 超时毫秒数。
 * @returns 探测结果；失败时 `error` 是可直接展示的文案。
 */
export async function probeRemote(
  host: string,
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<RemoteProbeResult> {
  const result = await runSsh(host, PROBE_SCRIPT, { timeoutMs });

  if (result.spawnError !== undefined) return { ok: false, error: result.spawnError };
  if (result.timedOut) {
    return { ok: false, error: `连接超时（${Math.round(timeoutMs / 1000)}s）：${host}` };
  }
  if (result.code !== 0) {
    // stderr 里是 ssh 自己的报错（权限 / 主机不可达），原样回给用户最有用。
    const detail = summarizeSshError(result.stderr);
    return { ok: false, error: detail === "" ? `ssh 退出码 ${result.code}` : detail };
  }

  return { ok: true, ...parseProbeOutput(result.stdout) };
}
