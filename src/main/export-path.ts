/**
 * 会话导出的默认文件名（AGENTS.md §7.13，对齐 TUI 的 `/export [path]`）。
 *
 * 保存对话框需要给一个默认名：用会话名（没有就用 `session`）+ 时间戳。
 * 会话名来自用户输入，可能包含 `/`、`:`、`\` 这类在某个平台上非法的字符，
 * 因此这里统一清洗 —— 写错了会让保存对话框在 Windows 上直接报错。
 */

/** 文件名里不允许出现的字符（三大平台的并集），替换为 `-`。 */
const ILLEGAL = /[\\/:*?"<>|\u0000-\u001f]/gu;

/**
 * 生成默认的导出文件名（不含扩展名）。
 *
 * @param sessionName 会话名（可空）。
 * @param now 当前时间（测试注入）。
 * @returns 形如 `需求细化-20261202-1930`；会话名缺失时为 `session-…`。
 */
export function defaultExportName(sessionName: string | undefined, now: Date): string {
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("");
  // 精确到秒：同一分钟内导出两次会拿到同一个默认名，叠上「覆盖确认」很烦人。
  const clock = [
    String(now.getHours()).padStart(2, "0"),
    String(now.getMinutes()).padStart(2, "0"),
    String(now.getSeconds()).padStart(2, "0"),
  ].join("");

  const base = (sessionName ?? "").trim().replace(ILLEGAL, "-").replace(/\s+/gu, " ");
  // 名字可能整段都是非法字符（例如 `///`）：去掉首尾的分隔符后仍为空则退回通用前缀，
  // 否则会得到 `----20261202-1930` 这种既难读又像出错的文件名。
  const head = base.replace(/^[-. ]+|[-. ]+$/gu, "");
  // 用 `Array.from` 而不是 `slice`：按 UTF-16 码元切会劈开 emoji 的代理对，
  // 文件名里留下一个孤立代理项（部分平台直接拒绝该名字）。
  const name = head === "" ? "session" : Array.from(head).slice(0, 60).join("");
  return `${name}-${stamp}-${clock}`;
}
