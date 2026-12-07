/**
 * 远程会话列表（AGENTS.md §4.2、§9.1）。
 *
 * 沿用「连上先探测 OS」的约定：`stat` 的方言不同（BSD/macOS 是
 * `stat -f '%m %z'`，GNU/Linux 是 `stat -c '%Y %s'`），所以这里按探测到的
 * `os` 生成不同脚本，而不是在远端分支判断。
 *
 * 为了只付**一次 ssh 往返**，脚本在远端把每个会话文件的
 * 「mtime / 大小 / 路径 / header / 最后一条 session_info」拼成一行 TSV 回传：
 *
 * ```
 * <mtime>\t<size>\t<path>\t<header json>\t<last session_info json 或空>
 * ```
 *
 * - header：文件第一行（`type: "session"`，含 cwd 与创建时间）；
 * - session_info：从文件尾部 64KB 里取最后一条（重命名是追加写入，靠 tail 足够）。
 *
 * 读不到的元数据一律留空，由上层退回「按时间显示」——远程列表不该因为
 * 一条记录损坏就整片消失。
 */

import { quoteRemotePath } from "./remote-workspace";
import { runSsh, summarizeSshError } from "./ssh-exec";

/** 远端会话文件目录的相对位置（相对远端家目录）。 */
export const DEFAULT_REMOTE_SESSION_SUBDIR = ".pi/agent/sessions";

/** 一条远程会话的原始信息。 */
export interface RemoteSessionRow {
  /** 会话文件的绝对路径（远端）。 */
  path: string;
  /** 最后修改时间（毫秒时间戳）。 */
  updatedAt: number;
  /** 文件大小（字节）。 */
  size: number;
  /** 从 header 解析出的工作目录；缺失时为 undefined。 */
  cwd?: string;
  /** 会话名（来自最后一条 `session_info`）；未命名为 undefined。 */
  name?: string;
  /**
   * 首条用户消息的预览（未命名会话的显示标签）。
   *
   * 远端绝大多数会话都没有 `session_info`，只靠名称会让侧栏全部退化成时间；
   * 本机侧栏显示的是首条消息预览，远端必须同一口径（§7.7）。
   */
  preview?: string;
}

/**
 * 把远端脚本的 TSV 输出解析成结构。
 *
 * 纯函数，便于单测：远端可能输出空行、损坏的 JSON 或多余提示。
 *
 * @param stdout 脚本的标准输出。
 * @returns 解析出的会话行（顺序保持远端给出的顺序）。
 */
export function parseRemoteSessionRows(stdout: string): RemoteSessionRow[] {
  const rows: RemoteSessionRow[] = [];

  for (const rawLine of stdout.split(/\r?\n/)) {
    if (rawLine.trim() === "") continue;
    // 只切前 5 段：路径里可能含制表符（极端情况），但 JSON 一定在最后。
    const parts = rawLine.split("\t");
    if (parts.length < 5) continue;

    const [mtimeText, sizeText, path, headerJson, infoJson, userLine] = parts;
    const mtime = Number(mtimeText);
    const size = Number(sizeText);
    if (!Number.isFinite(mtime) || path === undefined || path === "") continue;

    let cwd: string | undefined;
    try {
      const header = JSON.parse(headerJson) as { cwd?: unknown };
      if (typeof header.cwd === "string") cwd = header.cwd;
    } catch {
      // header 损坏：保留这一行（至少还能按时间显示），只是没有 cwd。
    }

    let name: string | undefined;
    if (infoJson !== undefined && infoJson.trim() !== "") {
      try {
        const info = JSON.parse(infoJson) as { name?: unknown };
        if (typeof info.name === "string" && info.name.trim() !== "") name = info.name;
      } catch {
        // 同理：名称解析失败不影响列表。
      }
    }

    rows.push({
      path,
      updatedAt: Number.isFinite(mtime) ? mtime * 1000 : 0,
      size: Number.isFinite(size) ? size : 0,
      cwd,
      name,
      preview: userLine === undefined ? undefined : extractUserPreview(userLine),
    });
  }

  return rows;
}

