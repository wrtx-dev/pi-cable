/**
 * 会话 tab 纯逻辑单测（AGENTS.md §7.16）。
 *
 * 重点验证与运行时生命周期解耦：新建/落盘/切换会话/回收/重新打开/多机作用域。
 */

import { describe, expect, it } from "vitest";
import type { RuntimeInfo } from "@shared/types";
import {
  nextTabAfterClose,
  sameSessionFile,
  syncTabsWithRuntimes,
  tabMatchesSession,
  tabTarget,
  type SessionTab,
} from "./session-tabs";

/**
 * 造一个运行时描述。
 *
 * @param id 运行时 id。
 * @param patch 覆盖字段。
 * @returns 运行时描述。
 */
function runtime(id: string, patch: Partial<RuntimeInfo> = {}): RuntimeInfo {
  return {
    id,
    workspace: "/w",
    streaming: false,
    busy: false,
    ...patch,
  };
}

/**
 * 造一个递增 id 工厂。
 *
 * @returns `createId` 函数。
 */
function idFactory(): () => string {
  let seq = 0;
  return () => `tab-${(seq += 1)}`;
}

describe("会话文件与目标匹配", () => {
  it("完整路径或 basename 相同都算同一会话（符号链接兜底）", () => {
    expect(sameSessionFile("/a/x.jsonl", "/a/x.jsonl")).toBe(true);
    expect(sameSessionFile("/tmp/x.jsonl", "/private/tmp/x.jsonl")).toBe(true);
    expect(sameSessionFile("/a/x.jsonl", "/a/y.jsonl")).toBe(false);
    expect(sameSessionFile(undefined, "/a/x.jsonl")).toBe(false);
  });

  it("tab 匹配按 host 作用域隔离", () => {
    const local: SessionTab = {
      id: "tab-1",
      workspace: "/w",
      sessionFile: "/a/s.jsonl",
    };
    const remote: SessionTab = {
      id: "tab-2",
      host: "box",
      workspace: "/srv/w",
      sessionFile: "/a/s.jsonl",
    };
    expect(tabMatchesSession(local, undefined, "/a/s.jsonl")).toBe(true);
    expect(tabMatchesSession(local, "box", "/a/s.jsonl")).toBe(false);
    expect(tabMatchesSession(remote, "box", "/a/s.jsonl")).toBe(true);
  });

  it("tabTarget 省略 undefined 字段", () => {
    expect(tabTarget({ id: "t", workspace: "/w" })).toEqual({ workspace: "/w" });
    expect(tabTarget({ id: "t", host: "box", workspace: "/w", sessionFile: "/s.jsonl" })).toEqual({
      host: "box",
      workspace: "/w",
      sessionFile: "/s.jsonl",
    });
  });
});

