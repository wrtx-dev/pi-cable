/**
 * 远程工作区准备（AGENTS.md §4.2、§7.10）。
 *
 * 远端没有目录选择器（本机对话框只认本地路径），因此界面让用户**手输远端路径**，
 * 由这里做三件事：校验、必要时 `mkdir -p`、`cd … && pwd -P` 拿到规范化绝对路径。
 *
 * 为什么必须规范化：运行时的会话键是 "主机 + 路径"。`~/proj` 与
 * `/home/monkey/proj` 会算成两个键，于是「在同一个项目里新建会话」变成两个进程
 * （§7.12）。`pwd -P` 由远端自己解析符号链接，比自己拼路径可靠。
 */

import { runSsh, summarizeSshError } from "./ssh-exec";

/** 准备结果。 */
export type PrepareRemoteResult = { ok: true; path: string } | { ok: false; error: string };

/**
 * 把用户输入的远端路径转成 shell 片段。
 *
 * `~` / `~/…` 交给**远端**展开（本机不知道远端的家目录）：拼成
 * `"$HOME"/'rest'`，其中 rest 用单引号包住，既不展开也不分词。
 *
 * @param path 用户输入的路径。
 * @returns 可直接插进远端脚本的片段。
 */
export function quoteRemotePath(path: string): string {
  // `$HOME` 与 `~` 等价：调用方常用 `$HOME/...` 拼默认目录，
  // 若被单引号包住就**不会展开**（实测：会话列表因此静默变成空列表）。
  if (path === "~" || path === "$HOME") return '"$HOME"';
  if (path.startsWith("~/")) return `"$HOME"/${singleQuote(path.slice(2))}`;
  if (path.startsWith("$HOME/")) return `"$HOME"/${singleQuote(path.slice(6))}`;
  return singleQuote(path);
}

/**
 * 单引号转义。
 *
 * @param value 原始文本。
 * @returns 用单引号包住、内部单引号转义后的片段。
 */
function singleQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * 判断路径是否落在 Pi 自己的配置目录里。
 *
 * §0.1 第 3 条：应用不在 Pi 的配置目录里创建文件。远程同样遵守 ——
 * 保守地按「家目录下的 `.pi`」判断（`PI_CODING_AGENT_DIR` 无法从远端可靠读取）。
 *
 * @param path 用户输入的路径。
 * @returns 命中时返回 true。
 */
export function isPiConfigPath(path: string): boolean {
  return /^(?:~|\$HOME|\/home\/[^/]+|\/Users\/[^/]+)\/\.pi(?:\/|$)/u.test(path);
}

/**
 * 在远端准备一个工作区目录。
 *
 * @param host ssh 别名。
 * @param path 远端路径（支持 `~/…`）。
 * @param create 目录不存在时是否创建。
 * @returns 成功时给出规范化后的绝对路径；失败给出可直接展示的原因。
 */
export async function prepareRemoteWorkspace(
  host: string,
  path: string,
  create = true,
): Promise<PrepareRemoteResult> {
  const trimmed = path.trim();
  if (trimmed === "") return { ok: false, error: "路径不能为空" };
  // 换行会破坏远端脚本；含 NUL 更不可能是有意义的路径。
  if (/[\r\n]/u.test(trimmed)) return { ok: false, error: "路径里不能含换行" };
  if (isPiConfigPath(trimmed)) {
    return { ok: false, error: "不能使用 Pi 自己的配置目录作为工作区" };
  }

  const quoted = quoteRemotePath(trimmed);
  // `mkdir -p` 只在用户显式「创建」时执行；打开历史工作区时目录必须已存在。
  const script = create
    ? `mkdir -p -- ${quoted} && cd ${quoted} && pwd -P`
    : `cd ${quoted} && pwd -P`;

  const result = await runSsh(host, script, { timeoutMs: 15_000 });
  if (result.spawnError !== undefined) return { ok: false, error: result.spawnError };
  if (result.timedOut) return { ok: false, error: `${host}: 创建目录超时` };
  if (result.code !== 0) {
    const detail = summarizeSshError(result.stderr);
    return { ok: false, error: detail === "" ? `${host}: 无法进入该目录` : detail };
  }

  const resolved = result.stdout.trim().split(/\r?\n/u).pop()?.trim() ?? "";
  if (resolved === "") return { ok: false, error: `${host}: 无法解析目录路径` };
  return { ok: true, path: resolved };
}
