/** Git 分支探测请求协调器（AGENTS.md §7.1）。 */

import { describe, expect, it } from "vitest";
import type { GitBranchInfo } from "../shared/types";
import { createGitBranchRequestCoordinator } from "./git-branch-request";

/** 可手动结算的 Promise。 */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const branch = (name: string): GitBranchInfo => ({ name, detached: false });

describe("createGitBranchRequestCoordinator", () => {
  it("普通请求复用 in-flight，TTL 内命中缓存", async () => {
    let clock = 1_000;
    let calls = 0;
    const d = deferred<GitBranchInfo | null>();
    const coordinator = createGitBranchRequestCoordinator(() => clock);
    const fetcher = (): Promise<GitBranchInfo | null> => {
      calls += 1;
      return d.promise;
    };

    const first = coordinator.request("k", fetcher, { ttlMs: 5_000 });
    const second = coordinator.request("k", fetcher, { ttlMs: 5_000 });
    expect(second).toBe(first);
    d.resolve(branch("main"));
    await expect(first).resolves.toEqual(branch("main"));
    expect(calls).toBe(1);

    clock += 1_000;
    await expect(coordinator.request("k", fetcher, { ttlMs: 5_000 })).resolves.toEqual(branch("main"));
    expect(calls).toBe(1);

    clock += 5_000;
    const refreshed = coordinator.request("k", fetcher, { ttlMs: 5_000 });
    expect(calls).toBe(2);
    d.resolve(branch("next"));
    await refreshed;
  });

  it("force 绕过旧 in-flight 与缓存，旧结果晚到不覆盖新缓存", async () => {
    const clock = 1_000;
    const oldDeferred = deferred<GitBranchInfo | null>();
    const newDeferred = deferred<GitBranchInfo | null>();
    const coordinator = createGitBranchRequestCoordinator(() => clock);
    const oldRequest = coordinator.request("k", () => oldDeferred.promise, {
      ttlMs: 5_000,
      force: false,
    });
    const forcedRequest = coordinator.request("k", () => newDeferred.promise, {
      ttlMs: 5_000,
      force: true,
    });
    expect(forcedRequest).not.toBe(oldRequest);

    // 新请求先完成并写入缓存；旧请求晚到不得覆盖。
    newDeferred.resolve(branch("feature/new"));
    await expect(forcedRequest).resolves.toEqual(branch("feature/new"));
    oldDeferred.resolve(branch("main"));
    await expect(oldRequest).resolves.toEqual(branch("main"));

    let calls = 0;
    const cached = await coordinator.request(
      "k",
      () => {
        calls += 1;
        return Promise.resolve(branch("should-not-fetch"));
      },
      { ttlMs: 5_000, force: false },
    );
    expect(cached).toEqual(branch("feature/new"));
    expect(calls).toBe(0);
  });

  it("旧请求先完成也不会覆盖新请求的缓存（新请求稍后完成）", async () => {
    const oldDeferred = deferred<GitBranchInfo | null>();
    const newDeferred = deferred<GitBranchInfo | null>();
    const coordinator = createGitBranchRequestCoordinator(() => 1_000);
    const oldRequest = coordinator.request("k", () => oldDeferred.promise, {
      ttlMs: 5_000,
    });
    const forcedRequest = coordinator.request("k", () => newDeferred.promise, {
      ttlMs: 5_000,
      force: true,
    });
    oldDeferred.resolve(branch("main"));
    await oldRequest;
    newDeferred.resolve(branch("feature/new"));
    await forcedRequest;

    let calls = 0;
    const cached = await coordinator.request(
      "k",
      () => {
        calls += 1;
        return Promise.resolve(branch("fetch"));
      },
      { ttlMs: 5_000 },
    );
    expect(cached).toEqual(branch("feature/new"));
    expect(calls).toBe(0);
  });
});
