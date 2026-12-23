/**
 * 跨平台可执行文件启动（Windows `.cmd` / `.bat` 支持，AGENTS.md §6.1、§20.3）。
 *
 * 为什么必须有：
 * - Windows 版 Pi 的官方启动器是 `~/.pi/agent/bin/pi.cmd`，`pi` 只是给 POSIX shell 用的
 *   扩展名缺失脚本；`where pi` 会先列出那个不可执行的文件。
 * - Node 22 起（CVE-2024-27980 修复）禁止不经 shell 直接 `spawn` `.cmd` / `.bat`，
 *   直接调用会同步抛 `EINVAL`。
 * - 因此 Windows 上需要先把裸命令解析成真实的 `.exe` / `.cmd`，批处理文件再通过
 *   `cmd.exe /d /e:on /v:off /s /c` 启动，并按其二次解析规则转义参数。
 *
 * 转义策略参考 cross-spawn（batch 参数用双引号包裹 + 双引号翻倍 + `%` 阻断展开），
 * 避免把用户参数（例如 `pi install` 的来源）解释成 cmd 元字符 / 环境变量。
 * 不写任何文件，也不改变 Pi 的配置（§0）。
 */

import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { win32 } from "node:path";

/** Windows 可执行文件扩展名（按优先级）；未设置 PATHEXT 时的兜底。 */
const FALLBACK_PATHEXT = [".com", ".exe", ".bat", ".cmd"];

/** 会被当作可执行文件直接 CreateProcess 的扩展名。 */
const EXECUTABLE_EXT = /\.(?:com|exe)$/iu;

/** 需要经过 cmd.exe 启动的批处理扩展名。 */
const BATCH_EXT = /\.(?:bat|cmd)$/iu;

/** 去掉 Windows 文件名末尾会被系统忽略的点与空白（CVE-2024-36138 同类问题）。 */
const TRAILING_DOTS_AND_SPACES = /[.\s]+$/u;

/**
 * 大小写不敏感地取环境变量（Windows 环境变量键名大小写不固定）。
 *
 * @param env 环境变量表。
 * @param key 变量名。
 * @returns 值；不存在为 undefined。
 */
function getEnv(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const direct = env[key];
  if (direct !== undefined) return direct;
  const lower = key.toLowerCase();
  for (const [name, value] of Object.entries(env)) {
    if (name.toLowerCase() === lower) return value;
  }
  return undefined;
}

/**
 * 判断某个路径是否是已存在的普通文件。
 *
 * @param path 绝对路径候选。
 * @returns 存在且为文件时 true。
 */
function isExistingFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    // Microsoft Store 的应用执行别名（如 WindowsApps\\wt.exe）是重解析点：
    // stat 会报 EACCES，但 access(F_OK) 能通过（实际 CreateProcess 也能启动）。
    // 只对直接可执行扩展名（.exe / .com）使用这个兜底：F_OK 不区分文件与目录，
    // 若对 .cmd 也放行，同名的目录会被误当作可执行文件返回。
    if (!EXECUTABLE_EXT.test(path)) return false;
    try {
      accessSync(path, constants.F_OK);
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * 取 PATHEXT 里本模块支持的扩展名列表（保持原顺序）。
 *
 * @param env 环境变量。
 * @returns 形如 `[".COM", ".EXE", ".BAT", ".CMD"]` 的扩展名列表。
 */
function supportedPathExts(env: NodeJS.ProcessEnv): string[] {
  const raw = getEnv(env, "PATHEXT");
  if (!raw) return FALLBACK_PATHEXT;
  const exts = raw
    .split(";")
    .map((item) => item.trim())
    .filter((item) => EXECUTABLE_EXT.test(item) || BATCH_EXT.test(item));
  return exts.length > 0 ? exts : FALLBACK_PATHEXT;
}

/**
 * 在 Windows 上解析可执行文件的真实路径。
 *
 * - 带路径分隔符 / 盘符：先看原路径；若原路径存在但**没有扩展名**（例如用户在设置页
 *   填了 `C:\Users\me\.pi\agent\bin\pi`，那是 POSIX shell 脚本），再按 PATHEXT 找同目录的
 *   `pi.cmd` / `pi.exe`；若原路径本身不存在，也补全扩展名再找一次。
 * - 裸命令名（`pi`）：按 PATH 顺序在每个目录里按 PATHEXT 顺序查找。
 * - 找不到时原样返回，让 `spawn` 报 ENOENT / 由调用方映射为「找不到 pi」。
 *
 * @param executable 用户配置或默认的可执行文件（可为裸名）。
 * @param env 环境变量（用于 PATH / PATHEXT / SystemRoot）。
 * @param platform 目标平台（测试可覆盖；默认当前平台）。
 * @returns 解析后的可执行文件路径或原值。
 */
export function resolveExecutablePath(
  executable: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  if (platform !== "win32") return executable;
  const trimmed = executable.trim().replace(/^"(.*)"$/u, "$1");
  if (trimmed === "") return trimmed;

  const exts = supportedPathExts(env);
  const hasDir = win32.isAbsolute(trimmed) || trimmed.includes("\\") || trimmed.includes("/");

  if (hasDir) {
    const normalized = win32.normalize(trimmed.replace(/\//gu, "\\"));
    // 先试用户写的原路径：已经是 .exe 时直接用；存在但无扩展名时继续找同目录补全版本。
    if (isExistingFile(normalized)) {
      if (EXECUTABLE_EXT.test(normalized)) return normalized;
      if (BATCH_EXT.test(normalized)) return normalized;
      for (const ext of exts) {
        const candidate = `${normalized}${ext}`;
        if (isExistingFile(candidate)) return candidate;
      }
      return normalized;
    }
    // 原路径不存在：可能是省略了 .cmd / .exe 扩展名。
    if (win32.extname(normalized) === "") {
      for (const ext of exts) {
        const candidate = `${normalized}${ext}`;
        if (isExistingFile(candidate)) return candidate;
      }
    }
    return normalized;
  }

  // 裸命令名：按 PATH（Windows 分隔符 `;`）与 PATHEXT 顺序查。
  const pathValue = getEnv(env, "PATH") ?? "";
  const dirs = pathValue
    .split(";")
    .map((dir) => dir.trim().replace(/^"(.*)"$/u, "$1"))
    .filter((dir) => dir !== "");
  const hasExt = win32.extname(trimmed) !== "";
  for (const dir of dirs) {
    if (hasExt) {
      const candidate = win32.join(dir, trimmed);
      if (isExistingFile(candidate)) return candidate;
      continue;
    }
    for (const ext of exts) {
      const candidate = win32.join(dir, `${trimmed}${ext}`);
      if (isExistingFile(candidate)) return candidate;
    }
  }
  return trimmed;
}

/**
 * 判断一个路径是否需要经 cmd.exe 启动。
 *
 * @param file 已解析的可执行文件路径。
 * @returns 是 `.bat` / `.cmd` 时 true。
 */
export function isBatchFile(file: string): boolean {
  return BATCH_EXT.test(file.replace(TRAILING_DOTS_AND_SPACES, ""));
}

/**
 * 断言参数不含换行（cmd.exe 把 CR / LF 当命令分隔符，无法安全转义）。
 *
 * @param value 待检查文本。
 * @throws 含换行时抛错，避免命令注入。
 */
function assertNoLineBreaks(value: string): void {
  if (/[\r\n]/u.test(value)) {
    throw new Error("command arguments cannot contain line breaks");
  }
}

/**
 * 把 `%` 替换成 cmd 识别为「空子串」的展开结果，阻断 `%VAR%` 展开。
 *
 * `%cd:~,%` 是 `%cd%` 的空子串；它本身不会被展开成环境变量值，因此能打断
 * 紧随其后的 `%`，从而保留字面量 `%`。
 *
 * @param value 已转义的文本。
 * @returns 不再触发环境变量展开的文本。
 */
function escapePercent(value: string): string {
  return value.replace(/%/gu, "%%cd:~,%");
}

/**
 * 按 Microsoft C 运行时规则给参数加引号（反斜杠仅在双引号前特殊）。
 *
 * @param arg 原始参数。
 * @param escapedQuote 参数内部双引号的转义形态（批处理二次解析用 `""`）。
 * @returns 双引号包裹的参数。
 */
function quoteArgument(arg: string, escapedQuote: string): string {
  let quoted = '"';
  let backslashes = 0;
  for (const char of arg) {
    if (char === "\\") {
      backslashes += 1;
      continue;
    }
    if (char === '"') {
      quoted += "\\".repeat(backslashes * 2) + escapedQuote;
    } else {
      quoted += "\\".repeat(backslashes) + char;
    }
    backslashes = 0;
  }
  return `${quoted}${"\\".repeat(backslashes * 2)}"`;
}

/**
 * 转义批处理文件路径（命令本身）。
 *
 * @param arg 已解析的 `.cmd` / `.bat` 路径。
 * @returns 可放进 cmd 命令行首部的片段。
 */
function escapeBatchCommand(arg: string): string {
  assertNoLineBreaks(arg);
  return `"${escapePercent(arg)}"`;
}

/**
 * 转义传给批处理文件的单个参数。
 *
 * 批处理通常用 `%*` / `%~1` 转发，参数会被 cmd.exe 二次解析：因此用双引号包裹
 * （两次解析里元字符在引号内都是字面量），内部双引号用 `""` 保持引号平衡。
 *
 * @param arg 原始参数。
 * @returns 可放进 cmd 命令行的参数片段。
 */
function escapeBatchArgument(arg: string): string {
  assertNoLineBreaks(arg);
  return escapePercent(quoteArgument(arg, '""'));
}

/**
 * 构造 cmd.exe 命令行尾部的批处理调用片段（纯函数，可跳平台单测）。
 *
 * @param command 已解析的 `.cmd` / `.bat` 路径。
 * @param args 参数数组。
 * @returns 未经外层引号包裹的命令行片段。
 */
export function buildBatchCommandLine(
  command: string,
  args: readonly string[],
): string {
  return [
    escapeBatchCommand(command),
    ...args.map((arg) => escapeBatchArgument(String(arg))),
  ].join(" ");
}

/**
 * 给 cmd.exe `/c` 命令串里的路径类参数加双引号（单次解析场景，例如 `cd /d`）。
 *
 * 元字符（`& | < > ^ ( )`）在双引号内按字面量处理；`%` 阻断展开；换行拒绝。
 * Windows 路径本身不能包含双引号，所以不需要处理内嵌引号。
 *
 * @param arg 路径参数。
 * @returns 双引号包裹且阻断 `%` 展开的片段。
 */
export function quoteCmdArgument(arg: string): string {
  assertNoLineBreaks(arg);
  return `"${escapePercent(arg)}"`;
}

/**
 * 启动一个可执行文件（Windows 批处理自动改走 cmd.exe）。
 *
 * @param executable 可执行文件（裸名或路径）。
 * @param args 参数数组（不经过调用方 shell 拼接）。
 * @param options spawn 选项；默认 `windowsHide: true`，避免 GUI 应用闪出控制台窗口。
 * @returns 子进程句柄。
 * @throws 参数含换行等无法安全转义的情况时抛错。
 */
export function spawnExecutable(
  executable: string,
  args: readonly string[],
  options: SpawnOptions = {},
): ChildProcess {
  const env = options.env ?? process.env;
  const resolved = resolveExecutablePath(executable, env);

  // 非 Windows 或直接可执行（.exe）：原样交给 spawn，不引入任何 shell。
  if (process.platform !== "win32" || !isBatchFile(resolved)) {
    return spawn(resolved, [...args], { windowsHide: true, ...options });
  }

  const shellCommand = buildBatchCommandLine(resolved, args);
  const comspec =
    getEnv(env, "COMSPEC") || process.env.ComSpec || "cmd.exe";
  // 与 cross-spawn 相同的开关：关闭自动运行、确保命令扩展开启以支持 `%cd:~,%` 技巧、
  // 关闭延迟展开避免 `!VAR!` 被二次展开，`/s` 让 `/c` 后的整段命令按规则去外层引号。
  return spawn(comspec, ["/d", "/e:on", "/v:off", "/s", "/c", `"${shellCommand}"`], {
    windowsHide: true,
    ...options,
    windowsVerbatimArguments: true,
  });
}
