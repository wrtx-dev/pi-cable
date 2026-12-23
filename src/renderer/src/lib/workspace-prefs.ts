/**
 * 侧边栏工作区折叠状态的纯逻辑（AGENTS.md §7.7）。
 *
 * 当前 workspace 分组默认展开，但用户可以像其它分组一样点击收起；
 * 其余分组默认折叠，只有手动展开过的才展开（展开集合持久化到 localStorage）。
 * 状态键按「主机 + 路径」区分，避免不同机器上的同名路径互相影响。
 */

/** 折叠状态集合对。 */
export interface WorkspaceGroupPrefs {
  /** 非当前分组里手动展开过的键集合（持久化）。 */
  expanded: Set<string>;
  /** 当前分组里被用户手动收起的键集合（仅本次运行内记忆）。 */
  collapsedCurrent: Set<string>;
}

/**
 * 生成带主机作用域的折叠状态键（本机保持纯路径，兼容既有 localStorage）。
 *
 * @param host 远程主机别名；本机为 undefined。
 * @param key workspace 路径键。
 * @returns 稳定的状态键。
 */
export function workspaceScopeKey(host: string | undefined, key: string): string {
  return host ? `${host}\u0000${key}` : key;
}

/**
 * 判断某个工作区分组是否展开。
 *
 * @param key 带主机作用域的状态键。
 * @param isCurrent 是否为当前会话所在分组。
 * @param expanded 非当前分组里手动展开过的键集合。
 * @param collapsedCurrent 当前分组中被用户手动收起的键集合。
 * @returns 是否展开。
 */
export function isWorkspaceGroupOpen(
  key: string,
  isCurrent: boolean,
  expanded: ReadonlySet<string>,
  collapsedCurrent: ReadonlySet<string>,
): boolean {
  if (isCurrent) return !collapsedCurrent.has(key);
  return expanded.has(key);
}

/**
 * 切换集合里的某个键（返回新 Set，不修改入参）。
 *
 * @param source 旧集合。
 * @param key 要切换的键。
 * @returns 新集合。
 */
export function toggleSetKey(source: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(source);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

/**
 * 切换分组折叠状态：同步维护两个集合，避免同一 key 同时处于「展开」与「收起」。
 *
 * - 当前分组：切换 `collapsedCurrent`，并从 `expanded` 移除该 key（收起当前组后切走，
 *   不应因旧的展开记录又自动打开；重新展开当前组则保持干净）。
 * - 非当前分组：切换 `expanded`，并从 `collapsedCurrent` 移除该 key（手动展开后
 *   切换为当前分组时应保持展开）。
 *
 * @param key 带主机作用域的状态键。
 * @param isCurrent 是否当前分组。
 * @param prefs 旧状态。
 * @returns 新状态（不修改入参）。
 */
export function toggleWorkspaceGroupState(
  key: string,
  isCurrent: boolean,
  prefs: WorkspaceGroupPrefs,
): WorkspaceGroupPrefs {
  if (isCurrent) {
    const collapsedCurrent = toggleSetKey(prefs.collapsedCurrent, key);
    const expanded = new Set(prefs.expanded);
    expanded.delete(key);
    return { expanded, collapsedCurrent };
  }
  const expanded = toggleSetKey(prefs.expanded, key);
  const collapsedCurrent = new Set(prefs.collapsedCurrent);
  collapsedCurrent.delete(key);
  return { expanded, collapsedCurrent };
}

/**
 * 强制展开某个当前分组（新会话占位出现时用，避免占位被折叠隐藏）。
 *
 * @param key 带主机作用域的状态键。
 * @param prefs 旧状态。
 * @returns 未收起时返回原对象；否则返回移除该键后的新状态。
 */
export function expandWorkspaceGroupState(
  key: string,
  prefs: WorkspaceGroupPrefs,
): WorkspaceGroupPrefs {
  if (!prefs.collapsedCurrent.has(key)) return prefs;
  const collapsedCurrent = new Set(prefs.collapsedCurrent);
  collapsedCurrent.delete(key);
  return { ...prefs, collapsedCurrent };
}

/**
 * 显式定位（tab 激活 / 侧栏 reveal，§7.16）时强制展开目标分组。
 *
 * 与 `expandWorkspaceGroupState` 只处理「当前分组被收起」不同：
 * - 从 `collapsedCurrent` 移除该键（当前分组）
 * - 同时加入 `expanded`（目标组尚非 current 时的兜底，例如远程列表还没回来）
 * - 未变化时返回原对象，避免 effect 循环重渲染
 *
 * @param key 带主机作用域的状态键。
 * @param prefs 旧状态。
 * @returns 新状态（不修改入参）。
 */
export function revealWorkspaceGroupState(
  key: string,
  prefs: WorkspaceGroupPrefs,
): WorkspaceGroupPrefs {
  const wasExpanded = prefs.expanded.has(key);
  const wasCollapsedCurrent = prefs.collapsedCurrent.has(key);
  if (wasExpanded && !wasCollapsedCurrent) return prefs;
  const expanded = new Set(prefs.expanded);
  expanded.add(key);
  const collapsedCurrent = new Set(prefs.collapsedCurrent);
  collapsedCurrent.delete(key);
  return { expanded, collapsedCurrent };
}
