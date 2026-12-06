/**
 * 扩展 UI 子协议的前端状态（docs/rpc-extension-ui.md）。
 *
 * 职责：
 * - 订阅 `extension_ui_request`，按「抽屉 / 模态」两类分流（§7.11）：
 *   `select` / `input` / `editor` 进抽屉（贴输入框，可前后翻页），
 *   `confirm` 走模态（告警必须让用户明确表态）；通知类转成一次性提示；
 * - 把用户的回答 / 取消回给主进程，由主进程写回 Pi 的 stdin；
 * - 维护 `setStatus` / `setWidget` / `set_editor_text` 这些 fire-and-forget 状态。
 *
 * 不做的事：不直接操作 Pi 的传输层，也不解析原始 JSON —— 主进程已经把载荷
 * 收窄成 `ExtensionUiRequest`（`normalizeExtensionUiRequest`）。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  type ExtensionUiDrawerRequest,
  clampIndex,
  splitRequests,
} from "@renderer/lib/extension-ui-queue";
import type {
  ExtensionUiConfirmRequest,
  ExtensionUiDialogRequest,
  ExtensionUiRequest,
  ExtensionUiResponse,
} from "@shared/types";

/** 自动过期的时长：警告与错误留久一点，方便读完。 */
const TOAST_TTL_MS: Record<"info" | "warning" | "error", number> = {
  info: 5000,
  warning: 8000,
  error: 10000,
};

/** 超时请求的收尾延迟：避免与 Pi 侧自动 resolve 抢同一条响应。 */
const TIMEOUT_GRACE_MS = 250;

/** 一条瞬时通知。 */
export interface ExtensionUiToast {
  /** 请求 id，用于去重与关闭。 */
  id: string;
  /** 文案。 */
  message: string;
  /** 严重程度，决定配色。 */
  kind: "info" | "warning" | "error";
}

/** 编辑器区域的文本块。 */
export interface ExtensionUiWidgetState {
  /** 位于输入框上方。 */
  above: string[];
  /** 位于输入框下方。 */
  below: string[];
}

/** 抽屉当前展示的题目。 */
export interface ExtensionUiDrawerState {
  /** 当前题目。 */
  request: ExtensionUiDrawerRequest;
  /** 从 0 开始的序号（用于「2/3」与前进后退边界）。 */
  index: number;
  /** 抽屉队列总长度。 */
  total: number;
}

/** 扩展 UI 控制器，供 App 组装界面。 */
export interface ExtensionUiController {
  /** 抽屉里的当前题目；没有「要数据」的请求时为 null。 */
  drawer: ExtensionUiDrawerState | null;
  /** 需要模态确认的告警（队首）；没有时为 null。 */
  alert: ExtensionUiConfirmRequest | null;
  /** 瞬时通知。 */
  toasts: ExtensionUiToast[];
  /** 扩展设置的状态栏条目，按插入顺序。 */
  statuses: Array<{ key: string; text: string }>;
  /** 输入框上 / 下的文本块。 */
  widget: ExtensionUiWidgetState;
  /**
   * 最近一次 `set_editor_text`。
   *
   * 带 `seq` 是因为同一段文本可能被连续设置两次，靠引用比较会漏掉第二次。
   */
  editorText: { text: string; seq: number } | null;
  /** 抽屉：回答当前题目（select 传选项文本，input/editor 传输入内容）。 */
  respondDrawer: (value: string) => void;
  /** 抽屉：取消当前题目（扩展收到 undefined）。 */
  cancelDrawer: () => void;
  /** 抽屉：翻到上一题；已在第一题时无动作。 */
  prevDrawer: () => void;
  /** 抽屉：翻到下一题；已在最后一题时无动作。 */
  nextDrawer: () => void;
  /** 告警：确认 / 拒绝。 */
  respondAlert: (confirmed: boolean) => void;
  /** 告警：取消（扩展收到 `false`）。 */
  cancelAlert: () => void;
  /** 手动关闭一条通知（也会在 TTL 到点后自动关闭）。 */
  dismissToast: (id: string) => void;
}

/**
 * 判断请求是否是「需要回答」的对话框。
 *
 * @param request 扩展 UI 请求。
 * @returns 需要回答时返回 true。
 */
function isDialogRequest(request: ExtensionUiRequest): request is ExtensionUiDialogRequest {
  return (
    request.method === "select" ||
    request.method === "confirm" ||
    request.method === "input" ||
    request.method === "editor"
  );
}

/**
 * 订阅扩展 UI 请求并维护界面所需状态。
 *
 * @returns 控制器对象；组件卸载时会退订并清掉未完成的定时器。
 */
