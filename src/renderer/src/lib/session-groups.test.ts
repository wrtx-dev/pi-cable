import { describe, expect, it } from "vitest";
import { groupByWorkspace, localMachineScope, pickLatestSession } from "./session-groups";
import type { SessionSummary } from "@shared/types";

const session = (over: Partial<SessionSummary>): SessionSummary => ({
  path: "/tmp/s.jsonl",
  id: "id",
  cwd: "/work/alpha",
  timestamp: "2026-01-01T00:00:00.000Z",
  size: 1,
  ...over,
});

describe("groupByWorkspace", () => {
  it("组间只按最近活动排序，当前 workspace 不置顶（切换会话不重排）", () => {
    const groups = groupByWorkspace(
      [
        session({ path: "/a", cwd: "/work/beta", timestamp: "2026-01-03T00:00:00.000Z" }),
        session({ path: "/b", cwd: "/work/alpha", timestamp: "2026-01-01T00:00:00.000Z" }),
        session({ path: "/c", cwd: "/work/gamma", timestamp: "2026-01-02T00:00:00.000Z" }),
      ],
      "/b",
      "/Users/someone",
      "/work/alpha",
    );
    // 顺序取自时间戳：alpha 最旧，因此即使它是当前 workspace 也排在最后。
    expect(groups.map((g) => g.key)).toEqual(["/work/beta", "/work/gamma", "/work/alpha"]);
    expect(groups[2].isCurrent).toBe(true);
  });

  it("优先用 updatedAt（文件 mtime）排序：老会话发过消息后跳到最前", () => {
    const groups = groupByWorkspace(
      [
        session({
          path: "/old",
          timestamp: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-03-01T00:00:00.000Z",
        }),
        session({
          path: "/new",
          timestamp: "2026-02-01T00:00:00.000Z",
          updatedAt: "2026-02-02T00:00:00.000Z",
        }),
      ],
      "/old",
      "/Users/someone",
    );
    expect(groups[0].sessions.map((s) => s.path)).toEqual(["/old", "/new"]);
  });

  it("缺少 updatedAt 时回退到 timestamp", () => {
    const groups = groupByWorkspace(
      [
        session({ path: "/a", timestamp: "2026-01-01T00:00:00.000Z" }),
        session({ path: "/b", timestamp: "2026-01-05T00:00:00.000Z" }),
      ],
      undefined,
      "/Users/someone",
    );
    expect(groups[0].sessions.map((s) => s.path)).toEqual(["/b", "/a"]);
  });

  it("末段同名时用父目录区分", () => {
    const groups = groupByWorkspace(
      [
        session({ path: "/a", cwd: "/works/projects/api" }),
        session({ path: "/b", cwd: "/home/api" }),
      ],
      undefined,
      "/Users/someone",
      undefined,
    );
    const labels = groups.map((g) => g.label).sort();
    expect(new Set(labels).size).toBe(2);
  });

  it("Windows 路径按反斜杠取末段、家目录缩写与同名消歧", () => {
    const groups = groupByWorkspace(
      [
        session({ path: "C:\\s1", cwd: "C:\\Users\\chenk\\projects\\api" }),
        session({ path: "C:\\s2", cwd: "D:\\work\\api" }),
        session({ path: "C:\\s3", cwd: "C:\\Users\\chenk" }),
      ],
      undefined,
      "C:\\Users\\chenk",
      undefined,
    );
    const labels = groups.map((g) => g.label);
    expect(labels).toContain("~");
    expect(labels).toContain("projects/api");
    expect(labels).toContain("work/api");
  });

  it("组内按时间倒序", () => {
    const groups = groupByWorkspace(
      [
        session({ path: "/old", timestamp: "2026-01-01T00:00:00.000Z" }),
        session({ path: "/new", timestamp: "2026-02-01T00:00:00.000Z" }),
      ],
      undefined,
      "/Users/someone",
      undefined,
    );
    expect(groups[0].sessions.map((s) => s.path)).toEqual(["/new", "/old"]);
  });
});


