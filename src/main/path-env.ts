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
import { delimiter } from "node:path";
import { isTerminating, killChildProcessTree, trackChild } from "./child-registry";
import { readdir, stat } from "node:fs/promises";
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
    // 用 `path.delimiter`：Windows 是 `;`，硬编码 `:` 会把 `C:\…` 拆坏，
    // 直接导致 system32 掉出 PATH（评审发现）。
    for (const segment of part.split(delimiter)) {
      if (segment === "" || seen.has(segment)) continue;
      seen.add(segment);
      result.push(segment);
    }
  }
  return result.join(delimiter);
}

/**
 * 列出一定值得尝试的工具目录（存在与否由调用方过滤）。
 *
 * @returns 绝对路径列表。
 */
function candidateDirs(platform: NodeJS.Platform = process.platform): string[] {
  const home = homedir();
  const common = [
    // Pi 自己的启动器（自带 node），最可靠。
    join(home, ".pi", "agent", "bin"),
    join(home, ".local", "bin"),
    join(home, ".bun", "bin"),
    join(home, ".npm-global", "bin"),
  ];
  // Windows：补上 npm 全局 bin（`npm i -g` 装的 pi 落在这里）与 Pi 自带 Node 目录。
  // 这些都是本机绝对路径，不依赖 shell 的 PATH。
  if (platform === "win32") {
    const appData = process.env.APPDATA?.trim();
    const localAppData = process.env.LOCALAPPDATA?.trim();
    return [
      ...common,
      ...(appData ? [join(appData, "npm")] : []),
      ...(localAppData ? [join(localAppData, "pi-node", "current")] : []),
    ];
  }
  return [...common, "/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin", "/usr/local/sbin"];
}

/**
 * 问登录 shell 要 PATH。
 *
 * @param shell 用户 shell 路径（通常来自 `$SHELL`）。
 * @returns PATH 字符串；失败或超时返回 null。
 */
