/**
 * 终端启动命令的解析（AGENTS.md §7.6、§7.8）。
 *
 * 拆成纯函数是为了能单测：终端名 → 参数这件事各家互不兼容，写错了只在
 * 「点了没反应 / 开在错误目录」时暴露，很难靠人工回归。
 *
 * 输入只有三样：平台、设置里填的字符串、目标目录。
 * 唯一碰文件系统的地方是文件末尾的「已安装终端探测」（`detectTerminals`）——
 * 它只读目录、为设置页提供候选，不参与启动命令的解析。
 */

import { accessSync, constants } from "node:fs";
import { homedir } from "node:os";
import { posix, win32 } from "node:path";
import {
  buildInteractivePowerShellCommand,
  isWindowsRemotePath,
  psUtf8Expression,
} from "./remote-platform";
import { quoteCmdArgument } from "./windows-spawn";

/** 一次启动所需的命令与参数。 */
export interface TerminalLaunch {
  /** 可执行文件（可能是绝对路径）。 */
  file: string;
  /** 参数数组（不经过 shell）。 */
  args: string[];
  /** 是否让子进程直接继承这个工作目录（未知终端靠它兜底）。 */
  cwd?: string;
  /** 自定义子进程环境（远程终端带 askpass 时传入；省略沿用 process.env）。 */
  env?: NodeJS.ProcessEnv;
  /** Windows：args 已包含完整命令行引号，要求 spawn 原样拼接（`/c` 命令串）。 */
  windowsVerbatimArguments?: boolean;
}

/** 已知终端的「指定工作目录」参数。 */
const KNOWN_TERMINALS: Record<string, (dir: string) => string[]> = {
  ghostty: (dir) => [`--working-directory=${dir}`],
  "gnome-terminal": (dir) => [`--working-directory=${dir}`],
  konsole: (dir) => ["--workdir", dir],
  "xfce4-terminal": (dir) => [`--working-directory=${dir}`],
  kitty: (dir) => ["--directory", dir],
  alacritty: (dir) => ["--working-directory", dir],
  wezterm: (dir) => ["start", "--cwd", dir],
  foot: (dir) => [`--working-directory=${dir}`],
  tilix: (dir) => ["--working-directory", dir],
  terminator: (dir) => ["--working-directory", dir],
  // Windows Terminal：`wt -d <dir>` 打开新标签并进入目录。
  wt: (dir) => ["-d", dir],
  // 没有工作目录参数的终端：让 shell 自己 cd。
  xterm: (dir) => ["-e", "sh", "-c", `cd ${shellQuote(dir)} && exec $SHELL`],
  "x-terminal-emulator": (dir) => ["-e", "sh", "-c", `cd ${shellQuote(dir)} && exec $SHELL`],
};

/**
 * 为 shell 字符串加单引号并转义内部单引号。
 *
 * 只在「参数必须是一整条 shell 命令」的终端（xterm 等）里用到；
 * 其余终端把目录作为独立参数传入，不经过 shell。
 *
 * @param value 原始字符串。
 * @returns 可安全嵌入 shell 命令的单引号包裹字符串。
 */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * 已知终端「直接运行一条命令」的参数映射（远程终端用，§7.8）。
 *
 * 与上面的「指定工作目录」表分开：各终端运行命令的语法不一致
 * （`-e` / `--` / 位置参数 / `start --`），写错会表现为「终端打开了但什么都没跑」。
 */
const KNOWN_COMMAND_ARGS: Record<string, (argv: string[]) => string[]> = {
  ghostty: (argv) => ["-e", ...argv],
  "gnome-terminal": (argv) => ["--", ...argv],
  konsole: (argv) => ["-e", ...argv],
  "xfce4-terminal": (argv) => ["-x", ...argv],
  kitty: (argv) => argv,
  alacritty: (argv) => ["-e", ...argv],
  wezterm: (argv) => ["start", "--", ...argv],
  foot: (argv) => argv,
  footclient: (argv) => argv,
  tilix: (argv) => ["-e", ...argv],
  terminator: (argv) => ["-x", ...argv],
  xterm: (argv) => ["-e", ...argv],
  "x-terminal-emulator": (argv) => ["-e", ...argv],
  wt: (argv) => ["new-tab", "--", ...argv],
};