describe("当前 workspace 还没有会话时补空组（§7.10 验收 3）", () => {
  it("activeWorkspace 没有任何会话时，仍会生成一个 isCurrent 的空组", () => {
    const groups = groupByWorkspace(
      [session({ path: "/a", cwd: "/work/alpha" })],
      undefined,
      "/Users/someone",
      "/work/new-place",
    );

    const created = groups.find((group) => group.key === "/work/new-place");
    expect(created).toBeDefined();
    expect(created?.sessions).toEqual([]);
    expect(created?.isCurrent).toBe(true);
    expect(groups[groups.length - 1]?.key).toBe("/work/new-place");
  });

  it("新会话未落盘时（currentSessionFile 为空）当前 workspace 组仍高亮", () => {
    const groups = groupByWorkspace(
      [session({ path: "/a", cwd: "/work/alpha" })],
      undefined,
      "/Users/someone",
      "/work/alpha",
    );
    expect(groups.find((group) => group.key === "/work/alpha")?.isCurrent).toBe(true);
  });

  it("activeWorkspace 为空字符串时不会造出未知分组", () => {
    const groups = groupByWorkspace([], undefined, "/Users/someone", "");
    expect(groups).toEqual([]);
  });
});

describe("当前会话文件不在列表里（自定义会话目录 / 未落盘）", () => {
  it("用 activeWorkspace 兜底标记当前组，不会整组不高亮", () => {
    const groups = groupByWorkspace(
      [session({ path: "/a", cwd: "/work/alpha" })],
      "/elsewhere/s.jsonl",
      "/Users/someone",
      "/work/alpha",
    );
    expect(groups.find((group) => group.key === "/work/alpha")?.isCurrent).toBe(true);
  });

  it("当前会话文件命中时只高亮它所在的组（切换帧不双高亮）", () => {
    const groups = groupByWorkspace(
      [
        session({ path: "/a", cwd: "/work/alpha" }),
        session({ path: "/b", cwd: "/work/beta" }),
      ],
      "/a",
      "/Users/someone",
      "/work/beta",
    );
    expect(groups.filter((group) => group.isCurrent).map((group) => group.key)).toEqual(["/work/alpha"]);
  });
});

describe("localMachineScope（远程活动运行时不影响本机分组，M104）", () => {
  it("远程活动时不把远端 workspace / sessionFile 传给本机分组，不补出远端空组", () => {
    const scope = localMachineScope(
      "PC",
      "C:\\Users\\chenk\\.pi\\agent\\sessions\\s.jsonl",
      "C:\\Users\\chenk\\project\\pi-projects\\pi-cable",
    );
    expect(scope).toEqual({});
    const groups = groupByWorkspace(
      [session({ path: "/local/s.jsonl", cwd: "/Users/me/project/pi-cable" })],
      scope.currentSessionFile,
      "/Users/me",
      scope.activeWorkspace,
    );
    expect(groups.map((group) => group.key)).toEqual(["/Users/me/project/pi-cable"]);
    expect(groups[0]?.isCurrent).toBe(false);
  });

  it("本机活动时保留 currentSessionFile 与 activeWorkspace 用于补组与高亮", () => {
    const scope = localMachineScope(undefined, "/local/s.jsonl", "/Users/me/project/new");
    expect(scope).toEqual({
      currentSessionFile: "/local/s.jsonl",
      activeWorkspace: "/Users/me/project/new",
    });
    const groups = groupByWorkspace([], scope.currentSessionFile, "/Users/me", scope.activeWorkspace);
    expect(groups.map((group) => group.key)).toEqual(["/Users/me/project/new"]);
    expect(groups[0]?.isCurrent).toBe(true);
  });
});

describe("pickLatestSession（欢迎页的「上次会话」）", () => {
  it("按 updatedAt 取最近活动的一条，而不是列表第一条", () => {
    const picked = pickLatestSession([
      session({ path: "/old-first", timestamp: "2026-03-01T00:00:00.000Z", updatedAt: "2026-03-01T00:00:00.000Z" }),
      session({ path: "/recent", timestamp: "2026-01-01T00:00:00.000Z", updatedAt: "2026-03-05T00:00:00.000Z" }),
    ]);
    expect(picked?.path).toBe("/recent");
  });

  it("缺少 updatedAt 时回退到创建时间", () => {
    const picked = pickLatestSession([
      session({ path: "/a", timestamp: "2026-01-01T00:00:00.000Z" }),
      session({ path: "/b", timestamp: "2026-02-01T00:00:00.000Z" }),
    ]);
    expect(picked?.path).toBe("/b");
  });

  it("空列表返回 undefined", () => {
    expect(pickLatestSession([])).toBeUndefined();
  });
});
