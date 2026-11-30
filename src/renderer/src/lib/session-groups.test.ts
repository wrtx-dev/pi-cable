import { describe, expect, it } from "vitest";
import { groupByWorkspace } from "./session-groups";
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