/**
 * 按可执行文件名取「运行命令」参数构造器。
 *
 * @param bin 可执行文件名或路径。
 * @returns 参数构造器；未知终端返回 undefined（远程终端会给出可读错误）。
 */
export function knownTerminalCommandArgs(
  bin: string,
): ((argv: string[]) => string[]) | undefined {
  return KNOWN_COMMAND_ARGS[normalizeBinName(bin)];
}

/**
 * 构造远程终端要执行的 `ssh -t` argv。
 *
 * 只在远端 shell 里 `cd` 到当前 workspace 再启动登录 shell；ssh 参数作为独立
 * argv 传给终端，不经过本机 shell。workspace 用单引号转义，防止远端命令注入。
 *
 * @param host 已校验的 ssh 别名。
 * @param workspace 远端 POSIX 路径。
 * @returns 可直接交给终端运行的 argv（首项为 `ssh`）。
 */
/**
 * 构造远程终端在远端执行的命令字符串。
 *
 * @param workspace 远端 POSIX 工作区路径。
 * @returns 可直接作为 ssh 最后一个参数的远端命令。
 */
export function remoteTerminalCommand(workspace: string): string {
  if (isWindowsRemotePath(workspace)) {
    return buildInteractivePowerShellCommand(
      `Set-Location -LiteralPath ${psUtf8Expression(workspace)}`,
    );
  }
  // 绝对 POSIX 路径以 `/` 开头，不需要 `--`（部分远端 sh 的 cd 不支持该选项）。
  return `cd ${shellQuote(workspace)} && exec "\${SHELL:-/bin/sh}" -l`;
}

/**
 * 构造（ssh config 别名场景下的）远程终端 argv；实际调用在 system-actions 里
 * 通过 `buildSshInvocation` 解析自定义主机选项与 askpass。
 *
 * @param host ssh 别名。
 * @param workspace 远端 workspace 绝对路径。
 * @returns argv。
 */
export function remoteTerminalArgv(host: string, workspace: string): string[] {
  return ["ssh", "-t", host, remoteTerminalCommand(workspace)];
}

/**
 * 解析「配置的终端命令 + 要运行的 argv」→ 终端启动参数。
 *
 * macOS 的 `.app` 需要由调用方用临时 `.command` 脚本走 `open -a`，这里返回 null；
 * 未知终端无法可靠传命令，也返回 null（调用方负责给出可读错误）。
 *
 * @param platform 目标平台。
 * @param configured 设置页 `backend.terminal` 的原始字符串。
 * @param argv 要运行的命令 argv。
 * @returns 终端启动命令；空设置 / 未知 / `.app` 时返回 null。
 */
export function resolveConfiguredTerminalCommand(
  platform: NodeJS.Platform,
  configured: string,
  argv: string[],
): TerminalLaunch | null {
  const parsed = splitCommand(configured);
  if (!parsed) return null;
  if (platform === "darwin" && parsed.file.endsWith(".app")) return null;
  const mapper = knownTerminalCommandArgs(parsed.file);
  if (!mapper) return null;
  return { file: parsed.file, args: [...parsed.args, ...mapper(argv)] };
}

/**
 * 取路径的末段（用于匹配已知终端表）。
 *
 * @param bin 可执行文件名或路径。
 * @returns 文件名部分。
 */
export function baseName(bin: string): string {
  const parts = bin.split(/[\\/]/u).filter(Boolean);
  return parts[parts.length - 1] ?? bin;
}

/**
 * 归一化终端可执行文件名用于查表：小写并去掉 Windows 的 `.exe` / `.cmd` / `.bat`。
 *
 * 否则 `C:\\…\\wt.exe` 查不到 `wt` 那一条映射（Windows 探测返回的是带扩展名的真实路径）。
 *
 * @param bin 可执行文件名或路径。
 * @returns 查表键。
 */
function normalizeBinName(bin: string): string {
  return baseName(bin)
    .toLowerCase()
    .replace(/\.(?:exe|cmd|bat)$/u, "");
}

