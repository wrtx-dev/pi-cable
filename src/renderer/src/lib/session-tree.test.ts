/**
 * 会话树扁平化（AGENTS.md §7.13，`/tree`）。
 *
 * 覆盖三个容易错的地方：
 * 1. **多根**：Pi 的导航 API 会产生多个根（fork 出来的分支），不能假设只有一个；
 * 2. **活动分支**：从 `leafId` 沿 `parentId` 上溯，旁支不能被高亮；
 * 3. **可分叉**：只有用户消息能 fork（工具结果 / 助手回复都不行）。
 */

import { describe, expect, it } from "vitest";
import type { SessionTreeNode, SessionTreeView } from "@shared/types";
import { activeBranchIds, flattenTree } from "./session-tree";

/**
 * 造一个节点。
 *
 * @param entryId id。
 * @param role 角色（可选）。
 * @param children 子节点。
 * @param preview 预览。
 * @returns 节点。
 */
function node(
  entryId: string,
  role: string | undefined,
  children: SessionTreeNode[] = [],
  preview = entryId,
): SessionTreeNode {
  return {
    entryId,
    parentId: null,
    type: "message",
    role,
    preview,
    children,
  };
}

/** 线性会话：u1 → a1 → u2（叶子）。 */
function linearView(): SessionTreeView {
  const u1 = node("u1", "user");
  const a1 = node("a1", "assistant");
  const u2 = node("u2", "user");
  u1.children = [a1];
  a1.children = [u2];
  return { nodes: [u1], leafId: "u2" };
}

