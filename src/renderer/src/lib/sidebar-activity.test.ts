/**
 * 侧边栏纯逻辑单测（AGENTS.md §7.7）。
 *
 * 覆盖跨机器运行中会话计数（含尚未落盘的新会话）与活动机器自动展开状态转移。
 */

import { describe, expect, it } from "vitest";
import type { RuntimeInfo } from "@shared/types";
import { countRunningRuntimes, nextAutoExpandMachine } from "./sidebar-activity";
import { workspaceScopeKey } from "./workspace-prefs";

/**
 * 造一个运行时描述。
 *
 * @param id 运行时 id。
 * @param patch 需要覆盖的字段。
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

describe("countRunningRuntimes", () => {
  it("按机器与工作区统计运行中的会话，未落盘的新会话也计入", () => {
    const runtimes = [
      runtime("rt-1", { workspace: "/local/a", busy: true }),
      runtime("rt-2", { workspace: "/local/a", busy: false }),
      runtime("rt-3", { host: "box-a", workspace: "/srv/a", busy: true, sessionFile: undefined }),
      runtime("rt-4", { host: "box-a", workspace: "/srv/b", busy: true }),
      runtime("rt-5", { host: "box-b", workspace: "/srv/a", busy: true }),
    ];
    const counts = countRunningRuntimes(runtimes);
    expect(counts.byMachine.get("local")).toBe(1);
    expect(counts.byMachine.get("box-a")).toBe(2);
    expect(counts.byMachine.get("box-b")).toBe(1);
    expect(counts.byWorkspace.get(workspaceScopeKey(undefined, "/local/a"))).toBe(1);
    expect(counts.byWorkspace.get(workspaceScopeKey("box-a", "/srv/a"))).toBe(1);
    expect(counts.byWorkspace.get(workspaceScopeKey("box-a", "/srv/b"))).toBe(1);
    expect(counts.byWorkspace.get(workspaceScopeKey("box-b", "/srv/a"))).toBe(1);
  });

  it("没有运行中的会话时返回空表", () => {
    const counts = countRunningRuntimes([runtime("rt-1", { busy: false })]);
    expect(counts.byMachine.size).toBe(0);
    expect(counts.byWorkspace.size).toBe(0);
  });
});

describe("nextAutoExpandMachine", () => {
  it("首次载入或换到另一台机器时展开，新机器键被记录", () => {
    expect(nextAutoExpandMachine(null, "box-a")).toEqual({ nextKey: "box-a", expand: true });
    expect(nextAutoExpandMachine("local", "box-a")).toEqual({ nextKey: "box-a", expand: true });
  });

  it("同一台机器不重复展开（用户手动收起后保持收起）", () => {
    expect(nextAutoExpandMachine("box-a", "box-a")).toEqual({
      nextKey: "box-a",
      expand: false,
    });
  });

  it("活动运行时短暂为空（保存并重启）不清空上次机器键，同机重建不误弹开", () => {
    expect(nextAutoExpandMachine("local", null)).toEqual({ nextKey: "local", expand: false });
    expect(nextAutoExpandMachine("local", "local")).toEqual({ nextKey: "local", expand: false });
  });
});
