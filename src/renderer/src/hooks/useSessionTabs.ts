/**
 * 会话 tab 状态与运行时联动（AGENTS.md §7.16）。
 *
 * Tab 是「已打开会话」的渲染层元数据，不持久化、不保活 pi 进程：
 * - 运行时出现 / 会话落盘 / 切换会话时由 `syncTabsWithRuntimes` 同步绑定；
 * - 运行时回收 / 关闭后已落盘 tab 变 detached，点击时重新 `ensure`；
 * - 关闭 busy tab 先返回 needsConfirm（由 App 弹确认框），确认后再跳过检查执行；
 * - 不新增 IPC、不挂载隐藏会话视图、不转发后台事件。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RuntimeInfo, RuntimeTarget } from "@shared/types";
import type { EnsureResult } from "./useRuntimes";
import {
  nextTabAfterClose,
  syncTabsWithRuntimes,
  tabTarget,
  type SessionTab,
  type SessionTabTarget,
} from "@renderer/lib/session-tabs";

/** 关闭 tab 的返回值：可能需要用户确认（运行中），或已处理。 */
export type CloseTabResult =
  | { needsConfirm: true; runtimeId: string }
  | { closed: true }
  | { closed: false };

/** `useSessionTabs` 的输入选项。 */
export interface UseSessionTabsOptions {
  /** 主进程当前存活运行时列表。 */
  runtimes: RuntimeInfo[];
  /** 当前活动运行时 id。 */
  activeRuntimeId: string | null;
  /** 确保某个会话有进程在跑（复用 useRuntimes.ensure）。 */
  ensure: (target: RuntimeTarget) => Promise<EnsureResult>;
  /** 结束某个运行时（复用 useRuntimes.dispose）。 */
  dispose: (runtimeId: string) => Promise<void>;
  /** 激活已有运行时（复用 useRuntimes.activate）。 */
  activate: (runtimeId: string) => void;
  /** 请求侧边栏定位到目标会话（tab 激活联动，§7.16）。 */
  onReveal: (target: SessionTabTarget) => void;
  /** 写入 App 错误横幅（ensure 失败等）；传 null 清除。 */
  onError: (message: string | null) => void;
  /** 为 true 时清空 tabs（回到欢迎页且非重启 Pi 的过渡态）。 */
  clearWhen?: boolean;
}

/** `useSessionTabs` 对外暴露的控制器。 */
export interface SessionTabsController {
  /** 已打开的 tab（打开顺序）。 */
  tabs: SessionTab[];
  /** 当前活动 tab id（由 activeRuntimeId 派生）。 */
  activeTabId: string | undefined;
  /** 正在重新 ensure 的 detached tab id（tab 上显示加载态）。 */
  openingTabId: string | null;
  /** 激活 / 切换某个 tab；返回是否成功。 */
  activateTab: (tabId: string) => Promise<boolean>;
  /** 关闭某个 tab；busy 且未跳过检查时返回 needsConfirm。 */
  closeTab: (
    tabId: string,
    options?: { skipBusyCheck?: boolean },
  ) => Promise<CloseTabResult>;
}

/**
 * 管理已打开会话 tab 并与运行时列表同步。
 *
 * @param options 运行时、ensure/dispose/激活回调与 reveal 回调。
 * @returns tab 控制器。
 */
