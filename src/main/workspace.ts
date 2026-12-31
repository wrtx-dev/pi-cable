/**
 * 工作区的判定、选择与校验（AGENTS.md §7.10）。
 *
 * 存在的理由：Pi 的会话归属于一个 cwd，而 RPC 没有 `set_cwd`，
 * 会话的目录在子进程启动时就定死了。所以「在哪儿开会话」必须在启动前确定，
 * 并且必须能分辨「这个目录是不是用户真的在工作的地方」。
 *
 * 安装后的典型故障是：从桌面启动器打开应用，进程 cwd 是 `/` 或 `$HOME`，
 * 于是会话落在那里 —— 既不在用户的项目里，agent 的读写范围也变得不可预期。
 * 因此这里把「不像工作目录」的路径显式排除，宁可让用户选一次。
 */

import { constants, statSync } from "node:fs";
import { access, mkdir, realpath, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, normalize, parse as parsePath, resolve as resolvePath, sep } from "node:path";
import type { AppSettings, WorkspaceResolution } from "../shared/types";
import { tm } from "./i18n";
import { checkWritableTargetReal } from "./pi-agent-config";

/**
 * 判断某个路径是否**不像**用户的工作目录。
 *
 * 命中这些位置时不自动开会话：根目录、家目录本身、临时目录、
 * 家目录下的系统级配置目录。这些都只是「进程碰巧在这儿」，不是项目。
 *
 * @param path 待判断的绝对路径。
 * @returns 不像工作目录时返回 true。
 */
export function isNotAWorkspace(path: string): boolean {
  const home = homedir();
  const normalized = normalize(resolvePath(path));
  // Windows 路径大小写不敏感：`%windir%` 常见为 `C:\\WINDOWS`，而进程 cwd 可能是
  // `C:\\Windows\\System32`；家目录用 `c:\\users\\...` 时同样要能匹配。
  const fold = (value: string): string =>
    process.platform === "win32" ? value.toLowerCase() : value;
  const folded = fold(normalized);
  const isSame = (candidate: string): boolean => folded === fold(candidate);
  const isSameOrChild = (candidate: string): boolean => {
    const foldedCandidate = fold(candidate);
    return folded === foldedCandidate || folded.startsWith(foldedCandidate + sep);
  };

  // 根目录（POSIX 是 `/`，Windows 是 `C:\\`）与家目录本身（只有相等才排除，
  // 家目录下的项目目录是合法 workspace）。不能用 `normalized === sep`：
  // Windows 上 `sep` 是 `\\`，而根目录是 `C:\\`。
  if (normalized === parsePath(normalized).root || isSame(normalize(home))) return true;

  // Windows 系统目录（桌面/开始菜单启动时进程 cwd 可能是 System32 等）。
  const windir = process.platform === "win32" ? process.env.windir?.trim() : undefined;
  if (windir && isSameOrChild(normalize(resolvePath(windir)))) return true;

  // 临时目录及其子目录（例如 /tmp/xyz）。
  if (isSameOrChild(normalize(tmpdir()))) return true;

  // 家目录下的系统级位置：配置、缓存、下载 —— 它们不是代码项目。
  for (const name of [".config", ".cache", ".local", "Downloads", "下载"]) {
    if (isSameOrChild(normalize(resolvePath(home, name)))) return true;
  }

  return false;
}

/**
 * 判断路径是否是**已存在**的目录。
 *
 * 专用于校验程序维护的 `lastWorkspace`：它可能指向已经被用户删掉或移走的项目，
 * 此时应跳过它，而不是让启动直接失败。
 * 使用同步调用是故意的：决议函数被 `health()` / `start()` 以同步方式调用，
 * 且只在启动时跑一次，不值得为此改成异步。
 *
 * @param path 绝对路径。
 * @returns 存在且是目录时返回 true；不存在、无权限或是文件时返回 false。
 */
function isExistingDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * 决议启动时应该使用哪个 workspace（§7.10 的优先级表）。
 *
 * 顺序：配置里显式固定的 cwd → 上次使用的 workspace（用户选过，直接信任）→
 * 进程 cwd（仅当像工作目录）。
 * 三者都不可用时返回 `source: "none"`，由界面显示启动欢迎页（§7.10.1）。
 *
 * 两类候选的校验规则不同，不能合并：
 * - `config.cwd` 是用户显式填的值，不存在的报错必须由 `start()` 抛给用户
 *   （「工作目录不存在」才是他需要看到的）；
 * - `lastWorkspace` 是程序自动写的，用户对它没有「我正在用这里」的预期，
 *   旧项目被删是正常情况，此时静默跳过、继续往后决议。
 *
 * @param settings 当前配置。
 * @param processCwd 进程启动目录（默认取 `process.cwd()`）。
 * @returns 决议结果；`path` 为 null 表示需要用户选择。
 */
