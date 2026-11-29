/**
 * Skills 的发现与开关（AGENTS.md §20.1）。
 *
 * 为什么自己扫盘而不是用 `get_commands`：
 * 后者只返回**注册成命令**的技能，`enableSkillCommands: false` 时列表会整体空掉，
 * 用户就看不到「我有这些技能、只是没注册命令」。
 *
 * 扫描是只读操作，可以随页面加载执行；安装/卸载会产生外部网络请求，
 * 因此一律调用官方 `pi install` / `pi remove`（§20.3）。
 */

import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { PiSkillEntry, PiSkillsView } from "../shared/types";
import { agentDir, readConfigFile, settingsFilePath, writePreserving } from "./pi-agent-config";
import { runPi } from "./pi-cli";
import { tm } from "./i18n";

/** 扫描深度上限，避免用户把技能目录指到一个巨型目录时卡死。 */
const MAX_DEPTH = 4;

/** 单次扫描的目录数上限，同样是防御性上限。 */
const MAX_DIRS = 2000;

/**
 * 列出需要扫描的技能根目录（含来源标注）。
 *
 * @param workspace 当前工作目录；用于发现项目级技能。
 * @returns 根目录列表。
 */
function skillRoots(workspace: string | undefined): Array<{
  path: string;
  scope: "user" | "project";
  origin: string;
}> {
  const home = homedir();
  const roots: Array<{ path: string; scope: "user" | "project"; origin: string }> = [
    // Pi 自己的用户级目录（可能不存在）。
    { path: join(agentDir(), "skills"), scope: "user", origin: "pi" },
    // Agent Skills 约定位置：这台机器上的技能大多在这里。
    { path: join(home, ".agents", "skills"), scope: "user", origin: "agents" },
  ];

  if (workspace) {
    roots.push({ path: join(workspace, ".pi", "skills"), scope: "project", origin: "pi" });
    roots.push({ path: join(workspace, ".agents", "skills"), scope: "project", origin: "agents" });
  }

  return roots;
}

/**
 * 极简 frontmatter 解析。
 *
 * 只取本项目需要的三行字段，不引入 YAML 解析器：
 * 技能 frontmatter 是扁平的键值对，嵌套结构对界面没有意义。
 *
 * @param text SKILL.md 的全文。
 * @returns 解析出的字段；没有 frontmatter 时返回 null。
 */