export function useSessionTabs({
  runtimes,
  activeRuntimeId,
  ensure,
  dispose,
  activate,
  onReveal,
  onError,
  clearWhen = false,
}: UseSessionTabsOptions): SessionTabsController {
  const [tabs, setTabs] = useState<SessionTab[]>([]);
  const [openingTabId, setOpeningTabId] = useState<string | null>(null);

  /** 生成 tab id 的递增序号（无需全局唯一，仅本次渲染层运行内唯一）。 */
  const nextIdRef = useRef(1);
  /** tabs 的镜像，供异步回调读取最新值。 */
  const tabsRef = useRef<SessionTab[]>([]);
  tabsRef.current = tabs;
  /** runtimes 镜像，避免异步 ensure / close 读到旧列表。 */
  const runtimesRef = useRef<RuntimeInfo[]>([]);
  runtimesRef.current = runtimes;
  /** 当前 activeRuntimeId 镜像。 */
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeRuntimeId;
  /** 正在重新 ensure 的 tab id 镜像（防重复点击）。 */
  const openingRef = useRef<string | null>(null);
  openingRef.current = openingTabId;
  /** 等待当前 detached ensure 完成后要接着激活的 tab（不丢弃用户点击）。 */
  const queuedOpenRef = useRef<string | null>(null);
  /** 已关闭的 tab id：防止在途 ensure 回来后把已关闭的 tab 重新绑定/残留运行时。 */
  const closedTabIdsRef = useRef<Set<string>>(new Set());
  /** 上一次发送给主进程的 tab 保活列表签名（避免 runtimes 每次 busy 变化都重复发 IPC）。 */
  const pinnedSignatureRef = useRef("");

  // 运行时列表变化时同步 tab：新建 / 落盘 / 切换会话 / 解绑。
  useEffect(() => {
    setTabs((previous) =>
      syncTabsWithRuntimes(previous, runtimes, () => `tab-${nextIdRef.current++}`),
    );
  }, [runtimes]);

  // 回到欢迎页（且不在重启 Pi 的切换中）时清空 tabs，避免下次出现陈旧 tab。
  useEffect(() => {
    if (!clearWhen) return;
    for (const tab of tabsRef.current) closedTabIdsRef.current.add(tab.id);
    setTabs([]);
  }, [clearWhen]);

  // 让主进程保活当前打开 tab 绑定的运行时（§7.16）：空闲切走不回收，切回 tab 无需重启
  // pi 进程（大会话的启动+重读历史是切换卡顿的主因）；关闭 tab / 结束运行时释放。
  useEffect(() => {
    const liveIds = new Set(runtimes.map((runtime) => runtime.id));
    const ids = tabs
      .map((tab) => tab.runtimeId)
      .filter((id): id is string => id !== undefined && liveIds.has(id));
    const signature = ids.join(",");
    if (signature === pinnedSignatureRef.current) return;
    pinnedSignatureRef.current = signature;
    void window.runtimeApi.setPinned(ids).catch(() => undefined);
  }, [runtimes, tabs]);

  const activeTabId = useMemo(
    () =>
      activeRuntimeId === null
        ? undefined
        : tabs.find((tab) => tab.runtimeId === activeRuntimeId)?.id,
    [activeRuntimeId, tabs],
  );

  const activateTab = useCallback(
    async (tabId: string): Promise<boolean> => {
      // 已有一个 detached tab 正在 ensure：排队等待，不直接丢弃点击；
      // 否则后台 ensure 完成时会把用户刚点的另一个 tab 覆盖掉。
      if (openingRef.current !== null && openingRef.current !== tabId) {
        queuedOpenRef.current = tabId;
        return false;
      }
      const tab = tabsRef.current.find((item) => item.id === tabId);
      if (!tab) return false;

      const live = tab.runtimeId
        ? runtimesRef.current.find((item) => item.id === tab.runtimeId)
        : undefined;
      if (live) {
        if (live.id !== activeIdRef.current) activate(live.id);
        // 显式 reveal：即使点的是当前 tab，也让侧边栏重新展开/滚动定位。
        onReveal({
          ...(live.host !== undefined ? { host: live.host } : {}),
          workspace: live.workspace,
          ...(live.sessionFile !== undefined ? { sessionFile: live.sessionFile } : {}),
        });
        return true;
      }

      // detached 且没有 sessionFile（未落盘新会话）无法恢复。
      if (tab.sessionFile === undefined) return false;

      openingRef.current = tabId;
      setOpeningTabId(tabId);
      onError(null);
      try {
        const target = tabTarget(tab);
        const result = await ensure({
          ...(target.host !== undefined ? { host: target.host } : {}),
          workspace: target.workspace,
          sessionFile: target.sessionFile,
          createDirectory: false,
        });
        if (!result.ok) {
          onError(result.error);
          return false;
        }
        // 在途期间 tab 已被关闭 / 清空：不能把运行时留成未绑定的幽灵进程。
        if (
          closedTabIdsRef.current.has(tabId) ||
          !tabsRef.current.some((item) => item.id === tabId)
        ) {
          await dispose(result.id).catch(() => undefined);
          return false;
        }
        // 乐观绑定，避免同步 effect 之前 tab 仍显 detached（很短但会闪）。
        setTabs((previous) =>
          previous.map((item) =>
            item.id === tabId ? { ...item, runtimeId: result.id } : item,
          ),
        );
        onReveal(target);
        return true;
      } catch (cause) {
        onError(cause instanceof Error ? cause.message : String(cause));
        return false;
      } finally {
        openingRef.current = null;
        setOpeningTabId(null);
        const queued = queuedOpenRef.current;
        queuedOpenRef.current = null;
        if (queued !== null && tabsRef.current.some((item) => item.id === queued)) {
          void activateTab(queued);
        }
      }
    },
    [activate, dispose, ensure, onError, onReveal],
  );

  const closeTab = useCallback(
    async (
      tabId: string,
      options: { skipBusyCheck?: boolean } = {},
    ): Promise<CloseTabResult> => {
      const currentTabs = tabsRef.current;
      const tab = currentTabs.find((item) => item.id === tabId);
      if (!tab) return { closed: true };
      // detached tab 正在重新 ensure 时不能关闭（UI 也禁用关闭按钮）：
      // 否则在途 ensure 回来后可能把已关 tab 重新绑定 / 留下运行时（评审发现）。
      if (openingRef.current === tabId) return { closed: false };

      const live = tab.runtimeId
        ? runtimesRef.current.find((item) => item.id === tab.runtimeId)
        : undefined;
      if (live?.busy === true && options.skipBusyCheck !== true) {
        return { needsConfirm: true, runtimeId: live.id };
      }

      const isActive = live !== undefined && live.id === activeIdRef.current;
      const neighborId = nextTabAfterClose(currentTabs, tabId);
      const removeTab = (): void => {
        closedTabIdsRef.current.add(tabId);
        setTabs((previous) => previous.filter((item) => item.id !== tabId));
      };

      // 当前活动 tab 且还有相邻 tab：先切到相邻 tab，成功后再结束旧运行时、移除旧 tab。
      // 失败时保留旧 tab（界面仍停在原会话），错误已由 activateTab 展示。
      if (live && isActive && neighborId !== undefined) {
        const switched = await activateTab(neighborId);
        if (!switched) return { closed: false };
        // 必须先 dispose 旧运行时、再移除旧 tab：若先移除，同步 effect 会在
        // 运行时列表里看到尚未被回收的旧运行时并重新新建一个 tab（实测鬼影 tab）。
        await dispose(live.id).catch(() => undefined);
        removeTab();
        return { closed: true };
      }

      // 其他情况同样先结束运行时（若存在），再移除 tab。
      if (live) await dispose(live.id).catch(() => undefined);
      removeTab();
      return { closed: true };
    },
    [activateTab, dispose],
  );

  return {
    tabs,
    activeTabId,
    openingTabId,
    activateTab,
    closeTab,
  };
}