/**
 * 按可执行文件名查找已知终端的参数构造器。
 *
 * @param bin 可执行文件名或路径。
 * @returns 参数构造器；未知终端返回 undefined。
 */
export function knownTerminalArgs(bin: string): ((dir: string) => string[]) | undefined {
  return KNOWN_TERMINALS[normalizeBinName(bin)];
}

/**
 * 把设置里的字符串拆成「命令 + 参数」。
 *
 * 支持单/双引号包裹含空格的路径（`/Applications/My Term.app`），
 * 其余按空白切分。**不解释** shell 语法（管道、变量展开一概不做）。
 *
 * @param input 用户填写的命令。
 * @returns 可执行文件与前置参数；空串返回 null。
 */
export function splitCommand(input: string): { file: string; args: string[] } | null {
  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let hasContent = false;

  for (const char of input.trim()) {
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      hasContent = true;
      continue;
    }
    if (/\s/u.test(char)) {
      if (hasContent) {
        tokens.push(current);
        current = "";
        hasContent = false;
      }
      continue;
    }
    current += char;
    hasContent = true;
  }
  if (hasContent) tokens.push(current);

  const [file, ...args] = tokens;
  return file ? { file, args } : null;
}

/**
 * 解析用户在设置里指定的终端。
 *
 * @param platform 目标平台。
 * @param configured 设置值（`backend.terminal`），空串表示「自动检测」。
 * @param dir 目标工作目录。
 * @returns 要执行的命令；空设置时返回 null（交给自动探测）。
 */
export function resolveConfiguredTerminal(
  platform: NodeJS.Platform,
  configured: string,
  dir: string,
): TerminalLaunch | null {
  const parsed = splitCommand(configured);
  if (!parsed) return null;

  // macOS：`.app` 用 `open -a`（命令行端口与 GUI 应用是两套入口）。
  if (platform === "darwin" && parsed.file.endsWith(".app")) {
    return { file: "open", args: ["-a", parsed.file, ...parsed.args, dir] };
  }

  const known = knownTerminalArgs(parsed.file);
  if (known) {
    return { file: parsed.file, args: [...parsed.args, ...known(dir)] };
  }

  // 未知终端：仍然照用户的设置启动（§7.8），工作目录靠继承 cwd 兜底。
  // 不硬塞 `-e sh -c …` —— 那会把不认识的参数喂给一个真实存在的程序。
  return { file: parsed.file, args: parsed.args, cwd: dir };
}

/**
 * 平台的默认终端（未配置且未探测到已知终端时的最后兜底）。
 *
 * @param platform 目标平台。
 * @param dir 目标工作目录。
 * @returns 要执行的命令。
 */
export function defaultTerminalLaunch(
  platform: NodeJS.Platform,
  dir: string,
): TerminalLaunch | null {
  if (platform === "darwin") return { file: "open", args: ["-a", "Terminal", dir] };
  if (platform === "win32") {
    // `start "" cmd /K cd /d "<dir>"` 会打开一个新的控制台窗口（§7.8）。
    // 目录必须经 cmd 规则引用后再整条命令 verbatim 交给 cmd.exe /c：
    // 直接作为独立 argv 传 `dir` 时，含 `&` 的不带空格路径会被 libuv 不加引号，
    // 变成 `cd /d C:\w\p&echo pwned` 的命令注入（评审发现）。
    const command = `start "" cmd /K cd /d ${quoteCmdArgument(dir)}`;
    return {
      file: "cmd.exe",
      args: ["/d", "/e:on", "/v:off", "/s", "/c", `"${command}"`],
      windowsVerbatimArguments: true,
    };
  }
  return null;
}

/** 一个可选的终端模拟器。 */
export interface TerminalCandidate {
  /** 稳定标识（展示与 key 用），例如 `iTerm` / `gnome-terminal`。 */
  id: string;
  /** 展示名，例如 `iTerm`。 */
  name: string;
  /** 写入 `backend.terminal` 的值：`.app` 路径或可执行文件路径。 */
  value: string;
}

