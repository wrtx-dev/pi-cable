/**
 * 图片占位标记（AGENTS.md §7.3、§18.3）。
 *
 * 工具结果与历史消息里可能带图片块，而界面只拿得到「被裁剪后的文本 + 缩略图引用」。
 * 为了让「这里有张图」这件事在文本里也有个位置，归并器会写一行**语言无关**的标记：
 *
 * ```
 * [[image image/png 204800]]
 * ```
 *
 * 为什么不用中文占位（`[图片 …]`）：
 * - 界面语言可切换，写死中文会在英文界面里露馅（§18.3）；
 * - 之前工具卡片靠中文正则过滤占位行，一旦把占位文案本地化，正则就静默失效。
 *
 * 现在归并器只产出标记，**文案由渲染层按当前语言生成**，过滤也按标记结构判断。
 */

/** 标记的匹配规则：`[[image <mime> <base64 字符数>]]`。 */
export const IMAGE_MARKER_PATTERN = /\[\[image (\S+) (\d+)\]\]/gu;

/**
 * 生成一行图片标记。
 *
 * @param mimeType 图片 MIME 类型。
 * @param base64Chars 被清空的 base64 字符数（用于估算大小）。
 * @returns 标记文本（不含换行）。
 */
export function buildImageMarker(mimeType: string, base64Chars: number): string {
  return `[[image ${mimeType} ${base64Chars}]]`;
}

/**
 * 判断某一行是否「只有图片标记」。
 *
 * 工具卡片在有缩略图时会丢掉这些行，避免缩略图上方多出一行占位。
 *
 * @param line 单行文本。
 * @returns 整行就是一个标记时返回 true。
 */
export function isImageMarkerLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.startsWith("[[image ")) return false;
  const match = new RegExp(`^${IMAGE_MARKER_PATTERN.source}$`, "u").exec(trimmed);
  return match !== null;
}

/**
 * 把文本里的图片标记替换成可读文案（按当前语言）。
 *
 * @param text 原始文本。
 * @param format 生成占位文案的回调，参数为 MIME 类型与估算字节数。
 * @returns 替换后的文本。
 */
export function replaceImageMarkers(
  text: string,
  format: (mimeType: string, bytes: number) => string,
): string {
  return text.replace(IMAGE_MARKER_PATTERN, (_match, mimeType: string, chars: string) => {
    // base64 每 4 个字符约 3 字节，取整到 KB 够用。
    const bytes = Math.round((Number(chars) * 3) / 4);
    return format(mimeType, bytes);
  });
}

/**
 * 把标记替换成当前语言的占位文案。
 *
 * `t` 由调用方注入（组件里是 `useSettings().t`，主进程侧不会用到这个函数），
 * 这样 lib 不必依赖 React，也避免在字典之外再写一遍文案。
 *
 * @param text 原始文本。
 * @param t 翻译函数。
 * @returns 可直接展示的文本。
 */
export function imageMarkerText(
  text: string,
  t: (key: "chat.imageMarker", params: { mime: string; kb: number }) => string,
): string {
  return replaceImageMarkers(text, (mime, bytes) =>
    t("chat.imageMarker", { mime, kb: Math.max(1, Math.round(bytes / 1024)) }),
  );
}

/**
 * 丢掉「只有图片标记」的行。
 *
 * @param text 原始文本。
 * @returns 过滤后的文本。
 */
export function dropImageMarkerLines(text: string): string {
  return text
    .split("\n")
    .filter((line) => !isImageMarkerLine(line))
    .join("\n");
}
