/**
 * Pi 配置文件的**只读**访问（AGENTS.md §0）。
 *
 * 应用不得修改 Pi 的代码 / 配置文件 / 配置目录（§0.1）。这个模块只做两件事：
 * - 定位 `~/.pi/agent`（`PI_GUI_AGENT_DIR` 可覆盖读取路径）；
 * - 读取并解析 JSON，供界面**展示**（技能清单、MCP 清单、运行时诊断）。
 *
 * **不要在这里加任何写入函数**：需要改变 Pi 的行为时走命令行参数或 RPC（§0.2）。
 */

import { readFile, readlink, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { tm } from "./i18n";

/** 顶层为对象的 JSON 文档。 */
type JsonObject = Record<string, unknown>;

/** 读取结果：区分「不存在」与「损坏」，调用方处理方式不同。 */
export type ConfigFileRead =
  | { status: "ok"; data: JsonObject }
  | { status: "missing" }
  | { status: "corrupt"; path: string; error: string };

/**
 * 解析 Pi 的 agent 目录。
 *
 * 默认 `~/.pi/agent`；`PI_GUI_AGENT_DIR` 可覆盖（测试与多配置目录场景，§19.1）。
 *
 * @returns agent 目录的绝对路径。
 */
export function agentDir(): string {
  const override = process.env.PI_GUI_AGENT_DIR?.trim();
  if (override) return override;
  // Pi 自己用 `PI_CODING_AGENT_DIR` 换配置目录：只读定位跟随它，
  // 否则界面读的是 `~/.pi/agent`、Pi 用的是别处，两边结论会互相矛盾。
  const piDir = process.env.PI_CODING_AGENT_DIR?.trim();
  return piDir || join(homedir(), ".pi", "agent");
}

/**
 * Pi **真实**使用的配置目录（会话目录与凭据都写在这里）。
 *
 * 与 `agentDir()` 的区别：不受 `PI_GUI_AGENT_DIR`（只影响本应用读写）影响。
 *
 * @returns Pi 真实 agent 目录的绝对路径。
 */
export function piRealAgentDir(): string {
  const piDir = process.env.PI_CODING_AGENT_DIR?.trim();
  return resolve(piDir || join(homedir(), ".pi", "agent"));
}

/** settings.json 路径。 */
export function settingsFilePath(): string {
  return join(agentDir(), "settings.json");
}

/**
 * 读取一个 JSON 配置文件。
 *
 * @param path 文件绝对路径。
 * @returns 解析结果；不区分「空文件」与「损坏」以外的情况。
 */
export async function readConfigFile(path: string): Promise<ConfigFileRead> {
  let text: string;
  try {
    text = await readFile(path, "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { status: "missing" };
    return { status: "corrupt", path, error: String(error) };
  }

  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { status: "corrupt", path, error: "文件内容不是 JSON 对象" };
    }
    return { status: "ok", data: parsed as JsonObject };
  } catch (error) {
    return { status: "corrupt", path, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Pi 可能使用的全部配置目录。
 *
 * - `agentDir()`：本应用读写（只读）用的目录，可由 `PI_GUI_AGENT_DIR` 覆盖；
 * - Pi 自己的真实目录：`PI_CODING_AGENT_DIR` 或 `~/.pi/agent`。
 *
 * 两者可能不同（`PI_GUI_AGENT_DIR` 只影响本应用），守卫必须**都**比对：
 * 否则把导出目标写进 Pi 真正在读的目录时不会被发现。
 *
 * @returns 去重后的绝对路径列表。
 */
export function agentDirs(): string[] {
  const roots = new Set<string>([resolve(agentDir())]);
  const piDir = process.env.PI_CODING_AGENT_DIR?.trim();
  roots.add(resolve(piDir && piDir !== "" ? piDir : join(homedir(), ".pi", "agent")));
  return [...roots];
}

/**
 * 判断某个路径是否落在 Pi 的配置目录里（§0.1 第 3 条）。
 *
 * 用「路径前缀 + 分隔符」比较，避免 `/x/agent-other` 被误判成 `/x/agent` 的子路径。
 * 调用方应传入**已规范化**的绝对路径。
 *
 * @param path 目标路径（绝对路径）。
 * @returns 在任一 agent 目录内（含目录本身）返回 true。
 */
export function isInsideAgentDir(path: string): boolean {
  const target = resolve(path);
  return agentDirs().some(
    (root) => target === root || target.startsWith(`${root}${sep}`),
  );
}

/**
 * 拒绝把**写入目标**指进 Pi 的配置目录（§0.2 第 1 条的例外）。
 *
 * 三个入口共用：`--session-dir`、workspace（会被 mkdir）、导出目标。
 *
 * `--session-dir` 单独允许 Pi 自己的默认会话目录 `<agentDir>/sessions`：不配置时
 * Pi 本来就写那里，显式配成同一路径与默认行为等价。**其它两个入口不享受这个豁免** ——
 * 在配置目录里建 workspace 目录、或把导出文件写进会话目录，都是本应用在写 Pi 的目录。
 *
 * @param path 目标路径（绝对路径）。
 * @param options.allowDefaultSessions 仅 `--session-dir` 传 true。
 * @returns 可读错误；允许时返回 null。
 */
export function checkWritableTarget(
  path: string,
  options: { allowDefaultSessions?: boolean } = {},
): string | null {
  const target = resolve(path);

  // 逐个根判断（`PI_GUI_AGENT_DIR` 与 Pi 真实目录可能不同）：落进任一根都算违规。
  // 豁免只对 **Pi 真实目录**的 `sessions` 生效 —— 那是「不配置时 Pi 本来就会写」的位置；
  // 本应用的覆盖目录不是 Pi 的写入目标，不享受豁免。
  const realRoot = piRealAgentDir();
  for (const root of agentDirs()) {
    const inside = target === root || target.startsWith(`${root}${sep}`);
    if (!inside) continue;

    if (options.allowDefaultSessions === true && resolve(root) === realRoot) {
      const sessions = join(root, "sessions");
      if (target === sessions || target.startsWith(`${sessions}${sep}`)) continue;
    }
    return tm("main.writeTargetInsideAgentDir", { path: target });
  }
  return null;
}

/**
 * 解析真实路径后再判断（符号链接可能把目标指回配置目录）。
 *
 * 路径尚不存在时（导出目标、新建 workspace）回退到按父目录解析。
 *
 * @param path 目标路径（绝对路径）。
 * @returns 可读错误；允许时返回 null。
 */
export async function checkWritableTargetReal(
  path: string,
  options: { allowDefaultSessions?: boolean } = {},
): Promise<string | null> {
  const direct = checkWritableTarget(path, options);
  if (direct) return direct;

  // 符号链接可能把目标指回配置目录：解析真实路径后再判一次。
  const real = await realpath(path).catch(async () => {
    // 文件可能还不存在：解析父目录的真实路径，再拼回末段。
    const parent = await realpath(dirname(path)).catch(() => null);
    // 末段本身可能是**悬空**符号链接（目标不存在）：逐跳 readlink，
    // 否则写盘会跟着链接落进配置目录而我们判成安全。限 3 跳防成环。
    let current = path;
    for (let hop = 0; hop < 3; hop += 1) {
      const target = await readlink(current).catch(() => null);
      if (target === null) break;
      current = resolve(dirname(current), target);
    }
    if (current !== path) return current;
    return parent ? join(parent, basename(path)) : path;
  });
  const directReal = checkWritableTarget(real, options);
  if (directReal) return directReal;

  // 目标与 agent 目录都可能是符号链接（macOS 的 `/tmp -> /private/tmp`）：
  // 再把 agent 目录也解析成真实路径比一次，否则前缀比较会漏。
  const realTarget = resolve(real);
  for (const root of agentDirs()) {
    const realRoot = await realpath(root).catch(() => null);
    if (realRoot === null) continue;

    const sessions = join(realRoot, "sessions");
    // 豁免必须参与取反：`--session-dir` 指向 Pi 自己的 sessions 目录应与默认行为等价。
    const exempt =
      options.allowDefaultSessions === true &&
      (realTarget === sessions || realTarget.startsWith(`${sessions}${sep}`));
    const inside = realTarget === realRoot || realTarget.startsWith(`${realRoot}${sep}`);
    if (inside && !exempt) return tm("main.writeTargetInsideAgentDir", { path: realTarget });
  }
  return null;
}
