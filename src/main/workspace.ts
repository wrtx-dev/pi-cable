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

import { constants } from "node:fs";
import { access, mkdir, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, normalize, resolve as resolvePath, sep } from "node:path";
import type { AppSettings, WorkspaceResolution } from "../shared/types";
import { tm } from "./i18n";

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

  // 根目录与家目录本身。
  if (normalized === sep || normalized === normalize(home)) return true;

  // 临时目录及其子目录（例如 /tmp/xyz）。
  const tmp = normalize(tmpdir());
  if (normalized === tmp || normalized.startsWith(tmp + sep)) return true;

  // 家目录下的系统级位置：配置、缓存、下载 —— 它们不是代码项目。
  for (const name of [".config", ".cache", ".local", "Downloads", "下载"]) {
    const candidate = normalize(resolvePath(home, name));
    if (normalized === candidate || normalized.startsWith(candidate + sep)) return true;
  }

  return false;
}

/**
 * 决议启动时应该使用哪个 workspace（§7.10 的优先级表）。
 *
 * 顺序：配置里显式固定的 cwd → 上次使用的 workspace（用户选过，直接信任）→
 * 进程 cwd（仅当像工作目录）。
 * 三者都不可用时返回 `source: "none"`，由界面进入选择项目引导页。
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
  const last = settings.backend.lastWorkspace.trim();
  if (last !== "") return { path: normalize(resolvePath(last)), source: "last" };

  // 3) 进程启动目录，但只接受「像工作目录」的。
  const cwd = normalize(resolvePath(processCwd));
  if (!isNotAWorkspace(cwd)) return { path: cwd, source: "process" };

  return { path: null, source: "none" };
}

/**
 * 校验并准备一个目录，供「新建会话」使用。
 *
 * 规则（§7.10 验收标准第 5 条）：必须是绝对路径；不存在则创建（含父级）；
 * 必须最终是一个**可写**目录。任何一步失败都返回中文原因，不抛异常，
 * 以便界面直接展示。
 *
 * @param input 用户输入或目录选择器返回的路径。
 * @returns 成功时给出规范化后的绝对路径。
 */
export async function prepareWorkspace(
  input: string,
): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const raw = input.trim();
  if (raw === "") return { ok: false, error: tm("main.wsEmptyPath") };

  if (!isAbsolute(raw)) {
    return { ok: false, error: tm("main.wsNotAbsolute") };
  }

  const target = normalize(resolvePath(raw));

  // 命中「不像工作目录」的位置时给出提示，但**不阻止**：
  // 用户可能确实想在家目录下工作，只是需要知道代价。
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

  return { ok: true, path: target };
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
