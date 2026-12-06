/**
 * 系统 SSH 配置里的主机发现（AGENTS.md §4.2、§7.7）。
 *
 * 设计前提：**应用不管理远程主机、也不存任何凭据**。用户沿用自己
 * `~/.ssh/config` 里已有的 `Host` 别名，端口 / 用户 / 私钥 / ProxyJump
 * 全部交给系统 `ssh`。这里只做一件事：把「有哪些别名可以连」读出来。
 *
 * 支持的语法范围（够用即可，不做完整的 ssh_config 实现）：
 * - `Host a b c`（一行多个别名）
 * - `Include <path>`（绝对路径、`~/` 开头；会递归一层，防止循环用 visited 集合）
 * - 注释 `#` 与行内注释
 *
 * 明确忽略：
 * - 含通配符的条目（`*` / `?` / `!`），它们是匹配规则而不是真实主机；
 * - `HostName` / `User` / `Port` 等指令 —— 由 ssh 自己解析，应用不复制逻辑。
 */

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";

/**
 * 判断一个 `Host` 值是不是真实可连接的主机名。
 *
 * @param token `Host` 行里的单个 token。
 * @returns 真实主机名返回 true；通配 / 否定 / 空值返回 false。
 */
function isConcreteHost(token: string): boolean {
  if (token === "") return false;
  // `*`、`?`、`[abc]` 是模式匹配规则；`!foo` 是排除项。两者都不是主机。
  return !/[*?[\]]/.test(token) && !token.startsWith("!");
}

/**
 * 解析 ssh_config 的文本内容。
 *
 * 纯函数：不碰文件系统，便于单测（§3 的 Vitest 约定）。
 *
 * @param text 配置文件全文（可以含 `Include`，此处只解析直接出现的 Host）。
 * @returns 去重后的主机别名，保持出现顺序。
 */
export function parseSshConfigHosts(text: string): string[] {
  const hosts: string[] = [];
  const seen = new Set<string>();

  for (const rawLine of text.split(/\r?\n/)) {
    // 去掉行内注释：`#` 之后都不算（ssh_config 不支持引号转义，够用）。
    const line = rawLine.replace(/#.*$/, "").trim();
    if (line === "") continue;

    // 关键字与值之间可以是空格或 `=`。
    const match = /^([A-Za-z]+)\s*[=\s]\s*(.*)$/.exec(line);
    if (!match) continue;
    const keyword = match[1].toLowerCase();
    if (keyword !== "host") continue;

    for (const token of match[2].split(/\s+/)) {
      if (!isConcreteHost(token)) continue;
      if (seen.has(token)) continue;
      seen.add(token);
      hosts.push(token);
    }
  }

  return hosts;
}

/**
 * 从文本里取出 `Include` 指向的路径（已展开 `~`，相对路径按 `~/.ssh` 解析）。
 *
 * @param text 配置文件全文。
 * @param baseDir 相对 Include 的基准目录（通常是 `~/.ssh`）。
 * @returns 绝对路径列表（**不展开 glob**，调用方按前缀读取）。
 */
export function parseIncludeDirectives(text: string, baseDir: string): string[] {
  const result: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const match = /^include\s*[=\s]\s*(.+)$/i.exec(line);
    if (!match) continue;
    for (const raw of match[1].split(/\s+/)) {
      if (raw === "") continue;
      const expanded = raw.startsWith("~/") ? resolve(homedir(), raw.slice(2)) : raw;
      result.push(resolve(baseDir, expanded));
    }
  }
  return result;
}

/** 读取结果。 */
export interface SshHostsResult {
  /** 可连接的主机别名（去重、按出现顺序）。 */
  hosts: string[];
  /** 配置文件不存在时为 false（不是错误：用户可能只用 ssh-agent）。 */
  found: boolean;
}

/**
 * 读取系统 `~/.ssh/config` 得到主机别名列表。
 *
 * 任何读取失败都退化为「没有主机」而不是抛错：远程主机是可选能力，
 * 配置缺失不应该让应用启动失败。
 *
 * @param configPath 覆盖默认路径（测试用）。
 * @returns 主机别名与文件是否存在。
 */
export async function listSshHosts(configPath?: string): Promise<SshHostsResult> {
  const sshDir = resolve(homedir(), ".ssh");
  const mainPath = configPath ?? resolve(sshDir, "config");

  const readIfPossible = async (path: string): Promise<string | null> => {
    try {
      return await readFile(path, "utf8");
    } catch {
      return null;
    }
  };

  const mainText = await readIfPossible(mainPath);
  if (mainText === null) return { hosts: [], found: false };

  const hosts = parseSshConfigHosts(mainText);

  // Include：只跟随一层，且避免重复读取（有些配置会把自己 include 回来）。
  const visited = new Set<string>([mainPath]);
  for (const includePath of parseIncludeDirectives(mainText, resolve(mainPath, ".."))) {
    if (visited.has(includePath)) continue;
    visited.add(includePath);
    const text = await readIfPossible(includePath);
    if (text === null) continue;
    for (const host of parseSshConfigHosts(text)) {
      if (!hosts.includes(host)) hosts.push(host);
    }
  }

  return { hosts, found: true };
}

/**
 * 校验 ssh 别名是否可安全地作为 `ssh` 的位置参数。
 *
 * 为什么必须有：`spawn("ssh", [host, …])` 里 host 虽是独立参数，但 ssh 会把
 * **以 `-` 开头**的值当选项（`-J` / `-l` / `-o…`）。`Host -Jattacker` 在
 * ssh_config 里是合法写法，因此只靠「在配置里」不足以挡住（§10）。
 *
 * @param host 候选别名。
 * @returns 合法时 true。
 */
export function isValidSshAlias(host: string): boolean {
  // 首字符不含 `-`；其余允许字母数字与 _ . @ -（IPv6 字面量由 ssh_config 决定，不含冒号）。
  return /^[A-Za-z0-9_.][A-Za-z0-9_.@-]{0,254}$/u.test(host);
}