export function resolveInitialWorkspace(
  settings: AppSettings,
  processCwd: string = process.cwd(),
): WorkspaceResolution {
  // 1) 用户显式固定的目录：无条件尊重，即使它在「不像工作目录」的位置里。
  const configured = settings.backend.cwd.trim();
  if (configured !== "") return { path: normalize(resolvePath(configured)), source: "config" };

  // 2) 上次成功使用过的 workspace。
  // 这是用户亲手选过的路径，**不再**用 `isNotAWorkspace` 过滤：
  // 用户完全可能真的在 /tmp/xxx 或家目录下的某个目录工作，
  // 那条规则只用来排除「进程碰巧所在的目录」。
  // 但**必须**校验它还在：项目目录被删后，若继续信任就会在 start() 里
  // 撞上「工作目录不存在」，而此时界面既没有欢迎页也没有可操作提示。
  const last = settings.backend.lastWorkspace.trim();
  if (last !== "") {
    const candidate = normalize(resolvePath(last));
    if (isExistingDirectory(candidate)) return { path: candidate, source: "last" };
    // 目录已消失：跳过该候选，继续按后续规则决议（进程 cwd；都没有则候选为空）。
    // 不在这里清理配置字段：决议函数保持无副作用，值留给下次成功切换时覆盖。
  }

  // 3) 进程启动目录，但只接受「像工作目录」的。
  const cwd = normalize(resolvePath(processCwd));
  if (!isNotAWorkspace(cwd)) return { path: cwd, source: "process" };

  return { path: null, source: "none" };
}

/**
 * 校验并准备一个目录，供「新建会话」使用。
 *
 * 规则（§7.10 验收标准第 5 条）：必须是绝对路径（支持 `~/` 展开）；
 * 默认不存在则创建（`create: false` 时要求已存在，用于「在历史工作区新建会话」）；
 * 必须最终是一个**可写**目录。任何一步失败都返回可读原因，不抛异常，
 * 以便界面直接展示。返回值是 **realpath**：Pi 的会话 header 写的是物理路径，
 * 侧边栏按字符串匹配分组，不统一会多出一个空组。
 *
 * @param input 用户输入或目录选择器返回的路径。
 * @param options.create 目录不存在时是否创建（默认 true）。
 *   「在历史工作区新建会话」要传 false：那个项目可能已经被删除/改名，
 *   静默重建一个空目录会让 agent 的操作范围落到一个空项目上（§7.10）。
 * @returns 成功时给出规范化（realpath）后的绝对路径。
 */
export async function prepareWorkspace(
  input: string,
  options: { create?: boolean } = {},
): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  let raw = input.trim();
  if (raw === "") return { ok: false, error: tm("main.wsEmptyPath") };

  // 支持 `~/…`：侧边栏处处用 `~` 缩写路径，用户手输时自然会照抄。
  if (raw === "~" ) raw = homedir();
  // Windows 用户会写 `~\project`，两种分隔符都展开。
  else if (raw.startsWith("~/") || raw.startsWith("~\\")) raw = join(homedir(), raw.slice(2));

  if (!isAbsolute(raw)) {
    return { ok: false, error: tm("main.wsNotAbsolute") };
  }

  const target = normalize(resolvePath(raw));

  // §0.1 第 3 条：不能在 Pi 的配置目录里建目录 / 开会话（含符号链接指向那里）。
  const guard = await checkWritableTargetReal(target);
  if (guard) return { ok: false, error: guard };

  // 命中「不像工作目录」的位置不阻止：用户可能确实想在家目录下工作。
  if (options.create === false) {
    // 不创建：目录必须已经存在且是目录（历史工作区被删掉时给可读错误）。
    const exists = await stat(target).then(
      (info) => info.isDirectory(),
      () => false,
    );
    if (!exists) return { ok: false, error: tm("main.wsMissing", { path: target }) };
  } else {
    try {
      await mkdir(target, { recursive: true });
    } catch (error) {
      return {
        ok: false,
        error: tm("main.wsMkdirFailed", {
          detail: error instanceof Error ? error.message : String(error),
        }),
      };
    }
  }

  try {
    const info = await stat(target);
    if (!info.isDirectory()) return { ok: false, error: tm("main.wsNotDirectory") };
  } catch {
    return { ok: false, error: tm("main.wsCreateFailed") };
  }

  try {
    // W_OK 检查比「读一下 stat」更可靠：目录存在但只读时，Pi 会写不了会话。
    await access(target, constants.W_OK);
  } catch {
    return { ok: false, error: tm("main.wsNotWritable") };
  }

  // 返回**物理路径**：Pi 在会话 header 里写的是 `getcwd()`（已解析符号链接），
  // 侧边栏用字符串比较分组 key；`/tmp/x` 与 `/private/tmp/x` 不统一就会多出一个空组。
  const resolvedPath = await realpath(target).catch(() => target);
  return { ok: true, path: resolvedPath };
}

/**
 * 取工作区的显示名（末段目录名）。
 *
 * @param path 绝对路径。
 * @returns 单段名称；根路径返回 `/`。
 */
export function workspaceLabel(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  if (trimmed === "") return path;
  const index = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf(sep));
  return index === -1 ? trimmed : trimmed.slice(index + 1) || path;
}
