/**
 * 会话快照缓存（AGENTS.md §7.16 性能）。
 *
 * 切换 tab 时 `usePiAgent` 会因 runtimeId 变化重新加载整个会话；
 * 大会话（上千条消息 / 多 MB 展示载荷）一次 `getMessages` + 重建 ChatView
 * 会造成明显卡顿。这里按「会话身份」缓存上一次离开时的完整界面快照：
 * - 切回缓存中的会话时先用缓存同步渲染（`useLayoutEffect` 在绘制前提交），
 *   后台再向主进程确认是否变化；
 * - 运行时仍空闲且 `messageCount` / `sessionFile` 未变时跳过 `getMessages`，
 *   避免重复传输与会话重建；
 * - 仅存内存、LRU 上限 6 个会话，不做持久化（不写 localStorage，也不碰 Pi 配置）。
 */

import type {
  AgentMessage,
  ModelInfo,
  SessionState,
  SessionStats,
  TransportStatus,
} from "@shared/types";

/** 一个会话切换缓存快照。 */
export interface SessionSnapshot {
  /** 完整显示消息（已由主进程裁剪的展示载荷）。 */
  messages: AgentMessage[];
  /** 会话状态（sessionFile / messageCount / isStreaming 等）。 */
  state: SessionState;
  /** 离开时界面记录的流式标志。 */
  streaming: boolean;
  /** 离开时界面记录的压缩标志。 */
  compacting: boolean;
  /** 离开时该会话是否仍有任务（busy）；有任务说明后台可能继续写消息，回来必须刷新。 */
  dirty: boolean;
  /** 传输状态。 */
  status: TransportStatus;
  /** 模型列表。 */
  models: ModelInfo[];
  /** 思考等级列表。 */
  thinkingLevels: string[];
  /** 统计（可能为 null，回来后后台刷新）。 */
  stats: SessionStats | null;
}

/** LRU 容量：最多保留最近 6 个会话的快照。 */
export const MAX_SESSION_SNAPSHOTS = 6;

/** 内存缓存（Map 保持插入顺序，头部最久未用）。 */
const snapshots = new Map<string, SessionSnapshot>();

/**
 * 构造会话快照缓存键。
 *
 * 已落盘会话用 `host + 文件名`：文件名含唯一 uuid，且能容忍 `/tmp` 与 `/private/tmp`
 * 这类符号链接造成的完整路径写法差异；未落盘新会话用 runtimeId（进程级唯一，不可跨重启复用）。
 *
 * @param host 远程主机；本机为 undefined。
 * @param sessionFile 会话文件路径（未落盘时 undefined）。
 * @param runtimeId 当前运行时 id（仅未落盘新会话兜底）。
 * @returns 稳定缓存键。
 */
export function sessionSnapshotKey(
  host: string | undefined,
  sessionFile: string | undefined,
  runtimeId: string,
): string {
  if (!sessionFile) return `new:${runtimeId}`;
  const normalized = sessionFile.replace(/[\\/]+$/u, "");
  const parts = normalized.split(/[\\/]/u);
  const file = parts[parts.length - 1] ?? normalized;
  return `${host ?? ""}\u0000${file}`;
}

/**
 * 读取缓存（命中时移到最新位置）。
 *
 * @param key 缓存键。
 * @returns 快照；未命中 undefined。
 */
export function getSessionSnapshot(key: string): SessionSnapshot | undefined {
  const snapshot = snapshots.get(key);
  if (!snapshot) return undefined;
  snapshots.delete(key);
  snapshots.set(key, snapshot);
  return snapshot;
}

/**
 * 写入缓存；超过容量时淘汰最久未使用的条目。
 *
 * @param key 缓存键。
 * @param snapshot 快照。
 */
export function setSessionSnapshot(key: string, snapshot: SessionSnapshot): void {
  snapshots.delete(key);
  snapshots.set(key, snapshot);
  while (snapshots.size > MAX_SESSION_SNAPSHOTS) {
    const oldest = snapshots.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    snapshots.delete(oldest);
  }
}

/** 清空缓存（测试 / 重置用）。 */
export function clearSessionSnapshots(): void {
  snapshots.clear();
}