function loginShellPath(shell: string): Promise<string | null> {
  if (isTerminating()) return Promise.resolve(null);
  return new Promise((resolve) => {
    // `-i` 让 .zshrc / .bashrc 参与（nvm、fnm 大多装在这里）；
    // `2>/dev/null` 是 POSIX sh 语法，bash/zsh 同样可用。
    // 用 `spawn` 而不是 `execFile`：红线守卫只允许 execFile 用于 `--version` 探测，
    // 而这里要跑的是 shell 内建命令（且输出可能带 rc 横幅，需要自己收集）。
    const child = spawn(shell, ["-ilc", 'printf "%s\\n" "$PATH" 2>/dev/null'], {
      stdio: ["ignore", "pipe", "ignore"],
      // 独立进程组：rc 文件派生的子进程在超时 / 退出清理时也要一起终止。
      detached: process.platform !== "win32",
    });
    trackChild(child, { group: true });

    const chunks: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));

    const timer = setTimeout(() => {
      killChildProcessTree(child, "SIGKILL");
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
  // Windows 没有 POSIX 登录 shell（Git Bash 的 `$SHELL` 在这里也解析不到），
  // 且 GUI 进程本就继承注册表里的用户 PATH；直接跳过 shell 探测，只合并候选目录。
  const fromShell =
    process.platform === "win32"
      ? null
      : await loginShellPath(process.env.SHELL?.trim() || "/bin/sh");
  // 顺序：登录 shell 的 PATH 在前（包含用户自己的工具链），
  // 其次是我们列出的常见目录，最后才是进程原有的 PATH。
  // 注意候选目录之间必须用平台分隔符（Windows 是 `;`）：用 `:` 会把 `C:\…` 拼坏，
  // 整段变成一条无效 PATH（system32 与 pi 都会从 PATH 里掉出去）。
  process.env.PATH = mergePathValues([
    fromShell ?? undefined,
    candidateDirs().join(delimiter),
    process.env.PATH,
  ]);
}

/**
 * 补回 `SSH_AUTH_SOCK`（AGENTS.md §4.2）。
 *
 * 从 Finder 启动的应用**不继承** shell 的 `SSH_AUTH_SOCK`：ssh-agent 的 socket 属于
 * 用户登录会话，只有终端里才有。于是「终端里 `ssh thinkpad` 免密可用，打包版却连不上」
 * —— 尤其当私钥带口令、只加载在 agent 里时必然失败。
 *
 * 补救顺序：
 * 1. `launchctl getenv SSH_AUTH_SOCK`（macOS 有时会把它登记在 launchd 环境里）；
 * 2. 扫描 `/private/tmp/com.apple.launchd.*` 下的 `Listeners` 文件 —— macOS 的
 *    ssh-agent 默认就用这个路径，名字是随机后缀，只能扫。
 *
 * @remarks 副作用：设置 `process.env.SSH_AUTH_SOCK`；只在它是空的时候动手，
 * 不覆盖用户显式配置的值。
 */
export async function ensureSshAgent(): Promise<void> {
  if ((process.env.SSH_AUTH_SOCK ?? "") !== "") return;
  if (process.platform !== "darwin") return;

  const fromLaunchctl = await readLaunchctlEnv("SSH_AUTH_SOCK");
  // launchd 里登记的不一定是 ssh-agent（可能是别的 launchd 服务 socket）：
  // 必须用 `ssh-add -l` 验一下（返回 0/1 = 是真 agent，2 = 连不上）。
  if (fromLaunchctl && (await isSshAgent(fromLaunchctl))) {
    process.env.SSH_AUTH_SOCK = fromLaunchctl;
    return;
  }

  // `/private/tmp/com.apple.launchd.XXXX/Listeners`：第一个存在的就是 ssh-agent。
  try {
    const entries = await readdir("/private/tmp", { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.startsWith("com.apple.launchd.")) continue;
      const candidate = join("/private/tmp", entry.name, "Listeners");
      const exists = await stat(candidate).then(
        (info) => info.isSocket() || info.isFile(),
        () => false,
      );
      if (exists && (await isSshAgent(candidate))) {
        process.env.SSH_AUTH_SOCK = candidate;
        return;
      }
    }
  } catch {
    // 扫描失败就保持原样：用户仍可用磁盘上的私钥认证。
  }
}

/**
 * 判断一个 socket 是不是可用的 ssh-agent。
 *
 * @param socket socket 路径。
 * @returns 是 agent 时 true。
 */
function isSshAgent(socket: string): Promise<boolean> {
  if (isTerminating()) return Promise.resolve(false);
  return new Promise((resolve) => {
    // 退出码：0 = 有密钥，1 = agent 在但没密钥（都算可用），2+ = 连不上。
    const child = spawn("/usr/bin/ssh-add", ["-l"], {
      stdio: ["ignore", "ignore", "ignore"],
      env: { ...process.env, SSH_AUTH_SOCK: socket },
      detached: process.platform !== "win32",
    });
    trackChild(child, { group: true });
    const timer = setTimeout(() => {
      killChildProcessTree(child, "SIGKILL");
      resolve(false);
    }, 2000);
    child.on("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0 || code === 1);
    });
  });
}

/**
 * 读取 `launchctl getenv <name>` 的值。
 *
 * @param name 环境变量名。
 * @returns 值；未设置或命令失败时 null。
 */
function readLaunchctlEnv(name: string): Promise<string | null> {
  if (isTerminating()) return Promise.resolve(null);
  return new Promise((resolve) => {
    const child = spawn("/bin/launchctl", ["getenv", name], {
      stdio: ["ignore", "pipe", "ignore"],
      detached: process.platform !== "win32",
    });
    trackChild(child, { group: true });
    const chunks: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    const timer = setTimeout(() => {
      killChildProcessTree(child, "SIGKILL");
      resolve(null);
    }, 2000);
    child.on("error", () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.on("close", () => {
      clearTimeout(timer);
      const value = Buffer.concat(chunks).toString("utf-8").trim();
      resolve(value === "" ? null : value);
    });
  });
}
