/**
 * 消息区上方会话 tab 栏（AGENTS.md §7.16）。
 *
 * 只渲染「已打开的会话 tab」列表（≥2 个时由 App 渲染本组件）：
 * 状态点 / 多机主机徽标 / 会话名 / workspace 短名 / 独立关闭按钮。
 * 不接收流式消息与 token，只依赖 tabs、运行时 busy 状态与会话摘要；
 * 横向滚动用容器 scrollLeft 手动调整，避免带动页面/主区滚动。
 */

import { Loader2, X } from "lucide-react";
import { memo, useEffect, useMemo, useRef } from "react";
import { sessionLabel } from "@renderer/components/SessionItem";
import { useSettings } from "@renderer/hooks/useSettings";
import { sameSessionFile, type SessionTab } from "@renderer/lib/session-tabs";
import { baseName, cn } from "@renderer/lib/utils";
import type { RemoteHostSummary, RuntimeInfo, SessionSummary } from "@shared/types";

/** 找到 tab 对应的会话摘要（优先精确路径，其次 basename 兼容符号链接差异）。 */
function findSessionForTab(
  tab: SessionTab,
  localSessions: SessionSummary[],
  remoteHosts: RemoteHostSummary[],
): SessionSummary | undefined {
  if (!tab.sessionFile) return undefined;
  const list = tab.host
    ? remoteHosts.find((item) => item.host === tab.host)?.sessions ?? []
    : localSessions;
  return (
    list.find((item) => item.path === tab.sessionFile) ??
    list.find((item) => sameSessionFile(item.path, tab.sessionFile))
  );
}

/** 工作区短名：家目录显示 `~`，其余取末段目录名。 */
function workspaceShortName(workspace: string, homeDir: string | undefined): string {
  if (homeDir && workspace === homeDir) return "~";
  return baseName(workspace) || workspace;
}

/**
 * 会话 tab 栏。
 *
 * @param props.tabs 已打开会话（顺序即显示顺序）。
 * @param props.activeTabId 当前活动 tab id。
 * @param props.openingTabId 正在重新 ensure 的 detached tab id。
 * @param props.runtimes 存活运行时（用于取 busy 状态）。
 * @param props.localSessions 本机会话摘要。
 * @param props.remoteHosts 远程主机摘要。
 * @param props.homeDir 本机家目录。
 * @param props.multiMachine 是否存在已导入远程主机（决定是否显示主机徽标）。
 * @param props.onActivate 激活 tab。
 * @param props.onClose 关闭 tab。
 */
