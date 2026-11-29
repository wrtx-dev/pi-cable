/**
 * 会话列表的 Workspace 分组（AGENTS.md §7.7）。
 *
 * 纯函数，不触及 React 与 IPC：输入会话摘要列表与当前会话，输出分组。
 * Pi 本身按 `cwd` 分目录存会话，所以「项目」就是分组键。
 */

import type { SessionSummary } from "@shared/types";

/** 空 cwd 的分组展示名占位；界面层会替换为本地化文案。 */
export const UNKNOWN_WORKSPACE = "__unknown_workspace__";

/** 一个 workspace 分组。 */
export interface WorkspaceGroup {
  /** 分组键：workspace 绝对路径。 */
  key: string;
  /** 展示名：末段目录名（家目录显示 `~`，重名时补充父级）。 */
  label: string;
  /** 完整路径，用于悬停提示与复制。 */
  fullPath: string;
  /** 组内会话，按时间倒序。 */
  sessions: SessionSummary[];
  /** 组内最新会话的时间戳，用于组间排序。 */
  latestAt: string;
  /** 该组是否包含当前活动会话。 */
  isCurrent: boolean;
}

/**
 * 把路径中的家目录前缀缩写为 `~`。
 *
 * @param path 绝对路径。
 * @param home 家目录；未传时不做缩写。
 * @returns 缩写后的路径。
 */
export function tildePath(path: string, home?: string): string {
  if (!home || home === "/") return path;
  if (path === home) return "~";
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

/**
 * 取路径末段作为展示名。
 *
 * @param path 绝对路径。
 * @returns 末段目录名；根路径返回 `/`。
 */
function baseNameOf(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  if (trimmed === "") return "/";
  const index = trimmed.lastIndexOf("/");
  return index === -1 ? trimmed : trimmed.slice(index + 1);
}

/**
 * 判断路径是否在给定目录之下（含相等）。
 *
 * @param path 待判断路径。
 * @param directory 目录路径。
 * @returns 在目录内时返回 true。
 */
function isUnder(path: string, directory: string): boolean {
  const normalized = directory.replace(/\/+$/, "");
  return path === normalized || path.startsWith(`${normalized}/`);
}

/**
 * 把会话按 workspace 分组并排序。
 *
 * 排序规则（§7.7）：
 * 1. 当前 workspace 置顶；
 * 2. 其余按组内最新会话时间倒序；
 * 3. 组内按会话时间倒序。
 *
 * @param sessions 会话摘要列表。
 * @param currentSessionFile 当前会话文件路径，用于标记 `isCurrent`。
 * @param homeDir 家目录，用于路径缩写与 `~` 展示；未知时传 undefined。
 * @param activeWorkspace 当前生效的工作目录。新会话刚创建、尚未出现在列表里时，
 *   用它保证对应分组仍然置顶并展开，否则用户会觉得"我的项目不见了"。
 * @returns 分组列表。
 */
export function groupByWorkspace(
  sessions: SessionSummary[],
  currentSessionFile: string | undefined,
  homeDir?: string,
  activeWorkspace?: string,
): WorkspaceGroup[] {
  // 先按 cwd 聚拢；Map 保留首次出现的顺序，后续再整体排序。
  const buckets = new Map<string, SessionSummary[]>();

  for (const session of sessions) {
    // cwd 缺失的会话归入一个显式的「未知 workspace」桶，
    // 避免它们被静默丢弃（用户至少还能看到并切换）。
    const key = session.cwd || "";
    const bucket = buckets.get(key);
    if (bucket) bucket.push(session);
    else buckets.set(key, [session]);
  }

  const groups: WorkspaceGroup[] = [];

  for (const [key, bucketSessions] of buckets) {
    // 组内按时间倒序：最近的会话排在最上面。
    const sorted = [...bucketSessions].sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));

    // 两种判定：会话文件命中，或（会话尚未落盘时）路径等于当前生效 workspace。
    const fileMatches = currentSessionFile
      ? sorted.some((session) => session.path === currentSessionFile)
      : false;
    const workspaceMatches = activeWorkspace !== undefined && key === activeWorkspace;

    groups.push({
      key,
      // 文案在界面层翻译：这里只放稳定标识（§18）。
      label: key === "" ? UNKNOWN_WORKSPACE : displayName(key, homeDir),
      fullPath: key,
      sessions: sorted,
      latestAt: sorted[0]?.timestamp ?? "",
      isCurrent: fileMatches || workspaceMatches,
    });
  }

  // 当前 workspace 置顶，其余按最新时间倒序。
  groups.sort((a, b) => {
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
    if (a.latestAt !== b.latestAt) return a.latestAt < b.latestAt ? 1 : -1;
    return a.label.localeCompare(b.label, "zh-CN");
  });

  // 同名目录补充父级名，避免「两个 api 项目」无法区分。
  disambiguateLabels(groups, homeDir);

  return groups;
}

/**
 * 计算一个 workspace 的展示名。
 *
 * 家目录本身显示 `~`；其余取末段目录名。
 *
 * @param path workspace 路径。
 * @param homeDir 家目录。
 * @returns 展示名。
 */
function displayName(path: string, homeDir?: string): string {
  if (homeDir && path === homeDir) return "~";
  const name = baseNameOf(path);
  // 家目录下的直接子目录（如 ~/projects）直接显示名字，不需要额外的 ~ 前缀。
  return name || "~";
}

/**
 * 解决同名 workspace 的歧义：给冲突项补充父级目录名。
 *
 * 只在冲突时修改，避免所有分组都变成长名字。
 *
 * @param groups 分组列表，就地修改 `label`。
 * @param homeDir 家目录，用于计算相对路径。
 */
function disambiguateLabels(groups: WorkspaceGroup[], homeDir?: string): void {
  const counts = new Map<string, number>();
  for (const group of groups) {
    counts.set(group.label, (counts.get(group.label) ?? 0) + 1);
  }

  for (const group of groups) {
    if ((counts.get(group.label) ?? 0) <= 1) continue;
    if (group.key === "") continue;

    // 取「家目录相对路径」的末两段，形如 `projects/api`。
    const relative = homeDir && isUnder(group.key, homeDir)
      ? group.key.slice(homeDir.replace(/\/+$/, "").length + 1)
      : group.key.replace(/^\/+/, "");
    const segments = relative.split("/").filter(Boolean);
    const tail = segments.slice(-2).join("/");
    group.label = tail || group.label;
  }
}

/**
 * 把排序后的分组展开为「可见行」所需的数据。
 *
 * 折叠态由组件持有（持久化在 localStorage）；这里只提供便捷查询。
 *
 * @param groups 分组列表。
 * @returns 分组总数与总会话数。
 */
export function summarizeGroups(groups: WorkspaceGroup[]): {
  workspaceCount: number;
  sessionCount: number;
} {
  return {
    workspaceCount: groups.length,
    sessionCount: groups.reduce((sum, group) => sum + group.sessions.length, 0),
  };
}