/** macOS 上值得检查的终端应用（`/Applications` 与 `~/Applications` 两处）。 */
const MAC_TERMINAL_APPS: Array<{ id: string; file: string }> = [
  { id: "Terminal", file: "Terminal.app" },
  { id: "iTerm", file: "iTerm.app" },
  { id: "Ghostty", file: "Ghostty.app" },
  { id: "kitty", file: "kitty.app" },
  { id: "WezTerm", file: "WezTerm.app" },
  { id: "Alacritty", file: "Alacritty.app" },
  { id: "Warp", file: "Warp.app" },
  { id: "Hyper", file: "Hyper.app" },
  { id: "Tabby", file: "Tabby.app" },
];

/** 其它平台上值得检查的可执行文件名（与自动探测的候选顺序一致）。 */
const PATH_TERMINALS = [
  "ghostty",
  "gnome-terminal",
  "konsole",
  "xfce4-terminal",
  "kitty",
  "alacritty",
  "wezterm",
  "foot",
  "xterm",
];

/**
 * 从「存在性判断」构造候选列表。
 *
 * 纯函数：把文件系统探测抽成 `exists`，便于单测各种安装布局。
 *
 * @param platform 目标平台。
 * @param exists 判断某个绝对路径是否存在。
 * @param options.appDirs macOS 的应用目录（默认 `/Applications`、`~/Applications`）。
 * @param options.pathDirs 可执行文件目录（默认取 `PATH`）。
 * @returns 找到的终端候选，保持声明顺序。
 */
export function pickTerminalCandidates(
  platform: NodeJS.Platform,
  exists: (path: string) => boolean,
  options: { appDirs?: string[]; pathDirs?: string[] } = {},
): TerminalCandidate[] {
  const result: TerminalCandidate[] = [];
  // 按目标平台选路径规则：这个纯函数会以各平台参数被单测，不能依赖宿主机的 path 实现。
  const pathApi = platform === "win32" ? win32 : posix;

  if (platform === "darwin") {
    const appDirs = options.appDirs ?? ["/Applications", pathApi.join(homedir(), "Applications")];
    for (const app of MAC_TERMINAL_APPS) {
      for (const dir of appDirs) {
        const full = pathApi.join(dir, app.file);
        if (!exists(full)) continue;
        result.push({ id: app.id, name: app.id, value: full });
        break;
      }
    }
  }

  const pathDirs =
    options.pathDirs ??
    (process.env.PATH ?? "")
      .split(platform === "win32" ? ";" : ":")
      .map((dir) => dir.trim().replace(/^"(.*)"$/u, "$1"))
      .filter(Boolean);

  if (platform === "win32") {
    // Windows 只列真正值得选的终端（Windows Terminal）；控制台宿主 cmd / PowerShell
    // 由平台默认启动（cmd）承担，不当作「已安装终端」候选。
    for (const dir of pathDirs) {
      for (const file of ["wt.exe", "wt.cmd"]) {
        const full = pathApi.join(dir, file);
        if (!exists(full)) continue;
        result.push({ id: "wt", name: "Windows Terminal", value: full });
        break;
      }
      if (result.some((item) => item.id === "wt")) break;
    }
    return result;
  }

  for (const bin of PATH_TERMINALS) {
    for (const dir of pathDirs) {
      const full = pathApi.join(dir, bin);
      if (!exists(full)) continue;
      // 同一程序可能在多个 PATH 目录里：只保留第一个。
      if (!result.some((item) => item.id === bin)) {
        result.push({ id: bin, name: bin, value: full });
      }
      break;
    }
  }

  return result;
}

/**
 * 探测本机已安装的终端模拟器。
 *
 * @param platform 目标平台（默认当前平台）。
 * @returns 候选列表；一个都没有时返回空数组（界面会提示「只保留自动探测」）。
 */
export async function detectTerminals(
  platform: NodeJS.Platform = process.platform,
): Promise<TerminalCandidate[]> {
  // 同步判断就够：候选只有十几项，开销可忽略（且这是**只读**检查，不写文件）。
  // 用 access 而不是 existsSync：Windows 上的 Store 应用执行别名（wt.exe）
  // 是重解析点，existsSync / stat 会报 EACCES，但系统可以启动它。
  const exists = (path: string): boolean => {
    try {
      accessSync(path, constants.F_OK);
      return true;
    } catch {
      return false;
    }
  };
  return pickTerminalCandidates(platform, exists);
}