function SessionTabsInner({
  tabs,
  activeTabId,
  openingTabId,
  runtimes,
  localSessions,
  remoteHosts,
  homeDir,
  multiMachine,
  onActivate,
  onClose,
}: {
  tabs: SessionTab[];
  activeTabId: string | undefined;
  openingTabId: string | null;
  runtimes: RuntimeInfo[];
  localSessions: SessionSummary[];
  remoteHosts: RemoteHostSummary[];
  homeDir: string | undefined;
  multiMachine: boolean;
  onActivate: (tabId: string) => void;
  onClose: (tabId: string) => void;
}): JSX.Element {
  const { t, language } = useSettings();
  const stripRef = useRef<HTMLDivElement>(null);
  /** 上一次 tabs 列表（用于关闭 tab 后归还焦点）。 */
  const previousTabsRef = useRef(tabs);

  /** 运行时 id → busy 映射（只影响状态点；不依赖会话内容）。 */
  const busyByRuntime = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const runtime of runtimes) map.set(runtime.id, runtime.busy === true);
    return map;
  }, [runtimes]);

  // 关闭 tab 后若焦点因节点卸载掉到 body，归还到新的活动 tab（或无 tab 栏时的输入框）。
  useEffect(() => {
    const previous = previousTabsRef.current;
    previousTabsRef.current = tabs;
    if (tabs.length >= previous.length) return;
    const active = document.activeElement;
    const lost =
      active === null ||
      active === document.body ||
      (active instanceof HTMLElement && active.dataset.sessionTabClose !== undefined);
    if (!lost || document.querySelector('[role="dialog"]')) return;
    const nextTab = stripRef.current?.querySelector<HTMLElement>('[data-session-tab][tabindex="0"]');
    (nextTab ?? document.querySelector<HTMLElement>("textarea"))?.focus();
  }, [tabs]);

  // 活动 tab 变化时只调整 tab 栏自身的 scrollLeft，保证活动 tab 在可视区且不滚动主区。
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip || !activeTabId) return;
    const node = strip.querySelector<HTMLElement>(`[data-session-tab="${activeTabId}"]`);
    if (!node) return;
    const stripRect = strip.getBoundingClientRect();
    const nodeRect = node.getBoundingClientRect();
    if (nodeRect.left < stripRect.left) {
      strip.scrollLeft -= stripRect.left - nodeRect.left + 4;
    } else if (nodeRect.right > stripRect.right) {
      strip.scrollLeft += nodeRect.right - stripRect.right + 4;
    }
  }, [activeTabId, tabs]);

  /**
   * tab 键盘导航：←/→ 移动并激活，Home/End 跳首尾（标准 tablist 自动激活）。
   *
   * @param event 键盘事件。
   * @param index 当前 tab 下标。
   */
  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number): void => {
    let nextIndex = -1;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    if (nextIndex === -1) return;
    const next = tabs[nextIndex];
    if (!next) return;
    event.preventDefault();
    onActivate(next.id);
    // 状态更新后新 tab 的 tabIndex 变 0；下一帧把焦点移过去。
    requestAnimationFrame(() => {
      stripRef.current
        ?.querySelector<HTMLButtonElement>(`[data-session-tab="${next.id}"]`)
        ?.focus();
    });
  };

  return (
    <div
      ref={stripRef}
      role="tablist"
      aria-label={t("tabs.region")}
      data-session-tabs=""
      className={cn(
        // 与顶行共用同一个 top chrome：MainHeader 隐藏自身底线，这里在底部画整条唯一结构线
        // （用绝对定位的伪元素画线，不占 36px 高度，避免影响 §7.11/§7.15 的高度上限公式）。
        "relative flex h-9 shrink-0 items-center gap-1 overflow-x-auto px-2 py-1",
        "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        "after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-border",
      )}
      onWheel={(event) => {
        // 鼠标纵向滚轮横向滚动 tab 栏（避免在主区竖向滚动时卡住）。
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX) && event.deltaY !== 0) {
          event.currentTarget.scrollLeft += event.deltaY;
        }
      }}
    >
      {tabs.map((tab, index) => {
        const active = tab.id === activeTabId;
        const loading = tab.id === openingTabId;
        const busy =
          !loading && tab.runtimeId !== undefined && busyByRuntime.get(tab.runtimeId) === true;
        const session = findSessionForTab(tab, localSessions, remoteHosts);
        const label = session
          ? sessionLabel(session, t, language)
          : tab.title?.trim() || t("sidebar.newSessionBadge");
        const hostLabel = tab.host ?? t("sidebar.localHost");
        const workspaceName = workspaceShortName(
          tab.workspace,
          tab.host === undefined ? homeDir : undefined,
        );
        const detail = `${hostLabel} · ${tab.workspace}`;
        const closeLabel = t("tabs.close", { title: label });
        return (
          <div
            key={tab.id}
            className={cn(
              "group/tab relative flex h-7 min-w-[120px] max-w-[200px] shrink-0 items-center rounded-md transition-colors",
              active
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
            )}
          >
            <button
              type="button"
              role="tab"
              id={`session-tab-${tab.id}`}
              aria-selected={active}
              aria-controls="session-tabpanel"
              aria-label={`${label} · ${detail}`}
              tabIndex={active ? 0 : -1}
              data-session-tab={tab.id}
              data-session-tab-active={active ? "" : undefined}
              data-session-tab-running={busy ? "" : undefined}
              title={`${detail}\n${session?.path ?? tab.sessionFile ?? label}`}
              onClick={() => onActivate(tab.id)}
              onKeyDown={(event) => onTabKeyDown(event, index)}
              className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-l-md pl-2 pr-1 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {loading ? (
                <Loader2
                  className="size-3 shrink-0 animate-spin text-muted-foreground"
                  aria-label={t("tabs.loading")}
                />
              ) : (
                <span
                  className={cn(
                    "size-1.5 shrink-0 rounded-full",
                    busy
                      ? "bg-emerald-500"
                      : active
                        ? "bg-foreground/60"
                        : "bg-muted-foreground/40",
                  )}
                  title={busy ? t("sidebar.runningHint") : undefined}
                />
              )}
              {multiMachine ? (
                <span className="max-w-16 shrink-0 truncate rounded bg-muted px-1 font-mono text-2xs leading-tight text-muted-foreground">
                  {hostLabel}
                </span>
              ) : null}
              <span
                className={cn(
                  "min-w-0 flex-1 truncate text-xs leading-snug",
                  active ? "font-medium text-foreground" : "text-foreground/85",
                )}
              >
                {label}
              </span>
              <span className="max-w-[64px] shrink-0 truncate text-2xs text-muted-foreground/70">
                {workspaceName}
              </span>
            </button>
            <button
              type="button"
              aria-label={closeLabel}
              title={closeLabel}
              disabled={loading}
              data-session-tab-close={tab.id}
              onClick={(event) => {
                event.stopPropagation();
                onClose(tab.id);
              }}
              className={cn(
                "mr-0.5 grid size-6 shrink-0 place-items-center rounded text-muted-foreground/70 transition-colors",
                "hover:bg-background/60 hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                "disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent",
                active ? "opacity-100" : "opacity-0 group-hover/tab:opacity-100",
              )}
            >
              <X className="size-3" />
            </button>
            {active ? (
              <span
                aria-hidden
                className="pointer-events-none absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-foreground/70"
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/**
 * 记忆化导出：流式期间 App 每 33ms 重渲染，tab 栏不依赖 chat entries / token，
 * 数据 props 未变时不应跟着 reconcile（§7.16 性能约束）。
 */
export const SessionTabs = memo(SessionTabsInner, (prev, next) => {
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  for (const key of keys) {
    if (key.startsWith("on")) continue;
    if (prev[key as keyof typeof prev] !== next[key as keyof typeof next]) return false;
  }
  return true;
});