describe("syncTabsWithRuntimes", () => {
  it("新建运行时创建 tab；同一运行时 busy 变化不重复建 tab 且不换引用", () => {
    const createId = idFactory();
    const runtimes = [runtime("rt-1", { workspace: "/a", sessionFile: "/a/s1.jsonl" })];
    const tabs = syncTabsWithRuntimes([], runtimes, createId);
    expect(tabs).toEqual([
      {
        id: "tab-1",
        workspace: "/a",
        sessionFile: "/a/s1.jsonl",
        runtimeId: "rt-1",
      },
    ]);
    const again = syncTabsWithRuntimes(
      tabs,
      [runtime("rt-1", { workspace: "/a", sessionFile: "/a/s1.jsonl", busy: true })],
      createId,
    );
    expect(again).toBe(tabs);
  });

  it("未落盘新会话首次落盘时原地更新同一个 tab", () => {
    const createId = idFactory();
    const tabs = syncTabsWithRuntimes([], [runtime("rt-1", { workspace: "/a" })], createId);
    expect(tabs).toHaveLength(1);
    expect(tabs[0]?.sessionFile).toBeUndefined();
    const saved = syncTabsWithRuntimes(
      tabs,
      [runtime("rt-1", { workspace: "/a", sessionFile: "/a/new.jsonl", title: "新会话" })],
      createId,
    );
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      id: "tab-1",
      runtimeId: "rt-1",
      sessionFile: "/a/new.jsonl",
      title: "新会话",
    });
  });

  it("运行时从已落盘会话切到新会话（fork/clone/new）：旧 tab 解绑保留，新会话建新 tab", () => {
    const createId = idFactory();
    const tabs = syncTabsWithRuntimes(
      [],
      [runtime("rt-1", { workspace: "/a", sessionFile: "/a/old.jsonl" })],
      createId,
    );
    const after = syncTabsWithRuntimes(
      tabs,
      [runtime("rt-1", { workspace: "/a", sessionFile: "/a/fork.jsonl" })],
      createId,
    );
    expect(after.map((tab) => tab.id)).toEqual(["tab-1", "tab-2"]);
    expect(after[0]).toMatchObject({ sessionFile: "/a/old.jsonl" });
    expect(after[0]?.runtimeId).toBeUndefined();
    expect(after[1]).toMatchObject({
      sessionFile: "/a/fork.jsonl",
      runtimeId: "rt-1",
    });
  });

  it("运行时 new_session 清空 sessionFile：旧 tab 解绑保留，新未落盘会话建新 tab", () => {
    const createId = idFactory();
    const tabs = syncTabsWithRuntimes(
      [],
      [runtime("rt-1", { workspace: "/a", sessionFile: "/a/old.jsonl" })],
      createId,
    );
    const after = syncTabsWithRuntimes(tabs, [runtime("rt-1", { workspace: "/a" })], createId);
    expect(after.map((tab) => tab.id)).toEqual(["tab-1", "tab-2"]);
    expect(after[0]).toMatchObject({ sessionFile: "/a/old.jsonl" });
    expect(after[0]?.runtimeId).toBeUndefined();
    expect(after[1]?.sessionFile).toBeUndefined();
    expect(after[1]?.runtimeId).toBe("rt-1");
  });

  it("运行时被回收：已落盘 tab 变 detached 保留，未落盘新会话 tab 被移除", () => {
    const createId = idFactory();
    const sessions = syncTabsWithRuntimes(
      [],
      [
        runtime("rt-1", { workspace: "/a", sessionFile: "/a/s.jsonl" }),
        runtime("rt-2", { workspace: "/b" }),
      ],
      createId,
    );
    expect(sessions).toHaveLength(2);
    const after = syncTabsWithRuntimes(sessions, [], createId);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ sessionFile: "/a/s.jsonl" });
    expect(after[0]?.runtimeId).toBeUndefined();
  });

  it("点击 detached tab 后重新 ensure：按 host+sessionFile 认领既有 tab，不重复创建", () => {
    const createId = idFactory();
    const tabs: SessionTab[] = [
      {
        id: "tab-1",
        host: "box",
        workspace: "/srv/a",
        sessionFile: "/srv/a/s.jsonl",
      },
    ];
    const after = syncTabsWithRuntimes(
      tabs,
      [
        runtime("rt-9", {
          host: "box",
          workspace: "/srv/a",
          sessionFile: "/srv/a/s.jsonl",
          busy: true,
        }),
      ],
      createId,
    );
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ id: "tab-1", runtimeId: "rt-9" });
  });

  it("本机与远程同路径/同文件名会话互不串台", () => {
    const createId = idFactory();
    const tabs = syncTabsWithRuntimes(
      [],
      [
        runtime("rt-1", { workspace: "/w", sessionFile: "/w/s.jsonl" }),
        runtime("rt-2", { host: "box", workspace: "/w", sessionFile: "/w/s.jsonl" }),
      ],
      createId,
    );
    expect(tabs).toHaveLength(2);
    expect(tabs.map((tab) => tab.host)).toEqual([undefined, "box"]);
  });
});

describe("nextTabAfterClose", () => {
  const tabs: SessionTab[] = [
    { id: "t1", workspace: "/a" },
    { id: "t2", workspace: "/b" },
    { id: "t3", workspace: "/c" },
  ];

  it("优先右侧相邻，否则左侧；单个 tab 返回 undefined", () => {
    expect(nextTabAfterClose(tabs, "t1")).toBe("t2");
    expect(nextTabAfterClose(tabs, "t2")).toBe("t3");
    expect(nextTabAfterClose(tabs, "t3")).toBe("t2");
    expect(nextTabAfterClose([tabs[0] as SessionTab], "t1")).toBeUndefined();
    expect(nextTabAfterClose(tabs, "missing")).toBeUndefined();
  });
});
