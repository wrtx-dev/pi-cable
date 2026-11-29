import { describe, expect, it } from "vitest";
import { formatCacheHit, lastTurnCacheHit, usageCacheHit } from "./cache-stats";
import type { AgentMessage } from "@shared/types";

const usage = (input: number, cacheRead: number, cacheWrite = 0) => ({
  input,
  cacheRead,
  cacheWrite,
  output: 0,
  totalTokens: input + cacheRead + cacheWrite,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
});

describe("usageCacheHit", () => {
  it("分母含缓存写入，命中率 = cacheRead / 提示 token", () => {
    const hit = usageCacheHit(usage(100, 300, 100));
    expect(hit.rate).toBeCloseTo(300 / 500);
    expect(hit.promptTokens).toBe(500);
    expect(hit.reported).toBe(true);
  });

  it("全 miss 时 rate=0 且标记为有缓存活动", () => {
    const hit = usageCacheHit(usage(500, 0, 0));
    expect(hit.rate).toBe(0);
    expect(hit.reported).toBe(false);
  });

  it("没有任何提示 token 时 rate 为 null", () => {
    expect(usageCacheHit(usage(0, 0, 0)).rate).toBeNull();
    expect(usageCacheHit(null).rate).toBeNull();
  });
});

describe("lastTurnCacheHit / formatCacheHit", () => {
  const assistant = (u: ReturnType<typeof usage>): AgentMessage => ({
    role: "assistant",
    content: [],
    provider: "p",
    model: "m",
    usage: u,
    stopReason: "stop",
    timestamp: 1,
  });

  it("取最后一条带用量的助手消息", () => {
    const hit = lastTurnCacheHit([
      assistant(usage(0, 0)),
      assistant(usage(100, 300)),
    ]);
    expect(hit?.promptTokens).toBe(400);
  });

  it("跳过没有用量的骨架消息", () => {
    expect(lastTurnCacheHit([assistant(usage(0, 0))])).toBeNull();
  });

  it("百分比取整", () => {
    expect(formatCacheHit({ rate: 0.956, promptTokens: 100, cachedTokens: 95, reported: true })).toBe("96%");
    expect(formatCacheHit(null)).toBeNull();
  });
});
