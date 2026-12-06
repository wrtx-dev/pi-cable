/**
 * 吞吐量估算的单测（AGENTS.md §7.9）。
 *
 * 重点是「增量 / 采样窗口」的语义：窗口太短不动、缺口不刷新速度、结果做平滑。
 * 之前的实现用「累计 token / 整轮耗时」，工具执行几十秒会把速度拉到个位数。
 */

import { describe, expect, it } from "vitest";
import { finalThroughput, idleThroughput, startThroughput, updateThroughput } from "./throughput";

describe("updateThroughput", () => {
  it("采样窗口不足 250ms 时只记累计值，不改速度", () => {
    const started = startThroughput(1000);
    const next = updateThroughput(started, 30, 1100);
    expect(next.tokensPerSecond).toBeNull();
    expect(next.outputTokens).toBe(30);
    // 采样点没推进，下一次窗口从 1000ms 起算。
    expect(next.sampleAt).toBe(1000);
  });

  it("第一个完整窗口给出瞬时速度", () => {
    const started = startThroughput(1000);
    // 300ms 内新增 60 token → 200 tok/s
    const next = updateThroughput(started, 60, 1300);
    expect(next.tokensPerSecond).toBe(200);
    expect(next.sampleTokens).toBe(60);
  });

  it("后续窗口按 40% 平滑（不会跳变）", () => {
    const first = updateThroughput(startThroughput(1000), 60, 1300); // 200 tok/s
    // 再来 300ms、新增 30 token → 瞬时 100；平滑后 200*0.6 + 100*0.4 = 160
    const second = updateThroughput(first, 90, 1600);
    expect(second.tokensPerSecond).toBe(160);
  });

  it("没有新增 token 时保持速度不变（思考 / 工具执行期间不归零）", () => {
    const first = updateThroughput(startThroughput(1000), 60, 1300);
    const idle = updateThroughput(first, 60, 2000);
    expect(idle.tokensPerSecond).toBe(first.tokensPerSecond);
    // 但采样点推进：恢复输出时只按新的增量算，不会把空档算进速度。
    expect(idle.sampleAt).toBe(2000);
  });

  it("空闲态起步不会出现 Infinity", () => {
    const next = updateThroughput(idleThroughput, 5, 5000);
    expect(next.tokensPerSecond).toBeNull();
    expect(Number.isFinite(next.outputTokens)).toBe(true);
  });
});

describe("finalThroughput（只算最后一条消息）", () => {
  it("优先用客户端测得的单条消息耗时", () => {
    // 单条消息 2s 输出 100 token → 50 tok/s；Pi 的 durationMs 若含工具时间会更低。
    expect(finalThroughput(100, 2000, 10_000)).toBe(50);
  });

  it("客户端耗时不可用时才回落到 durationMs", () => {
    expect(finalThroughput(100, undefined, 4000)).toBe(25);
  });

  it("样本不足返回 null（不显示 0 或 Infinity）", () => {
    expect(finalThroughput(0, 2000, undefined)).toBeNull();
    expect(finalThroughput(10, 300, undefined)).toBeNull();
    expect(finalThroughput(10, undefined, undefined)).toBeNull();
  });

  it("新消息开始时计时归零，旧速度不会带过来", () => {
    const first = updateThroughput(startThroughput(1000), 60, 1300);
    expect(first.tokensPerSecond).toBe(200);
    // message_start(assistant) → startThroughput()：速度清空，等下一条消息重新采样
    expect(startThroughput(2000).tokensPerSecond).toBeNull();
  });
});
