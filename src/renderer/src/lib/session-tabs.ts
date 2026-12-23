/**
 * 会话 tab 的纯逻辑（AGENTS.md §7.16）。
 *
 * Tab 代表「用户打开的会话元数据」，与 pi 子进程生命周期解耦：
 * 空闲运行时会被回收（§7.12），但已落盘的 tab 保留为 detached，点击时再 ensure。
 * 本模块不碰 React / IPC，所有状态转移都是纯函数，便于单测。
 */

import type { RuntimeInfo } from "@shared/types";
import { baseName } from "./utils";

/** 一个已打开的会话 tab。 */
export interface SessionTab {
  /** 稳定 tab id（渲染层会话级唯一，如 `tab-1`）。 */
  id: string;
  /** 远程主机别名；本机为 undefined。 */
  host?: string;
  /** 工作目录绝对路径（本地或远端）。 */
  workspace: string;
  /** 已落盘的会话文件；未落盘新会话为 undefined。 */
  sessionFile?: string;
  /** 当前绑定的存活运行时 id；被回收 / 关闭后为 undefined（detached）。 */
  runtimeId?: string;
  /** 运行时提供的标题兜底（会话列表摘要优先）。 */
  title?: string;
}

/** tab 绑定的目标（用于 ensure / reveal）。 */
export interface SessionTabTarget {
  host?: string;
  workspace: string;
  sessionFile?: string;
}

/**
 * 判断两个会话文件是否指向同一会话。
 *
 * 完整路径优先；符号链接会让同一文件出现 `/tmp` 与 `/private/tmp` 两种写法，
 * 因此文件名（含唯一 uuid）相同也视为同一会话（与侧边栏圆点匹配同口径）。
 *
 * @param left 路径 A。
 * @param right 路径 B。
 * @returns 指向同一会话时 true。
 */
export function sameSessionFile(left: string | undefined, right: string | undefined): boolean {
  if (!left || !right) return false;
  if (left === right) return true;
  return baseName(left) === baseName(right);
}

/**
 * 判断 tab 是否匹配给定主机 + 会话文件。
 *
 * @param tab tab。
 * @param host 主机（本机 undefined）。
 * @param sessionFile 会话文件。
 * @returns 匹配时 true。
 */
export function tabMatchesSession(
  tab: SessionTab,
  host: string | undefined,
  sessionFile: string | undefined,
): boolean {
  if (!sessionFile) return false;
  return (tab.host ?? undefined) === (host ?? undefined) && sameSessionFile(tab.sessionFile, sessionFile);
}

/**
 * 从 tab 构造 ensure / reveal 目标。
 *
 * @param tab tab。
 * @returns RuntimeTarget 需要的字段（不带未定义 host）。
 */
export function tabTarget(tab: SessionTab): SessionTabTarget {
  return {
    ...(tab.host !== undefined ? { host: tab.host } : {}),
    workspace: tab.workspace,
    ...(tab.sessionFile !== undefined ? { sessionFile: tab.sessionFile } : {}),
  };
}

/**
 * 找出关闭某个 tab 后应切换到的相邻 tab（优先右侧，否则左侧）。
 *
 * @param tabs 当前有序 tab 列表。
 * @param closingId 正在关闭的 tab id。
 * @returns 相邻 tab id；没有其他 tab 时 undefined。
 */
export function nextTabAfterClose(
  tabs: readonly SessionTab[],
  closingId: string,
): string | undefined {
  const index = tabs.findIndex((tab) => tab.id === closingId);
  if (index === -1) return undefined;
  return tabs[index + 1]?.id ?? tabs[index - 1]?.id;
}

/**
 * 把运行时列表同步到 tab 列表（纯函数）。
 *
 * 规则：
 * - 先按 `runtimeId` 绑定；再按 `host + sessionFile` 认领已存在的 detached tab（重新打开）；
 * - 运行时新建 → 新建 tab 并绑定；
 * - 运行时从「未落盘新会话」变成已落盘（无 sessionFile → 有）→ 原地更新同一 tab；
 * - 已落盘 tab 对应的运行时换了另一个 sessionFile（fork / clone / `/new` / switch_session）
 *   → 旧 tab 解绑保留为 detached，新会话建新 tab；
 * - 运行时消失：已落盘 tab 解绑保留；未落盘且不再绑定的新会话 tab 移除；
 * - 没有任何变化时返回原数组引用，避免无意义的 re-render。
 *
 * @param tabs 旧 tab 列表。
 * @param runtimes 当前运行时列表。
 * @param createId 生成新 tab id 的工厂（调用方维护递增序号）。
 * @returns 新 tab 列表（可能为原引用）。
 */
