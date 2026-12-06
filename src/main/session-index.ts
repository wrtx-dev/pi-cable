/**
 * 会话目录扫描器。
 *
 * Pi 把每个会话持久化为一个 JSONL 文件，布局为：
 *
 *   <root>/<URL 编码的工作目录>/<ISO 时间戳>_<uuid>.jsonl
 *
 * 每个文件的**第一行**是会话头：
 *
 *   {"type":"session","version":3,"id":"...","timestamp":"...","cwd":"..."}
 *
 * 参见 docs/session-format.md（"SessionHeader"）。
 *
 * 侧边栏需要列出磁盘上所有会话，而 RPC 只暴露 Pi 已加载的那一个，
 * 因此这里直接读文件系统。
 */

import type { Dirent } from "node:fs";
import { type FileHandle, open, readdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { SessionSummary } from "../shared/types";

/** 流式读取的块大小。64KB 在系统调用次数与内存占用之间比较平衡。 */
const CHUNK_BYTES = 64 * 1024;

/**
 * 计算默认会话根目录。
 *
 * 默认与 Pi 自身一致（`~/.pi/agent/sessions`），
 * 并允许通过 `PI_GUI_SESSION_DIR` 覆盖，方便测试或使用自定义的 Pi 配置目录。
 *
 * @returns 会话根目录的绝对路径。
 */
export function defaultSessionRoot(): string {
  const override = process.env.PI_GUI_SESSION_DIR?.trim();
  if (override) return override;
  // Pi 自己会读 `PI_CODING_AGENT_DIR` 换配置目录：只读定位跟随它，
  // 否则用户在自定义目录下的会话永远列不出来（应用不写，只读）。
  const agentDir = process.env.PI_CODING_AGENT_DIR?.trim();
  if (agentDir) return join(agentDir, "sessions");
  return join(homedir(), ".pi", "agent", "sessions");
}

/** 从会话文件内容中提取出的元数据。 */
interface ParsedSessionFile {
  /** 会话 id，来自首行 header。 */
  id: string;
  /** 会话所属工作目录，来自首行 header。 */
  cwd: string;
  /** ISO 时间戳，来自首行 header。 */
  timestamp: string;
  /** 用户设置的显示名，来自最后一条 `session_info` entry。 */
  name?: string;
  /** 首条用户消息的文本，用作无名称时的标签。 */
  preview?: string;
}

/**
 * 扫描并缓存会话元数据。
 *
 * 缓存以「文件路径 + 修改时间 + 大小」为键，避免每次刷新都重新解析未变化的文件。
 */
export class SessionIndex {
  /** 会话根目录。 */
  private readonly rootDir: string;

  /**
   * cwd 的物理路径缓存。
   *
   * Pi 在会话 header 里写的是 `getcwd()`（已解析符号链接），而用户配置 /
   * `lastWorkspace` 里可能是软链路径（macOS 的 `/tmp` → `/private/tmp`）。
   * 侧边栏按**字符串**用 cwd 分组，不归一就会多出一个空组、当前分组也不高亮。
   * 这里统一成 realpath；目录已不存在时原样保留（不让整条会话消失）。
   */
  private readonly cwdCache = new Map<string, string>();

  /** 解析结果缓存，键为文件路径。 */
  private readonly cache = new Map<
    string,
    { mtimeMs: number; size: number; parsed: ParsedSessionFile }
  >();

  /**
   * @param rootDir 会话根目录，默认取 `defaultSessionRoot()`。
   */
  constructor(rootDir: string = defaultSessionRoot()) {
    this.rootDir = rootDir;
  }

  /**
   * 返回会话根目录，供健康检查与界面展示。
   * @returns 会话根目录的绝对路径。
   */
  getRootDir(): string {
    return this.rootDir;
  }

  /**
   * 列出全部已持久化会话，按时间倒序。
   *
   * 单个文件读取失败不会中断整体流程：损坏的会话被跳过，
   * 以免一个坏文件让侧边栏整体不可用。
   *
   * @returns 会话摘要列表，新的在前。
   */
  async list(): Promise<SessionSummary[]> {
    let entries: Dirent[];
    try {
      entries = await readdir(this.rootDir, { withFileTypes: true });
    } catch {
      // 目录不存在（从未使用过 Pi）时返回空列表，而不是报错。
      return [];
    }

    /** 会话文件路径集合：根目录下的平铺文件 + 各子目录里的文件。 */
    const files: string[] = [];

    // 情况一（默认布局）：<root>/<encoded-cwd>/<file>.jsonl
    // 同时接受指向目录的符号链接（用户可能把 sessions 挪到别的磁盘）。
    for (const entry of entries) {
      const entryPath = join(this.rootDir, entry.name);
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const isDir = await stat(entryPath).then(
        (info) => info.isDirectory(),
        () => false,
      );
      if (!isDir) continue;

      try {
        const fileNames = await readdir(entryPath);
        for (const name of fileNames) {
          if (name.endsWith(".jsonl")) files.push(join(entryPath, name));
        }
      } catch {
        // 单个目录不可读不影响其它目录。
      }
    }

    // 情况二（自定义 --session-dir）：Pi 会把会话**平铺**写在根目录下。
    // 只扫子目录会漏掉全部会话（AGENTS §9.1 的缺陷记录）。
    for (const entry of entries) {
      if (!entry.isFile() && !entry.isSymbolicLink()) continue;
      if (!entry.name.endsWith(".jsonl")) continue;
      files.push(join(this.rootDir, entry.name));
    }

    // 各会话文件互不依赖，并发解析以缩短首屏等待。
    const summaries = (
      await Promise.all(files.map((filePath) => this.readSummary(filePath)))
    ).filter((item): item is SessionSummary => item !== null);

    // 缓存只增不删会让「已删除 / 已改名」的会话永远占着内存（每个条目还带解析结果）。
    // 扫描结束后把本轮没见到的路径清掉即可 —— 列表本来就是全量扫描。
    const seen = new Set(files);
    for (const cachedPath of this.cache.keys()) {
      if (!seen.has(cachedPath)) this.cache.delete(cachedPath);
    }

    // 新的会话排在最前面；同一时间戳时用文件较大的排在前面，
    // 因为同秒内更长的文件通常是更晚写入的那个。
    summaries.sort((a, b) => {
      if (a.timestamp !== b.timestamp) return a.timestamp < b.timestamp ? 1 : -1;
      return b.size - a.size;
    });

    return summaries;
  }

  /**
   * 取某个会话文件所属的工作目录。
   *
   * 用于「切换到其他 workspace 的会话」之后同步运行态与 `lastWorkspace`（§7.10）：
   * 此时 Pi 已经把 cwd 切到该会话的目录，主进程必须跟上，否则重启会回到旧项目。
   *
   * @param filePath 会话文件的绝对路径。
   * @returns 该会话的 cwd；无法解析时返回 null。
   */
  async cwdForPath(filePath: string): Promise<string | null> {
    const summary = await this.readSummary(filePath);
    return summary?.cwd ?? null;
  }

  /**
   * 读取并解析一个会话文件，命中缓存时直接返回。
   *
   * 采用**流式全量扫描**而不是固定窗口读取：会话名的 `session_info` 记录
   * 由重命名追加，之后可能还有大量新内容，因此它到文件末尾的距离不可预测。
   * 流式扫描的内存占用恒定（一个读取块 + 一行残余文本），
   * 且未变化的文件会被缓存跳过。
   *
   * @param filePath 会话文件的绝对路径。
   * @returns 会话摘要；文件损坏或缺少有效 header 时返回 null。
   */
  /**
   * 把会话的 cwd 统一成物理路径（缓存结果，避免每次刷新都 realpath 一遍）。
   *
   * @param parsed 解析结果（含 header.cwd）。
   * @returns 字段被就地替换后的同一对象（便于展开合并）。
   */
  private async canonical(parsed: ParsedSessionFile): Promise<ParsedSessionFile> {
    if (parsed.cwd === "") return parsed;
    const hit = this.cwdCache.get(parsed.cwd);
    if (hit) return { ...parsed, cwd: hit };
    const real = await realpath(parsed.cwd).catch(() => parsed.cwd);
    // 缓存只按「不同 cwd 数量」增长（远小于会话数）；超限就整体清空，不做 LRU。
    if (this.cwdCache.size > 1024) this.cwdCache.clear();
    this.cwdCache.set(parsed.cwd, real);
    // 返回副本：缓存里保留**原始** cwd，软链改向时还能重新解析。
    return { ...parsed, cwd: real };
  }

  private async readSummary(filePath: string): Promise<SessionSummary | null> {
    let fileStat;
    try {
      fileStat = await stat(filePath);
    } catch {
      return null;
    }

    // `updatedAt` 用文件 mtime：它只在真有内容写入时变（用户发消息 / Pi 追加记录），
    // 单纯「切到这条会话」不会改它 —— 侧边栏因此不会因为切换而重排（§7.7）。
    const updatedAt = new Date(fileStat.mtimeMs).toISOString();

    const cached = this.cache.get(filePath);
    if (cached && cached.mtimeMs === fileStat.mtimeMs && cached.size === fileStat.size) {
      return { path: filePath, size: fileStat.size, updatedAt, ...(await this.canonical(cached.parsed)) };
    }

    let handle: FileHandle | null = null;
    try {
      handle = await open(filePath, "r");
      const parsed = await this.streamParse(handle);
      if (!parsed) return null;

      this.cache.set(filePath, { mtimeMs: fileStat.mtimeMs, size: fileStat.size, parsed });
      return { path: filePath, size: fileStat.size, updatedAt, ...(await this.canonical(parsed)) };
    } catch {
      return null;
    } finally {
      await handle?.close();
    }
  }

  /**
   * 流式读取一个已打开的会话文件并汇总元数据。
   *
   * @param handle 已打开的文件句柄。
   * @returns 解析结果；首行不是有效的会话头时返回 null。
   */
  private async streamParse(handle: FileHandle): Promise<ParsedSessionFile | null> {
    // 用一个可变对象收集结果，避免闭包内对 `let` 赋值带来的类型收窄问题。
    const found: { header: ParsedSessionFile | null; name?: string; preview?: string } = {
      header: null,
      name: undefined,
      preview: undefined,
    };

    // 流式解码器保证跨块被切断的多字节字符能正确重组。
    const decoder = new TextDecoder("utf-8", { fatal: false });
    const buffer = Buffer.alloc(CHUNK_BYTES);

    /*
     * 未完成的一行用**分片数组**累积，只在遇到 LF 时 join 一次。
     *
     * 早先是 `carry += chunk` + 反复 indexOf：一条几十 MB 的单行 entry
     * （大工具输出 / base64）会让每次 += 生成新字符串并展平，整体退化成 O(n²)
     * —— 和 §6.2 在 `jsonl.ts` 里修过的是同一个坑，这里此前没跟上。
     */
    let carryParts: string[] = [];
    /** 单行长度上限：超过就丢弃（解析不了，也不该把内存吃满）。 */
    const MAX_LINE_CHARS = 64 * 1024 * 1024;
    let carryLength = 0;

    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, CHUNK_BYTES, null);
      if (bytesRead === 0) break;

      const text = decoder.decode(buffer.subarray(0, bytesRead), { stream: true });
      let start = 0;
      for (;;) {
        const newlineIndex = text.indexOf("\n", start);
        if (newlineIndex === -1) {
          const rest = text.slice(start);
          if (rest !== "") {
            carryParts.push(rest);
            carryLength += rest.length;
            if (carryLength > MAX_LINE_CHARS) {
              // 超长单行：丢掉已累积部分，避免无界增长。
              carryParts = [];
              carryLength = 0;
            }
          }
          break;
        }

        const head = text.slice(start, newlineIndex);
        const line = carryParts.length > 0 ? carryParts.join("") + head : head;
        carryParts = [];
        carryLength = 0;
        applyLine(line, found);
        start = newlineIndex + 1;
      }
    }

    // 处理文件末尾没有换行符的最后一行。
    const tail = carryParts.join("") + decoder.decode();
    if (tail.trim() !== "") applyLine(tail, found);

    if (!found.header) return null;
    return { ...found.header, name: found.name, preview: found.preview };
  }
}

