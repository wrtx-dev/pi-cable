/**
 * 侧边栏：左栏的全部内容（品牌行 / 新建入口 / 机器分区与工作区列表 / 底部状态卡插槽）。
 *
 * 列表按 workspace 分组：组间始终按最近活动排序（当前 workspace 不置顶），
 * 当前 workspace 默认展开但可手动收起，其余默认折叠。折叠状态是纯 UI 偏好，
 * 非当前分组的展开集合存在 localStorage（符合 §9.2 的允许范围）。
 * 整列底色是 canvas 灰（§7.2 三层明度），与主区的白只靠明度区分，不画分隔线。
 */

import { FolderPlus, Server } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { BrandBar } from "@renderer/components/BrandBar";
import { MachineSection } from "@renderer/components/MachineSection";
import { WorkspaceGroup } from "@renderer/components/WorkspaceGroup";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Input } from "@renderer/components/ui/input";
import { Tooltip } from "@renderer/components/ui/tooltip";
import { useSettings } from "@renderer/hooks/useSettings";
import { readExpandedMachines, saveExpandedMachines } from "@renderer/lib/machine-prefs";
import { sameSessionFile } from "@renderer/lib/session-tabs";
import { groupByWorkspace, localMachineScope } from "@renderer/lib/session-groups";
import {
  countRunningRuntimes,
  nextAutoExpandMachine,
  type SidebarRevealRequest,
} from "@renderer/lib/sidebar-activity";
import {
  expandWorkspaceGroupState,
  isWorkspaceGroupOpen,
  revealWorkspaceGroupState,
  toggleWorkspaceGroupState,
  workspaceScopeKey,
  type WorkspaceGroupPrefs,
} from "@renderer/lib/workspace-prefs";
import type { RemoteHostSummary, RuntimeInfo } from "@shared/types";
import type { SessionState, SessionSummary } from "@shared/types";

/**
 * 「已展开」集合在 localStorage 中的键名（纯 UI 偏好，不属于业务配置）。
 *
 * 存「展开」而不是「折叠」：§7.7 要求**其余分组默认折叠**，
 * 若存折叠集合，没交互过的分组会因为集合为空而全部展开（首屏铺满）。
 * 换新键名也避免把旧版本存的折叠列表误读成展开列表。
 */
const EXPANDED_KEY = "pi-gui-workspace-expanded";

/**
 * 读取已保存的展开集合。
 *
 * @returns 已展开的 workspace 路径集合；损坏时返回空集。
 */
function readExpanded(): Set<string> {
  try {
    const raw = localStorage.getItem(EXPANDED_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : []);
  } catch {
    return new Set();
  }
}

/**
 * 侧边栏。
 *
 * @param props.sessions 全部历史会话。
 * @param props.session 当前会话状态。
 * @param props.workspace 当前 workspace 绝对路径。
 * @param props.homeDir 家目录，用于分组名缩写与消歧。
 * @param props.onNewWorkspace 打开「新建工作区」对话框（选目录 → 切过去 → 新会话）。
 * @param props.onSwitch 切换会话。
 * @param props.onRename 重命名当前会话。
 * @param props.onNewInWorkspace 在指定工作区新建会话（组标题右侧的 + 按钮，§7.7）。
 * @param props.busy 正在切换 workspace 时禁用入口。
 * @param props.platform 当前平台，品牌行据此给 macOS 红绿灯让位。

 */
