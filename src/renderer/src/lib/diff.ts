/**
 * 差异视图的数据处理。
 *
 * 差异内容来自 Pi 的 `edit` 工具结果 `details`（`patch` / `diff` 字段），
 * 参见 Pi 源码 `core/tools/edit-diff.ts` 中的 `EditDiff` 定义。
 * 这里只做解析与分组，不自行计算差异 —— 由 Pi 计算可保证
 * 与它实际写入文件的结果完全一致。
 */

/** 差异中的一行。 */
export interface DiffLine {
  /** 行类型：新增、删除、上下文、块头。 */
  kind: "add" | "del" | "context" | "hunk";
  /** 行内容（不含前缀符号）。 */
  text: string;
  /** 旧文件行号；新增行没有旧行号。 */
  oldLine?: number;
  /** 新文件行号；删除行没有新行号。 */
  newLine?: number;
}

/** 一个差异块（对应一个 `@@` 头）。 */
export interface DiffHunk {
  /** 原始块头文本，例如 `@@ -12,7 +12,9 @@`。 */
  header: string;
  /** 该块内的行。 */
  lines: DiffLine[];
}

/** 解析后的差异。 */
export interface ParsedDiff {
  /** 文件头信息（`---` / `+++` 行）。 */
  fileHeaders: string[];
  /** 差异块列表。 */
  hunks: DiffHunk[];
  /** 新增行数。 */
  additions: number;
  /** 删除行数。 */
  deletions: number;
}

/**
 * 从工具结果详情中提取可渲染的差异文本。
 *
 * `edit` 工具同时给出 `patch`（标准 unified patch）与 `diff`
 * （带行号的展示用文本），优先使用 `patch`，因为它能被结构化解析。
 *
 * @param details 工具结果中的 `details` 字段。
 * @returns 差异文本；不存在时返回 null。
 */
export function extractDiffText(details: unknown): string | null {
  if (!details || typeof details !== "object") return null;
  const record = details as Record<string, unknown>;

  if (typeof record.patch === "string" && record.patch.trim() !== "") {
    return record.patch;
  }
  if (typeof record.diff === "string" && record.diff.trim() !== "") {
    return record.diff;
  }
  return null;
}

/**
 * 解析 unified patch。
 *
 * 只处理本应用需要的形态：文件头、`@@` 块头、增删与上下文行。
 * 无法识别的行按上下文处理，避免因格式微调而丢失内容。
 *
 * @param patch unified patch 文本。
 * @returns 解析结果；没有任何差异块时 `hunks` 为空数组。
 */
export function parseUnifiedPatch(patch: string): ParsedDiff {
  const fileHeaders: string[] = [];
  const hunks: DiffHunk[] = [];
  let additions = 0;
  let deletions = 0;

  // 当前正在累积的块；遇到新的 `@@` 时入栈并重置。
  let current: DiffHunk | null = null;
  // 行号游标，由块头中的起始值初始化。
  let oldCursor = 0;
  let newCursor = 0;

  for (const rawLine of patch.split("\n")) {
    // 去除行尾 CR，兼容 CRLF 文本。
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;

    // 文件头：`--- a/x` / `+++ b/x` / `diff --git ...` / `index ...`
    //
    // **只在块外识别**：hunk 里的一行内容完全可能以 `+++ b/x` 或 `index ` 开头
    // （例如新增一行 Markdown 分隔符或补丁样例），若不加限制会被当成文件头吞掉。
    if (
      current === null &&
      (line.startsWith("--- ") ||
        line.startsWith("+++ ") ||
        line.startsWith("diff --git") ||
        line.startsWith("index "))
    ) {
      fileHeaders.push(line);
      continue;
    }

    // 块头：`@@ -oldStart,oldCount +newStart,newCount @@`
    if (line.startsWith("@@")) {
      if (current) hunks.push(current);
      current = { header: line, lines: [] };

      const match = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      oldCursor = match ? Number(match[1]) : 1;
      newCursor = match ? Number(match[2]) : 1;
      continue;
    }

    // 块之前的元信息（例如 `\ No newline at end of file`）忽略。
    if (!current) continue;

    const marker = line[0] ?? " ";
    const text = line.slice(1);

    if (marker === "+") {
      current.lines.push({ kind: "add", text, newLine: newCursor });
      newCursor += 1;
      additions += 1;
    } else if (marker === "-") {
      current.lines.push({ kind: "del", text, oldLine: oldCursor });
      oldCursor += 1;
      deletions += 1;
    } else if (marker === "\\") {
      // `\ No newline at end of file`：跳过，不影响行号。
      continue;
    } else {
      // 上下文行以空格开头；空行也按上下文处理。
      current.lines.push({ kind: "context", text, oldLine: oldCursor, newLine: newCursor });
      oldCursor += 1;
      newCursor += 1;
    }
  }

  if (current) hunks.push(current);

  return { fileHeaders, hunks, additions, deletions };
}

/** 从 unified patch 中提取目标文件路径。 */
export interface DiffTarget {
  /** 改动后的路径（优先取 `+++` 行）。 */
  path: string;
  /** 是否是新建文件（`--- /dev/null`）。 */
  created: boolean;
}

/**
 * 从文件头中解析出被修改的路径。
 *
 * @param fileHeaders 文件头行列表。
 * @returns 路径信息；无法识别时路径为空字符串。
 */
export function extractDiffTarget(fileHeaders: string[]): DiffTarget {
  let path = "";
  let created = false;

  for (const header of fileHeaders) {
    if (header.startsWith("+++ ")) {
      // `+++ b/path` 或 `+++ path`，去掉 a/ b/ 前缀。
      path = header.slice(4).replace(/^[ab]\//, "").trim();
    } else if (header.startsWith("--- ")) {
      const oldPath = header.slice(4).trim();
      if (oldPath === "/dev/null") created = true;
    }
  }

  return { path, created };
}