function parseFrontmatter(text: string): Record<string, string> | null {
  if (!text.startsWith("---")) return null;
  const end = text.indexOf("\n---", 3);
  if (end === -1) return null;

  const body = text.slice(3, end);
  const fields: Record<string, string> = {};

  for (const rawLine of body.split("\n")) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim();
    // 去掉包裹的引号，保留值里的其余字符。
    const value = line
      .slice(colon + 1)
      .trim()
      .replace(/^["'](.*)["']$/s, "$1");
    fields[key] = value;
  }

  return fields;
}

/**
 * 递归扫描目录，收集含 `SKILL.md` 的目录。
 *
 * @param root 根目录。
 * @param depth 当前深度。
 * @param budget 剩余可扫描目录数（可变对象，跨递归共享）。
 * @returns 找到的技能目录路径。
 */
async function findSkillDirs(
  root: string,
  depth: number,
  budget: { left: number },
): Promise<string[]> {
  if (depth > MAX_DEPTH || budget.left <= 0) return [];

  let entries: string[];
  try {
    entries = await readdir(root);
  } catch {
    // 目录不存在是常态（用户没建过技能目录）。
    return [];
  }

  const found: string[] = [];

  for (const name of entries) {
    if (budget.left <= 0) break;
    if (name.startsWith(".") && name !== ".agents") continue;

    const path = join(root, name);
    const info = await stat(path).catch(() => null);
    if (!info?.isDirectory()) continue;

    budget.left -= 1;

    // 该目录本身就是一个技能？
    const skillFile = join(path, "SKILL.md");
    const skillInfo = await stat(skillFile).catch(() => null);
    if (skillInfo?.isFile()) {
      found.push(path);
      // 技能目录里通常还有 references/scripts，不再继续深挖。
      continue;
    }

    found.push(...(await findSkillDirs(path, depth + 1, budget)));
  }

  return found;
}

/**
 * 读取一个技能目录的元数据。
 *
 * @param dir 技能目录。
 * @param scope 用户级 / 项目级。
 * @param origin 发现来源（pi / agents）。
 * @returns 技能条目；没有有效 frontmatter 时返回 null。
 */
async function readSkill(
  dir: string,
  scope: "user" | "project",
  origin: string,
): Promise<Omit<PiSkillEntry, "enabled"> | null> {
  const text = await readFile(join(dir, "SKILL.md"), "utf-8").catch(() => null);
  if (text === null) return null;

  const fields = parseFrontmatter(text);
  const name = fields?.name?.trim() || dir.split("/").pop() || dir;

  return {
    name,
    description: fields?.description?.trim() || "",
    path: dir,
    scope,
    origin,
    // 技能自己声明「只能靠命令触发」时，模型不会主动调用它。
    commandOnly: fields?.["disable-model-invocation"] === "true",
  };
}

/**
 * 读取技能总览（含配置中的启用状态）。
 *
 * @param workspace 当前工作目录，用于发现项目级技能。
 * @returns 技能视图。
 */
export async function readSkills(workspace: string | undefined): Promise<PiSkillsView> {
  const settings = await readConfigFile(settingsFilePath());
  const raw = settings.status === "ok" ? settings.data : {};

  const configured = Array.isArray(raw.skills)
    ? raw.skills.filter((item): item is string => typeof item === "string")
    : [];
  const enableSkillCommands = raw.enableSkillCommands !== false;

  // `-path` 形式的条目就是「排除」（Pi 的精确排除语法）。
  const excluded = configured
    .filter((entry) => entry.startsWith("-"))
    .map((entry) => entry.slice(1).trim());

  const budget = { left: MAX_DIRS };
  const seen = new Set<string>();
  const skills: PiSkillEntry[] = [];

  for (const root of skillRoots(workspace)) {
    const dirs = await findSkillDirs(root.path, 0, budget);
    for (const dir of dirs) {
      if (seen.has(dir)) continue;
      seen.add(dir);
      const skill = await readSkill(dir, root.scope, root.origin);
      if (!skill) continue;
      skills.push({ ...skill, enabled: !excluded.includes(dir) });
    }
  }

  // 同时把 settings.skills 里显式列出的目录也纳入（可能在上述根目录之外）。
  for (const entry of configured) {
    if (entry.startsWith("-") || entry.startsWith("!") || entry.startsWith("+")) continue;
    const dir = entry.trim();
    if (dir === "" || seen.has(dir)) continue;
    const info = await stat(dir).catch(() => null);
    if (!info?.isDirectory()) continue;
    seen.add(dir);
    const skill = await readSkill(dir, "user", "settings");
    if (skill) skills.push({ ...skill, enabled: !excluded.includes(dir) });
  }

  skills.sort((a, b) => a.name.localeCompare(b.name));

  return {
    skills,
    enableSkillCommands,
    settingsPath: settingsFilePath(),
    // 显式配置的条目（供排障展示）。
    configured,
    corrupt:
      settings.status === "corrupt"
        ? { path: settings.path, error: settings.error }
        : undefined,
  };
}

/**
 * 设置「是否注册 `/skill:name`」。
 *
 * @param enabled 是否注册。
 * @returns 更新后的技能视图。
 */
export async function setSkillCommandsEnabled(
  enabled: boolean,
  workspace: string | undefined,
): Promise<PiSkillsView> {
  await writePreserving(settingsFilePath(), (current) => ({
    ...current,
    enableSkillCommands: enabled,
  }));
  return readSkills(workspace);
}

/**
 * 启用 / 禁用单个技能。
 *
 * 禁用 = 往 `skills` 追加 `-<绝对路径>`；启用 = 移除该条目。
 * 只动这一条，其它条目（含 glob、`+path`）原样保留（§20.1）。
 *
 * @param path 技能目录绝对路径。
 * @param enabled 目标状态。
 * @param workspace 当前工作目录。
 * @returns 更新后的技能视图。
 */
export async function setSkillEnabled(
  path: string,
  enabled: boolean,
  workspace: string | undefined,
): Promise<PiSkillsView> {
  await writePreserving(settingsFilePath(), (current) => {
    const entries = Array.isArray(current.skills)
      ? (current.skills as unknown[]).filter((item): item is string => typeof item === "string")
      : [];

    const without = entries.filter((entry) => entry.trim() !== `-${path}`);
    const next = enabled ? without : [...without, `-${path}`];

    const draft = { ...current };
    if (next.length === 0) delete draft.skills;
    else draft.skills = next;
    return draft;
  });

  return readSkills(workspace);
}

/**
 * 安装一个技能/包（调 `pi install`）。
 *
 * 不自己维护 `packages` 字段：包解析与依赖由 Pi 负责（§20.1）。
 *
 * @param source npm: / git / 本地路径。
 * @param workspace 当前工作目录。
 * @returns CLI 输出与安装后的视图。
 */
export async function installSkill(
  source: string,
  workspace: string | undefined,
): Promise<{ output: string; view: PiSkillsView }> {
  const trimmed = source.trim();
  if (trimmed === "") throw new Error(tm("main.skillSourceRequired"));

  const result = await runPi(["install", trimmed], {
    cwd: workspace,
    // 安装要拉包，给足时间但仍要有上限。
    timeoutMs: 180_000,
  });

  const output = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
  if (result.code !== 0) {
    throw new Error(
      result.timedOut ? tm("main.cliTimeout") : tm("main.cliFailed", { detail: output || String(result.code) }),
    );
  }

  return { output, view: await readSkills(workspace) };
}

/**
 * 卸载一个包（调 `pi remove`）。
 *
 * @param source 安装时使用的来源。
 * @param workspace 当前工作目录。
 * @returns CLI 输出与卸载后的视图。
 */
export async function removeSkill(
  source: string,
  workspace: string | undefined,
): Promise<{ output: string; view: PiSkillsView }> {
  const result = await runPi(["remove", source.trim()], { cwd: workspace, timeoutMs: 60_000 });

  const output = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
  if (result.code !== 0) {
    throw new Error(
      result.timedOut ? tm("main.cliTimeout") : tm("main.cliFailed", { detail: output || String(result.code) }),
    );
  }

  return { output, view: await readSkills(workspace) };
}
