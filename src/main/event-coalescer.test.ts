import { describe, expect, it, vi } from "vitest";
import { createEventCoalescer } from "./event-coalescer";
import type { PiSessionEvent } from "../shared/types";

const delta = (text: string, index = 0): PiSessionEvent => ({
  type: "message_update",
  assistantMessageEvent: { type: "text_delta", contentIndex: index, delta: text },
});

const bashDelta = (text: string, commandId?: string): PiSessionEvent => ({
  type: "bash_execution_update",
  ...(commandId === undefined ? {} : { commandId }),
  delta: text,
});

describe("createEventCoalescer", () => {
  it("相邻同块增量合并成一条", () => {
    const out: PiSessionEvent[] = [];
    const c = createEventCoalescer((e) => out.push(e), 1000);
    c.push(delta("a"));
    c.push(delta("b"));
    c.push(delta("c"));
    expect(out).toHaveLength(0);
    c.flush();
    expect(out).toHaveLength(1);
    const stream = (out[0] as Extract<PiSessionEvent, { type: "message_update" }>)
      .assistantMessageEvent;
    expect(stream).toMatchObject({ type: "text_delta", delta: "abc" });
    c.dispose();
  });

  it("不同内容块不会被错误合并，且顺序保持", () => {
    const out: PiSessionEvent[] = [];
    const c = createEventCoalescer((e) => out.push(e), 1000);
    c.push(delta("a", 0));
    c.push(delta("b", 1));
    c.push(delta("c", 0));
    c.flush();
    expect(out).toHaveLength(3);
    c.dispose();
  });

  it("非增量事件会先冲刷再发送，保证顺序", () => {
    const out: PiSessionEvent[] = [];
    const c = createEventCoalescer((e) => out.push(e), 1000);
    c.push(delta("a"));
    c.push({ type: "agent_settled", aborted: false } as PiSessionEvent);
    expect(out).toHaveLength(2);
    expect(out[0].type).toBe("message_update");
    expect(out[1].type).toBe("agent_settled");
    c.dispose();
  });

  it("到点自动冲刷", () => {
    vi.useFakeTimers();
    const out: PiSessionEvent[] = [];
    const c = createEventCoalescer((e) => out.push(e), 33);
    c.push(delta("a"));
    vi.advanceTimersByTime(40);
    expect(out).toHaveLength(1);
    c.dispose();
    vi.useRealTimers();
  });

  it("bash_execution_update 按 commandId 合并，无 id 不合并，且不与 message_update 混并", () => {
    const out: PiSessionEvent[] = [];
    const c = createEventCoalescer((e) => out.push(e), 1000);
    c.push(bashDelta("a\n", "req-1"));
    c.push(bashDelta("b\n", "req-1"));
    c.push(bashDelta("c\n", "req-2"));
    c.push(bashDelta("lost"));
    c.push(bashDelta("d"));
    c.push(bashDelta("e"));
    c.push(delta("text"));
    c.flush();
    expect(out).toHaveLength(6);
    expect(out[0]).toMatchObject({ type: "bash_execution_update", commandId: "req-1", delta: "a\nb\n" });
    expect(out[1]).toMatchObject({ type: "bash_execution_update", commandId: "req-2", delta: "c\n" });
    expect(out[2]).toMatchObject({ type: "bash_execution_update", delta: "lost" });
    expect(out[3]).toMatchObject({ type: "bash_execution_update", delta: "d" });
    expect(out[4]).toMatchObject({ type: "bash_execution_update", delta: "e" });
    expect(out[5].type).toBe("message_update");
    c.dispose();
  });

  it("缺少 commandId 的相邻 bash 增量不合并（无法确认同一条命令）", () => {
    const out: PiSessionEvent[] = [];
    const c = createEventCoalescer((e) => out.push(e), 1000);
    c.push(bashDelta("a\n"));
    c.push(bashDelta("b\n"));
    c.push(bashDelta("c\n", "req-1"));
    c.push(bashDelta("d\n", "req-1"));
    c.flush();
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({ type: "bash_execution_update", delta: "a\n" });
    expect(out[1]).toMatchObject({ type: "bash_execution_update", delta: "b\n" });
    expect(out[2]).toMatchObject({ type: "bash_execution_update", commandId: "req-1", delta: "c\nd\n" });
    c.dispose();
  });

  it("dispose 之后不再发送", () => {
    const out: PiSessionEvent[] = [];
    const c = createEventCoalescer((e) => out.push(e), 1000);
    c.push(delta("a"));
    c.dispose();
    c.push(delta("b"));
    c.flush();
    expect(out).toHaveLength(0);
  });
});
