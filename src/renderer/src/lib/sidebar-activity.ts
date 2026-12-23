/**
 * 侧边栏「活动会话」的纯逻辑（AGENTS.md §7.7）。
 *
 * 多运行时并行时（本机 + 多台远程主机），侧边栏本身是「机器 → 工作区 → 会话」
 * 折叠结构：活动会话可能藏在折叠的机器分区或工作区分组里。这里提供两组纯函数：
 * - `selectActiveRuntimes`：算出顶部「活动会话」快捷面板要列哪些运行时、按什么顺序；
 * - `countRunningRuntimes`：按机器 / 工作区统计运行中的会话数，供分区标题徽标显示。
 *
 * 不碰 DOM / React，便于单测。
 */

import type { RuntimeInfo } from "@shared/types";
import { workspaceScopeKey } from "./workspace-prefs";

/**
 * 选出「活动会话」快捷面板要展示的运行时并排序。
 *
 * 规则：
 * - 只保留**正在运行（busy）**或**当前活动**的运行时；空闲的后台运行时会很快被
 *   主进程回收，列出来只会制造噪音。
 * - 排序：运行中优先；同为运行中时当前活动优先；其次保持运行时的创建顺序，避免跳动。
 * - 只有一个当前会话（未运行）时调用方通常不会显示面板（见 Sidebar 的显示条件）。
 *
 * @param runtimes 全部运行时。
 * @param activeRuntimeId 当前活动运行时 id。
 * @returns 排序后的活动会话列表。
 */
export function selectActiveRuntimes(
  runtimes: readonly RuntimeInfo[],
  activeRuntimeId: string | undefined,
): RuntimeInfo[] {
  return runtimes
    .map((runtime, index) => ({
      runtime,
      index,
      busy: runtime.busy === true,
      active: runtime.id === activeRuntimeId,
    }))
    .filter((item) => item.busy || item.active)
    .sort((left, right) => {
      if (left.busy !== right.busy) return left.busy ? -1 : 1;
      if (left.active !== right.active) return left.active ? -1 : 1;
      return left.index - right.index;
    })
    .map((item) => item.runtime);
}

/** 运行中数量统计：按机器键（`local` 或远程主机名）与工作区作用域键分别计数。 */
export interface RunningRuntimeCounts {
  /** 机器键 → 运行中会话数；本机键为 `local`。 */
  byMachine: Map<string, number>;
  /** `workspaceScopeKey(host, workspace)` → 运行中会话数。 */
  byWorkspace: Map<string, number>;
}

/**
 * 统计各机器 / 各工作区下的运行中会话数。
 *
 * 统计基于主进程的运行时列表（`RuntimeInfo`），因此**尚未落盘的新会话**
 * （`sessionFile` 缺失）也会被计入：只要它正在跑，用户就应该能在侧边栏定位到它。
 *
 * @param runtimes 全部运行时。
 * @returns 按机器键与工作区作用域键的计数。
 */
/**
 * 自动展开活动机器分区的状态转移（纯函数，便于单测）。
 *
 * 规则：仅在「活动运行时从一台机器切到另一台机器」时展开新机器；
 * - 同一台机器不重复展开（用户手动收起后不会被同机重新弹开）；
 * - 活动运行时短暂为空（保存并重启 / 后端重载）只保持上次机器键，不清空：
 *   重建后仍是同一台机器时也不会被误判成「换机器」而重新展开。
 *
 * @param previousMachineKey 上一次自动展开过的机器键。
 * @param activeMachineKey 当前活动机器键；无活动运行时为 null。
 * @returns `nextKey` 要写入的新机器键；`expand` 是否应把该机器加入展开集合。
 */
export function nextAutoExpandMachine(
  previousMachineKey: string | null,
  activeMachineKey: string | null,
): { nextKey: string | null; expand: boolean } {
  if (activeMachineKey === null) return { nextKey: previousMachineKey, expand: false };
  if (previousMachineKey === activeMachineKey) return { nextKey: previousMachineKey, expand: false };
  return { nextKey: activeMachineKey, expand: true };
}

export function countRunningRuntimes(runtimes: readonly RuntimeInfo[]): RunningRuntimeCounts {
  const byMachine = new Map<string, number>();
  const byWorkspace = new Map<string, number>();
  for (const runtime of runtimes) {
    if (runtime.busy !== true) continue;
    const machineKey = runtime.host ?? "local";
    byMachine.set(machineKey, (byMachine.get(machineKey) ?? 0) + 1);
    const workspaceKey = workspaceScopeKey(runtime.host, runtime.workspace);
    byWorkspace.set(workspaceKey, (byWorkspace.get(workspaceKey) ?? 0) + 1);
  }
  return { byMachine, byWorkspace };
}
