/**
 * MCP 服务器的读写、探测与登录（AGENTS.md §20.2）。
 *
 * 与其他模块的关键区别：**探测与登录会真的产生外部副作用**
 * （起 npx 子进程、发 HTTP 请求、打开浏览器）。因此：
 * - 探测只能由用户显式点击触发，绝不随页面加载自动执行；
 * - 一律带超时，超时后杀子进程，不留孤儿；
 * - 输出回传界面，便于排障。
 */

import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type {
  PiMcpProbeResult,
  PiMcpServerEntry,
  PiMcpServerInput,
  PiMcpView,
} from "../shared/types";
import { agentDir, readConfigFile, writePreserving } from "./pi-agent-config";
import { runPi } from "./pi-cli";
import { tm } from "./i18n";

/** 用户级 mcp.json 路径。 */
function userMcpPath(): string {
  return join(agentDir(), "mcp.json");
}

/** 项目级 mcp.json 路径。 */
function projectMcpPath(workspace: string): string {
  return join(workspace, ".pi", "mcp.json");
}

/**
 * 判断某个值是否是间接引用（`${ENV}` / `!command`），可以安全回显。
 *
 * @param value env / header 的值。
 * @returns 间接引用返回 true。
 */
function isIndirectValue(value: string): boolean {
  return /\$\{?[A-Za-z_][A-Za-z0-9_]*\}?/.test(value) || value.startsWith("!");
}

/**
 * 把一个 server 定义转成界面条目。
 *
 * `env` / `headers` 的**值**永不回显：只回传键名与「是否已设置」（§20.2）。
 *
 * @param name server 名。
 * @param config 原始定义。
 * @param scope 定义所在文件的作用域。
 * @returns 界面条目。
 */
function toEntry(
  name: string,
  config: Record<string, unknown>,
  scope: "user" | "project",
): PiMcpServerEntry {
  const isHttp = typeof config.url === "string" && config.url !== "";
  const args = Array.isArray(config.args)
    ? config.args.filter((item): item is string => typeof item === "string")
    : [];

  /**
   * 提取「可回显的间接值」；明文一律丢弃。
   *
   * @param record env 或 headers 对象。
   * @returns 键名列表与可回显的间接值。
   */
  const summarize = (record: unknown): {
    keys: string[];
    shown: Record<string, string>;
  } => {
    if (!record || typeof record !== "object") return { keys: [], shown: {} };
    const keys: string[] = [];
    const shown: Record<string, string> = {};
    for (const [key, value] of Object.entries(record as Record<string, unknown>)) {
      if (typeof value !== "string") continue;
      keys.push(key);
      // 只有间接值才回显（不含密钥本体）。
      if (isIndirectValue(value)) shown[key] = value;
    }
    return { keys, shown };
  };

  const envSummary = summarize(config.env);
  const headerSummary = summarize(config.headers);

  return {
    name,
    scope,
    transport: isHttp ? "http" : "stdio",
    command: typeof config.command === "string" ? config.command : undefined,
    args,
    url: isHttp ? String(config.url) : undefined,
    // HTTP 与 stdio 各自一组键名，界面据此显示「已设置 N 个」。
    envKeys: envSummary.keys,
    envShown: envSummary.shown,
    headerKeys: headerSummary.keys,
    headerShown: headerSummary.shown,
    enabled: config.enabled !== false,
    exposure: typeof config.exposure === "string" ? config.exposure : "",
    toolExposure: typeof config.toolExposure === "string" ? config.toolExposure : "",
    description: typeof config.description === "string" ? config.description : "",
    timeout: typeof config.timeout === "number" ? config.timeout : undefined,
    hasSecret:
      Object.keys(envSummary.shown).length !== envSummary.keys.length ||
      Object.keys(headerSummary.shown).length !== headerSummary.keys.length,
  };
}

