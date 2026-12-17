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
import { join, resolve, sep } from "node:path";
import type { SessionSummary } from "../shared/types";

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

/** cwd realpath 缓存的有效期：软链改向后最多延迟这么久生效。 */
export const CWD_CACHE_TTL_MS = 30_000;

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
  private readonly cwdCache = new Map<string, { value: string; at: number }>();

  /** 解析结果缓存，键为文件路径（摘要按需由原始 parsed 重建，cwd 软链变化可刷新）。 */
  private readonly cache = new Map<
    string,
    { mtimeMs: number; size: number; parsed: ParsedSessionFile }
  >();

  /** 目录列表缓存：目录 mtime 未变时复用文件名列表，避免每次刷新都全量 readdir。 */
  private readonly dirListings = new Map<string, { mtimeMs: number; names: string[] }>();

  /**
   * watcher 已知变化的文件（规范化绝对路径 → 递增版本）；list 时只重读这些文件。
   *
   * 版本号用于防止扫描期间新到的 watcher 事件被「读完旧内容后的清理」误删。
   */
  private readonly dirtyFiles = new Map<string, number>();

  /** 是否由主进程文件监控驱动增量刷新（无 watcher 时保持全量 stat 校验）。 */
  private watched = false;

  /** watcher 丢失具体文件名时，下一次 list 全量校验（带版本号防止扫描中覆盖新标记）。 */
  private fullRescan = false;
  private fullRescanVersion = 0;

  /** 同一轮并发 list 共享的扫描 Promise。 */
  private inflightList: Promise<SessionSummary[]> | null = null;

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
   * 标记某个文件已变化（由主进程 `fs.watch` 回调调用）。
   *
   * 只记脏路径，等下一次 `list()` 再 stat/解析；这样高频写入不会每次事件都读文件。
   *
   * @param filePath 变化的文件路径（watcher 给的相对/绝对路径，统一 resolve）。
   */
  markFileChanged(filePath: string): void {
    // watcher 可能给相对 rootDir 的路径（`bucket/file.jsonl`），不能按进程 cwd 解析。
    const resolved = resolve(this.rootDir, filePath);
    this.dirtyFiles.set(resolved, (this.dirtyFiles.get(resolved) ?? 0) + 1);
  }

  /** watcher 没给出具体文件名时，要求下一次 `list()` 放弃缓存信任做全量校验。 */
  markAllChanged(): void {
    this.fullRescan = true;
    this.fullRescanVersion += 1;
  }

  /**
   * 由主进程在 `fs.watch` 成功/失败时调用。
   *
   * 只有 watcher 正常工作时才信任「未标脏的缓存条目」；watcher 不可用（例如
   * 平台不支持 recursive）时退回逐文件 stat，保证列表与磁盘一致。
   *
   * @param active watcher 是否可用。
   */
  setWatched(active: boolean): void {
    this.watched = active;
    if (!active) {
      this.dirListings.clear();
      this.fullRescan = false;
      this.dirtyFiles.clear();
    }
  }

  /**
   * 列出全部已持久化会话，按时间倒序。
   *
   * 单个文件读取失败不会中断整体流程：损坏的会话被跳过，
   * 以免一个坏文件让侧边栏整体不可用。
   *
   * 并发调用共享同一次扫描（`inflightList`）：watch / agent_settled / 切换运行时
   * 可能几乎同时触发刷新，没必要各扫一遍。
   *
   * @returns 会话摘要列表，新的在前。
   */
  list(): Promise<SessionSummary[]> {
    if (this.inflightList) return this.inflightList;
    const run = this.scan().finally(() => {
      if (this.inflightList === run) this.inflightList = null;
    });
    this.inflightList = run;
    return run;
  }

  /**
   * 实际执行目录扫描与文件读取（见 `list()`）。
   *
   * @returns 会话摘要列表。
   */
  private async scan(): Promise<SessionSummary[]> {
    let entries: Dirent[];
    try {
      entries = await readdir(this.rootDir, { withFileTypes: true });
    } catch {
      // 目录不存在（从未使用过 Pi）时返回空列表，而不是报错。
      return [];
    }

    /** 会话文件路径集合：根目录下的平铺文件 + 各子目录里的文件。 */
    const files: string[] = [];
    const seenDirs = new Set<string>();

    // 情况一（默认布局）：<root>/<encoded-cwd>/<file>.jsonl
    // 同时接受指向目录的符号链接（用户可能把 sessions 挪到别的磁盘）。
    for (const entry of entries) {
      const entryPath = join(this.rootDir, entry.name);
      const isDir = entry.isDirectory()
        ? true
        : entry.isSymbolicLink()
          ? await stat(entryPath).then(
              (info) => info.isDirectory(),
              () => false,
            )
          : false;
      if (!isDir) continue;
      seenDirs.add(entryPath);
      for (const name of await this.listJsonlNames(entryPath)) {
        files.push(join(entryPath, name));
      }
    }

    // 情况二（自定义 --session-dir）：Pi 会把会话**平铺**写在根目录下。
    // 只扫子目录会漏掉全部会话（AGENTS §9.1 的缺陷记录）。
    for (const entry of entries) {
      if (!entry.isFile() && !entry.isSymbolicLink()) continue;
      if (!entry.name.endsWith(".jsonl")) continue;
      files.push(join(this.rootDir, entry.name));
    }

    // 本轮快照：扫描期间新到的 watcher 事件必须留给下一轮，不能被本轮收尾误清。
    const dirtySnapshot = new Map(this.dirtyFiles);
    const fullRescanSnapshot = this.fullRescan;
    const fullRescanVersionSnapshot = this.fullRescanVersion;

    // watcher 明确报过的路径即使没出现在缓存的目录列表里（粗粒度 mtime 的文件系统上
    // 新建文件可能不刷新目录 mtime）也要纳入本轮校验；不存在的路径会在 readSummary 里被跳过。
    const fileSet = new Set(files);
    const rootPrefix = `${resolve(this.rootDir)}${sep}`;
    for (const dirty of dirtySnapshot.keys()) {
      if (!fileSet.has(dirty) && dirty.startsWith(rootPrefix) && dirty.endsWith(".jsonl")) {
        files.push(dirty);
        fileSet.add(dirty);
      }
    }

    // 各会话文件互不依赖，并发解析以缩短首屏等待。
    // 并发生控：几百个会话时 `Promise.all` 会同时打开几百个文件（EMFILE / 内存尖峰）。
    const summaries: SessionSummary[] = [];
    const CONCURRENCY = 8;
    const trustCache = this.watched && !fullRescanSnapshot;
    for (let index = 0; index < files.length; index += CONCURRENCY) {
      const batch = files.slice(index, index + CONCURRENCY);
      const results = await Promise.all(
        batch.map((filePath) => this.readSummary(filePath, trustCache, dirtySnapshot)),
      );
      for (const item of results) if (item !== null) summaries.push(item);
    }
    if (this.fullRescan && this.fullRescanVersion === fullRescanVersionSnapshot) {
      this.fullRescan = false;
    }

    // 缓存只增不删会让「已删除 / 已改名」的会话永远占着内存（每个条目还带解析结果）。
    // 扫描结束后把本轮没见到的路径清掉即可 —— 列表本来就是全量扫描。
    const seen = new Set(files);
    for (const cachedPath of this.cache.keys()) {
      if (!seen.has(cachedPath)) this.cache.delete(cachedPath);
    }
    const seenResolved = new Set([...seen].map((item) => resolve(item)));
    for (const [dirty, version] of dirtySnapshot) {
      if (!seenResolved.has(dirty) && this.dirtyFiles.get(dirty) === version) {
        this.dirtyFiles.delete(dirty);
      }
    }
    for (const dir of this.dirListings.keys()) {
      if (!seenDirs.has(dir)) this.dirListings.delete(dir);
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
   * 列出一个 bucket 目录下的 `.jsonl` 文件名（目录 mtime 未变时走缓存）。
   *
   * 只缓存**文件名列表**，文件内容变化仍由目录内文件 stat/脏路径驱动：
   * 新增 / 删除 / 改名会更新目录 mtime，从而自动失效。
   *
   * @param dir bucket 目录绝对路径。
   * @returns 以 `.jsonl` 结尾的文件名。
   */
  private async listJsonlNames(dir: string): Promise<string[]> {
    const info = await stat(dir).catch(() => null);
    if (!info || !info.isDirectory()) return [];
    const cached = this.dirListings.get(dir);
    if (cached && cached.mtimeMs === info.mtimeMs) return cached.names;
    let names: string[] = [];
    try {
      names = (await readdir(dir)).filter((name) => name.endsWith(".jsonl"));
    } catch {
      // 单个目录不可读不影响其它目录。
    }
    this.dirListings.set(dir, { mtimeMs: info.mtimeMs, names });
    return names;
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
   * 把会话的 cwd 统一成物理路径（带 30s TTL 的缓存，避免每次刷新都 realpath 一遍）。
   *
   * @param parsed 解析结果（含 header.cwd）。
   * @returns 替换 cwd 后的解析结果副本（不修改传入对象）。
   */
  private async canonical(parsed: ParsedSessionFile): Promise<ParsedSessionFile> {
    if (parsed.cwd === "") return parsed;
    const now = Date.now();
    const hit = this.cwdCache.get(parsed.cwd);
    if (hit && now - hit.at < CWD_CACHE_TTL_MS) return { ...parsed, cwd: hit.value };
    const real = await realpath(parsed.cwd).catch(() => parsed.cwd);
    // 缓存只按「不同 cwd 数量」增长（远小于会话数）；超限就整体清空，不做 LRU。
    if (this.cwdCache.size > 1024) this.cwdCache.clear();
    this.cwdCache.set(parsed.cwd, { value: real, at: now });
    // 返回副本：缓存里保留**原始** cwd，软链改向时还能重新解析。
    return { ...parsed, cwd: real };
  }

  /**
   * 由原始解析结果构造返回给调用方的摘要（会按需重新解析 cwd 物理路径）。
   *
   * @param filePath 会话文件路径。
   * @param mtimeMs 文件 mtime。
   * @param size 文件大小。
   * @param parsed 缓存的解析结果（存原始 cwd）。
   * @returns 会话摘要。
   */
  private async summaryFor(
    filePath: string,
    mtimeMs: number,
    size: number,
    parsed: ParsedSessionFile,
  ): Promise<SessionSummary> {
    return {
      path: filePath,
      size,
      updatedAt: new Date(mtimeMs).toISOString(),
      ...(await this.canonical(parsed)),
    };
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
   * @param trustCache watcher 模式信任未标脏的缓存摘要。
   * @param dirtySnapshot 本轮扫描开始时的脏文件版本快照。
   * @returns 会话摘要；文件损坏或缺少有效 header 时返回 null。
   */
  private async readSummary(
    filePath: string,
    trustCache = false,
    dirtySnapshot?: Map<string, number>,
  ): Promise<SessionSummary | null> {
    const resolved = resolve(filePath);
    const cached = this.cache.get(filePath);
    const sourceDirty = dirtySnapshot ?? this.dirtyFiles;
    const dirtyVersion = sourceDirty.get(resolved);
    if (trustCache && cached && dirtyVersion === undefined) {
      return this.summaryFor(filePath, cached.mtimeMs, cached.size, cached.parsed);
    }

    /**
     * 只在扫描开始时的脏版本未变时才清除；扫描期间到达的新事件保留给下一轮。
     *
     * @param version 本轮看到的脏版本（clean 时为 undefined，此时无需清理）。
     */
    const clearDirty = (version: number | undefined): void => {
      if (version !== undefined && this.dirtyFiles.get(resolved) === version) {
        this.dirtyFiles.delete(resolved);
      }
    };

    let fileStat;
    try {
      fileStat = await stat(filePath);
    } catch {
      this.cache.delete(filePath);
      clearDirty(dirtyVersion);
      return null;
    }

    if (cached && cached.mtimeMs === fileStat.mtimeMs && cached.size === fileStat.size) {
      clearDirty(dirtyVersion);
      return this.summaryFor(filePath, cached.mtimeMs, cached.size, cached.parsed);
    }

    let handle: FileHandle | null = null;
    try {
      handle = await open(filePath, "r");
      const parsed = await this.streamParse(handle, fileStat.size);
      if (!parsed) {
        clearDirty(dirtyVersion);
        return null;
      }

      this.cache.set(filePath, {
        mtimeMs: fileStat.mtimeMs,
        size: fileStat.size,
        parsed,
      });
      clearDirty(dirtyVersion);
      return this.summaryFor(filePath, fileStat.mtimeMs, fileStat.size, parsed);
    } catch {
      clearDirty(dirtyVersion);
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
  private async streamParse(
    handle: FileHandle,
    size: number,
  ): Promise<ParsedSessionFile | null> {
    /*
     * 只读**首尾两个窗口**，不整文件解析。
     *
     * 需要的三样东西都在两端：header（首行）、首条用户消息（开头附近）、
     * 最后一条 `session_info`（重命名是追加写，在文件末尾）。
     * 原来的做法是把整个文件按行 `JSON.parse` —— 64MB 的会话要 64ms，
     * 活动会话每轮刷新 2–3 次就是 150–200ms 主进程 CPU（性能评审 #1）。
     */
    const found: { header: ParsedSessionFile | null; name?: string; preview?: string } = {
      header: null,
      name: undefined,
      preview: undefined,
    };
    const decoder = new TextDecoder("utf-8", { fatal: false });
    const WINDOW = 64 * 1024;

    // 头窗口阶梯扩展：首条 system 消息（project_context / tools）可能有上百 KB，
    // 固定 64KB 会把首条 user 消息挡在窗口外，预览直接丢失（实测 73 个会话里 17 个）。
    let headLength = Math.min(size, WINDOW);
    for (const limit of [WINDOW, 256 * 1024, 1024 * 1024]) {
      headLength = Math.min(size, limit);
      const head = Buffer.alloc(headLength);
      const { bytesRead } = await handle.read(head, 0, headLength, 0);
      for (const line of decoder.decode(head.subarray(0, bytesRead)).split("\n")) {
        applyLine(line, found);
      }
      if (found.preview !== undefined || headLength >= size) break;
    }

    /** 尾窗口的原始行：用来判断「尾窗里到底有没有 session_info」。 */
    let tailLines: string[] = [];
    if (size > headLength) {
      const tailLength = Math.min(size, WINDOW);
      const tail = Buffer.alloc(tailLength);
      const { bytesRead } = await handle.read(tail, 0, tailLength, size - tailLength);
      const lines = decoder.decode(tail.subarray(0, bytesRead)).split("\n");
      // 第一行可能是被窗口切断的残行，但**也可能是完整行**（窗口边界正好落在
      // 换行处）。`applyLine` 对解析失败的行直接忽略，所以从 0 开始更安全。
      for (const line of lines) applyLine(line, found);
      tailLines = lines;
    }

    /*
     * 尾部窗口没找到 `session_info`、且文件确实很大时，回退到全量扫描。
     *
     * 重命名是**追加一次**，但如果之后又追加了超过 64KB 的对话，
     * 那条记录就落在「距头 > 头窗口、距尾 > 64KB」的空档里 —— 名字会丢
     * 或退回旧名（实测 5 条命名会话里 4 条处于这种位置）。
     * 只有这种「大文件且尾窗口没命中」的情况才付全量代价，且结果会被
     * mtime+size 缓存吸收。
     */
    if (size > headLength + WINDOW) {
      // 只看「名字是否已存在」会误判：头窗口里可能有一条**较早**的 session_info，
      // 此时尾窗没命中也会跳过回退，于是重命名后的新名字永远读不到。
      const tailHit = tailLines.some((line) => line.includes("session_info"));
      if (!tailHit) {
        const full = Buffer.alloc(size);
        const { bytesRead } = await handle.read(full, 0, size, 0);
        for (const line of decoder.decode(full.subarray(0, bytesRead)).split("\n")) {
          applyLine(line, found);
        }
      }
    }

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
    if (typeof entry.name === "string") {
      // 空名表示清除之前的显示名（不能继续沿用旧名假装仍然命名着）。
      found.name = entry.name.trim() === "" ? undefined : entry.name;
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
