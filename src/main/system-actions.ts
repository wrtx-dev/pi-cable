/**
 * 平台相关的快捷操作：在当前 workspace 打开终端 / 文件管理器（AGENTS.md §7.8）。
 *
 * 两个约束决定了实现方式：
 *
 * 1. **不接受渲染层传入的路径**：只使用主进程传入的当前 workspace，
 *    否则渲染层就能诱导主进程启动任意程序。
 * 2. **不经过 shell 拼接**：参数以数组形式交给 `spawn`，
 *    避免路径里的空格、引号、`;` 等被解释成命令。
 */

import { spawn } from "node:child_process";
import { access, realpath, stat } from "node:fs/promises";
import { constants } from "node:fs";
import { shell } from "electron";
import { tm } from "./i18n";

/** 某个终端模拟器的启动方式。 */
interface TerminalSpec {
  /** 可执行文件名（用于探测是否存在）。 */
  bin: string;
  /**
   * 构造参数。
   *
   * @param dir 目标工作目录。
   * @returns 传给 `spawn` 的参数数组。
   */
  args: (dir: string) => string[];
}

/**
 * Linux 下已知终端模拟器的「指定工作目录」方式。
 *
 * 各家参数互不兼容，必须逐个映射；顺序即优先级，
 * 与 `$TERMINAL` 一起构成探测链。
 */
const LINUX_TERMINALS: TerminalSpec[] = [
  // ghostty 的 cwd 参数与 alacritty 同为 --working-directory。
  { bin: "ghostty", args: (dir) => [`--working-directory=${dir}`] },
  // x-terminal-emulator 是 Debian 的软链封装；参数是否成立取决于被指向的终端，
  // 因此这里用最通用的 -e 形式，由 shell 自己 cd。
  {
    bin: "x-terminal-emulator",
    args: (dir) => ["-e", "sh", "-c", `cd ${shellQuote(dir)} && exec $SHELL`],
  },
  { bin: "gnome-terminal", args: (dir) => [`--working-directory=${dir}`] },
  { bin: "konsole", args: (dir) => ["--workdir", dir] },
  { bin: "xfce4-terminal", args: (dir) => [`--working-directory=${dir}`] },
  { bin: "kitty", args: (dir) => ["--directory", dir] },
  { bin: "alacritty", args: (dir) => ["--working-directory", dir] },
  { bin: "wezterm", args: (dir) => ["start", "--cwd", dir] },
  { bin: "foot", args: (dir) => ["--working-directory", dir] },
  // 兜底：xterm 没有工作目录参数，只能让 shell 自己 cd。
  { bin: "xterm", args: (dir) => ["-e", "sh", "-c", `cd ${shellQuote(dir)} && exec $SHELL`] },
];

/**
 * 为 shell 字符串加单引号并转义内部单引号。
 *
 * 仅在 `xterm` 兜底路径里用到（它的参数只能是一个 shell 命令字符串）。
 * 其余终端都是直接把目录作为独立参数传入，无需转义。
 *
 * @param value 原始字符串。
 * @returns 可安全嵌入 shell 命令的单引号包裹字符串。
 */
function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * 判断可执行文件是否存在于 PATH 中。
 *
 * @param bin 可执行文件名。
 * @returns 存在且可执行时返回 true。
 */
async function isExecutable(bin: string): Promise<boolean> {
  // 含路径分隔符时按绝对/相对路径检查，否则逐个 PATH 目录试。
  const candidates = bin.includes("/")
    ? [bin]
    : (process.env.PATH ?? "")
        .split(":")
        .filter(Boolean)
        .map((dir) => `${dir}/${bin}`);

  for (const candidate of candidates) {
    try {
      await access(candidate, constants.X_OK);
      return true;
    } catch {
      // 该候选不可执行，继续下一个。
    }
  }
  return false;
}

/**
 * 启动一个与主进程完全分离的子进程。
 *
 * `detached` + `unref` 让终端成为独立会话的领头进程：
 * 关闭本应用不会连带杀掉终端，终端也不会把 stdout 写回我们的管道。
 *
 * @param bin 可执行文件。
 * @param args 参数数组。
 * @returns 启动成功返回 null，失败返回可读错误信息。
 */