/**
 * 读取一个 mcp.json 文件的 servers。
 *
 * @param path 文件路径。
 * @param scope 作用域。
 * @returns server 条目；文件不存在时为空。
 */
async function readServerFile(
  path: string,
  scope: "user" | "project",
): Promise<{ entries: PiMcpServerEntry[]; corrupt?: { path: string; error: string } }> {
  const result = await readConfigFile(path);
  if (result.status === "missing") return { entries: [] };
  if (result.status === "corrupt") {
    return { entries: [], corrupt: { path: result.path, error: result.error } };
  }

  const servers = (result.data.mcpServers ?? {}) as Record<string, unknown>;
  const entries: PiMcpServerEntry[] = [];
  for (const [name, config] of Object.entries(servers)) {
    if (!config || typeof config !== "object") continue;
    entries.push(toEntry(name, config as Record<string, unknown>, scope));
  }
  return { entries };
}

/**
 * 读取 MCP 总览（用户级 + 项目级）。
 *
 * @param workspace 当前工作目录；用于读取项目级配置。
 * @returns MCP 视图。
 */
export async function readMcp(workspace: string | undefined): Promise<PiMcpView> {
  const user = await readServerFile(userMcpPath(), "user");
  const project = workspace
    ? await readServerFile(projectMcpPath(workspace), "project")
    : { entries: [] as PiMcpServerEntry[] };

  // 项目级同名条目会覆盖用户级（Pi 的规则），界面上按项目级优先去重。
  const projectNames = new Set(project.entries.map((entry) => entry.name));
  const merged = [
    ...project.entries,
    ...user.entries.filter((entry) => !projectNames.has(entry.name)),
  ].sort((a, b) => a.name.localeCompare(b.name));

  return {
    servers: merged,
    userPath: userMcpPath(),
    projectPath: workspace ? projectMcpPath(workspace) : null,
    corrupt: user.corrupt ?? project.corrupt,
  };
}

/**
 * 校验 server 输入。
 *
 * @param input 表单输入。
 * @returns 错误文案；合法时返回 null。
 */
function validateServerInput(input: PiMcpServerInput): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input.name)) return tm("main.mcpNameInvalid");
  if (input.transport === "stdio" && input.command.trim() === "") {
    return tm("main.mcpCommandRequired");
  }
  if (input.transport === "http" && !/^https?:\/\/.+/.test(input.url.trim())) {
    return tm("main.mcpUrlInvalid");
  }
  return null;
}

/**
 * 把 `KEY=VALUE` 行解析成对象。
 *
 * 值里允许出现 `=`（例如 base64），只按第一个 `=` 分割。
 *
 * @param text 多行文本。
 * @returns 键值对象。
 */
