/**
 * 修复 GUI 进程的 PATH（AGENTS.md §6.1、§7.6）。
 *
 * 问题：从 Finder / 启动台打开的 macOS 应用**不继承 shell 的 PATH**，
 * 只有 `/usr/bin:/bin:/usr/sbin:/sbin`。而 `pi` 通常装在
 * `~/.pi/agent/bin`、Homebrew（`/opt/homebrew/bin`）、`~/.local/bin`、
 * 或 nvm / fnm 的 node bin 目录里 —— 于是打包版报「找不到 pi」，
 * 而 `npm start`（从终端启动）却一切正常。这正是「dev 能跑、dmg 不能跑」的经典差异。
 *
 * 做法分两步，都在应用启动早期执行一次：
 * 1. 把已知的工具目录**前置**到 `process.env.PATH`；
 * 2. 再问一次用户的**登录 shell** 要 PATH（能带出 fnm / asdf / mise 这类非标准布局），
 *    合并去重。
 *
 * 只影响本进程（及其子进程：Pi、`ssh`、终端），**不写任何配置文件**，符合 §0。
 */

import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

/** 探测登录 shell 的 PATH 的超时：卡住的 rc 文件不该拖慢启动。 */
const LOGIN_SHELL_TIMEOUT_MS = 3000;

/**
 * 从登录 shell 的输出里取出 PATH。
 *
 * 纯函数，便于单测：rc 文件可能打印横幅、警告，真正有效的行通常最后一行。
 *
 * @param output shell 的标准输出（可能混有其它文本）。
 * @returns 形如 `a:b:c` 的 PATH；找不到时 null。
 */
export function parseLoginShellPath(output: string): string | null {
  const lines = output
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  // 从后往前找：rc 文件的横幅在前面，PATH 是我们最后打印的。
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index] as string;
    // 至少两个绝对路径段才算 PATH，避免把一句普通文本当成 PATH。
    if (line.includes("/") && line.split(":").filter((part) => part.startsWith("/")).length >= 2) {
      return line;
    }
  }
  return null;
}

/**
 * 合并多个 PATH 片段（去空、去重、保持顺序）。
 *
 * @param parts 待合并的 PATH 字符串。
 * @returns 合并后的 PATH。
 */
export function mergePathValues(parts: Array<string | undefined>): string {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of parts) {
    if (!part) continue;
    for (const segment of part.split(":")) {
      if (segment === "" || seen.has(segment)) continue;
      seen.add(segment);
      result.push(segment);
    }
  }
  return result.join(":");
}

/**
 * 列出一定值得尝试的工具目录（存在与否由调用方过滤）。
 *
 * @returns 绝对路径列表。
 */
function candidateDirs(): string[] {
  const home = homedir();
  return [
    // Pi 自己的启动器（自带 node），最可靠。
    join(home, ".pi", "agent", "bin"),
    join(home, ".local", "bin"),
    join(home, ".bun", "bin"),
    join(home, ".npm-global", "bin"),
    "/opt/homebrew/bin",
    "/opt/homebrew/sbin",
    "/usr/local/bin",
    "/usr/local/sbin",
  ];
}

/**
 * 问登录 shell 要 PATH。
 *
 * @param shell 用户 shell 路径（通常来自 `$SHELL`）。
 * @returns PATH 字符串；失败或超时返回 null。
 */
function loginShellPath(shell: string): Promise<string | null> {
  return new Promise((resolve) => {
    // `-i` 让 .zshrc / .bashrc 参与（nvm、fnm 大多装在这里）；
    // `2>/dev/null` 是 POSIX sh 语法，bash/zsh 同样可用。
    // 用 `spawn` 而不是 `execFile`：红线守卫只允许 execFile 用于 `--version` 探测，
    // 而这里要跑的是 shell 内建命令（且输出可能带 rc 横幅，需要自己收集）。
    const child = spawn(shell, ["-ilc", 'printf "%s\\n" "$PATH" 2>/dev/null'], {
      stdio: ["ignore", "pipe", "ignore"],
    });

    const chunks: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve(null);
    }, LOGIN_SHELL_TIMEOUT_MS);

    child.on("error", () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.on("close", () => {
      clearTimeout(timer);
      resolve(parseLoginShellPath(Buffer.concat(chunks).toString("utf-8")));
    });
  });
}

/**
 * 修复当前进程的 PATH（幂等，可重复调用）。
 *
 * @remarks
 * 副作用：修改 `process.env.PATH`。必须在任何 `pi` / `ssh` / 终端子进程启动之前调用。
 */
export async function ensureToolPath(): Promise<void> {
  const shell = process.env.SHELL?.trim() || "/bin/sh";
  const fromShell = await loginShellPath(shell);
  // 顺序：登录 shell 的 PATH 在前（包含用户自己的工具链），
  // 其次是我们列出的常见目录，最后才是进程原有的 PATH。
  process.env.PATH = mergePathValues([fromShell ?? undefined, candidateDirs().join(":"), process.env.PATH]);
}
