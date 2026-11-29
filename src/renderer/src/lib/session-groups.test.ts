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
  it("当前 workspace 置顶，其余按最近时间倒序", () => {
    const groups = groupByWorkspace(
      [
        session({ path: "/a", cwd: "/work/beta", timestamp: "2026-01-03T00:00:00.000Z" }),
        session({ path: "/b", cwd: "/work/alpha", timestamp: "2026-01-01T00:00:00.000Z" }),
        session({ path: "/c", cwd: "/work/gamma", timestamp: "2026-01-02T00:00:00.000Z" }),
      ],
      undefined,
      "/Users/someone",
      "/work/alpha",
    );
    expect(groups[0].key).toBe("/work/alpha");
    expect(groups[0].isCurrent).toBe(true);
    expect(groups.slice(1).map((g) => g.key)).toEqual(["/work/beta", "/work/gamma"]);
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
