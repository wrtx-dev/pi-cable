/**
 * Markdown GFM 自动链接预处理（M113）。
 *
 * 背景（实测 remark-gfm 4.0.1 / micromark-extension-gfm-autolink-literal 2.1.0）：
 * GFM 自动链接字面量只把 ASCII 空白 / 部分 ASCII 标点视作 URL 结束，遇到中文标点时
 * 会把标点甚至后面的文字一并纳入链接；`**https://x**。` 里的闭合 `**` 也会被吞掉，
 * 渲染成 `**<a href="https://x**。">https://x**。</a>`（加粗失效）。
 *
 * 解决方式：在把 Markdown 交给 react-markdown 解析**之前**，把裸 URL 改写成标准的
 * markdown 链接（http/https → `<url>` 自动链接；www → `[www…](http://www…)`），
 * 同时保留被误吞在 URL 末尾的强调闭合符（`**` / `*`）。这样 CommonMark 的强调与
 * 自动链接解析各归各位，中文标点与星号都不再被 GFM autolink literal 干扰。
 *
 * 扫描器会跳过我方不该碰的内容：围栏代码块、行内代码、`<...>`（HTML / 自动链接）、
 * 引用定义行、markdown 链接标签与目标（方括号 / `](` 之后）。实现保持纯函数、无 IO。
 */

/** 单个 token 的改写结果。 */
interface RewrittenUrl {
  /** 改写后的文本。 */
  text: string;
  /** 消耗掉的原始源码长度（不包含末尾 ASCII 标点，它们留给主循环原样复制）。 */
  rawLength: number;
}

/**
 * 判断字符是否是 Unicode 标点（不含 ASCII 的 `\p{P}` 判定）。
 *
 * @param char 单个 Unicode 字符。
 * @returns 是标点时返回 true。
 */
function isPunctuation(char: string): boolean {
  return /^\p{P}+$/u.test(char);
}

/**
 * 判断字符是否是 ASCII 字母 / 数字（用于避免把 `2*3` 里的 `*` 当强调符）。
 *
 * @param char 单个字符。
 * @returns 是 ASCII 字母或数字时返回 true。
 */
function isAsciiWord(char: string | undefined): boolean {
  return char !== undefined && /^[A-Za-z0-9]$/u.test(char);
}

/**
 * 判断 URL 起始下标前是否处于合法边界。
 *
 * @param line 当前行文本。
 * @param index URL 起始下标。
 * @returns 位于行首或前一个字符不是 ASCII 字母数字 / `_` 时返回 true。
 */
function isUrlStartBoundary(line: string, index: number): boolean {
  if (index === 0) return true;
  const prev = line[index - 1];
  return !/[A-Za-z0-9_/]/u.test(prev ?? "");
}

/**
 * 剥离 URL 末尾的 ASCII 句读与不成对括号。
 *
 * @param value 原始 URL 文本。
 * @returns `base` 为清理后的 URL，`tail` 为按原顺序应放回链接后的字符。
 */
function stripAsciiTrail(value: string): { base: string; tail: string } {
  let base = value;
  let tail = "";
  const stripTrailing = (chars: string): void => {
    while (base.length > 0 && chars.includes(base[base.length - 1] ?? "")) {
      tail = (base[base.length - 1] ?? "") + tail;
      base = base.slice(0, -1);
    }
  };
  stripTrailing(".,:;!?'\"");
  while (base.endsWith(")")) {
    const opens = (base.match(/\(/gu) ?? []).length;
    const closes = (base.match(/\)/gu) ?? []).length;
    if (closes <= opens) break;
    tail = ")" + tail;
    base = base.slice(0, -1);
  }
  while (base.endsWith("]")) {
    const opens = (base.match(/\[/gu) ?? []).length;
    const closes = (base.match(/\]/gu) ?? []).length;
    if (closes <= opens) break;
    tail = "]" + tail;
    base = base.slice(0, -1);
  }
  return { base, tail };
}

/**
 * 尝试在当前行位置识别一个裸 URL 并改写为 markdown 链接。
 *
 * @param line 当前行原文。
 * @param index 当前扫描下标。
 * @param emphasisStack 当前行尚未闭合的强调符栈（`*` / `**`）。
 * @returns 改写结果；当前位置不是需要处理的裸 URL 时返回 null。
 */
