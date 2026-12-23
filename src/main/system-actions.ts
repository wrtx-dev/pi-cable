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

import { access, chmod, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, posix, join } from "node:path";
import { shell } from "electron";
import { tm } from "./i18n";
import { isValidSshAlias } from "./ssh-config";
import { buildSshInvocation } from "./ssh-targets";
import { resolveExecutablePath, spawnExecutable } from "./windows-spawn";
import {
  defaultTerminalLaunch,
  knownTerminalArgs,
  knownTerminalCommandArgs,
  remoteTerminalCommand,
  resolveConfiguredTerminal,
  resolveConfiguredTerminalCommand,
  shellQuote,
  splitCommand,
  type TerminalLaunch,
} from "./terminal";

/**
 * Linux 下自动探测的候选顺序（与 `$TERMINAL` 一起构成探测链）。
 *
 * 参数映射在 `terminal.ts` 的已知终端表里，这里只关心「先试谁」。
 */
const AUTO_TERMINALS = [
  "ghostty",
  "x-terminal-emulator",
  "gnome-terminal",
  "konsole",
  "xfce4-terminal",
  "kitty",
  "alacritty",
  "wezterm",
  "foot",
  "footclient",
  "tilix",
  "terminator",
  "xterm",
];

/** 尚未清理的远程终端临时目录（含 `.command` 与短命密码文件），退出时兜底删除。 */
const pendingRemoteTerminalDirs = new Set<string>();

/**
 * 是否已开始退出清理。
 *
 * 置位后 `launchMacCommandScript` 在每个 await 之后检查并自行删除半成品目录：
 * 否则「点击远程终端后立刻 Cmd+Q」时，mkdtemp / 写密码文件的异步流程可能落在
 * 退出清理快照之后，应用退出后 60s 定时器（unref）永远不会执行，
 * 含凭据的临时目录就留在 /tmp 里。
 */
let remoteTerminalCleanupStarted = false;

/**
 * 清理所有尚未回收的远程终端临时目录。
 *
 * 正常路径由 60s 定时器（或脚本自删）处理；应用退出/崩溃前再兜底一次，
 * 避免含密码的文件留在系统临时目录里。标记退出开始后，在途的启动流程
 * 会自行清理半成品目录，因此这里多取几轮快照兜住竞态。
 */
export async function cleanupRemoteTerminalTempDirs(): Promise<void> {
  remoteTerminalCleanupStarted = true;
  for (let round = 0; round < 3; round += 1) {
    const dirs = [...pendingRemoteTerminalDirs];
    pendingRemoteTerminalDirs.clear();
    if (dirs.length === 0) break;
    await Promise.all(
      dirs.map((dir) => rm(dir, { recursive: true, force: true }).catch(() => undefined)),
    );
  }
}

/**
 * 判断可执行文件是否存在于 PATH 中。
 *
 * @param bin 可执行文件名。
 * @returns 存在且可执行时返回 true。
 */
