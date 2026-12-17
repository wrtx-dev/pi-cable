import { describe, expect, it } from "vitest";
import { createToolUpdateThrottle } from "./stream-throttle";

const UPDATE = '{"type":"tool_execution_update","toolCallId":"t1","partialResult":{"content":[]}}';

describe("createToolUpdateThrottle", () => {
  it("非工具快照的记录一律放行", () => {
    const accept = createToolUpdateThrottle(100);
    expect(accept('{"type":"message_update"}', 0)).toBe(true);
    expect(accept('{"type":"tool_execution_end"}', 0)).toBe(true);
    expect(accept("not json", 0)).toBe(true);
  });

  it("窗口内的中间快照被丢弃，窗口后放行", () => {
    const accept = createToolUpdateThrottle(100);
    expect(accept(UPDATE, 1_000)).toBe(true);
    expect(accept(UPDATE, 1_050)).toBe(false);
    expect(accept(UPDATE, 1_099)).toBe(false);
    expect(accept(UPDATE, 1_100)).toBe(true);
  });

  it("键序不同（type 不在行首）时不做节流，保证不丢事件", () => {
    const accept = createToolUpdateThrottle(100);
    const reordered = '{"id":"x","type":"tool_execution_update"}';
    expect(accept(reordered, 1_000)).toBe(true);
    expect(accept(reordered, 1_001)).toBe(true);
  });

  it("行首有空白时保守放行（不做字符串裁剪，避免复制大行）", () => {
    const accept = createToolUpdateThrottle(100);
    expect(accept(` ${UPDATE}`, 1_000)).toBe(true);
    // 不做节流只是少一次优化，绝不丢事件。
    expect(accept(` ${UPDATE}`, 1_001)).toBe(true);
  });
});
