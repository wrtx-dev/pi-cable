/**
 * 机器分区的展开偏好（AGENTS.md §7.7）。
 *
 * 抽成独立模块的原因：**启动时是否需要连接某台主机**由这份偏好决定，
 * 而它原本只存在于 `Sidebar` 内部 —— 欢迎页阶段侧栏尚未挂载，
 * 于是「上次展开着」的远程分区在启动后既不连接、也没有提示（实测缺陷）。
 *
 * 存的是**已展开**集合：默认只展开本机，远程分区默认折叠。
 */

/** localStorage 键（避开旧版本可能存过的折叠集合语义）。 */
export const MACHINE_EXPANDED_KEY = "pi-gui-machine-expanded";

/**
 * 读取已展开的机器集合，并保证**本机默认展开**。
 *
 * @returns 机器键集合（主机别名或 `local`）；损坏时回退到只展开本机。
 */
export function readExpandedMachines(): Set<string> {
  try {
    const raw = localStorage.getItem(MACHINE_EXPANDED_KEY);
    // 没有存过时才默认展开本机；存过就必须照存值来，
    // 否则用户折叠本机后一刷新又变展开（评审发现过）。
    if (raw === null) return new Set<string>(["local"]);
    const parsed = JSON.parse(raw) as unknown;
    const stored = Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
    return new Set<string>(stored);
  } catch {
    return new Set(["local"]);
  }
}

/**
 * 保存已展开的机器集合。
 *
 * @param expanded 需要展开的机器键。
 */
export function saveExpandedMachines(expanded: Set<string>): void {
  try {
    localStorage.setItem(MACHINE_EXPANDED_KEY, JSON.stringify([...expanded]));
  } catch {
    // 存储不可用时静默：折叠偏好丢掉不影响功能。
  }
}
