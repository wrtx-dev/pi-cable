/**
 * 「活动会话」纯逻辑单测（AGENTS.md §7.7）。
 *
 * 覆盖跨机器运行中会话的筛选排序与机器 / 工作区计数（含尚未落盘的新会话）。
 */

import { describe, expect, it } from "vitest";
import type { RuntimeInfo } from "@shared/types";
import {
  countRunningRuntimes,
  nextAutoExpandMachine,
  selectActiveRuntimes,
} from "./sidebar-activity";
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

describe("selectActiveRuntimes", () => {
  it("只保留运行中或当前活动的会话，运行中优先、当前活动其次，空后台被忽略", () => {
    const runtimes = [
      runtime("rt-1", { workspace: "/local-a", busy: false }),
      runtime("rt-2", { workspace: "/local-b", busy: false }),
      runtime("rt-3", { host: "box-a", workspace: "/srv/a", busy: true }),
      runtime("rt-4", { host: "box-b", workspace: "/srv/b", busy: true }),
    ];
    const selected = selectActiveRuntimes(runtimes, "rt-2");
    expect(selected.map((item) => item.id)).toEqual(["rt-3", "rt-4", "rt-2"]);
  });

  it("当前活动也在运行时排在最前（同为运行中时当前优先）", () => {
    const runtimes = [
      runtime("rt-1", { host: "box-a", workspace: "/srv/a", busy: true }),
      runtime("rt-2", { workspace: "/local", busy: true }),
      runtime("rt-3", { workspace: "/local-2", busy: false }),
    ];
    expect(selectActiveRuntimes(runtimes, "rt-2").map((item) => item.id)).toEqual([
      "rt-2",
      "rt-1",
    ]);
  });

  it("没有活动 id 时仍保留所有运行中的会话（保持创建顺序）", () => {
    const runtimes = [
      runtime("rt-1", { workspace: "/a", busy: true }),
      runtime("rt-2", { workspace: "/b", busy: true }),
    ];
    expect(selectActiveRuntimes(runtimes, undefined).map((item) => item.id)).toEqual([
      "rt-1",
      "rt-2",
    ]);
  });

  it("只有一个空闲当前会话时返回单条（由调用方决定不显示面板）", () => {
    expect(selectActiveRuntimes([runtime("rt-1")], "rt-1").map((item) => item.id)).toEqual([
      "rt-1",
    ]);
  });
});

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
