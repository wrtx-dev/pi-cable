/**
 * 会话快照缓存单测（AGENTS.md §7.16 性能）。
 */

import { beforeEach, describe, expect, it } from "vitest";
import type { SessionSnapshot } from "./pi-snapshot-cache";
import {
  clearSessionSnapshots,
  getSessionSnapshot,
  MAX_SESSION_SNAPSHOTS,
  sessionSnapshotKey,
  setSessionSnapshot,
} from "./pi-snapshot-cache";

/**
 * 造一个最小快照。
 *
 * @param sessionFile 会话文件。
 * @returns 快照。
 */
function snapshot(sessionFile: string): SessionSnapshot {
  return {
    messages: [],
    state: {
      thinkingLevel: "high",
      isStreaming: false,
      isCompacting: false,
      sessionFile,
      messageCount: 0,
      pendingMessageCount: 0,
    },
    streaming: false,
    compacting: false,
    dirty: false,
    status: { phase: "ready" },
    models: [],
    thinkingLevels: [],
    stats: null,
  };
}

beforeEach(() => clearSessionSnapshots());

describe("sessionSnapshotKey", () => {
  it("已落盘会话按 host + 文件名作为键（容忍路径分隔符与符号链接目录差异）", () => {
    expect(sessionSnapshotKey(undefined, "/tmp/a/s.jsonl", "rt-1")).toBe("\u0000s.jsonl");
    expect(sessionSnapshotKey("box", "C:\\\\x\\\\s.jsonl", "rt-1")).toBe("box\u0000s.jsonl");
    expect(sessionSnapshotKey(undefined, "/private/tmp/s.jsonl", "rt-9")).toBe("\u0000s.jsonl");
  });

  it("未落盘新会话按 runtimeId 区分", () => {
    expect(sessionSnapshotKey(undefined, undefined, "rt-3")).toBe("new:rt-3");
    expect(sessionSnapshotKey("box", undefined, "rt-4")).toBe("new:rt-4");
  });
});

describe("LRU 缓存", () => {
  it("超过容量淘汰最久未使用条目；读取会刷新最近使用顺序", () => {
    for (let i = 0; i < MAX_SESSION_SNAPSHOTS; i += 1) {
      setSessionSnapshot(`k${i}`, snapshot(`/s${i}.jsonl`));
    }
    // 访问 k0 → 变成最新；再写入 k-new 应淘汰 k1。
    expect(getSessionSnapshot("k0")).toBeDefined();
    setSessionSnapshot("k-new", snapshot("/new.jsonl"));
    expect(getSessionSnapshot("k1")).toBeUndefined();
    expect(getSessionSnapshot("k0")).toBeDefined();
    expect(getSessionSnapshot("k-new")).toBeDefined();
  });

  it("写入同键覆盖并保持最新位置；clear 清空全部", () => {
    const first = snapshot("/a.jsonl");
    const second = snapshot("/a.jsonl");
    setSessionSnapshot("k", first);
    setSessionSnapshot("k", second);
    expect(getSessionSnapshot("k")).toBe(second);
    clearSessionSnapshots();
    expect(getSessionSnapshot("k")).toBeUndefined();
  });
});