describe("flattenTree", () => {
  it("先序展开，深度随层级递增", () => {
    const rows = flattenTree(linearView());
    expect(rows.map((row) => [row.entryId, row.depth])).toEqual([
      ["u1", 0],
      ["a1", 1],
      ["u2", 2],
    ]);
  });

  it("活动分支从叶子往上高亮，旁支不高亮", () => {
    const root = node("u1", "user");
    const main = node("a1", "assistant");
    const branchA = node("u2", "user");
    const branchB = node("u3", "user");
    a_main(root, main);
    main.children = [branchA, branchB];

    const rows = flattenTree({
      nodes: [root],
      // 当前叶子在 branchA 上：branchB 是旁支。
      leafId: "u2",
    });

    const byId = new Map(rows.map((row) => [row.entryId, row]));
    expect(byId.get("u1")?.onActiveBranch).toBe(true);
    expect(byId.get("a1")?.onActiveBranch).toBe(true);
    expect(byId.get("u2")?.onActiveBranch).toBe(true);
    expect(byId.get("u3")?.onActiveBranch).toBe(false);
    expect(byId.get("u2")?.isLeaf).toBe(true);
    expect(byId.get("u3")?.isLeaf).toBe(false);
  });

  it("多根都会展开（不假设只有一棵树）", () => {
    const first = node("r1", "user");
    const second = node("r2", "user");
    const rows = flattenTree({ nodes: [first, second], leafId: "r2" });

    expect(rows.map((row) => row.entryId)).toEqual(["r1", "r2"]);
    expect(rows.every((row) => row.depth === 0)).toBe(true);
  });

  it("只有带文本的用户消息可以分叉", () => {
    const rows = flattenTree(linearView());
    const byId = new Map(rows.map((row) => [row.entryId, row]));
    expect(byId.get("u1")?.canFork).toBe(true);
    expect(byId.get("u2")?.canFork).toBe(true);
    expect(byId.get("a1")?.canFork).toBe(false);

    // 空文本的用户消息分叉出去会得到一个空会话，提示也会失真。
    const empty = flattenTree({ nodes: [node("u9", "user", [], "")], leafId: "u9" });
    expect(empty[0]?.canFork).toBe(false);
  });

  it("结构以 children 为准：parentId 缺失或冲突都不影响活动分支", () => {
    const root = node("u1", "user");
    const child = node("a1", "assistant");
    // 故意把 parentId 写错。
    child.parentId = "wrong";
    root.children = [child];

    const rows = flattenTree({ nodes: [root], leafId: "a1" });
    const byId = new Map(rows.map((row) => [row.entryId, row]));
    expect(byId.get("a1")?.onActiveBranch).toBe(true);
    expect(byId.get("a1")?.isLeaf).toBe(true);
  });

  it("leafId 不在树里时回退到最后一个叶子（否则整棵树没有高亮）", () => {
    const rows = flattenTree({ nodes: [node("u1", "user", [node("a1", "assistant")])], leafId: "ghost" });
    const byId = new Map(rows.map((row) => [row.entryId, row]));
    expect(byId.get("a1")?.onActiveBranch).toBe(true);
    expect(byId.get("a1")?.isLeaf).toBe(true);
  });

  it("重复 id 只展开一次（子树不会消失两次）", () => {
    const first = node("dup", "user", [node("a1", "assistant")]);
    const second = node("dup", "user", [node("a2", "assistant")]);
    const rows = flattenTree({ nodes: [first, second], leafId: "a1" });

    expect(rows.map((row) => row.entryId)).toEqual(["dup", "a1"]);
  });

  it("深层线性会话不会爆栈（显式栈）", () => {
    // 5000 层：递归实现会在这里抛 RangeError。
    let leaf = node("n4999", "user");
    for (let index = 4998; index >= 0; index -= 1) {
      const parent = node(`n${index}`, index % 2 === 0 ? "user" : "assistant");
      parent.children = [leaf];
      leaf = parent;
    }
    const rows = flattenTree({ nodes: [leaf], leafId: "n4999" });

    expect(rows).toHaveLength(5000);
    expect(rows.at(-1)?.depth).toBe(4999);
  });

  it("非消息 entry（压缩摘要等）可以显示但不参与分叉", () => {
    const summary: SessionTreeNode = {
      entryId: "c1",
      parentId: null,
      type: "compaction",
      preview: "摘要",
      children: [],
    };
    const rows = flattenTree({ nodes: [summary], leafId: "c1" });

    expect(rows).toHaveLength(1);
    expect(rows[0]?.type).toBe("compaction");
    expect(rows[0]?.canFork).toBe(false);
  });

  it("空会话返回空列表", () => {
    expect(flattenTree({ nodes: [], leafId: null })).toEqual([]);
  });
});

describe("activeBranchIds", () => {
  it("leafId 为空时回退到最后一个叶子", () => {
    // 回退而不是「没有活动分支」：否则界面会变成一棵没有任何高亮的干树。
    expect([...activeBranchIds({ nodes: [node("u1", "user")], leafId: null })]).toEqual(["u1"]);
  });

  it("leafId 不在树里时同样回退（不崩、不残留幽灵 id）", () => {
    const ids = activeBranchIds({ nodes: [node("u1", "user")], leafId: "ghost" });
    expect([...ids]).toEqual(["u1"]);
  });

  it("树为空时没有活动分支", () => {
    expect(activeBranchIds({ nodes: [], leafId: "ghost" }).size).toBe(0);
  });

  it("父链成环时不会死循环（损坏的会话文件）", () => {
    const a = node("a", "user");
    const b = node("b", "assistant");
    a.children = [b];
    b.children = [a];
    const ids = activeBranchIds({ nodes: [a], leafId: "b" });
    // 至少能终止，且包含链上的节点。
    expect(ids.has("a")).toBe(true);
    expect(ids.has("b")).toBe(true);
  });
});

/**
 * 把子节点挂到父节点上（测试里少写两层赋值）。
 *
 * @param parent 父节点。
 * @param child 子节点。
 */
function a_main(parent: SessionTreeNode, child: SessionTreeNode): void {
  child.parentId = parent.entryId;
  parent.children = [child];
}