/**
 * 把一行 JSONL 记录归并到解析结果中。
 *
 * 只关心三类记录：会话头、会话名、首条用户消息。
 * 其余记录（消息、工具结果等）直接忽略，不保留其内容。
 *
 * @param line 一行原始文本。
 * @param found 累积结果的容器，会被就地修改。
 */
function applyLine(
  line: string,
  found: { header: ParsedSessionFile | null; name?: string; preview?: string },
): void {
  if (!line.trim()) return;

  let entry: Record<string, unknown>;
  try {
    entry = JSON.parse(line) as Record<string, unknown>;
  } catch {
    // 损坏的行不影响其他记录，跳过即可。
    return;
  }

  // 会话头提供 id / cwd / timestamp（docs/session-format.md）。
  if (entry.type === "session" && !found.header) {
    found.header = {
      id: String(entry.id ?? ""),
      cwd: String(entry.cwd ?? ""),
      timestamp: String(entry.timestamp ?? ""),
    };
    return;
  }

  // `session_info` 保存用户设置的显示名。重命名会追加新记录，
  // 因此以最后一条为准（docs/session-format.md "Session metadata"）。
  if (entry.type === "session_info") {
    if (typeof entry.name === "string" && entry.name.trim() !== "") {
      found.name = entry.name;
    }
    return;
  }

  // 首条用户消息作为无名称会话的标签。
  if (!found.preview && entry.type === "message") {
    const message = entry.message as Record<string, unknown> | undefined;
    if (message?.role === "user") {
      found.preview = extractPreviewText(message.content);
    }
  }
}

/**
 * 从用户消息内容中提取一段适合做标签的短文本。
 *
 * 用户消息的 `content` 可能是字符串，也可能是文本/图片块数组
 * （docs/message-types.md "UserMessage"）。
 *
 * @param content 消息内容字段。
 * @returns 单行、截断到 80 字符的预览文本；没有文本时返回 undefined。
 */
function extractPreviewText(content: unknown): string | undefined {
  let text = "";

  if (typeof content === "string") {
    text = content;
  } else if (Array.isArray(content)) {
    text = content
      .filter(
        (block): block is { type: "text"; text: string } =>
          !!block && typeof block === "object" && (block as { type?: string }).type === "text",
      )
      .map((block) => block.text)
      .join(" ");
  }

  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return undefined;
  return normalized.length > 80 ? `${normalized.slice(0, 80)}…` : normalized;
}