function launchDetached(bin: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const child = spawn(bin, args, {
        // 不继承 stdio：终端自己接管界面，我们不需要也不应该读它的输出。
        stdio: "ignore",
        detached: true,
        // 环境变量沿用当前进程，保证终端里继承到同样的 PATH 与配置。
        env: process.env,
      });

      // 子进程启动失败（例如探测通过但执行时被拒绝）会异步触发 error。
      child.once("error", (error) => resolve(tm("main.termLaunchFailed", { bin, detail: error.message })));

      // unref 后主进程不会因这个子进程而保持存活。
      child.unref();
      resolve(null);
    } catch (error) {
      resolve(tm("main.termLaunchFailed", { bin, detail: error instanceof Error ? error.message : String(error) }));
    }
  });
}

/**
 * 按可执行文件名查找既知的启动方式。
 *
 * @param bin 可执行文件名或路径。
 * @returns 匹配的规格；未知终端返回 undefined。
 */
function specForBin(bin: string): TerminalSpec | undefined {
  const name = bin.split("/").pop() ?? bin;
  return LINUX_TERMINALS.find((item) => item.bin === name);
}

/**
 * 解析符号链接，得到终端的真实可执行文件路径。
 *
 * `x-terminal-emulator` 这类封装需要解析后才能知道该用哪套参数；
 * 解析失败时返回 null，由调用方决定回退方式。
 *
 * @param bin 可执行文件名。
 * @returns 真实路径；无法解析时为 null。
 */
async function resolveRealPath(bin: string): Promise<string | null> {
  const candidates = bin.includes("/")
    ? [bin]
    : (process.env.PATH ?? "")
        .split(":")
        .filter(Boolean)
        .map((dir) => `${dir}/${bin}`);

  for (const candidate of candidates) {
    try {
      const resolved = await realpath(candidate);
      return resolved;
    } catch {
      // 继续下一个候选。
    }
  }
  return null;
}

/**
 * 在指定目录打开系统终端。
 *
 * 探测顺序：`$TERMINAL` → 已知终端列表 → `xterm`。
 *
 * @param dir 目标工作目录（由主进程解析，不来自渲染层）。
 * @returns 成功返回 null；失败返回可读原因，供 UI 提示。
 */
export async function openTerminal(dir: string): Promise<string | null> {
  const exists = await stat(dir).then(
    (info) => info.isDirectory(),
    () => false,
  );
  if (!exists) return tm("main.termDirMissing", { path: dir });

  if (process.platform === "darwin") {
    // macOS 的 Terminal.app 支持用目录作为参数打开新窗口。
    return launchDetached("open", ["-a", "Terminal", dir]);
  }

  if (process.platform === "win32") {
    // cmd /K 保持窗口打开；路径作为独立参数传入，不拼接字符串。
    return launchDetached("cmd", ["/c", "start", "cmd", "/K", "cd", "/d", dir]);
  }

  // 用户显式指定的终端优先。未知终端也照用，只是参数按通用形式兜底，
  // 否则像 ghostty 这种不在表里的终端会被静默忽略。
  const preferred = process.env.TERMINAL?.trim();
  if (preferred) {
    const name = preferred.split("/").pop() ?? preferred;
    if (await isExecutable(name)) {
      const spec = specForBin(name);
      return launchDetached(
        name,
        spec ? spec.args(dir) : ["-e", "sh", "-c", `cd ${shellQuote(dir)} && exec $SHELL`],
      );
    }
  }

  // 已知终端列表：先按名字找，命中且可执行就用它的专用参数。
  for (const spec of LINUX_TERMINALS) {
    if (!(await isExecutable(spec.bin))) continue;

    // 软链封装（如 x-terminal-emulator）优先解析真实终端，用它的专用参数能
    // 更好地保留工作目录语义；解析不出已知终端时才用封装自身的通用参数。
    const real = await resolveRealPath(spec.bin);
    const realSpec = real ? specForBin(real) : undefined;
    if (realSpec && realSpec.bin !== spec.bin) {
      return launchDetached(realSpec.bin, realSpec.args(dir));
    }
    return launchDetached(spec.bin, spec.args(dir));
  }

  return tm("main.termNotFound");
}

/**
 * 用系统文件管理器打开目录。
 *
 * @param dir 目标目录。
 * @returns 成功返回 null；失败返回可读原因。
 */
export async function openFolder(dir: string): Promise<string | null> {
  const exists = await stat(dir).then(
    (info) => info.isDirectory(),
    () => false,
  );
  if (!exists) return tm("main.termDirMissing", { path: dir });

  // `shell.openPath` 返回空字符串表示成功，非空字符串是错误描述。
  const error = await shell.openPath(dir);
  return error === "" ? null : error;
}