async function isExecutable(bin: string): Promise<boolean> {
  // Windows：按 PATH + PATHEXT 解析（wt.exe / cmd.exe / 自定义 .cmd 路径），
  // 不能用 POSIX 的 `:` 拆分 PATH（会把 `C:\…` 拆坏），X_OK 在 Windows 上也不检查 ACL。
  if (process.platform === "win32") {
    const resolved = resolveExecutablePath(bin);
    const hasPath = /[\\/]/u.test(resolved) || /^[A-Za-z]:/u.test(resolved);
    if (!hasPath) return false;
    try {
      // access(F_OK) 而不是 stat：Store 应用执行别名（wt.exe）的 stat 会报 EACCES。
      await access(resolved, constants.F_OK);
      return true;
    } catch {
      return false;
    }
  }
  // 含路径分隔符时按绝对/相对路径检查，否则逐个 PATH 目录试。
  const candidates = /[\\/]/u.test(bin)
    ? [bin]
    : (process.env.PATH ?? "")
        .split(delimiter)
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
function launchDetached(
  bin: string,
  args: string[],
  cwd?: string,
  env?: NodeJS.ProcessEnv,
  windowsVerbatimArguments = false,
): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    /** 只结算一次，避免 spawn 事件与异步 error 互相覆盖。 */
    const finish = (error: string | null): void => {
      if (settled) return;
      settled = true;
      resolve(error);
    };

    try {
      const child = spawnExecutable(bin, args, {
        // 不继承 stdio：终端自己接管界面，我们不需要也不应该读它的输出。
        stdio: "ignore",
        detached: true,
        // 未知终端靠继承 cwd 打开到目标目录；已知终端会用各自的参数，cwd 兜底也无害。
        cwd,
        // 环境变量沿用当前进程，保证终端里继承到同样的 PATH 与配置；
        // 远程终端带 askpass 时传入含 SSH_ASKPASS / 密码变量的副本。
        env: env ?? process.env,
        // 终端窗口是用户要看的东西，不能隐藏控制台窗口。
        windowsHide: false,
        // 默认 Windows 终端已自带完整命令行引号，需要原样交给 cmd.exe /c。
        ...(windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
      });

      // 子进程启动失败（例如探测通过但执行时被拒绝）会异步触发 error。
      // 必须等真正的 `spawn` 事件再结算成功：之前同步 `resolve(null)` 会把
      // ENOENT 等异步失败吞掉，界面表现为「点了没反应」却没有任何错误。
      child.once("error", (error) =>
        finish(tm("main.termLaunchFailed", { bin, detail: error.message })),
      );
      child.once("spawn", () => {
        // unref 后主进程不会因这个子进程而保持存活。
        child.unref();
        finish(null);
      });
    } catch (error) {
      finish(
        tm("main.termLaunchFailed", {
          bin,
          detail: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  });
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
  if (process.platform === "win32") {
    const resolved = resolveExecutablePath(bin);
    const hasPath = /[\\/]/u.test(resolved) || /^[A-Za-z]:/u.test(resolved);
    if (!hasPath) return null;
    try {
      return await realpath(resolved);
    } catch {
      return null;
    }
  }
  const candidates = /[\\/]/u.test(bin)
    ? [bin]
    : (process.env.PATH ?? "")
        .split(delimiter)
        .filter(Boolean)
        .map((dir) => `${dir}/${bin}`);

  for (const candidate of candidates) {
    try {
      return await realpath(candidate);
    } catch {
      // 继续下一个候选。
    }
  }
  return null;
}

/**
 * 执行一次启动：探测 → 组装参数 → detached 运行。
 *
 * @param launch 解析好的命令。
 * @returns 成功返回 null；失败返回可读原因。
 */
async function runLaunch(launch: TerminalLaunch): Promise<string | null> {
  // 只对「按名字找」的路径做可执行探测：绝对路径交给 spawn 自己报错，
  // 这样 `open -a`、`.app` 之类不适用 PATH 探测的入口不会被误判。
  const hasPath = /[\\/]/u.test(launch.file) || /^[A-Za-z]:/u.test(launch.file);
  if (!hasPath && launch.file !== "open") {
    if (!(await isExecutable(launch.file))) return tm("main.termNotFound");
  }
  return launchDetached(
    launch.file,
    launch.args,
    launch.cwd,
    launch.env,
    launch.windowsVerbatimArguments === true,
  );
}

/**
 * 在指定目录打开系统终端。
 *
 * 解析顺序（§7.8）：
 * 1. 设置页 `backend.terminal`（用户显式指定，原样尊重，包含参数）；
 * 2. `$TERMINAL`；
 * 3. 已知终端列表；
 * 4. 平台默认（macOS `Terminal.app` / Windows `cmd`）；Linux 找不到就报错。
 *
 * @param dir 目标工作目录（由主进程解析，不来自渲染层）。
 * @param configured 设置页指定的终端命令；空表示自动。
 * @returns 成功返回 null；失败返回可读原因，供 UI 提示。
 */
export async function openTerminal(dir: string, configured = ""): Promise<string | null> {
  const exists = await stat(dir).then(
    (info) => info.isDirectory(),
    () => false,
  );
  if (!exists) return tm("main.termDirMissing", { path: dir });

  // 1) 设置页显式指定：即使不在已知表里也照用（未知的靠继承 cwd）。
  const explicit = resolveConfiguredTerminal(process.platform, configured, dir);
  if (explicit) return runLaunch(explicit);

  // 2) `$TERMINAL`：保留完整路径与参数（此前只取 basename，绝对路径会被丢掉）。
  const envTerminal = splitCommand(process.env.TERMINAL ?? "");
  if (envTerminal) {
    const known = knownTerminalArgs(envTerminal.file);
    if (known) {
      return runLaunch({ file: envTerminal.file, args: [...envTerminal.args, ...known(dir)] });
    }
    if (await isExecutable(envTerminal.file)) {
      return launchDetached(envTerminal.file, envTerminal.args, dir);
    }
  }

  // 3) 已知终端列表（Linux / 其他 POSIX）。
  if (process.platform !== "darwin" && process.platform !== "win32") {
    for (const bin of AUTO_TERMINALS) {
      if (!(await isExecutable(bin))) continue;

      // 软链封装（如 x-terminal-emulator）优先解析真实终端，用它的专用参数
      // 能更好地保留工作目录语义；解析不出已知终端时才用封装自身的通用参数。
      const real = await resolveRealPath(bin);
      const realArgs = real ? knownTerminalArgs(real) : undefined;
      const args = realArgs ?? knownTerminalArgs(bin);
      if (real && realArgs && !real.endsWith(`/${bin}`)) {
        return launchDetached(real, realArgs(dir));
      }
      if (args) return launchDetached(bin, args(dir));
      return launchDetached(bin, [], dir);
    }
  }

  // 4) 平台默认。
  const fallback = defaultTerminalLaunch(process.platform, dir);
  if (fallback) return runLaunch(fallback);

  return tm("main.termNotFound");
}

/**
 * 生成 macOS `.command` 脚本内容与需要落盘的短命密钥文件计划（纯函数，便于单测）。
 *
 * 通过 `open -a` 启动的终端应用不会继承本进程环境，askpass 变量必须写进脚本；
 * 但 `PI_CABLE_SSH_PASSWORD` / `PI_CABLE_SSH_PASSPHRASE` 是凭据本体，绝不能写进
 * `.command` 文本（即使 0700 也可能被复制/排障看到）。改为各存一个 0600 短命文件，
 * 脚本启动时读入环境变量并立刻删除文件。
 *
 * @param argv 要执行的命令 argv（不含 shell 拼接）。
 * @param envOverrides askpass 环境变量（可含两个凭据键）。
 * @param dir 临时目录（0700）。
 * @returns 脚本行与需要提前写入的密钥文件（path + 值）。
 */
export function planMacCommandScript(
  argv: string[],
  envOverrides: Record<string, string> | undefined,
  dir: string,
): { lines: string[]; secretFiles: Array<{ path: string; value: string }> } {
  const secretSpecs = [
    { key: "PI_CABLE_SSH_PASSWORD", fileName: "password" },
    { key: "PI_CABLE_SSH_PASSPHRASE", fileName: "passphrase" },
  ] as const;
  const secretKeys = new Set<string>(secretSpecs.map((spec) => spec.key));
  const directEnv = Object.entries(envOverrides ?? {}).filter(([key]) => !secretKeys.has(key));
  const lines = ["#!/bin/sh", ...directEnv.map(([key, value]) => `export ${key}=${shellQuote(value)}`)];
  const secretFiles: Array<{ path: string; value: string }> = [];
  for (const spec of secretSpecs) {
    const value = envOverrides?.[spec.key];
    if (value === undefined) continue;
    // 这是 macOS 的 `.command` 脚本，路径一律用 POSIX 分隔符（在非 macOS 上跑单测时
    // `path.join` 会得到反斜杠，脚本内容就错了）。
    const filePath = posix.join(dir.replace(/\\/gu, "/"), spec.fileName);
    secretFiles.push({ path: filePath, value });
    lines.push(`export ${spec.key}="$(cat ${shellQuote(filePath)})"`);
    lines.push(`rm -f ${shellQuote(filePath)}`);
  }
  lines.push('rm -f "$0"', `exec ${argv.map(shellQuote).join(" ")}`);
  return { lines, secretFiles };
}

/**
 * 在 macOS 上用临时 `.command` 脚本经 `open -a` 运行一条命令。
 *
 * 为什么用脚本：`open -a Terminal` 只能传目录，没有统一的「在指定终端里执行 argv」
 * 语法（.app 由用户配置，可能是 Terminal / iTerm / Ghostty）。`.command` 文件是
 * macOS 终端应用的通用入口；脚本放在 0700 的临时目录、只含一行 `exec ssh …`，
 * 60 秒后自动清理，不触碰 Pi 的配置目录（§0、§7.8）。
 *
 * @param app 终端应用（`.app` 路径或应用名，如 `Terminal`）。
 * @param extraArgs 用户为终端配置的额外参数。
 * @param argv 要执行的命令 argv。
 * @returns 成功返回 null；失败返回可读原因。
 */
async function launchMacCommandScript(
  app: string,
  extraArgs: string[],
  argv: string[],
  envOverrides?: Record<string, string>,
): Promise<string | null> {
  let dir: string | null = null;
  /** 退出清理已开始：不再继续写文件 / 启动终端（由 catch 统一删除半成品目录）。 */
  const bailIfQuitting = (): void => {
    if (remoteTerminalCleanupStarted) throw new Error(tm("main.appQuitting"));
  };
  try {
    dir = await mkdtemp(join(tmpdir(), "pi-cable-remote-term-"));
    bailIfQuitting();
    pendingRemoteTerminalDirs.add(dir);
    const script = join(dir, "open.command");
    const { lines, secretFiles } = planMacCommandScript(argv, envOverrides, dir);
    for (const file of secretFiles) {
      await writeFile(file.path, file.value, { encoding: "utf8", mode: 0o600 });
      await chmod(file.path, 0o600);
      bailIfQuitting();
    }
    await writeFile(script, `${lines.join("\n")}\n`, {
      encoding: "utf8",
      mode: 0o700,
    });
    await chmod(script, 0o700);
    bailIfQuitting();
    const error = await launchDetached("open", ["-a", app, ...extraArgs, script]);
    if (error) {
      pendingRemoteTerminalDirs.delete(dir);
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      return error;
    }
    const cleanupDir = dir;
    const timer = setTimeout(() => {
      pendingRemoteTerminalDirs.delete(cleanupDir);
      void rm(cleanupDir, { recursive: true, force: true }).catch(() => undefined);
    }, 60_000);
    timer.unref();
    return null;
  } catch (cause) {
    if (dir) {
      pendingRemoteTerminalDirs.delete(dir);
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
    return tm("main.remoteTerminalScriptFailed", {
      detail: cause instanceof Error ? cause.message : String(cause),
    });
  }
}

/**
 * 在当前远程会话的 workspace 打开系统终端（§7.8）。
 *
 * 安全边界与 `openTerminal` 一致：host 与 workspace 由主进程从活动运行时读取，
 * 不接受渲染层传参；host 再过一次 `isValidSshAlias`；argv 以独立参数交给终端。
 * `ssh -t` 进入远端 workspace 并启动登录 shell；未知终端返回可读错误（无法可靠传命令）。
 *
 * @param host 远程主机别名（来自活动运行时）。
 * @param dir 远端 workspace 绝对路径（来自活动运行时）。
 * @param configured 设置页 `backend.terminal`。
 * @returns 成功返回 null；失败返回可读错误。
 */
export async function openRemoteTerminal(
  host: string,
  dir: string,
  configured = "",
): Promise<string | null> {
  if (!isValidSshAlias(host)) return tm("main.sshHostInvalid", { host });
  if (dir.trim() === "") return tm("main.termDirMissing", { path: dir });
  // 自定义主机（端口 / 用户 / 证书 / 密码 askpass）与 ssh config 别名走同一解析器。
  const invocation = buildSshInvocation(host, remoteTerminalCommand(dir), {
    tty: true,
    keepalive: true,
  });
  const argv = [invocation.file, ...invocation.args];

  if (process.platform === "darwin") {
    const requested = configured.trim() || process.env.TERMINAL?.trim() || "";
    if (requested !== "") {
      const parsed = splitCommand(requested);
      if (parsed?.file.endsWith(".app")) {
        return launchMacCommandScript(parsed.file, parsed.args, argv, invocation.askpassEnv);
      }
      const launch = resolveConfiguredTerminalCommand("darwin", requested, argv);
      if (launch) return runLaunch({ ...launch, env: invocation.env });
      return tm("main.remoteTerminalUnsupported", {
        terminal: parsed?.file ?? requested,
      });
    }
    return launchMacCommandScript("Terminal", [], argv, invocation.askpassEnv);
  }

  if (configured.trim() !== "") {
    const launch = resolveConfiguredTerminalCommand(process.platform, configured, argv);
    if (launch) return runLaunch({ ...launch, env: invocation.env });
    return tm("main.remoteTerminalUnsupported", {
      terminal: splitCommand(configured)?.file ?? configured,
    });
  }

  const envTerminal = process.env.TERMINAL?.trim() ?? "";
  if (envTerminal !== "") {
    const launch = resolveConfiguredTerminalCommand(process.platform, envTerminal, argv);
    if (launch) return runLaunch({ ...launch, env: invocation.env });
    return tm("main.remoteTerminalUnsupported", {
      terminal: splitCommand(envTerminal)?.file ?? envTerminal,
    });
  }

  if (process.platform === "win32") {
    const wt = knownTerminalCommandArgs("wt");
    if (wt && (await isExecutable("wt"))) {
      return runLaunch({ file: "wt", args: wt(argv), env: invocation.env });
    }
    return tm("main.remoteTerminalUnsupported", { terminal: "cmd" });
  }

  // Linux / 其他 POSIX：与 openTerminal 相同的候选顺序；每个已知终端都有命令映射。
  for (const bin of AUTO_TERMINALS) {
    if (!(await isExecutable(bin))) continue;
    const real = await resolveRealPath(bin);
    const realMapper = real ? knownTerminalCommandArgs(real) : undefined;
    if (real && realMapper && !real.endsWith(`/${bin}`)) {
      return runLaunch({ file: real, args: realMapper(argv), env: invocation.env });
    }
    const mapper = knownTerminalCommandArgs(bin);
    if (mapper) return runLaunch({ file: bin, args: mapper(argv), env: invocation.env });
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