function parseKeyValueLines(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    result[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return result;
}

/**
 * 新增或更新一个 server（写用户级 mcp.json）。
 *
 * 更新时保留未在表单中出现的字段（`oauth`、`toolExposure` 等）。
 *
 * @param input 表单输入。
 * @param workspace 当前工作目录。
 * @returns 更新后的 MCP 视图。
 */
export async function saveMcpServer(
  input: PiMcpServerInput,
  workspace: string | undefined,
): Promise<PiMcpView> {
  const error = validateServerInput(input);
  if (error) throw new Error(error);

  // 写回条目原来所在的文件：项目级条目不能被悄悄搬到用户级（§20.2）。
  const targetPath =
    input.scope === "project" && workspace ? projectMcpPath(workspace) : userMcpPath();

  await writePreserving(targetPath, (current) => {
    const servers = { ...((current.mcpServers ?? {}) as Record<string, unknown>) };
    const existing = (servers[input.name] ?? {}) as Record<string, unknown>;

    // 切换传输类型时清掉另一种传输的字段，避免出现「既有 command 又有 url」的怪状态。
    const next: Record<string, unknown> =
      input.transport === "stdio"
        ? { ...existing, command: input.command.trim(), args: input.args }
        : { ...existing, url: input.url.trim() };

    if (input.transport === "stdio") {
      delete next.url;
      delete next.headers;
    } else {
      delete next.command;
      delete next.args;
      delete next.env;
    }

    // env / headers：显式提交时整体替换；未提交（undefined）时保持原样。
    if (input.env !== undefined && input.transport === "stdio") {
      const env = parseKeyValueLines(input.env);
      if (Object.keys(env).length > 0) next.env = env;
      else delete next.env;
    }
    if (input.headers !== undefined && input.transport === "http") {
      const headers = parseKeyValueLines(input.headers);
      if (Object.keys(headers).length > 0) next.headers = headers;
      else delete next.headers;
    }

    if (input.description !== undefined) {
      if (input.description.trim() === "") delete next.description;
      else next.description = input.description.trim();
    }
    if (input.exposure !== undefined) {
      if (input.exposure === "") delete next.exposure;
      else next.exposure = input.exposure;
    }
    if (input.toolExposure !== undefined) {
      if (input.toolExposure === "") delete next.toolExposure;
      else next.toolExposure = input.toolExposure;
    }
    if (input.timeout !== undefined) {
      if (input.timeout <= 0) delete next.timeout;
      else next.timeout = Math.round(input.timeout);
    }
    next.enabled = input.enabled;

    servers[input.name] = next;
    return { ...current, mcpServers: servers };
  });

  return readMcp(workspace);
}

/**
 * 切换 enabled 或修改 exposure。
 *
 * @param workspace 当前工作目录。
 * @param name server 名。
 * @param patch 变更项。
 * @returns 更新后的 MCP 视图。
 */
export async function updateMcpServer(
  workspace: string | undefined,
  name: string,
  patch: { enabled?: boolean; exposure?: string },
): Promise<PiMcpView> {
  // 先确定该 server 定义在哪个文件：改动必须写回定义所在的文件，
  // 否则会产生一个「只改了某个字段」的项目覆盖条目（Pi 的语义）。
  const view = await readMcp(workspace);
  const entry = view.servers.find((item) => item.name === name);
  if (!entry) throw new Error(tm("main.mcpServerMissing", { name }));

  const targetPath =
    entry.scope === "project" && view.projectPath ? view.projectPath : view.userPath;

  await writePreserving(targetPath, (current) => {
    const servers = { ...((current.mcpServers ?? {}) as Record<string, unknown>) };
    const existing = { ...((servers[name] ?? {}) as Record<string, unknown>) };
    if (patch.enabled !== undefined) existing.enabled = patch.enabled;
    if (patch.exposure !== undefined) {
      if (patch.exposure === "") delete existing.exposure;
      else existing.exposure = patch.exposure;
    }
    servers[name] = existing;
    return { ...current, mcpServers: servers };
  });

  return readMcp(workspace);
}

/**
 * 删除一个 server。
 *
 * @param workspace 当前工作目录。
 * @param name server 名。
 * @returns 更新后的 MCP 视图。
 */
export async function removeMcpServer(
  workspace: string | undefined,
  name: string,
): Promise<PiMcpView> {
  const view = await readMcp(workspace);
  const entry = view.servers.find((item) => item.name === name);
  const targetPath =
    entry?.scope === "project" && view.projectPath ? view.projectPath : view.userPath;

  await writePreserving(targetPath, (current) => {
    const servers = { ...((current.mcpServers ?? {}) as Record<string, unknown>) };
    delete servers[name];
    return { ...current, mcpServers: servers };
  });

  return readMcp(workspace);
}

/**
 * 探测所有 server 的连接状态（`pi mcp list --json`）。
 *
 * **会真的连接**每个启用的 server，因此只能由用户显式触发。
 *
 * @param workspace 当前工作目录（项目级配置需要正确的 cwd）。
 * @param piPath 可执行文件。
 * @param timeoutMs 超时。
 * @returns 每个 server 的状态；无法解析时带错误说明。
 */
export async function probeMcp(
  workspace: string | undefined,
  piPath: string,
  timeoutMs = 30_000,
): Promise<PiMcpProbeResult> {
  const result = await runPi(["mcp", "list", "--json"], {
    piPath,
    cwd: workspace,
    timeoutMs,
  });

  if (result.timedOut) {
    return { servers: [], error: tm("main.cliTimeout") };
  }

  // `--json` 的输出应当是纯 JSON；个别版本会在前面打日志，这里从第一个 `{`/`[` 起截取。
  const start = result.stdout.search(/[[{]/);
  if (start === -1) {
    const detail = [result.stderr, result.stdout].filter(Boolean).join("\n").trim();
    return { servers: [], error: tm("main.mcpProbeFailed", { detail: detail || String(result.code) }) };
  }

  try {
    const parsed = JSON.parse(result.stdout.slice(start)) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : ((parsed as Record<string, unknown>).servers as unknown[] | undefined) ?? [];

    const servers = list
      .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
      .map((item) => ({
        name: String(item.name ?? ""),
        state: String(item.state ?? item.status ?? "unknown"),
        tools: Array.isArray(item.tools) ? item.tools.length : Number(item.toolCount ?? 0),
        error: typeof item.error === "string" ? item.error : undefined,
      }));

    return { servers };
  } catch (error) {
    return {
      servers: [],
      error: tm("main.mcpProbeFailed", {
        detail: error instanceof Error ? error.message : String(error),
      }),
    };
  }
}

/**
 * 触发 OAuth 登录（`pi mcp login <server>`）。
 *
 * 会打开浏览器等待回调，默认超时 300s（与 Pi 文档一致）。
 * 通过 `signal` 支持用户在界面上取消。
 *
 * @param workspace 当前工作目录。
 * @param piPath 可执行文件。
 * @param name server 名。
 * @param signal 取消信号。
 * @returns 登录结果与输出尾部。
 */
export async function loginMcp(
  workspace: string | undefined,
  piPath: string,
  name: string,
  signal?: AbortSignal,
): Promise<{ ok: boolean; output: string }> {
  const result = await runPi(["mcp", "login", name], {
    piPath,
    cwd: workspace,
    // 浏览器回调可能很久，给足时间但要能取消。
    timeoutMs: 300_000,
    signal,
  });

  const output = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();

  if (result.timedOut) return { ok: false, output: tm("main.cliTimeout") };
  return { ok: result.code === 0, output: output || tm("main.cliNoOutput") };
}

/**
 * 登出（`pi mcp logout <server>`）。
 *
 * @param workspace 当前工作目录。
 * @param piPath 可执行文件。
 * @param name server 名。
 * @returns 结果与输出。
 */
export async function logoutMcp(
  workspace: string | undefined,
  piPath: string,
  name: string,
): Promise<{ ok: boolean; output: string }> {
  const result = await runPi(["mcp", "logout", name], {
    piPath,
    cwd: workspace,
    timeoutMs: 60_000,
  });

  const output = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
  return { ok: result.code === 0, output: output || tm("main.cliNoOutput") };
}

/**
 * 判断 mcp.json 是否存在（供界面区分「空态」与「文件缺失」）。
 *
 * @returns 存在返回 true。
 */
export async function userMcpExists(): Promise<boolean> {
  return stat(userMcpPath()).then(
    () => true,
    () => false,
  );
}

/**
 * 读取 mcp.log 尾部（诊断连接问题时有用）。
 *
 * @param bytes 读取的尾部字节数。
 * @returns 日志尾部；不存在时为空字符串。
 */
export async function readMcpLogTail(bytes = 4000): Promise<string> {
  const path = join(agentDir(), "mcp.log");
  try {
    const text = await readFile(path, "utf-8");
    return text.slice(-bytes);
  } catch {
    return "";
  }
}
