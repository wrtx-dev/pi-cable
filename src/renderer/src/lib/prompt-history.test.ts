/** 历史命令导航的单测（AGENTS.md §7.1）。 */

import { describe, expect, it } from "vitest";
import { navigateHistory } from "./prompt-history";

const history = ["第一条", "!ls -la", "第三条"];

describe("navigateHistory", () => {
  it("第一次按 ↑ 取最新一条", () => {
    expect(navigateHistory({ history, index: null, direction: "up", draft: "草稿" })).toEqual({
      index: 2,
      value: "第三条",
    });
  });

  it("连续 ↑ 追溯更早，到最早一条就停住", () => {
    const first = navigateHistory({ history, index: 2, direction: "up", draft: "" });
    const second = navigateHistory({ history, index: first.index, direction: "up", draft: "" });
    const third = navigateHistory({ history, index: second.index, direction: "up", draft: "" });
    expect([first.value, second.value, third.value]).toEqual(["!ls -la", "第一条", "第一条"]);
  });

  it("↓ 回到更新的记录，越过最新一条时恢复草稿", () => {
    const back = navigateHistory({ history, index: 0, direction: "down", draft: "草稿" });
    expect(back).toEqual({ index: 1, value: "!ls -la" });

    const latest = navigateHistory({ history, index: 2, direction: "down", draft: "草稿" });
    expect(latest).toEqual({ index: null, value: "草稿" });
  });

  it("空历史时不动", () => {
    expect(navigateHistory({ history: [], index: null, direction: "up", draft: "x" })).toEqual({
      index: null,
      value: "x",
    });
  });
});