export function syncTabsWithRuntimes(
  tabs: readonly SessionTab[],
  runtimes: readonly RuntimeInfo[],
  createId: () => string,
): SessionTab[] {
  const next = tabs.map((tab) => ({ ...tab }));
  let changed = false;
  /** 已被某个运行时认领的 tab 索引。 */
  const claimed = new Set<number>();

  /**
   * 按运行时查找可认领的 tab 索引。
   *
   * @param runtime 运行时。
   * @returns tab 索引；找不到为 -1。
   */
  const findTabIndex = (runtime: RuntimeInfo): number => {
    const byRuntime = next.findIndex(
      (tab, index) => tab.runtimeId === runtime.id && !claimed.has(index),
    );
    if (byRuntime !== -1) return byRuntime;
    if (!runtime.sessionFile) return -1;
    return next.findIndex(
      (tab, index) =>
        !claimed.has(index) && tabMatchesSession(tab, runtime.host, runtime.sessionFile),
    );
  };

  for (const runtime of runtimes) {
    let index = findTabIndex(runtime);
    if (index === -1) {
      next.push({
        id: createId(),
        ...(runtime.host !== undefined ? { host: runtime.host } : {}),
        workspace: runtime.workspace,
        ...(runtime.sessionFile !== undefined ? { sessionFile: runtime.sessionFile } : {}),
        runtimeId: runtime.id,
        ...(runtime.title !== undefined ? { title: runtime.title } : {}),
      });
      claimed.add(next.length - 1);
      changed = true;
      continue;
    }

    const tab = next[index] as SessionTab;
    claimed.add(index);

    // 同一个运行时从已落盘会话切到另一个会话（fork / clone / new / switch_session，
    // 包含 new_session 把 sessionFile 清空为未落盘新会话）：
    // 旧 tab 解绑保留为 detached，新会话另建一个 tab。
    const switchedSession =
      tab.sessionFile !== undefined &&
      (runtime.sessionFile === undefined || !sameSessionFile(tab.sessionFile, runtime.sessionFile));
    if (switchedSession) {
      if (tab.runtimeId !== undefined) {
        delete tab.runtimeId;
        changed = true;
      }
      next.push({
        id: createId(),
        ...(runtime.host !== undefined ? { host: runtime.host } : {}),
        workspace: runtime.workspace,
        ...(runtime.sessionFile !== undefined ? { sessionFile: runtime.sessionFile } : {}),
        runtimeId: runtime.id,
        ...(runtime.title !== undefined ? { title: runtime.title } : {}),
      });
      claimed.add(next.length - 1);
      changed = true;
      continue;
    }

    // 原地绑定 / 更新（含未落盘新会话首次落盘）。
    if (tab.runtimeId !== runtime.id) {
      tab.runtimeId = runtime.id;
      changed = true;
    }
    if (runtime.workspace !== tab.workspace) {
      tab.workspace = runtime.workspace;
      changed = true;
    }
    if ((tab.host ?? undefined) !== (runtime.host ?? undefined)) {
      if (runtime.host === undefined) delete tab.host;
      else tab.host = runtime.host;
      changed = true;
    }
    if (runtime.sessionFile !== undefined && runtime.sessionFile !== tab.sessionFile) {
      tab.sessionFile = runtime.sessionFile;
      changed = true;
    }
    if (runtime.title !== undefined && runtime.title !== tab.title) {
      tab.title = runtime.title;
      changed = true;
    }
  }

  // 运行时不存在的 tab：解绑；未落盘且无绑定的新会话无法恢复，直接移除。
  const liveRuntimeIds = new Set(runtimes.map((runtime) => runtime.id));
  const result: SessionTab[] = [];
  for (let index = 0; index < next.length; index += 1) {
    const tab = next[index] as SessionTab;
    if (!claimed.has(index)) {
      if (tab.runtimeId !== undefined && !liveRuntimeIds.has(tab.runtimeId)) {
        delete tab.runtimeId;
        changed = true;
      }
      if (tab.sessionFile === undefined && tab.runtimeId === undefined) {
        changed = true;
        continue;
      }
    }
    result.push(tab);
  }

  return changed ? result : (tabs as SessionTab[]);
}
