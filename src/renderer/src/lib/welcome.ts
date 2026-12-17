/**
 * 欢迎页的最近工作区模型（AGENTS.md §7.10.1）。
 *
 * 欢迎页同时面对本机会话与已导入远程主机的会话：同一个路径在不同机器上是两个
 * 不同的工作区，因此分组键必须是「主机 + 路径」。这里保持纯函数（不碰 React / IPC），
 * 让排序、远程归属、数量截断都能被单测直接钉住。
 */

import type { RemoteHostSummary, SessionSummary } from "@shared/types";
import { groupByWorkspace } from "./session-groups";

/** 欢迎页默认展示的工作区卡片数量（2×2 网格）。 */
export const WELCOME_WORKSPACE_LIMIT = 4;

/** 一条可载入的会话引用：会话摘要 + 所在主机（本机为 undefined）。 */
export interface WelcomeSessionRef {
  /** 会话摘要（`path` 是会话文件，`cwd` 是工作区）。 */
  session: SessionSummary;
  /** 远程主机别名（`~/.ssh/config` 里的 Host）；本机会话为 undefined。 */
  host?: string;
}

/** 欢迎页的一张工作区卡片。 */
export interface WelcomeWorkspace {
  /** 稳定且跨主机唯一的键：`host + NUL + 路径`。 */
  key: string;
  /** 展示名（末段目录名；本机重名时已按 `groupByWorkspace` 的规则补充父级）。 */
  label: string;
  /** 工作区完整路径；远程时是远端 POSIX 路径。 */
  fullPath: string;
  /** 远程主机别名；本机为 undefined。 */
  host?: string;
  /** 组内会话，按最近活动倒序。 */
  sessions: SessionSummary[];
  /** 组内最近一条会话的活动时间（ISO），用于组间排序。 */
  latestAt: string;
  /** 组内最新会话（`sessions[0]`），卡片点击时载入它。 */
  latest: SessionSummary;
}

/** 欢迎页渲染所需的完整模型。 */
export interface WelcomeModel {
  /** 截断后的最近工作区（最多 `limit` 个，按最近活动倒序）。 */
  workspaces: WelcomeWorkspace[];
  /** 截断前的全部工作区数量（用于右侧计数文案）。 */
  totalWorkspaces: number;
  /** 全局最近活动的一条会话（跨本机与全部已载入远程主机）；没有历史时为 undefined。 */
  latest: WelcomeSessionRef | undefined;
  /** 是否配置了远程主机：决定本机卡片的「本机」徽标是否显示（§7.7 单机不画机器的同一规则）。 */
  multiMachine: boolean;
}

/**
 * 取会话的排序时间：优先 `updatedAt`（文件 mtime），缺省回退创建时间。
 *
 * @param session 会话摘要。
 * @returns 可比较的 ISO 时间串。
 */
function activityOf(session: SessionSummary): string {
  return session.updatedAt ?? session.timestamp;
}

/**
 * 生成跨主机唯一的工作区键。
 *
 * @param host 远程主机别名；本机为 undefined。
 * @param path 工作区路径。
 * @returns 复合键（NUL 分隔，路径里不会出现）。
 */
function workspaceKey(host: string | undefined, path: string): string {
  return `${host ?? ""}\u0000${path}`;
}

/**
 * 汇总本机与远程主机的最近工作区。
 *
 * - 会话按主机分别调用 `groupByWorkspace`：本机用 `homeDir` 缩写路径/消歧，
 *   远程**不传** `homeDir`（远端家目录未知，拿本机家目录去缩写会把路径弄错）；
 * - 缺少 `cwd` 的损坏会话被忽略（无法 `ensure` 一个没有工作目录的会话）；
 * - 组间按最近活动时间倒序，同名时按展示名排序保证结果稳定；
 * - 「上次会话」取全部工作区里活动时间最新的那一条（可能来自远程）。
 *
 * @param input.localSessions 本机会话列表。
 * @param input.remoteHosts 已导入主机的摘要（`sessions` 未载入 / 失败时为 undefined）。
 * @param input.homeDir 本机家目录（仅用于本机路径的 `~` 展示与同名消歧）。
 * @param input.limit 最多返回多少个工作区卡片（默认 4）。
 * @returns 欢迎页模型。
 */
export function buildWelcomeWorkspaces({
  localSessions,
  remoteHosts,
  homeDir,
  limit = WELCOME_WORKSPACE_LIMIT,
}: {
  localSessions: SessionSummary[];
  remoteHosts: Array<Pick<RemoteHostSummary, "host" | "sessions">>;
  homeDir?: string;
  limit?: number;
}): WelcomeModel {
  const collected: WelcomeWorkspace[] = [];

  /**
   * 把某一台机器上的会话合并成工作区卡片。
   *
   * @param sessions 该机器的会话摘要（未载入时为空）。
   * @param host 远程主机别名；本机为 undefined。
   */
  const collectHost = (sessions: SessionSummary[] | undefined, host: string | undefined): void => {
    // 没有 cwd 的会话无法载入（RuntimeTarget 必须带 workspace），不放进欢迎页。
    const usable = (sessions ?? []).filter((session) => session.cwd !== "");
    if (usable.length === 0) return;

    const groups = groupByWorkspace(usable, undefined, host ? undefined : homeDir, undefined);
    for (const group of groups) {
      const latest = group.sessions[0];
      if (!latest) continue;
      collected.push({
        key: workspaceKey(host, group.key),
        label: group.label,
        fullPath: group.fullPath,
        host,
        sessions: group.sessions,
        latestAt: group.latestAt || activityOf(latest),
        latest,
      });
    }
  };

  collectHost(localSessions, undefined);
  for (const remote of remoteHosts) collectHost(remote.sessions, remote.host);

  collected.sort((left, right) => {
    if (left.latestAt !== right.latestAt) return left.latestAt < right.latestAt ? 1 : -1;
    return left.label.localeCompare(right.label, "zh-CN");
  });

  const latest = collected[0]
    ? { session: collected[0].latest, host: collected[0].host }
    : undefined;
  const safeLimit = Math.max(0, limit);

  return {
    workspaces: collected.slice(0, safeLimit),
    totalWorkspaces: collected.length,
    latest,
    // 用户导入过远程主机就算多机（即便此刻全部在加载 / 连接失败）：
    // 本机卡片显示「本机」徽标，避免之后远程卡片出现时本地卡片突然变样。
    multiMachine: remoteHosts.length > 0,
  };
}
