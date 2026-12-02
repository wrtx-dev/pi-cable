/**
 * Pi 配置文件的**只读**访问（AGENTS.md §0）。
 *
 * 应用不得修改 Pi 的代码 / 配置文件 / 配置目录（§0.1）。这个模块只做两件事：
 * - 定位 `~/.pi/agent`（`PI_GUI_AGENT_DIR` 可覆盖读取路径）；
 * - 读取并解析 JSON，供界面**展示**（技能清单、MCP 清单、运行时诊断）。
 *
 * **不要在这里加任何写入函数**：需要改变 Pi 的行为时走命令行参数或 RPC（§0.2）。
 */

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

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