/** 预览的最大字符数（与侧栏单行截断相符，再多也只是浪费 IPC）。 */
const PREVIEW_MAX = 120;

/**
 * 把空白压成单行，避免预览在侧栏里撑成多行。
 *
 * @param text 原始文本。
 * @returns 压平后的文本。
 */
function flatten(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}

/**
 * 从「首条用户消息」那一行里取出可读预览。
 *
 * 远端为了省流量只回传该行的前 8KB，可能被截断成非法 JSON，因此保留一条
 * 正则兜底：抓第一个 `"text":"…"`。两条路都失败就返回 undefined，
 * 侧栏退回按时间显示（不显示空行）。
 *
 * @param userLine 远端回传的那一行（可能被截断）。
 * @returns 单行预览文本；取不到时为 undefined。
 */
export function extractUserPreview(userLine: string): string | undefined {
  if (userLine.trim() === "") return undefined;

  try {
    const entry = JSON.parse(userLine) as { message?: { role?: string; content?: unknown } };
    if (entry.message?.role === "user") {
      const content = entry.message.content;
      const text =
        typeof content === "string"
          ? content
          : Array.isArray(content)
            ? content
                .map((block) =>
                  block !== null &&
                  typeof block === "object" &&
                  (block as { type?: unknown }).type === "text" &&
                  typeof (block as { text?: unknown }).text === "string"
                    ? (block as { text: string }).text
                    : "",
                )
                .join(" ")
            : "";
      const flat = flatten(text);
      if (flat !== "") return flat.slice(0, PREVIEW_MAX);
    }
  } catch {
    // 截断的 JSON：走下面的正则兜底。
  }

  // 结尾不加必需引号：远端可能截断在字符串中间（那时 JSON 一定解析失败）。
  const match = /"text":"((?:[^"\\]|\\.)*)/u.exec(userLine);
  if (!match) return undefined;
  try {
    // 用 JSON 解析是为了把 \n、\" 这类转义还原成正常文本。
    const decoded = JSON.parse(`"${match[1]}"`) as string;
    const flat = flatten(decoded);
    return flat === "" ? undefined : flat.slice(0, PREVIEW_MAX);
  } catch {
    return undefined;
  }
}

/**
 * 生成远端列会话的 shell 脚本。
 *
 * 参数按探测到的 OS 选择 `stat` 方言；脚本本身是 POSIX sh（远端可能是
 * dash / busybox），不使用 bash 专有语法。
 *
 * @param sessionDir 远端会话目录；省略时按远端环境自动探测（见下）。
 * @param os `uname -s` 的结果；`Darwin` 走 BSD 分支，其余走 GNU 分支。
 * @returns 可直接交给 `ssh <host> <script>` 的字符串。
 */
