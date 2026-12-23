/** 侧边栏工作区折叠逻辑（AGENTS.md §7.7）。 */

import { describe, expect, it } from "vitest";
import {
  expandWorkspaceGroupState,
  isWorkspaceGroupOpen,
  revealWorkspaceGroupState,
  toggleWorkspaceGroupState,
  toggleSetKey,
  workspaceScopeKey,
  type WorkspaceGroupPrefs,
} from "./workspace-prefs";

/** 初始空状态。 */
function emptyPrefs(): WorkspaceGroupPrefs {
  return { expanded: new Set(), collapsedCurrent: new Set() };
}

describe("workspace-prefs", () => {
  it("当前分组默认展开，可手动收起再恢复，且不会同时留在 expanded", () => {
    let prefs = emptyPrefs();
    const key = "/w";
    expect(isWorkspaceGroupOpen(key, true, prefs.expanded, prefs.collapsedCurrent)).toBe(true);

    prefs = toggleWorkspaceGroupState(key, true, prefs);
    expect(prefs.collapsedCurrent.has(key)).toBe(true);
    expect(prefs.expanded.has(key)).toBe(false);
    expect(isWorkspaceGroupOpen(key, true, prefs.expanded, prefs.collapsedCurrent)).toBe(false);

    prefs = toggleWorkspaceGroupState(key, true, prefs);
    expect(isWorkspaceGroupOpen(key, true, prefs.expanded, prefs.collapsedCurrent)).toBe(true);
  });

  it("非当前分组手动展开后成为当前分组保持展开；收起当前后切走也不会重新展开", () => {
    let prefs = emptyPrefs();
    const key = "/w";
    // 非当前 A 手动展开 → 成为当前（应展开）。
    prefs = toggleWorkspaceGroupState(key, false, prefs);
    expect(isWorkspaceGroupOpen(key, false, prefs.expanded, prefs.collapsedCurrent)).toBe(true);
    expect(isWorkspaceGroupOpen(key, true, prefs.expanded, prefs.collapsedCurrent)).toBe(true);

    // 成为当前后点击收起 → expanded 同步清理；切走为非当前应保持折叠。
    prefs = toggleWorkspaceGroupState(key, true, prefs);
    expect(prefs.expanded.has(key)).toBe(false);
    expect(isWorkspaceGroupOpen(key, false, prefs.expanded, prefs.collapsedCurrent)).toBe(false);

    // 当前收起后切走，再作为非当前手动展开 → 切回当前时应展开（不再被旧收起记录盖住）。
    prefs = toggleWorkspaceGroupState(key, false, prefs);
    expect(prefs.collapsedCurrent.has(key)).toBe(false);
    expect(isWorkspaceGroupOpen(key, true, prefs.expanded, prefs.collapsedCurrent)).toBe(true);
  });

  it("新会话占位出现时强制展开当前分组", () => {
    const key = "/w";
    let prefs = toggleWorkspaceGroupState(key, true, emptyPrefs());
    expect(prefs.collapsedCurrent.has(key)).toBe(true);
    prefs = expandWorkspaceGroupState(key, prefs);
    expect(prefs.collapsedCurrent.has(key)).toBe(false);
    expect(isWorkspaceGroupOpen(key, true, prefs.expanded, prefs.collapsedCurrent)).toBe(true);
  });

  it("主机作用域键隔离同名路径，本机保持纯路径兼容旧存储", () => {
    expect(workspaceScopeKey(undefined, "/w")).toBe("/w");
    const a = workspaceScopeKey("host-a", "/w");
    const b = workspaceScopeKey("host-b", "/w");
    expect(a).not.toBe(b);
    expect(toggleSetKey(new Set(["/a"]), "/b").size).toBe(2);
  });

  it("revealWorkspaceGroupState 清理收起并加入展开，未变化时返回原对象", () => {
    const key = "/w";
    let prefs = toggleWorkspaceGroupState(key, true, emptyPrefs());
    expect(isWorkspaceGroupOpen(key, true, prefs.expanded, prefs.collapsedCurrent)).toBe(false);
    prefs = revealWorkspaceGroupState(key, prefs);
    expect(prefs.expanded.has(key)).toBe(true);
    expect(prefs.collapsedCurrent.has(key)).toBe(false);
    expect(isWorkspaceGroupOpen(key, true, prefs.expanded, prefs.collapsedCurrent)).toBe(true);
    expect(revealWorkspaceGroupState(key, prefs)).toBe(prefs);
  });
});
