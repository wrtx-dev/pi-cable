/**
 * System Prompt 的读取与「附加系统指令」文件管理（AGENTS.md §7.8）。
 *
 * 两个事实决定了本模块的形态：
 *
 * 1. RPC **没有**读取 system prompt 的命令。它作为 `role: "system"` 的 message
 *    entry 持久化在会话里，并且后续变更以「按名覆盖段落」的方式追加新消息，
 *    因此必须按顺序重放才能得到当前生效内容。
 * 2. RPC **没有**运行期修改 system prompt 的命令。唯一干净的入口是启动参数
 *    `--append-system-prompt <file>`，其内容落在独立的 `addendum` 段，
 *    不影响 `preamble` / `tools` / `rules`。
 *
 * 绝不能使用 `--system-prompt`：实测它会连带删掉 `tools` 与 `rules` 段，
 * 模型将不知道有哪些工具可用。
 */

import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { SystemPromptSection, SystemPromptView } from "../shared/types";

/** 附加指令文件名（固定，不接受渲染层传入路径）。 */
const APPEND_PROMPT_FILE = "system-prompt-append.md";

/**
 * 段名到中文标签的映射。
 *
 * 段名来自 Pi 实际写入的 system 消息（经实测确认，见 AGENTS.md §7.8 的映射表）。
 * 未列出的段保持原名显示 —— 宁可露出英文 key，也不能丢内容。
 */
/**
 * 段名 → 中文标签。
 *
 * 注意：**真正展示的标签由渲染层按当前语言翻译**（§18），
 * 这里的 label 只作为「渲染层不认识该段名」时的兜底。
 */
const SECTION_LABELS: Record<string, string> = {
  preamble: "基础设定",
  tools: "工具清单",
  rules: "行为规则",
  docs: "文档说明",
  addendum: "附加指令",
  // 项目上下文（AGENTS.md / CLAUDE.md 注入的段落），实测段名为 project_context。
  project_context: "项目上下文",
  skills: "技能",
  cwd: "工作目录",
};

/**
 * 计算附加指令文件的绝对路径。
 *
 * @param userDataDir Electron 的 userData 目录。
 * @returns 文件绝对路径。
 */
export function appendPromptPath(userDataDir: string): string {
  return join(userDataDir, APPEND_PROMPT_FILE);
}

/**
 * 读取附加指令内容。
 *
 * @param userDataDir userData 目录。
 * @returns 文件内容；不存在或读取失败时返回空字符串。
 */
export async function readAppendPrompt(userDataDir: string): Promise<string> {
  try {
    return await readFile(appendPromptPath(userDataDir), "utf-8");
  } catch {
    // 文件不存在是常态（用户没设过），不视作错误。
    return "";
  }
}

/**
 * 写入附加指令内容。
 *
 * 传空内容等价于「关闭该功能」：删除文件而不是留一个空文件，
 * 这样启动流程只需判断文件是否存在，不需要额外开关字段。
 *
 * @param userDataDir userData 目录。
 * @param text 新内容。
 * @returns 无。
 * @throws 写入失败时抛出，供 UI 提示保存失败。
 */
export async function writeAppendPrompt(userDataDir: string, text: string): Promise<void> {
  const path = appendPromptPath(userDataDir);

  if (text.trim() === "") {
    await rm(path, { force: true });
    return;
  }

  await mkdir(dirname(path), { recursive: true });

  // 原子写：临时文件 + rename，避免半截文件被当成有效 prompt 传给 Pi。
  const tempPath = `${path}.tmp`;
  await writeFile(tempPath, text, "utf-8");
  await rename(tempPath, path);
}

/**
 * 判断附加指令是否可用（存在且内容非空）。
 *
 * 启动流程必须先用它确认，再决定是否追加 `--append-system-prompt`：
 * 该参数的语义是「文本或已存在的文件」，文件不存在时传路径可能被当作
 * 字面文本塞进 prompt，既浪费 token 又让用户困惑。
 *
 * @param userDataDir userData 目录。
 * @returns 应追加该参数时返回 true。
 */
export async function hasAppendPrompt(userDataDir: string): Promise<boolean> {
  const text = await readAppendPrompt(userDataDir);
  return text.trim() !== "";
}

/**
 * 从会话 entry 列表中重放 system 消息，得到生效的 System Prompt。
 *
 * 重放规则（docs/session-format.md）：
 * - `sections` 按名覆盖，值为 `null` 表示删除该段；
 * - `toolsAdded` 累加到工具集合，`toolsRemoved` 从中移除。
 *
 * @param entries `get_entries` 返回的 entry 数组。
 * @returns 合并后的视图；没有任何 system 消息时返回 null。
 */
export function buildSystemPromptView(entries: unknown[]): SystemPromptView | null {
  // 用 Map 保留段的插入顺序：首次出现的顺序就是界面上合理的阅读顺序。
  const sections = new Map<string, string>();
  const tools = new Set<string>();
  let foundSystem = false;

  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const message = record.message as Record<string, unknown> | undefined;

    // 只处理 system 消息；其余 entry（用户/助手/工具结果）与 prompt 无关。
    if (!message || message.role !== "system") continue;
    foundSystem = true;

    // ---- 段落：按名覆盖，null 表示删除 ----
    const rawSections = message.sections;
    if (rawSections && typeof rawSections === "object") {
      for (const [name, value] of Object.entries(rawSections as Record<string, unknown>)) {
        if (value === null) {
          sections.delete(name);
        } else if (typeof value === "string") {
          sections.set(name, value);
        }
      }
    }

    // ---- 工具：先加后减，顺序不能颠倒 ----
    const added = message.toolsAdded;
    if (Array.isArray(added)) {
      for (const tool of added) {
        if (tool && typeof tool === "object") {
          const name = (tool as Record<string, unknown>).name;
          if (typeof name === "string" && name !== "") tools.add(name);
        }
      }
    }

    const removed = message.toolsRemoved;
    if (Array.isArray(removed)) {
      for (const tool of removed) {
        if (tool && typeof tool === "object") {
          const name = (tool as Record<string, unknown>).name;
          if (typeof name === "string") tools.delete(name);
        }
      }
    }
  }

  if (!foundSystem) return null;

  const sectionList: SystemPromptSection[] = [...sections.entries()].map(([name, text]) => ({
    name,
    // 未知段名回退到原名，保证内容永远可见。
    label: SECTION_LABELS[name] ?? name,
    text,
  }));

  const totalChars = sectionList.reduce((sum, section) => sum + section.text.length, 0);

  return { sections: sectionList, tools: [...tools], totalChars };
}
