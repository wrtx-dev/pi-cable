/**
 * Pi 配置文件的**只读**访问（AGENTS.md §0）。
 *
 * 应用不得修改 Pi 的代码 / 配置文件 / 配置目录（§0.1）。这个模块只做两件事：
 * - 定位 `~/.pi/agent`（`PI_GUI_AGENT_DIR` 可覆盖读取路径）；
 * - 读取并解析 JSON，供界面**展示**（技能清单、MCP 清单、运行时诊断）。
 *
 * **不要在这里加任何写入函数**：需要改变 Pi 的行为时走命令行参数或 RPC（§0.2）。
 */

import { readFile, realpath } from "node:fs/promises";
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
  return override || join(homedir(), ".pi", "agent");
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
 * 判断某个路径是否落在 Pi 的配置目录里（§0.1 第 3 条）。
 *
 * 用「路径前缀 + 分隔符」比较，避免 `/x/agent-other` 被误判成 `/x/agent` 的子路径。
 * 调用方应传入**已规范化**的绝对路径。
 *
 * @param path 目标路径（绝对路径）。
 * @returns 在 agent 目录内（含目录本身）返回 true。
 */
export function isInsideAgentDir(path: string): boolean {
  const root = resolve(agentDir());
  const target = resolve(path);
  return target === root || target.startsWith(`${root}${sep}`);
}

/**
 * 拒绝把**写入目标**指进 Pi 的配置目录（§0.2 第 1 条的例外）。
 *
 * 三个入口共用：`--session-dir`、workspace（会被 mkdir）、导出目标。
 * 唯一的豁免是 Pi 自己的默认会话目录 `<agentDir>/sessions`：不配置 `--session-dir`
 * 时 Pi 本来就写那里，显式配成同一路径与默认行为等价。
 *
 * @param path 目标路径（绝对路径）。
 * @returns 可读错误；允许时返回 null。
 */
export function checkWritableTarget(path: string): string | null {
  const target = resolve(path);
  if (!isInsideAgentDir(target)) return null;

  const defaultSessions = resolve(agentDir(), "sessions");
  if (target === defaultSessions) return null;
  // `<agentDir>/sessions/<子目录>`（Pi 自定义 sessionDir 的常见写法）同样视为等价。
  if (target.startsWith(`${defaultSessions}${sep}`)) return null;

  return tm("main.writeTargetInsideAgentDir", { path: target });
}

/**
 * 解析真实路径后再判断（符号链接可能把目标指回配置目录）。
 *
 * 路径尚不存在时（导出目标、新建 workspace）回退到按父目录解析。
 *
 * @param path 目标路径（绝对路径）。
 * @returns 可读错误；允许时返回 null。
 */
export async function checkWritableTargetReal(path: string): Promise<string | null> {
  const direct = checkWritableTarget(path);
  if (direct) return direct;

  const real = await realpath(path).catch(async () => {
    // 文件可能还不存在：解析父目录的真实路径，再拼回末段。
    const parent = await realpath(dirname(path)).catch(() => null);
    return parent ? join(parent, basename(path)) : path;
  });
  return checkWritableTarget(real);
}