function tryRewriteUrl(
  line: string,
  index: number,
  emphasisStack: string[],
): RewrittenUrl | null {
  const rest = line.slice(index);
  const isHttps = rest.startsWith("https://");
  const isHttp = rest.startsWith("http://");
  const isWww = rest.startsWith("www.");
  if (!isHttps && !isHttp && !isWww) return null;
  if (!isUrlStartBoundary(line, index)) return null;

  // 扫描 URL 直到空白 / 尖括号 / 非 ASCII 标点（中文句号、逗号、括号等）。
  let end = index;
  while (end < line.length) {
    const char = String.fromCodePoint(line.codePointAt(end) ?? 0);
    if (/\s/u.test(char) || char === "<" || char === ">" || isPunctuation(char) && char.codePointAt(0)! > 0x7f) {
      break;
    }
    end += char.length;
  }

  let raw = line.slice(index, end);
  if (raw.length <= (isWww ? 4 : isHttp && !isHttps ? 7 : 8)) return null;

  // 按 CommonMark/GFM 规则剥掉尾部的 ASCII 句读；之后原样放回（不进链接）。
  const initialStrip = stripAsciiTrail(raw);
  raw = initialStrip.base;
  let tail = initialStrip.tail;
  if (raw === "" || raw.length <= (isWww ? 4 : isHttps ? 8 : 7)) return null;

  // 检查末尾是否带着被 GFM 吞掉的强调闭合符；只有前面存在匹配的未闭合开启符时才还原。
  let closingMarker = "";
  let closingRest = "";
  const top = emphasisStack[emphasisStack.length - 1];
  if (
    top === "**" &&
    raw.lastIndexOf("**") > raw.indexOf("://") + 2
  ) {
    const markerIndex = raw.lastIndexOf("**");
    const base = raw.slice(0, markerIndex);
    if (base.startsWith("http") || base.startsWith("www.")) {
      closingMarker = "**";
      closingRest = raw.slice(markerIndex + 2);
      raw = base;
    }
  } else if (top === "*" && raw.lastIndexOf("*") > raw.indexOf(":")) {
    // 单星号：避开 `://` 内的前缀检查，且不能误把 `**` 拆开。
    const markerIndex = raw.lastIndexOf("*");
    const base = raw.slice(0, markerIndex);
    if (!base.includes("**") && (base.startsWith("http") || base.startsWith("www."))) {
      closingMarker = "*";
      closingRest = raw.slice(markerIndex + 1);
      raw = base;
    }
  }
  let beforeMarker = "";
  if (closingMarker !== "") {
    emphasisStack.pop();
    // 闭合符之前可能还有被吞进来的句读（`**见 https://x.com.**` / `**https://x.com/a)**`）：
    // 再剥一次 base 尾部，并把剥离字符放回闭合符**之前**（保持源码顺序）。
    const baseStrip = stripAsciiTrail(raw);
    raw = baseStrip.base;
    beforeMarker = baseStrip.tail;
  }

  // http(s) 用 CommonMark 自动链接 `<url>`；www 用显式 markdown 链接以保留显示文本。
  const link = isWww
    ? `[${raw}](http://${raw})`
    : `<${raw}>`;
  // CommonMark 的强调闭合符后若紧跟字母 / 数字（如 `**url**v2`），`**` 不会被识别为
  // 闭合符；插入零宽 FEFF 让闭合符成立（视觉无变化，仅在极少数无空白场景生效）。
  const separator =
    closingMarker !== "" && closingRest !== "" && /^[\p{L}\p{N}]/u.test(closingRest)
      ? "\uFEFF"
      : "";
  return {
    text: `${link}${beforeMarker}${closingMarker}${separator}${closingRest}${tail}`,
    rawLength: end - index,
  };
}

/**
 * 把一行 Markdown 里的裸 URL 改写成标准链接（跳过代码 / HTML / 链接）。
 *
 * @param line 单行 Markdown（不含行尾换行）。
 * @returns 改写后的行。
 */
