/**
 * Git 分支探测请求协调器（AGENTS.md §7.1、§10）。
 *
 * 两件事：
 * 1. 普通请求复用同 key 的在途 Promise（切会话 / 聚焦时避免重复 ssh）；
 * 2. **强制刷新（`force: true`）绝不复用旧的在途请求** —— 否则 agent 刚切完分支
 *    时若上一次旧的 ssh 探测还在飞，会拿到切分支前的旧结果，界面停在旧分支。
 *    每次真实发起探测递增序号：旧请求晚到时不得覆盖新缓存。
 */

import type { GitBranchInfo } from "../shared/types";

/** 一次探测的缓存写入条件。 */
interface CachedBranch {
  at: number;
  value: GitBranchInfo | null;
}

/**
 * 创建分支请求协调器。
 *
 * @param now 当前时间（测试可注入）。
 * @returns `request` 方法：普通请求复用 in-flight / TTL 缓存，force 发起新探测。
 */
export function createGitBranchRequestCoordinator(now: () => number = () => Date.now()): {
  request(
    key: string,
    fetcher: () => Promise<GitBranchInfo | null>,
    options?: { ttlMs?: number; force?: boolean },
  ): Promise<GitBranchInfo | null>;
} {
  const cache = new Map<string, CachedBranch>();
  const inflight = new Map<string, Promise<GitBranchInfo | null>>();
  /** 每个 key 最近一次真实发起探测的序号：只有最新请求能写缓存。 */
  const version = new Map<string, number>();

  return {
    request(key, fetcher, options = {}) {
      const ttlMs = options.ttlMs ?? 0;
      const force = options.force === true;

      if (!force && ttlMs > 0) {
        const cached = cache.get(key);
        if (cached && now() - cached.at < ttlMs) return Promise.resolve(cached.value);
      }
      if (!force) {
        const existing = inflight.get(key);
        if (existing) return existing;
      }

      const seq = (version.get(key) ?? 0) + 1;
      version.set(key, seq);

      // 强制刷新绕过旧 in-flight：新任务替换 map 条目，旧任务的 finally 不会误删新条目。
      let task: Promise<GitBranchInfo | null>;
      task = (async (): Promise<GitBranchInfo | null> => {
        const value = await fetcher();
        // 只有最新一次探测能写缓存；旧请求即使晚到也不得覆盖新结果。
        if (ttlMs > 0 && value !== null && version.get(key) === seq) {
          cache.set(key, { at: now(), value });
          if (cache.size > 32) {
            const oldest = cache.keys().next().value;
            if (oldest !== undefined) cache.delete(oldest);
          }
        }
        return value;
      })().finally(() => {
        // 只有当前仍是这条任务时才摘除，避免旧任务清掉新任务的 in-flight。
        if (inflight.get(key) === task) inflight.delete(key);
      });
      inflight.set(key, task);
      return task;
    },
  };
}
