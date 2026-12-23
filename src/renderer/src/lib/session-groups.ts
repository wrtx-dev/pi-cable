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
  /** 组内最近一次活动时间（文件 mtime），用于组间排序。 */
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
  if (!home || home === "/" || home === "\\") return path;
  if (path === home) return "~";
  const prefix = home.endsWith("\\") || home.endsWith("/") ? home : `${home}${path.includes("\\") ? "\\" : "/"}`;
  return path.startsWith(prefix) ? `~${path.slice(home.length)}` : path;
}

/**
 * 取路径末段作为展示名。
 *
 * @param path 绝对路径。
 * @returns 末段目录名；根路径返回 `/`。
 */
function baseNameOf(path: string): string {
  const trimmed = path.replace(/[\\/]+$/u, "");
  if (trimmed === "") return "/";
  const index = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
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
  const normalized = directory.replace(/[\\/]+$/u, "");
  return path === normalized || path.startsWith(`${normalized}/`) || path.startsWith(`${normalized}\\`);
}

/**
 * 会话的排序时间：优先用「最后一次写入」时间，缺省回退到创建时间。
 *
 * @param session 会话摘要。
 * @returns 可比较的 ISO 时间串。
 */
function sortTime(session: SessionSummary): string {
  return session.updatedAt ?? session.timestamp;
}

/**
 * 取「上次活动过」的会话（`updatedAt` 优先，缺失回退 `timestamp`）。
 *
 * 欢迎页的「载入上次会话」用它：`SessionIndex.list()` 是按**创建时间**排序的，
 * 直接取第一条会拿到「最早创建的会话」，而用户想继续的是最近写过的那条。
 *
 * @param sessions 全部会话。
 * @returns 最近活动的一条；空列表返回 undefined。
 */
export function pickLatestSession(sessions: SessionSummary[]): SessionSummary | undefined {
  let latest: SessionSummary | undefined;
  for (const session of sessions) {
    if (!latest || sortTime(session) > sortTime(latest)) latest = session;
  }
  return latest;
}

/**
 * 解析本机分区可用的「当前会话」与「当前 workspace」。
 *
 * 活动运行时在远程主机时，全局的 sessionFile / workspace 都属于远端：
 * 若仍传给本机分组，`groupByWorkspace` 会在本机会话列表找不到该路径时
 * 补出一个远端 workspace 的空组并标成当前（M104 缺陷），或把本机同名会话
 * 错当成当前会话。因此远程活动时本机分区只按本机会话列表分组。
 *
 * @param activeHost 活动运行时的远程主机别名；本机运行时为 undefined。
 * @param currentSessionFile 活动运行时的当前会话文件。
 * @param activeWorkspace 活动运行时的当前 workspace。
 * @returns 仅属于本机分区的当前会话 / workspace 作用域。
 */
export function localMachineScope(
  activeHost: string | undefined,
  currentSessionFile: string | undefined,
  activeWorkspace: string | undefined,
): { currentSessionFile?: string; activeWorkspace?: string } {
  if (activeHost) return {};
  return { currentSessionFile, activeWorkspace };
}

/**
 * 把会话按 workspace 分组并排序。
 *
 * 排序规则（§7.7）：
 * 1. 组间按「组内最近活动时间」倒序；
 * 2. 组内按「最近活动时间」倒序。
 *
 * **不看「哪个会话是当前会话」**：切换会话不改变任何文件，顺序因此保持不动；
 * 用户在某个会话里发了消息后，该文件 mtime 变化，它才移到最前（§7.7）。
 *
 * @param sessions 会话摘要列表。
 * @param currentSessionFile 当前会话文件路径，用于标记 `isCurrent`。
 * @param homeDir 家目录，用于路径缩写与 `~` 展示；未知时传 undefined。
 * @param activeWorkspace 当前生效的工作目录。新会话刚创建、尚未出现在列表里时，
 *   用它标记对应分组 `isCurrent`（没有会话时按需补一个空组），
 *   否则用户会觉得"我的项目不见了"；**不改变排序**（组间始终按活动时间）。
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

  /**
   * 当前会话文件是否真的出现在列表里。
   *
   * 会话目录可被配置到别处（`--session-dir`），刚新建的会话也可能还没落盘，
   * 此时「文件匹配」永远不成立；若仍要求 `currentSessionFile === undefined`
   * 才用路径兜底，当前分组就会整组不高亮（看起来像「我不在任何项目里」）。
   */
  const fileListed = currentSessionFile
    ? sessions.some((session) => session.path === currentSessionFile)
    : false;

  for (const [key, bucketSessions] of buckets) {
    // 组内按「最近活动」倒序：刚发过消息的会话排最上面。
    const sorted = [...bucketSessions].sort((a, b) => {
      const left = sortTime(a);
      const right = sortTime(b);
      return left < right ? 1 : left > right ? -1 : 0;
    });

    // 两种判定：会话文件命中，或（会话尚未落盘时）路径等于当前生效 workspace。
    const fileMatches = currentSessionFile
      ? sorted.some((session) => session.path === currentSessionFile)
      : false;
    // 只在「当前会话文件不在列表里」时才用 workspace 兜底：否则切换运行时的
    // 那一帧，旧会话（文件匹配）与新 workspace（路径匹配）会被同时标成当前。
    const workspaceMatches =
      activeWorkspace !== undefined && !fileListed && key === activeWorkspace;

    groups.push({
      key,
      // 文案在界面层翻译：这里只放稳定标识（§18）。
      label: key === "" ? UNKNOWN_WORKSPACE : displayName(key, homeDir),
      fullPath: key,
      sessions: sorted,
      latestAt: sorted[0] ? sortTime(sorted[0]) : "",
      isCurrent: fileMatches || workspaceMatches,
    });
  }

  // 当前生效的 workspace 可能还没有任何会话（刚新建工作区 / 新建会话尚未落盘）：
  // 此时补一个空组，否则用户切过去后侧边栏里**看不到自己在哪**（§7.10 验收 3）。
  if (
    activeWorkspace !== undefined &&
    activeWorkspace !== "" &&
    !groups.some((group) => group.key === activeWorkspace)
  ) {
    groups.push({
      key: activeWorkspace,
      label: displayName(activeWorkspace, homeDir),
      fullPath: activeWorkspace,
      sessions: [],
      // 没有会话就没有活动时间：置空让它排在最后（空项目不该挤在前面）。
      latestAt: "",
      // 与 workspaceMatches 同一条件：切换运行时的那一帧旧会话文件还在，
      // 此时若也标成当前，会和旧组同时高亮（`data-current-workspace` 只能取到第一个）。
      isCurrent: !fileListed,
    });
    disambiguateLabels(groups, homeDir);
  }

  // 只按最近活动排序：把「当前」也算进去会让每次切换都重排一遍（用户明确不要）。
  groups.sort((a, b) => {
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
      ? group.key.slice(homeDir.replace(/[\\/]+$/u, "").length + 1)
      : group.key.replace(/^[\\/]+/u, "");
    const segments = relative.split(/[\\/]/u).filter(Boolean);
    const tail = segments.slice(-2).join("/");
    group.label = tail || group.label;
  }
}
