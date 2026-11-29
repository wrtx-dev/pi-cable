/**
 * Pi 自身配置文件的读写（AGENTS.md §19）。
 *
 * 这是本项目风险最高的模块：直接改写 Pi 的内部契约文件。
 * 因此这里集中实现 §19.3 的全部纪律，任何写入都必须经过 `writePreserving`：
 *
 * 1. 只改自己负责的键，未知字段原样保留；
 * 2. 原子写（临时文件 + rename）；
 * 3. 首次写入前备份 `.bak`（只留一份）；
 * 4. 解析失败即拒绝写入；
 * 5. 写入后权限置 600；
 * 6. 不碰 Pi 维护的版本/包字段。
 */

import { constants } from "node:fs";
import { access, copyFile, mkdir, readFile, rename, rm, stat, writeFile, chmod } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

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

/** models.json 路径。 */
export function modelsFilePath(): string {
  return join(agentDir(), "models.json");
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
 * 备份原文件（仅在首次写入前）。
 *
 * 只保留最近一份 `.bak`：这些文件可能含密钥，不能无限累积。
 *
 * @param path 目标文件路径。
 */
async function backupOnce(path: string): Promise<void> {
  const backup = `${path}.bak`;
  try {
    await access(backup, constants.F_OK);
    // 已有备份就不覆盖，保留「最初的样子」，更利于回溯。
    return;
  } catch {
    // 没有备份，继续创建。
  }

  try {
    await copyFile(path, backup);
    await chmod(backup, 0o600);
  } catch {
    // 原文件不存在（首次写入）或备份失败，都不阻断主流程。
  }
}

/**
 * 写入 JSON 配置文件，遵守 §19.3 的全部纪律。
 *
 * @param path 目标文件路径。
 * @param mutate 在现有文档上做修改的函数；返回新文档。
 * @returns 写入后的文档。
 * @throws 现有文件损坏、或写入失败时抛出（调用方负责提示用户）。
 */
export async function writePreserving(
  path: string,
  mutate: (current: JsonObject) => JsonObject,
): Promise<JsonObject> {
  const existing = await readConfigFile(path);

  // 损坏时**拒绝写入**：绝不在用户不知情的情况下覆盖掉一份可能还有救的配置。
  if (existing.status === "corrupt") {
    throw new Error(`配置文件损坏，已拒绝写入：${existing.path}（${existing.error}）`);
  }

  const base = existing.status === "ok" ? existing.data : {};
  const next = mutate({ ...base });

  // 目标文件可能在项目级目录（`.pi/mcp.json`），其父目录未必存在；
  // 这里按「目标文件的父目录」创建，而不是写死 agentDir（曾因此报 ENOENT）。
  await mkdir(dirname(path), { recursive: true });
  await backupOnce(path);

  // 原子写：先写临时文件，再 rename 覆盖。
  const temp = `${path}.tmp-${process.pid}`;
  // 创建时就给 0600：rename 之前也不要让含 apiKey 的文件短暂可按 0644 读取。
  await writeFile(temp, `${JSON.stringify(next, null, 2)}\n`, { encoding: "utf-8", mode: 0o600 });
  await rename(temp, path);

  // 可能包含密钥（models.json 的 apiKey），收紧权限。
  await chmod(path, 0o600).catch(() => undefined);

  return next;
}

/**
 * 判断文件是否存在。
 *
 * @param path 文件绝对路径。
 * @returns 存在返回 true。
 */
export async function fileExists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

/**
 * 删除临时残留（进程被强杀时可能留下 `*.tmp-<pid>`）。
 *
 * @param path 目标文件路径。
 */
export async function cleanupTempFiles(path: string): Promise<void> {
  await rm(`${path}.tmp-${process.pid}`, { force: true });
}