export function useExtensionUi(runtimeId: string): ExtensionUiController {
  const [dialogs, setDialogs] = useState<ExtensionUiDialogRequest[]>([]);
  /**
   * 抽屉当前翻到第几题。
   *
   * 用户可能同时收到多个「要数据」的请求（多个扩展，或扩展并发发问），
   * 允许他先在题目之间前后翻看，再决定回答顺序。
   */
  const [drawerIndex, setDrawerIndex] = useState(0);
  const [toasts, setToasts] = useState<ExtensionUiToast[]>([]);
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const [widgets, setWidgets] = useState<Record<string, { lines: string[]; below: boolean }>>({});
  const [editorText, setEditorText] = useState<{ text: string; seq: number } | null>(null);

  /** 自增序号，用于让编辑器预填可以重复触发。 */
  const editorSeqRef = useRef(0);
  /**
   * 队列的镜像。
   *
   * 回答动作要读「当前队首」，但 setState 的 updater 里不能带副作用
   * （dev 下 StrictMode 会重复调用，等于给 Pi 发两条响应），
   * 因此这里用 ref 读取最新队列，副作用留在事件处理器里。
   */
  const dialogsRef = useRef<ExtensionUiDialogRequest[]>([]);
  /** 每个对话框的超时定时器，卸载时统一清理。 */
  const dialogTimersRef = useRef(new Map<string, number>());
  /** 每条通知的过期定时器。 */
  const toastTimersRef = useRef(new Map<string, number>());

  /**
   * 从队列里移除某个对话框。
   *
   * @param id 请求 id。
   */
  const removeDialog = useCallback((id: string) => {
    const timer = dialogTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      dialogTimersRef.current.delete(id);
    }
    setDialogs((previous) => previous.filter((item) => item.id !== id));
  }, []);

  /**
   * 回答对话框。
   *
   * @param id 请求 id。
   * @param response 响应载荷（不含 id 与 type）。
   */
  const answer = useCallback(
    (id: string, response: Omit<ExtensionUiResponse, "id" | "type">) => {
      removeDialog(id);
      // 运行时已经结束（例如用户关掉了会话）：丢弃响应即可，不必报错。
      if (runtimeId === "") return;
      const payload = { type: "extension_ui_response", id, ...response } as ExtensionUiResponse;
      // 传输层可能已停止（用户在弹窗期间重启了 Pi），此时忽略即可。
      void window.runtimeApi.respondExtensionUi(runtimeId, payload).catch(() => undefined);
    },
    [removeDialog, runtimeId],
  );

  /**
   * 读取当前的分类视图（抽屉 / 告警）。
   *
   * 回答动作必须基于 ref 里的最新队列，理由见 `dialogsRef` 的注释。
   */
  const currentSplit = useCallback(() => splitRequests(dialogsRef.current), []);

  const cancelDrawer = useCallback(() => {
    const { drawer } = currentSplit();
    const target = drawer[clampIndex(drawerIndex, drawer.length)];
    if (target) answer(target.id, { cancelled: true });
  }, [answer, currentSplit, drawerIndex]);

  const respondDrawer = useCallback(
    (value: string) => {
      const { drawer } = currentSplit();
      const target = drawer[clampIndex(drawerIndex, drawer.length)];
      if (target) answer(target.id, { value });
    },
    [answer, currentSplit, drawerIndex],
  );

  const cancelAlert = useCallback(() => {
    const { alerts } = currentSplit();
    const target = alerts[0];
    // confirm 的取消语义是 `confirmed: false`（docs/rpc-extension-ui.md）。
    if (target) answer(target.id, { confirmed: false });
  }, [answer, currentSplit]);

  const respondAlert = useCallback(
    (confirmed: boolean) => {
      const { alerts } = currentSplit();
      const target = alerts[0];
      if (target) answer(target.id, { confirmed });
    },
    [answer, currentSplit],
  );

  const prevDrawer = useCallback(() => {
    setDrawerIndex((previous) => {
      const { drawer } = splitRequests(dialogsRef.current);
      return clampIndex(previous - 1, drawer.length);
    });
  }, []);

  const nextDrawer = useCallback(() => {
    setDrawerIndex((previous) => {
      const { drawer } = splitRequests(dialogsRef.current);
      return clampIndex(previous + 1, drawer.length);
    });
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((previous) => previous.filter((item) => item.id !== id));
  }, []);

  /**
   * 处理一条扩展 UI 请求。
   *
   * @param request 主进程归一化后的请求。
   */
  const handleRequest = useCallback(
    (request: ExtensionUiRequest) => {
      // ---- 对话框：入队，并按 request.timeout 设置自动收起 ----
      if (isDialogRequest(request)) {
        setDialogs((previous) =>
          // 重载后可能先补了 pending 再收到订阅回放，按 id 去重。
          previous.some((item) => item.id === request.id) ? previous : [...previous, request],
        );

        if (typeof request.timeout === "number" && request.timeout > 0) {
          const timer = window.setTimeout(() => {
            dialogTimersRef.current.delete(request.id);
            setDialogs((previous) => previous.filter((item) => item.id !== request.id));
            // Pi 侧此时已按默认值 resolve，这条响应会被它静默丢弃（rpc-mode 会忽略未知 id）。
            void window.runtimeApi
              .respondExtensionUi(runtimeId, {
                type: "extension_ui_response",
                id: request.id,
                cancelled: true,
              })
              .catch(() => undefined);
          }, request.timeout + TIMEOUT_GRACE_MS);
          dialogTimersRef.current.set(request.id, timer);
        }
        return;
      }

      switch (request.method) {
        case "notify": {
          const kind = request.notifyType ?? "info";
          setToasts((previous) => [
            ...previous.filter((item) => item.id !== request.id),
            { id: request.id, message: request.message, kind },
          ]);
          const timer = window.setTimeout(() => {
            toastTimersRef.current.delete(request.id);
            setToasts((previous) => previous.filter((item) => item.id !== request.id));
          }, TOAST_TTL_MS[kind]);
          toastTimersRef.current.set(request.id, timer);
          return;
        }

        case "setStatus": {
          setStatuses((previous) => {
            const next = { ...previous };
            // statusText 缺省 = 清除该键，而不是显示空串。
            if (request.statusText === undefined) delete next[request.statusKey];
            else next[request.statusKey] = request.statusText;
            return next;
          });
          return;
        }

        case "setWidget": {
          setWidgets((previous) => {
            const next = { ...previous };
            if (request.widgetLines === undefined) delete next[request.widgetKey];
            else
              next[request.widgetKey] = {
                lines: request.widgetLines,
                below: request.widgetPlacement === "belowEditor",
              };
            return next;
          });
          return;
        }

        case "set_editor_text": {
          editorSeqRef.current += 1;
          setEditorText({ text: request.text, seq: editorSeqRef.current });
          return;
        }

        // setTitle 有意忽略：窗口标题属于产品标识（§7.5）。
        default:
          return;
      }
    },
    // `runtimeId` 必须进依赖：超时自动取消时要带着**当前**运行时 id 发响应，
    // 闭包停在首帧（""）会让响应必然失败，Pi 侧一直阻塞到它自己的超时。
    [runtimeId],
  );

  useEffect(() => {
    dialogsRef.current = dialogs;
  }, [dialogs]);

  // 换运行时（多会话并行时切到别的会话）必须清空上一个会话的界面状态：
  // 否则 B 的提问抽屉会跟到 A 的界面里（实测）。
  useEffect(() => {
    setDialogs([]);
    setToasts([]);
    setStatuses({});
    setWidgets({});
    setEditorText(null);
  }, [runtimeId]);

  // 订阅 + 补齐窗口重载期间漏掉的对话框。
  useEffect(() => {
    // 没有活动运行时不订阅：此时任何请求都无处投递。
    if (runtimeId === "") return;
    // 只处理本运行时的请求：多个会话并行时，别的会话的弹窗不该出现在这里。
    const unsubscribe = window.runtimeApi.onExtensionUi((request, id) => {
      if (id === runtimeId) handleRequest(request);
    });
    // 子进程退出/启动失败时，等待中的对话框永远不会有人回答：直接清空，
    // 否则界面会留下一个点不动的模态（扩展已随进程消失）。
    const unsubscribeStatus = window.runtimeApi.onStatus((status, id) => {
      if (id !== runtimeId) return;
      if (status.phase !== "exited" && status.phase !== "error") return;
      for (const timer of dialogTimersRef.current.values()) window.clearTimeout(timer);
      dialogTimersRef.current.clear();
      setDialogs([]);
      dialogsRef.current = [];
    });
    // 订阅不会回放历史请求，这里补一次当前仍在等待的对话框（dev HMR 尤其需要）。
    void window.runtimeApi.getPendingExtensionUi(runtimeId).then((pending) => {
      setDialogs((previous) => {
        const seen = new Set(previous.map((item) => item.id));
        return [...previous, ...pending.filter((item) => !seen.has(item.id))];
      });
    });

    return () => {
      unsubscribe();
      unsubscribeStatus();
      for (const timer of dialogTimersRef.current.values()) window.clearTimeout(timer);
      for (const timer of toastTimersRef.current.values()) window.clearTimeout(timer);
      dialogTimersRef.current.clear();
      toastTimersRef.current.clear();
    };
  }, [handleRequest, runtimeId]);

  const statusList = Object.entries(statuses).map(([key, text]) => ({ key, text }));
  const widgetLines = Object.values(widgets);
  const { drawer, alerts } = splitRequests(dialogs);
  // 队列变短（答掉一题）时索引可能越界，读取时就地夹紧，不做额外 effect。
  const safeIndex = clampIndex(drawerIndex, drawer.length);
  const currentDrawer = drawer[safeIndex];

  return {
    drawer: currentDrawer
      ? { request: currentDrawer, index: safeIndex, total: drawer.length }
      : null,
    alert: alerts[0] ?? null,
    toasts,
    statuses: statusList,
    widget: {
      above: widgetLines.filter((item) => !item.below).flatMap((item) => item.lines),
      below: widgetLines.filter((item) => item.below).flatMap((item) => item.lines),
    },
    editorText,
    respondDrawer,
    cancelDrawer,
    prevDrawer,
    nextDrawer,
    respondAlert,
    cancelAlert,
    dismissToast,
  };
}