export function buildListSessionsScript(
  sessionDir: string | undefined,
  os: string | undefined,
): string {
  const statCommand =
    os === "Darwin" || os === "FreeBSD" || os === "OpenBSD"
      ? `stat -f '%m %z' "$f" 2>/dev/null`
      : `stat -c '%Y %s' "$f" 2>/dev/null`;

  // 目录决议：
  // 1. 显式传入（未来接入「远端自定义会话目录」时用）；
  // 2. 远端设了 `PI_CODING_AGENT_DIR`（用户自己的选择）就用它；
  // 3. 否则 `$HOME/.pi/agent/sessions`。
  // 注意 `$HOME` 必须留给**远端**展开，被单引号包住会让 `[ -d ]` 判否、
  // 整份列表变成空（实测踩到）。
  const dirLines =
    sessionDir === undefined
      ? [
          `d=\${PI_CODING_AGENT_DIR:+\$PI_CODING_AGENT_DIR/sessions}`,
          `[ -n "$d" ] || d="$HOME"/'.pi/agent/sessions'`,
        ]
      : [`d=${quoteRemotePath(sessionDir)}`];

  // 注意：只输出 6 段；任何一段含换行都会破坏 TSV，所以 JSON 都先删换行。
  /*
   * 一次 awk 读完整文件，同时产出：header（首行）、最后一条 session_info、
   * 首条用户消息里的 `"text":"…"` 片段（优先）或该行前 1KB（兜底）。
   * 原来是 head|tr + tail|grep|tail|tr + grep|cut|tr 三条管道，每文件约 10 个进程；
   * 200 个会话就是 2000 个进程，远端低配机上会触 20s 超时（性能评审 #2）。
   * 匹配用不含引号的子串：多层转义在 JS 模板里容易被吞成空串，
   * 而 index($0, "") 恒为真（曾把首行当成用户消息）。
   */
  const awkLines = [
    `  meta=$(awk '`,
    // 用 char(34) 拼出带引号的模式：shell / JS 两侧都不用处理转义。
    // 之前用 index($0, "message") && index($0, "user") 会命中 **system 行**
    //（系统提示里常出现 user 字样），预览取到的是系统消息、解析不出来。
    `    BEGIN { q = sprintf("%c", 34); uq = q "role" q ":" q "user" q; sq = q "type" q ":" q "session_info" q }`,
    `    NR == 1 { h = $0 }`,
    `    index($0, sq) { n = $0 }`,
    `    u == "" && index($0, uq) {`,
    `      if (match($0, /"text":"[^"]{0,200}/)) u = substr($0, RSTART, RLENGTH)`,
    `      else u = substr($0, 1, 1024)`,
    `    }`,
    `    END {`,
    `      gsub(/[\\r\\n]/, "", h); gsub(/[\\r\\n]/, "", n); gsub(/[\\r\\n]/, "", u)`,
    `      printf "%s\\t%s\\t%s", h, n, u`,
    `    }' "$f" 2>/dev/null) || continue`,
  ];

  return [
    ...dirLines,
    '[ -d "$d" ] || exit 3',
    `find "$d" -type f -name '*.jsonl' 2>/dev/null | while IFS= read -r f; do`,
    `  s=$(${statCommand}) || continue`,
    "  set -- $s",
    ...awkLines,
    "  printf '%s\\t%s\\t%s\\t%s\\n' \"$1\" \"$2\" \"$f\" \"$meta\"",
    "done",
  ].join("\n");
}

/** 远程列会话的结果。 */
export interface RemoteSessionsResult {
  /** 是否成功（目录不存在也算失败，附带可读原因）。 */
  ok: boolean;
  /** 会话行；失败时为空数组。 */
  rows: RemoteSessionRow[];
  /** 失败原因（可直接展示）。 */
  error?: string;
}

/**
 * 列出一台远程主机上的历史会话。
 *
 * @param host ssh 别名。
 * @param os 探测到的 OS（决定 `stat` 方言）。
 * @param options.sessionDir 远端会话目录；缺省用 `~/.pi/agent/sessions`。
 * @param options.timeoutMs 超时毫秒数。
 * @returns 结果；任何失败都通过 `ok:false` 表达，不抛异常。
 */
export async function listRemoteSessions(
  host: string,
  os: string | undefined,
  options: { sessionDir?: string; timeoutMs?: number } = {},
): Promise<RemoteSessionsResult> {
  // 不传目录时由远端脚本自己决议（`PI_CODING_AGENT_DIR` → `$HOME/.pi/agent/sessions`），
  // 避免应用猜测远端的家目录，也能跟随用户自己的 agent 目录设置。
  const script = buildListSessionsScript(options.sessionDir, os);

  const result = await runSsh(host, script, { timeoutMs: options.timeoutMs ?? 20_000 });

  if (result.spawnError !== undefined) {
    return { ok: false, rows: [], error: result.spawnError };
  }
  if (result.timedOut) {
    return { ok: false, rows: [], error: `读取 ${host} 的会话列表超时` };
  }
  // 3 = 目录不存在：这是正常状态（远端还没用过 pi），不当错误刷红。
  if (result.code === 3) {
    return { ok: true, rows: [] };
  }
  if (result.code !== 0) {
    const detail = summarizeSshError(result.stderr);
    return {
      ok: false,
      rows: [],
      error: detail === "" ? `${host}: ssh 退出码 ${result.code}` : `${host}: ${detail}`,
    };
  }

  return { ok: true, rows: parseRemoteSessionRows(result.stdout) };
}