function SidebarInner({
  sessions,
  session,
  workspace,
  homeDir,
  onNewWorkspace,
  onSwitch,
  remoteHosts = [],
  onExpandMachine,
  onChooseHosts,
  activeRuntime,
  onRefreshMachine,
  onSwitchRemote,
  onNewRemoteWorkspace,
  onRename,
  onNewInWorkspace,
  running,
  onCloseRuntime,
  runtimes,
  sidebarCollapsed,
  revealRequest,
  busy,
  platform,
}: {
  sessions: SessionSummary[];
  session: SessionState | null;
  workspace: string | undefined;
  homeDir: string | undefined;
  onNewWorkspace: () => void;
  onSwitch: (path: string) => Promise<void>;
  /**
   * 用户导入的远程主机及其会话（§4.2）。
   *
   * `sessions` 为 undefined 表示尚未载入（懒加载：展开分区时才拉，
   * 避免启动时对每台主机都发起 ssh 探测）。
   */
  remoteHosts?: RemoteHostSummary[];
  /**
   * 用户在界面上主动展开某台远程主机时触发。
   *
   * 启动连接由 App 统一负责（导入即连），这里只承担「上次失败、这次再试一次」
   * 的语义：`force` 让 `loadHostSessions` 跳过失败缓存。
   *
   * @param host ssh 别名。
   * @param force 强制重试。
   */
  onExpandMachine?: (host: string, force?: boolean) => void;
  /** 打开「导入远程主机」对话框。 */
  onChooseHosts?: () => void;
  /**
   * 当前活动运行时的远程信息。
   *
   * 远程会话在**发出第一条消息之前不落盘**，列表里也就没有它；不把活动运行时的
   * workspace / sessionFile 传进来，新建的远程工作区会在侧栏里「消失」，
   * 用户也就无法在其中开第二个会话（实测缺陷）。
   */
  activeRuntime?: { host?: string; workspace: string; sessionFile?: string };
  /**
   * 手动刷新某台主机的会话列表。
   *
   * 远程列表没有文件监听，重命名 / 新会话落盘都不会自动反映；
   * 分区标题的刷新按钮是唯一的手动入口。
   */
  onRefreshMachine?: (host: string) => void;
  /**
   * 打开一条**远程**会话。
   *
   * 与 `onSwitch` 分开：远程会话必须带 host 才能路由到正确的 ssh 子进程，
   * 而 `onSwitch(path)` 隐含「本机会话」。
   */
  onSwitchRemote?: (host: string, path: string) => Promise<void>;
  /**
   * 在远程主机上新建工作区（§4.2）。
   *
   * 远端没有目录选择器，入口放在机器分区标题的 `+` 上：点击后由 App
   * 打开「输入远端路径」的对话框。
   */
  onNewRemoteWorkspace?: (host: string, initialPath?: string) => void;
  onRename: (name: string) => Promise<boolean>;
  onNewInWorkspace: (path: string) => Promise<void>;
  /** 正在运行的会话（会话文件路径集合），用于圆点标记与「结束运行」。 */
  running: Set<string>;
  /** 结束某个会话的运行（先确认再中止）。 */
  onCloseRuntime: (path: string) => void;
  /** 全部运行时（含本机与远程），用于分区运行中徽标（§7.7）。 */
  runtimes: RuntimeInfo[];
  /** 侧边栏是否折叠（折叠时 tab 激活不滚动，展开后补定位，§7.16）。 */
  sidebarCollapsed: boolean;
  /** tab 激活发出的侧栏定位请求（§7.16）。 */
  revealRequest?: SidebarRevealRequest | null;
  busy: boolean;
  platform: string | undefined;
}): JSX.Element {
  const { t } = useSettings();
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState("");
  /**
   * 分组折叠状态：`expanded`（非当前组，持久化）+ `collapsedCurrent`（当前组，本次运行内）。
   * 合并为一个状态，切换时同步清理冲突集合（同一键不会既是展开又是收起）。
   */
  const [prefs, setPrefs] = useState<WorkspaceGroupPrefs>(() => ({
    expanded: readExpanded(),
    collapsedCurrent: new Set(),
  }));

  /** 运行中会话按机器 / 工作区的计数，用于分区标题徽标。 */
  const runtimeCounts = useMemo(() => countRunningRuntimes(runtimes), [runtimes]);

  // 非当前分组的展开状态持久化：纯 UI 偏好，允许放 localStorage（§7.7）。
  useEffect(() => {
    try {
      localStorage.setItem(EXPANDED_KEY, JSON.stringify([...prefs.expanded]));
    } catch {
      // 配额 / 禁用存储时不要冒到 ErrorBoundary：折叠偏好丢掉不影响功能。
    }
  }, [prefs.expanded]);

  const currentSessionFile = session?.sessionFile;
  /**
   * 本机分区可用的当前会话 / workspace（M104）。
   *
   * 远程活动运行时不能把远端 workspace / 会话文件传给本机分组：
   * 否则本机分区会补出远端 workspace 的空组并标成当前。
   */
  const localScope = localMachineScope(activeRuntime?.host, currentSessionFile, workspace);
  /** 是否有活动运行时：没有时输入框已禁用，相关占位/强调不该再出现。 */
  const hasActiveRuntime = session !== null;

  /**
   * 滚动容器与「当前 workspace 分组」的 DOM 锚点。
   *
   * 空工作区（刚新建、还没有会话）按活动时间排序天然落在最后；列表一长，
   * 用户切过去后视觉上毫无变化（看起来像「点了没反应」）。这里把它滚进视野。
   */
  const listRef = useRef<HTMLDivElement>(null);

  const groups = useMemo(
    () =>
      groupByWorkspace(
        sessions,
        localScope.currentSessionFile,
        homeDir,
        localScope.activeWorkspace,
      ),
    [sessions, localScope.currentSessionFile, localScope.activeWorkspace, homeDir],
  );

  // 当前 workspace 变化（新建工作区 / 切会话）后，把它的分组滚进可视区。
  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>("[data-current-workspace]");
    node?.scrollIntoView({ block: "nearest" });
  }, [workspace, groups.length]);

  /**
   * 判断某组是否展开。
   *
   * 当前 workspace 默认展开但允许手动收起（`collapsedCurrent`）；其余分组
   * **默认折叠**，只有用户手动展开过的才展开（§7.7）。
   *
   * @param key 带主机作用域的状态键。
   * @param isCurrent 该组是否包含当前会话。
   * @returns 是否展开。
   */
  const isOpen = (key: string, isCurrent: boolean): boolean =>
    isWorkspaceGroupOpen(key, isCurrent, prefs.expanded, prefs.collapsedCurrent);

  /**
   * 切换分组展开状态。
   *
   * @param key 带主机作用域的状态键。
   * @param isCurrent 是否当前分组。
   */
  const toggleGroup = (key: string, isCurrent: boolean): void => {
    setPrefs((previous) => toggleWorkspaceGroupState(key, isCurrent, previous));
  };

  // 新会话尚未落盘时，若当前分组被收起，自动展开以免「新会话」占位被折叠隐藏。
  useEffect(() => {
    if (!hasActiveRuntime || currentSessionFile || !workspace) return;
    const key = workspaceScopeKey(activeRuntime?.host, workspace);
    setPrefs((previous) => expandWorkspaceGroupState(key, previous));
  }, [activeRuntime?.host, currentSessionFile, hasActiveRuntime, workspace]);

  /**
   * 打开重命名对话框并预填当前名称。
   */
  const openRename = (): void => {
    setDraftName(session?.sessionName ?? "");
    setRenaming(true);
  };

  /**
   * 提交重命名。
   */
  const submitRename = async (): Promise<void> => {
    // 失败时保持对话框打开，用户可直接改一版再试。
    const ok = await onRename(draftName);
    if (ok) setRenaming(false);
  };

  /**
   * 机器列表：本机 + 已配置的 ssh 主机（§4.2、§7.7）。
   *
   * 单机时**不渲染机器分区行**，列表与以前一样平铺；接上远程后每台主机
   * 一个可折叠分区，远程会话按 workspace 分组（与本机同一套规则）。
   */
  const machines = useMemo(() => {
    const list: Array<{
      key: string;
      label: string;
      remote: boolean;
      host?: string;
      groups: ReturnType<typeof groupByWorkspace>;
      error?: string;
      loading?: boolean;
      /** 该机器下「当前会话文件」（远程只有在活动主机上才有）。 */
      currentFile?: string;
      /** 该机器下正在运行的会话数（折叠时也能在标题看到）。 */
      runningCount: number;
    }> = [
      {
        key: "local",
        label: t("sidebar.localHost"),
        remote: false,
        groups,
        // 本机分区的当前会话文件同样只取本机作用域：远程活动时传 undefined，
        // 否则多机渲染会拿远端 sessionFile 去比对本机会话条目。
        currentFile: localScope.currentSessionFile,
        runningCount: runtimeCounts.byMachine.get("local") ?? 0,
      },
    ];

    for (const remote of remoteHosts) {
      const isActiveHost = activeRuntime?.host === remote.host;
      list.push({
        key: remote.host,
        label: remote.host,
        remote: true,
        host: remote.host,
        // 活动主机才传 workspace / sessionFile：`groupByWorkspace` 会因此补出
        // 「刚建、还没有会话文件」的空组，并把它标成当前（§7.10 验收 3 的远程版）。
        groups: groupByWorkspace(
          remote.sessions ?? [],
          isActiveHost ? activeRuntime?.sessionFile : undefined,
          homeDir,
          isActiveHost ? activeRuntime?.workspace : undefined,
        ),
        currentFile: isActiveHost ? activeRuntime?.sessionFile : undefined,
        error: remote.ok === false ? remote.error : undefined,
        loading: remote.loading === true,
        runningCount: runtimeCounts.byMachine.get(remote.host) ?? 0,
      });
    }

    return list;
  }, [
    activeRuntime?.host,
    activeRuntime?.sessionFile,
    activeRuntime?.workspace,
    groups,
    homeDir,
    localScope.currentSessionFile,
    remoteHosts,
    runtimeCounts,
    t,
  ]);
  const multiMachine = machines.length > 1;
  const [expandedMachines, setExpandedMachines] = useState<Set<string>>(() => readExpandedMachines());
  /** 上一次活动运行时所在的机器键：仅在真正换机器时自动展开，不干扰手动收起。 */
  const lastActiveMachineRef = useRef<string | null>(null);
  /** 待滚入视口的 reveal 目标（远程列表未到达时保留，后续更新补滚，§7.16）。 */
  const revealTargetRef = useRef<SidebarRevealRequest | null>(null);
  /** reveal 滚动的 rAF 句柄（连续请求只保留最后一次）。 */
  const revealRafRef = useRef<number | null>(null);

  // 机器分区的展开状态也是纯 UI 偏好，同样存 localStorage（§7.7）。
  useEffect(() => {
    saveExpandedMachines(expandedMachines);
  }, [expandedMachines]);

  // 活动运行时换到另一台机器时，自动展开那台机器的分区（§7.7）。
  // 依赖只有 activeMachineKey：用户在同一次会话中手动收起当前机器区块时不会被重新弹开；
  // 切到其它机器再切回来才重新展开。
  const activeMachineKey = activeRuntime ? activeRuntime.host ?? "local" : null;
  useEffect(() => {
    const transition = nextAutoExpandMachine(lastActiveMachineRef.current, activeMachineKey);
    lastActiveMachineRef.current = transition.nextKey;
    if (!transition.expand || activeMachineKey === null) return;
    setExpandedMachines((previous) =>
      previous.has(activeMachineKey) ? previous : new Set(previous).add(activeMachineKey),
    );
  }, [activeMachineKey]);

  /**
   * 把侧栏滚动容器内的活动会话行滚入视口。
   *
   * 只查询 `listRef` 内部的 `[data-current-session]`（当前会话行或未落盘新会话占位），
   * 不会触发主区滚动；返回是否找到并滚动。
   *
   * @returns 找到目标行并执行滚动时 true。
   */
  const scrollToCurrentSession = (): boolean => {
    if (sidebarCollapsed) return false;
    const pending = revealTargetRef.current;
    if (pending === null) return false;
    // 远程主机列表失败时目标行永远不会出现：清掉 pending，避免后续会话刷新时滚到别的行。
    if (pending.host) {
      const remote = remoteHosts?.find((item) => item.host === pending.host);
      if (remote?.ok === false) {
        revealTargetRef.current = null;
        return false;
      }
    }
    const container = listRef.current;
    if (!container) return false;
    const rows = [...container.querySelectorAll<HTMLElement>("[data-current-session]")];
    // 按 host/workspace/sessionFile 精确匹配目标行（不能用泛化的第一个 active 行：
    // 远程列表晚到时可能已经切到别的会话）。
    const row = rows.find((item) => {
      if (pending.sessionFile === undefined) {
        return (
          (activeRuntime?.host ?? undefined) === (pending.host ?? undefined) &&
          activeRuntime?.workspace === pending.workspace &&
          item.dataset.sessionPath === undefined
        );
      }
      return sameSessionFile(item.dataset.sessionPath, pending.sessionFile);
    });
    if (!row) return false;
    row.scrollIntoView({ block: "nearest", inline: "nearest" });
    return true;
  };

  /**
   * 计划一次 reveal 滚动（双 rAF 等展开状态提交到 DOM）。
   */
  const scheduleRevealScroll = (): void => {
    if (revealRafRef.current !== null) cancelAnimationFrame(revealRafRef.current);
    revealRafRef.current = requestAnimationFrame(() => {
      revealRafRef.current = requestAnimationFrame(() => {
        revealRafRef.current = null;
        if (revealTargetRef.current === null) return;
        if (scrollToCurrentSession()) revealTargetRef.current = null;
      });
    });
  };

  // 显式定位请求（tab 激活 / 关闭后切相邻 tab，§7.16）：
  // 展开目标机器分区与 workspace 分组，并滚动到活动会话行。
  useEffect(() => {
    if (!revealRequest) return;
    revealTargetRef.current = revealRequest;
    const machineKey = revealRequest.host ?? "local";
    setExpandedMachines((previous) =>
      previous.has(machineKey) ? previous : new Set(previous).add(machineKey),
    );
    const scopeKey = workspaceScopeKey(revealRequest.host, revealRequest.workspace);
    setPrefs((previous) => revealWorkspaceGroupState(scopeKey, previous));
    scheduleRevealScroll();
    // scheduleRevealScroll 使用当次渲染的 sidebarCollapsed；仅在 seq 变化时触发。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealRequest]);

  // 目标行晚到（远程列表加载完成 / 会话刷新）或侧栏从折叠恢复时补滚。
  useEffect(() => {
    if (sidebarCollapsed || revealTargetRef.current === null) return;
    scheduleRevealScroll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions, remoteHosts, sidebarCollapsed]);

  // 卸载时取一次 rAF。
  useEffect(
    () => () => {
      if (revealRafRef.current !== null) cancelAnimationFrame(revealRafRef.current);
    },
    [],
  );

  /**
   * 渲染一组工作区分组（抽出来是因为单机 / 多机两种形态共用）。
   *
   * @param items 待渲染的工作区分组。
   * @param host 该组所属的远程主机；本机为 undefined。
   */
  const renderGroups = (
    items: ReturnType<typeof groupByWorkspace>,
    host?: string,
    currentFile?: string,
  ): JSX.Element => (
    <div>
      {items.map((group) => {
        // 状态键带主机作用域：不同机器上的同路径分组互不影响（本机保持纯路径兼容旧偏好）。
        const prefKey = workspaceScopeKey(host, group.key);
        return (
        <WorkspaceGroup
          key={group.key}
          group={group}
          // 供「滚进可视区」定位：只在当前分组上打标记。
          currentAnchor={group.isCurrent}
          open={isOpen(prefKey, group.isCurrent)}
          runningCount={runtimeCounts.byWorkspace.get(prefKey) ?? 0}
          runningLabel={t("sidebar.runningCount", {
            count: String(runtimeCounts.byWorkspace.get(prefKey) ?? 0),
          })}
          currentSessionFile={currentFile}
          // 当前组默认展开，也允许点击收起（切走后按普通分组的展开集合处理）。
          onToggle={() => toggleGroup(prefKey, group.isCurrent)}
          // 本机组走本机的「新建会话」；远程组必须走远程路径，否则主进程会拿
          // 远端路径去本机校验（要么报「目录不存在」，要么在本机同路径静默起进程）。
          onNewSession={() => {
            // 新建会话占位要落在展开的组里：先展开当前（或目标）分组。
            setPrefs((previous) => expandWorkspaceGroupState(prefKey, previous));
            if (host !== undefined && onNewRemoteWorkspace) {
              void onNewRemoteWorkspace(host, group.fullPath);
            } else {
              void onNewInWorkspace(group.fullPath);
            }
          }}
          busy={busy || (host !== undefined && onNewRemoteWorkspace === undefined)}
          // 没有活动运行时时输入框已禁用，再显示「新会话」占位会自相矛盾。
          newSessionPending={!currentFile && group.isCurrent && hasActiveRuntime}
          onSelectSession={(path) =>
            host !== undefined && onSwitchRemote ? void onSwitchRemote(host, path) : void onSwitch(path)
          }
          onRenameCurrent={openRename}
          onCopyPath={(path) => void navigator.clipboard.writeText(path).catch(() => undefined)}
          running={running}
          onCloseRuntime={onCloseRuntime}
        />
        );
      })}
    </div>
  );

  return (
    // 只负责「栏内容」：宽度与 canvas 底色由 App 的外层 `<aside>` 提供，
    // 状态卡也由 App 渲染在它**外面**（§7.9）—— 否则每帧新建的 StatusCard 元素
    // 会通过 props 让这里的 memo 永远失效（性能评审 #6）。
    <div className="flex min-h-0 flex-1 flex-col">
      <BrandBar platform={platform} />

      <div className="flex items-center gap-1 px-3 pb-2 pt-1">
        {/* 单一主入口：新建工作区（选目录 → 切过去 → 新会话）。
            历史工作区里的「新建会话」在各自组标题的 + 按钮上（§7.7）。 */}
        <Button
          variant="ghost"
          size="sm"
          className="min-w-0 flex-1 justify-start gap-2 text-muted-foreground hover:bg-accent hover:text-foreground"
          onClick={onNewWorkspace}
          disabled={busy}
        >
          <FolderPlus className="size-3.5 shrink-0" />
          <span className="truncate">{t("sidebar.newWorkspace")}</span>
        </Button>

        {/* 导入远程主机：由用户显式选择要显示哪些主机（§4.2）。 */}
        <Tooltip label={t("remoteHosts.button")}>
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0 px-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            aria-label={t("remoteHosts.button")}
            onClick={onChooseHosts}
          >
            <Server className="size-3.5" />
          </Button>
        </Tooltip>
      </div>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {groups.length === 0 && remoteHosts.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs leading-relaxed text-muted-foreground">
            {t("sidebar.emptyTitle")}
            <br />
            {t("sidebar.emptyHint")}
          </p>
        ) : multiMachine ? (
          <div>
            {machines.map((machine, index) => (
              <MachineSection
                key={machine.key}
                first={index === 0}
                label={machine.label}
                remote={machine.remote}
                count={machine.groups.reduce((sum, group) => sum + group.sessions.length, 0)}
                runningCount={machine.runningCount}
                runningLabel={t("sidebar.runningCount", {
                  count: String(machine.runningCount),
                })}
                open={expandedMachines.has(machine.key)}
                onAdd={
                  machine.host && onNewRemoteWorkspace
                    ? () => onNewRemoteWorkspace(machine.host as string)
                    : undefined
                }
                addLabel={
                  machine.host ? t("sidebar.newWorkspaceOnHost", { host: machine.host }) : undefined
                }
                onRefresh={
                  machine.host && onRefreshMachine
                    ? () => onRefreshMachine(machine.host as string)
                    : undefined
                }
                refreshLabel={
                  machine.host ? t("remoteHosts.refresh", { host: machine.host }) : undefined
                }
                onToggle={() => {
                  const willOpen = !expandedMachines.has(machine.key);
                  setExpandedMachines((previous) => {
                    const next = new Set(previous);
                    if (next.has(machine.key)) next.delete(machine.key);
                    else next.add(machine.key);
                    return next;
                  });
                  // 展开时补拉一次（若还没载入）；已有结果不动，避免折叠/展开付 ssh 往返。
                  // 需要强制刷新走分区标题上的刷新按钮。
                  if (willOpen && machine.host) onExpandMachine?.(machine.host);
                }}
              >
                {machine.error ? (
                  <div className="flex items-start gap-1.5 px-2 py-1.5" data-machine-error={machine.host ?? ""}>
                    <p className="min-w-0 flex-1 selectable text-2xs leading-relaxed text-destructive/80">
                      {machine.error}
                    </p>
                    {machine.host && onRefreshMachine ? (
                      <button
                        type="button"
                        onClick={() => onRefreshMachine(machine.host as string)}
                        data-machine-retry={machine.host}
                        className="shrink-0 rounded px-1 text-2xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        {t("remoteHosts.retry")}
                      </button>
                    ) : null}
                  </div>
                ) : machine.loading ? (
                  <p className="px-2 py-1.5 text-2xs text-muted-foreground">
                    {t("sidebar.remoteLoading")}
                  </p>
                ) : (
                  renderGroups(machine.groups, machine.host, machine.currentFile)
                )}
              </MachineSection>
            ))}
          </div>
        ) : (
          // 组间距由 WorkspaceGroup 的 `mt-2` 负责：这里再套 `space-y-*`
          // 会以更高特异性覆盖它，把分组留白压回 2px（组又粘成一片）。
          renderGroups(groups, undefined, localScope.currentSessionFile)
        )}
      </div>

      <Dialog open={renaming} onOpenChange={setRenaming}>
        <DialogContent closeLabel={t("common.close")}>
          <DialogTitle>{t("sidebar.renameTitle")}</DialogTitle>
          <DialogDescription>{t("sidebar.renameDesc")}</DialogDescription>

          <form
            className="mt-4 space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void submitRename();
            }}
          >
            <Input
              autoFocus
              value={draftName}
              onChange={(event) => setDraftName(event.target.value)}
              placeholder={t("sidebar.renamePlaceholder")}
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setRenaming(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" size="sm" disabled={draftName.trim() === ""}>
                {t("common.save")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * 记忆化导出：流式期间 App 每 33ms 重渲染一次，未变化的 props 不该让整棵
 * 会话列表（含每条的 DropdownMenu）跟着 reconcile（性能评审 #6）。
 *
 * 比较时**忽略 `on*` 回调**：App 里它们都是内联箭头函数，每帧引用都不同但语义不变。
 * 数据 props（sessions / running / activeRuntime …）仍按引用比较，状态变了照常更新。
 */
export const Sidebar = memo(SidebarInner, (prev, next) => {
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  for (const key of keys) {
    if (key.startsWith("on")) continue;
    if (prev[key as keyof typeof prev] !== next[key as keyof typeof next]) return false;
  }
  return true;
});
