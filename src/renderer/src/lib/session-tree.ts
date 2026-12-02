/**
 * 会话树的扁平化（AGENTS.md §7.13，对齐 TUI 的 `/tree`）。
 *
 * 界面用一张竖表展示树：每行缩进反映层级，当前分支上的节点高亮，用户消息可以
 * 「从此分叉」。这里只做纯计算 —— 树可能很深（线性会话的深度 = 消息数）、
 * 也可能有多个根（Pi 的导航 API 会产生多根）。
 *
 * **只读**：协议没有「移动 leaf」的命令，所以不存在「点击切换分支」。
 *
 * 两个实现细节值得记住：
 * - 用**显式栈**而不是递归：几千条消息的线性会话递归会爆栈；
 * - 父链以 `children` 嵌套为准。`parentId` 在老会话 / 合成数据里可能缺失，
 *   结构却仍然完整；两者冲突时以嵌套为准。
 */

import type { SessionTreeNode, SessionTreeView } from "@shared/types";

/** 扁平行（按先序展开）。 */
export interface TreeRow {
  /** entry id。 */
  entryId: string;
  /** 层级（根为 0）。 */
  depth: number;
  /** entry 类型。 */
  type: string;
  /** 角色（仅消息有）。 */
  role?: string;
  /** 文本预览。 */
  preview: string;
  /** Pi 的分支标签（用户用 `/tree` 打过的）。 */
  label?: string;
  /** 是否在当前活动分支上（从叶子往上直到根）。 */
  onActiveBranch: boolean;
  /** 是否是当前叶子。 */
  isLeaf: boolean;
  /** 能否「从此分叉」（只有**有文本的**用户消息可以）。 */
  canFork: boolean;
}

/**
 * 收集父链（子 → 父）与叶子 id。
 *
 * `leafId` 在树里找不到时（实测：手工写入的会话里 Pi 会归一化 id，
 * `leafId` 与 `entry.id` 可能不同源）回退到「最后一个叶子节点」，
 * 否则整棵树会没有任何高亮，用户无从判断当前在哪儿。
 *
 * @param view 会话树。
 * @returns 父链映射与生效的叶子 id。
 */
export function resolveBranch(
  view: SessionTreeView,
): { parents: Map<string, string | null>; leafId: string | null } {
  const parents = new Map<string, string | null>();
  const visited = new Set<string>();
  /** 先序最后一个没有子节点的 id（leafId 找不到时的回退）。 */
  let lastLeaf: string | null = null;

  // 显式栈：线性会话的深度等于消息数，递归会爆栈。
  const stack: Array<{ node: SessionTreeNode; parent: string | null }> = view.nodes
    .map((node) => ({ node, parent: null }))
    .reverse();

  while (stack.length > 0) {
    const { node, parent } = stack.pop() as { node: SessionTreeNode; parent: string | null };
    // 防环：损坏的会话文件里子节点可能指回祖先。
    if (visited.has(node.entryId)) continue;
    visited.add(node.entryId);
    parents.set(node.entryId, parent);
    if (node.children.length === 0) lastLeaf = node.entryId;

    for (let index = node.children.length - 1; index >= 0; index -= 1) {
      stack.push({ node: node.children[index] as SessionTreeNode, parent: node.entryId });
    }
  }

  const leafId = view.leafId && visited.has(view.leafId) ? view.leafId : lastLeaf;
  return { parents, leafId };
}

/**
 * 收集活动分支上的 entry id。
 *
 * @param view 会话树。
 * @returns 从叶子到根的 id 集合；没有叶子时为空集合。
 */
export function activeBranchIds(view: SessionTreeView): Set<string> {
  const { parents, leafId } = resolveBranch(view);
  const ids = new Set<string>();
  let current = leafId;
  // 防御成环：最多走「节点数 + 1」步。
  let guard = parents.size + 1;
  while (current && guard > 0 && !ids.has(current)) {
    ids.add(current);
    current = parents.get(current) ?? null;
    guard -= 1;
  }
  return ids;
}

/**
 * 把树按先序展开成表格行。
 *
 * @param view 会话树。
 * @returns 扁平行列表（父节点一定在子节点之前）。
 */
export function flattenTree(view: SessionTreeView): TreeRow[] {
  const active = activeBranchIds(view);
  const { leafId } = resolveBranch(view);
  const rows: TreeRow[] = [];
  const visited = new Set<string>();

  const stack: Array<{ node: SessionTreeNode; depth: number }> = view.nodes
    .map((node) => ({ node, depth: 0 }))
    .reverse();

  while (stack.length > 0) {
    const { node, depth } = stack.pop() as { node: SessionTreeNode; depth: number };
    // 同一套防环：重复 id 的子树只展开一次（第二次跳过）。
    if (visited.has(node.entryId)) continue;
    visited.add(node.entryId);

    rows.push({
      entryId: node.entryId,
      depth,
      type: node.type,
      role: node.role,
      preview: node.preview,
      label: node.label,
      onActiveBranch: active.has(node.entryId),
      isLeaf: node.entryId === leafId,
      // 只有**有文本的**用户消息能作为分叉点：空文本分叉出去会得到一个空会话，
      // 而提示会说「原文放回了输入框」，与实际不符。
      canFork: node.role === "user" && node.preview.trim() !== "",
    });

    for (let index = node.children.length - 1; index >= 0; index -= 1) {
      stack.push({ node: node.children[index] as SessionTreeNode, depth: depth + 1 });
    }
  }

  return rows;
}
