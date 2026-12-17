/**
 * 工具增量快照的节流（AGENTS.md §6.2、§7.9）。
 *
 * Pi 的 `tool_execution_update` 携带的是**累计快照**：一条 `npm run build` 可能推 100 次，
 * 每次都是「到目前为止的全部输出」。主进程每收到一次都要 `JSON.parse` 整行 ——
 * 10MB 的输出按 100 次推，累计要解析约 500MB JSON（实测 ~850ms），而这 99% 的时间
 * 只是为了让界面把进度条式地刷几遍。
 *
 * 因此这里在 **JSON.parse 之前**就按时间窗口丢掉多余的中间快照：最终结果由
 * `tool_execution_end` 携带（完整内容），所以不会丢失任何数据。
 *
 * 只对「行首就是这个类型」的整行生效：Pi 目前把 `type` 放在第一个键，若哪天改了键序，
 * 这里只是失去优化、退回逐条解析，不会丢事件。
 */

/** 判定函数：返回 false 表示这一行可以跳过解析。 */
export type RecordFilter = (line: string, now?: number) => boolean;

/** 工具增量快照的默认最小转发间隔（毫秒）。 */
export const TOOL_UPDATE_MIN_INTERVAL_MS = 100;

/**
 * 创建一个「按时间窗口丢弃中间工具快照」的过滤器。
 *
 * @param minIntervalMs 两次转发之间的最小间隔。
 * @returns 过滤器：`true` 表示继续解析，`false` 表示跳过。
 */
export function createToolUpdateThrottle(minIntervalMs = TOOL_UPDATE_MIN_INTERVAL_MS): RecordFilter {
  let lastForwardedAt = 0;

  return (line: string, now = Date.now()): boolean => {
    // 只处理能被前缀匹配的行；其它记录（文本增量、响应、事件）一律照常解析。
    if (!line.startsWith('{"type":"tool_execution_update"')) return true;
    if (now - lastForwardedAt < minIntervalMs) return false;
    lastForwardedAt = now;
    return true;
  };
}
