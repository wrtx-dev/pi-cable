import { describe, expect, it } from "vitest";
import { buildWelcomeWorkspaces } from "./welcome";
import type { SessionSummary } from "@shared/types";

const session = (over: Partial<SessionSummary>): SessionSummary => ({
  path: "/tmp/s.jsonl",
  id: "id",
  cwd: "/work/alpha",
  timestamp: "2026-01-01T00:00:00.000Z",
  size: 1,
  ...over,
});

describe("buildWelcomeWorkspaces（欢迎页最近工作区）", () => {
  it("合并本机与远程工作区，按最近活动倒序并标出远程 host", () => {
    const model = buildWelcomeWorkspaces({
      localSessions: [
        session({
          path: "/local/a",
          cwd: "/Users/me/project/shop",
          updatedAt: "2026-12-01T10:00:00.000Z",
        }),
      ],
      remoteHosts: [
        {
          host: "build-box",
          sessions: [
            session({
              path: "/remote/a",
              cwd: "/srv/apps/api",
              updatedAt: "2026-12-03T10:00:00.000Z",
            }),
          ],
        },
      ],
      homeDir: "/Users/me",
    });

    expect(model.workspaces.map((item) => [item.label, item.host])).toEqual([
      ["api", "build-box"],
      ["shop", undefined],
    ]);
    expect(model.workspaces[0]?.fullPath).toBe("/srv/apps/api");
    expect(model.workspaces[1]?.fullPath).toBe("/Users/me/project/shop");
    expect(model.multiMachine).toBe(true);
  });

  it("上次会话可以是远程会话，取其最近活动时间", () => {
    const model = buildWelcomeWorkspaces({
      localSessions: [
        session({
          path: "/local/newer",
          cwd: "/Users/me/shop",
          updatedAt: "2026-12-02T10:00:00.000Z",
        }),
      ],
      remoteHosts: [
        {
          host: "gpu-02",
          sessions: [
            session({
              path: "/remote/latest",
              cwd: "/home/u/train",
              timestamp: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-12-05T10:00:00.000Z",
            }),
          ],
        },
      ],
      homeDir: "/Users/me",
    });

    expect(model.latest?.host).toBe("gpu-02");
    expect(model.latest?.session.path).toBe("/remote/latest");
  });

  it("缺少 updatedAt 时回退 timestamp 排序", () => {
    const model = buildWelcomeWorkspaces({
      localSessions: [
        session({ path: "/a", cwd: "/work/a", timestamp: "2026-01-01T00:00:00.000Z" }),
        session({ path: "/b", cwd: "/work/b", timestamp: "2026-02-01T00:00:00.000Z" }),
      ],
      remoteHosts: [],
      homeDir: "/Users/me",
    });
    expect(model.workspaces.map((item) => item.label)).toEqual(["b", "a"]);
    expect(model.latest?.session.path).toBe("/b");
  });

  it("同一路径在本机与远程是两个工作区（复合键不冲突）", () => {
    const model = buildWelcomeWorkspaces({
      localSessions: [
        session({ path: "/local/s", cwd: "/Users/me/project" }),
      ],
      remoteHosts: [
        {
          host: "build-box",
          sessions: [session({ path: "/remote/s", cwd: "/Users/me/project" })],
        },
      ],
      homeDir: "/Users/me",
    });

    expect(model.workspaces).toHaveLength(2);
    const keys = model.workspaces.map((item) => item.key);
    expect(new Set(keys).size).toBe(2);
    expect(model.workspaces.find((item) => item.host === "build-box")?.fullPath).toBe(
      "/Users/me/project",
    );
  });

  it("远程路径不被本机 homeDir 缩写（不传 homeDir 给远程分组）", () => {
    const model = buildWelcomeWorkspaces({
      localSessions: [],
      remoteHosts: [
        {
          host: "build-box",
          sessions: [
            session({ path: "/remote/s", cwd: "/Users/me/project/api" }),
          ],
        },
      ],
      homeDir: "/Users/me",
    });
    // 本机家目录恰好是同名路径时，远程仍按完整路径展示，分组标签取末段目录名。
    expect(model.workspaces[0]?.label).toBe("api");
    expect(model.workspaces[0]?.fullPath).toBe("/Users/me/project/api");
  });

  it("只返回前 limit 个工作区，但 totalWorkspaces 保留完整数量", () => {
    const localSessions = Array.from({ length: 6 }, (_, index) =>
      session({
        path: `/s/${index}`,
        cwd: `/work/p${index}`,
        updatedAt: `2026-12-0${index + 1}T00:00:00.000Z`,
      }),
    );
    const model = buildWelcomeWorkspaces({
      localSessions,
      remoteHosts: [],
      homeDir: "/Users/me",
      limit: 4,
    });

    expect(model.workspaces).toHaveLength(4);
    expect(model.totalWorkspaces).toBe(6);
    expect(model.workspaces.map((item) => item.label)).toEqual(["p5", "p4", "p3", "p2"]);
  });

  it("未配置远程主机时 multiMachine 为 false；空列表返回空模型", () => {
    expect(
      buildWelcomeWorkspaces({ localSessions: [], remoteHosts: [], homeDir: "/Users/me" }),
    ).toEqual({ workspaces: [], totalWorkspaces: 0, latest: undefined, multiMachine: false });

    const localOnly = buildWelcomeWorkspaces({
      localSessions: [session({ path: "/a", cwd: "/work/a" })],
      remoteHosts: [],
      homeDir: "/Users/me",
    });
    expect(localOnly.multiMachine).toBe(false);
    expect(localOnly.latest?.host).toBeUndefined();
  });

  it("忽略未载入 / 加载失败的远程主机，以及缺少 cwd 的损坏会话", () => {
    const model = buildWelcomeWorkspaces({
      localSessions: [
        session({ path: "/no-cwd", cwd: "" }),
        session({ path: "/ok", cwd: "/work/ok" }),
      ],
      remoteHosts: [
        { host: "build-box" },
        { host: "gpu-02", sessions: [] },
      ],
      homeDir: "/Users/me",
    });

    expect(model.workspaces).toHaveLength(1);
    expect(model.workspaces[0]?.label).toBe("ok");
    expect(model.multiMachine).toBe(true);
    expect(model.latest?.session.path).toBe("/ok");
  });

  it("limit 为 0 时不返回卡片但仍保留最近会话与总数", () => {
    const model = buildWelcomeWorkspaces({
      localSessions: [session({ path: "/a", cwd: "/work/a" })],
      remoteHosts: [],
      homeDir: "/Users/me",
      limit: 0,
    });
    expect(model.workspaces).toEqual([]);
    expect(model.totalWorkspaces).toBe(1);
    expect(model.latest?.session.path).toBe("/a");
  });
});
