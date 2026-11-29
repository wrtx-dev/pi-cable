/**
 * 扩展 UI 请求的分类与排队（AGENTS.md §7.11）。
 *
 * 为什么要分类：
 * - `select` / `input` / `editor` 是**工具在向用户要数据**（`ask_user_question`
 *   这类），属于「正在进行的任务的一部分」，应该贴着输入框展示，而不是打断
 *   整个界面；
 * - `confirm` 是**告警/危险确认**，需要用户明确表态，适合用模态挡住其它操作。
 *
 * 这里只放纯函数，便于单独测试：hook 负责订阅与计时，组件负责外观。
 */

import type {
  ExtensionUiConfirmRequest,
  ExtensionUiDialogRequest,
  ExtensionUiEditorRequest,
  ExtensionUiInputRequest,
  ExtensionUiSelectRequest,
} from "@shared/types";

/** 抽屉里展示的三类请求（工具要数据）。 */
export type ExtensionUiDrawerRequest =
  | ExtensionUiSelectRequest
  | ExtensionUiInputRequest
  | ExtensionUiEditorRequest;

/**
 * 判断请求是否应该进抽屉（而不是模态）。
 *
 * @param request 需要回答的请求。
 * @returns 是 select / input / editor 时返回 true。
 */
export function isDrawerRequest(request: ExtensionUiDialogRequest): request is ExtensionUiDrawerRequest {
  return request.method === "select" || request.method === "input" || request.method === "editor";
}

/**
 * 判断请求是否属于告警类（保留模态）。
 *
 * @param request 需要回答的请求。
 * @returns 是 confirm 时返回 true。
 */
export function isAlertRequest(
  request: ExtensionUiDialogRequest,
): request is ExtensionUiConfirmRequest {
  return request.method === "confirm";
}

/** 分类结果。 */
export interface ExtensionUiSplit {
  /** 抽屉队列，保持到达顺序。 */
  drawer: ExtensionUiDrawerRequest[];
  /** 告警队列，保持到达顺序；界面只展示队首。 */
  alerts: ExtensionUiConfirmRequest[];
}

/**
 * 把请求队列拆成「抽屉」与「告警」两路。
 *
 * 为什么要拆而不是各建一个队列：请求到达时无法预知后续是否还有，
 * 单队列 + 分类读取能保证「先到先答」的顺序不被打乱。
 *
 * @param requests 按到达顺序排列的待答请求。
 * @returns 两路队列。
 */
export function splitRequests(requests: readonly ExtensionUiDialogRequest[]): ExtensionUiSplit {
  const drawer: ExtensionUiDrawerRequest[] = [];
  const alerts: ExtensionUiConfirmRequest[] = [];
  for (const request of requests) {
    if (isAlertRequest(request)) alerts.push(request);
    else if (isDrawerRequest(request)) drawer.push(request);
  }
  return { drawer, alerts };
}

/**
 * 把索引收敛到 `[0, total)` 区间。
 *
 * 队列变短（回答掉一个）时索引可能越界，必须夹紧，否则会读到 undefined。
 *
 * @param index 期望索引。
 * @param total 队列长度。
 * @returns 合法索引；长度为 0 时返回 0。
 */
export function clampIndex(index: number, total: number): number {
  if (total <= 0) return 0;
  if (!Number.isFinite(index)) return 0;
  return Math.min(total - 1, Math.max(0, Math.trunc(index)));
}
