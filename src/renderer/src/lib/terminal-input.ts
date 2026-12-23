/**
 * 内嵌终端的键盘 / 粘贴输入分片（AGENTS.md §7.15）。
 *
 * xterm 的一次粘贴可能超过主进程单条 IPC 的写入上限（1MB）。主进程仍保留
 * 上限校验，渲染层先在发送前按安全长度切片，内容不丢失；切片不能劈开
 * UTF-16 代理对（emoji）或 CRLF 换行。
 */

/** 渲染层每次 IPC 写入的最大 UTF-16 码元数（远低于主进程 1MB 上限）。 */
export const TERMINAL_INPUT_CHUNK_CHARS = 64 * 1024;

/** 判断码元是否高代理（D800–DBFF）。 */
function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

/** 判断码元是否低代理（DC00–DFFF）。 */
function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/**
 * 把一次终端输入切成若干不超过 `chunkChars` 的片段。
 *
 * @param data xterm `onData` 给出的字符串。
 * @param chunkChars 单片最大 UTF-16 码元数（至少 2）。
 * @returns 按原顺序可直接写入 PTY 的片段。
 */
export function splitTerminalInput(
  data: string,
  chunkChars: number = TERMINAL_INPUT_CHUNK_CHARS,
): string[] {
  if (data === "") return [];
  const limit = Math.max(2, Math.floor(chunkChars));
  if (data.length <= limit) return [data];

  const chunks: string[] = [];
  let start = 0;
  while (start < data.length) {
    let end = Math.min(start + limit, data.length);
    if (end < data.length) {
      // 不劈开代理对：若切片末尾是高代理且下一码元是低代理，退一位。
      if (
        isHighSurrogate(data.charCodeAt(end - 1)) &&
        isLowSurrogate(data.charCodeAt(end))
      ) {
        end -= 1;
      } else if (data.charCodeAt(end - 1) === 0x0d && data.charCodeAt(end) === 0x0a) {
        // 不把 CRLF 拆到两次写入里。
        end -= 1;
      }
      if (end <= start) end = Math.min(start + limit, data.length);
    }
    chunks.push(data.slice(start, end));
    start = end;
  }
  return chunks;
}