function transformLine(line: string): string {
  let output = "";
  let index = 0;
  let bracketDepth = 0;
  /** 当前行尚未闭合的强调符号栈；用于判断 URL 末尾的 `**` / `*` 是否是闭合符。 */
  const emphasisStack: string[] = [];

  while (index < line.length) {
    const char = line[index] ?? "";

    // 反斜杠转义：原样复制下一个字符，不参与任何识别。
    if (char === "\\") {
      output += line.slice(index, index + 2);
      index += 2;
      continue;
    }

    // 行内代码：成对的相同长度反引号区间整体跳过。
    if (char === "`") {
      let runEnd = index;
      while (line[runEnd] === "`") runEnd += 1;
      const run = line.slice(index, runEnd);
      const close = line.indexOf(run, runEnd);
      if (close !== -1) {
        output += line.slice(index, close + run.length);
        index = close + run.length;
        continue;
      }
      output += run;
      index = runEnd;
      continue;
    }

    // `<...>`：只跳过合法 HTML 标签 / 注释 / `<scheme:...>` 自动链接；
    // 普通比较文本 `a < b ... >` 不能整段跳过（否则其中的 URL 得不到修复）。
    if (char === "<") {
      const restLine = line.slice(index);
      const tagMatch =
        /^<\/?[A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z_:][\w:.-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>/u.exec(
          restLine,
        ) ??
        /^<!--[\s\S]*?-->/u.exec(restLine) ??
        /^<[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*>/u.exec(restLine);
      if (tagMatch) {
        output += tagMatch[0];
        index += tagMatch[0].length;
        continue;
      }
    }

    // 方括号：记录嵌套深度；不转换链接标签内部的裸 URL。
    if (char === "[") {
      bracketDepth += 1;
      output += char;
      index += 1;
      continue;
    }
    if (char === "]") {
      bracketDepth = Math.max(0, bracketDepth - 1);
      output += char;
      index += 1;
      continue;
    }

    // URL：跳过链接目标 `](url)` 与方括号内部。
    if (bracketDepth === 0 && !/\]\(\s*$/u.test(line.slice(0, index))) {
      const rewritten = tryRewriteUrl(line, index, emphasisStack);
      if (rewritten) {
        output += rewritten.text;
        index += rewritten.rawLength;
        continue;
      }
    }

    // 强调符号：按 CommonMark 左右定界规则维护未闭合栈，供 URL 尾部闭合符判定。
    if (char === "*" && (line[index - 1] ?? "") !== "*") {
      const runLength = line.startsWith("**", index) ? 2 : 1;
      const marker = runLength === 2 ? "**" : "*";
      const prev = line[index - 1];
      const next = line[index + runLength];
      const prevIsSpace = prev === undefined || /\s/u.test(prev);
      const nextIsSpace = next === undefined || /\s/u.test(next);
      const prevIsPunct = prev !== undefined && isPunctuation(prev);
      const nextIsPunct = next !== undefined && isPunctuation(next);
      const intraword =
        marker === "*" && isAsciiWord(prev) && isAsciiWord(next);
      const leftFlanking =
        !intraword &&
        !nextIsSpace &&
        (!nextIsPunct || prevIsSpace || prevIsPunct);
      const rightFlanking =
        !intraword &&
        !prevIsSpace &&
        (!prevIsPunct || nextIsSpace || nextIsPunct);
      if (rightFlanking && emphasisStack[emphasisStack.length - 1] === marker) {
        emphasisStack.pop();
      } else if (leftFlanking) {
        emphasisStack.push(marker);
      }
      output += line.slice(index, index + runLength);
      index += runLength;
      continue;
    }

    output += char;
    index += 1;
  }

  return output;
}

/**
 * 预处理 Markdown：把裸 URL 改写为显式链接，规避 GFM 自动链接的标点 / 星号吞噬 bug。
 *
 * @param source Markdown 原文。
 * @returns 预处理后的 Markdown（可直接交给 react-markdown + remark-gfm）。
 */
export function normalizeGfmAutolinks(source: string): string {
  if (!source.includes("://") && !source.includes("www.")) return source;

  const lines = source.split("\n");
  const output: string[] = [];
  /** 当前处于哪个围栏代码块（``` 或 ~~~ 及其长度）；不在代码块时为 null。 */
  let fence: { char: string; length: number } | null = null;

  for (const rawLine of lines) {
    const hasCr = rawLine.endsWith("\r");
    const line = hasCr ? rawLine.slice(0, -1) : rawLine;
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/u.exec(line);

    if (fence !== null) {
      output.push(rawLine);
      // CommonMark：关闭围栏后只能有空白，` ```js ` 这类带 info 的行属于代码块内容。
      const closeMatch = /^\s{0,3}(`{3,}|~{3,})\s*$/u.exec(line);
      if (
        closeMatch &&
        closeMatch[1] &&
        closeMatch[1][0] === fence.char &&
        closeMatch[1].length >= fence.length
      ) {
        fence = null;
      }
      continue;
    }
    if (fenceMatch && fenceMatch[1]) {
      fence = { char: fenceMatch[1][0] ?? "`", length: fenceMatch[1].length };
      output.push(rawLine);
      continue;
    }
    // 引用定义行 `[id]: url` 不做自动链接改写。
    if (/^\s{0,3}\[[^\]]+\]:/u.test(line)) {
      output.push(rawLine);
      continue;
    }
    // 缩进代码块（4 空格 / Tab）：整体保留，不改写其中的 URL。
    if (/^(?: {4}|\t)/u.test(line)) {
      output.push(rawLine);
      continue;
    }

    const transformed = transformLine(line);
    output.push(hasCr ? `${transformed}\r` : transformed);
  }

  return output.join("\n");
}
