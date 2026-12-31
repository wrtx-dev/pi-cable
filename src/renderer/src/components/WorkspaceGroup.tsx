/**
 * 一个 workspace 的折叠分组（AGENTS.md §7.7）。
 *
 * 组标题承载：目录名、会话数、折叠箭头、以及当前 workspace 的强调态。
 * 点击标题只切换折叠，不切换会话 —— 用户点标题多半是想收起这一组。
 */

import { ChevronRight, Folder, Plus } from "lucide-react";
import { useEffect, useRef } from "react";
import { SessionItem } from "@renderer/components/SessionItem";
import { Tooltip } from "@renderer/components/ui/tooltip";
import { useSettings } from "@renderer/hooks/useSettings";
import { UNKNOWN_WORKSPACE } from "@renderer/lib/session-groups";
import { baseName, cn } from "@renderer/lib/utils";
import type { WorkspaceGroup as WorkspaceGroupModel } from "@renderer/lib/session-groups";

/**
 * Workspace 分组。
 *
 * @param props.group 分组数据。
 * @param props.open 是否展开。
 * @param props.currentSessionFile 当前会话文件路径，用于组内高亮。
 * @param props.onToggle 切换折叠。
 * @param props.onNewSession 在该工作区新建会话（组标题右侧的 +）。
 * @param props.busy 正在切换 workspace 时禁用入口。
 * @param props.newSessionPending 当前 workspace 有一条尚未落盘的新会话（组内占位）。
 * @param props.currentAnchor 是否当前分组（供侧边栏滚动定位）。
 * @param props.runningCount 该组运行中的会话数（>0 时标题显示绿色徽标，折叠也可见）。
 * @param props.runningLabel 运行中徽标的 tooltip。
 * @param props.onSelectSession 选中会话。
 * @param props.onRenameCurrent 重命名当前会话（只有当前会话可改名）。
 * @param props.onCopyPath 复制会话文件路径。
 */
export function WorkspaceGroup({
  group,
  open,
  currentSessionFile,
  onToggle,
  onNewSession,
  busy,
  newSessionPending,
  currentAnchor,
  runningCount = 0,
  runningLabel,
  onSelectSession,
  onRenameCurrent,
  onCopyPath,
  running,
  onCloseRuntime,
}: {
  group: WorkspaceGroupModel;
  open: boolean;
  currentSessionFile: string | undefined;
  onToggle: () => void;
  onNewSession: () => void;
  /** 正在切换 / 启动运行时：此时不允许再新建，避免并发启动。 */
  busy: boolean;
  /** 该组是否当前 workspace 且有「尚未落盘的新会话」，用于组内占位。 */
  newSessionPending: boolean;
  /** 是否当前分组：侧边栏据此把它滚进可视区（`data-current-workspace`）。 */
  currentAnchor: boolean;
  /** 该组运行中的会话数（>0 时标题显示绿色徽标）。 */
  runningCount?: number;
  /** 运行中徽标的 tooltip / aria-label。 */
  runningLabel?: string;
  onSelectSession: (path: string) => void;
  onRenameCurrent: () => void;
  onCopyPath: (path: string) => void;
  /** 正在运行的会话文件集合。 */
  running: Set<string>;
  /** 结束某个会话的运行。 */
  onCloseRuntime: (path: string) => void;
}): JSX.Element {
  const { t } = useSettings();

  /**
   * 折叠后内容仍然挂载（为了高度过渡），因此必须手动 `inert`。
   *
   * 只加 `aria-hidden` 不够：里面的按钮依然能用 Tab 聚焦，焦点会落到
   * 看不见的会话条目上（无障碍缺陷，评审发现）。
   */
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bodyRef.current?.toggleAttribute("inert", !open);
  }, [open]);

  return (
    <div
      className={cn(
        "rounded-md",
        // 组之间靠留白分组，不画分隔线：圆角容器上的 `border-t` 会在两端留出
        // 缺口，看起来像表格断了（实测很脏）。首个组不额外留白。
        "mt-2 first:mt-0",
      )}
      data-current-workspace={currentAnchor ? "" : undefined}
    >
      {/* 头部拆成两个按钮：折叠区 + 右侧「新建会话」。
          不能把 + 套进折叠按钮里 —— 嵌套 <button> 是非法 DOM，点击也会互相吞事件。 */}
      {/* 当前 workspace 用与会话行同一种语言标记：左侧 2px 竖条 + 更实的字重。
          竖条打在**标题行**上而不是整组容器上，否则展开后它会一路划过所有会话。
          也不整块铺底色 —— 收起时那块底色比任何一条会话都显眼，喧宾夺主。 */}
      <div
        className={cn(
          // `group`：右侧 `＋` 只在 hover / 键盘聚焦时显示（§7.7）。
          "group relative flex items-center gap-1",
          // 组级标记走**另一条通道**：更宽（3px）、更淡（/45）、贯穿整行高度，
          // 并且与会话级的竖条**不同列**（会话级内缩 6px，见 SessionItem）。
          // 只靠 1px 粗细差在 1x 屏上分不出来，同列时展开后会连成
          // 「一条粗细不匀的线」（实测）。负偏移会被滚动容器裁掉，不能用。
          group.isCurrent &&
            // `z-10`：Tooltip 包裹层是 `relative`，其内的按钮 hover 底色会盖住
            // 默认层级的 ::before 竖条（折叠当前目录后 hover 实测）；抬高一层让标记
            // 始终可见，`pointer-events-none` 避免它抢走指针事件。
            "before:pointer-events-none before:absolute before:left-0 before:top-0 before:bottom-0 before:z-10 before:w-[3px] before:rounded-full before:bg-foreground/45",
        )}
      >
        <Tooltip
          label={group.fullPath || t("sidebar.unknownWorkspace")}
          side="top"
          align="start"
          wrap
          className="min-w-0 flex-1"
        >
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            // 当前组默认展开但也可点击收起；`aria-current` 保留语义。
            aria-current={group.isCurrent ? "true" : undefined}
            className={cn(
              "flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 py-1.5 text-left transition-colors hover:bg-accent",
              "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
            )}
          >
            <ChevronRight
              className={cn(
                "size-3 shrink-0 text-muted-foreground transition-transform",
                open && "rotate-90",
              )}
            />
            <Folder className="size-3 shrink-0 text-muted-foreground" />

            {/* 当前 workspace 只把前景色调实，不加字重（同级字号 12px，加粗会抢视线）。 */}
            <span
              className={cn(
                "t-label min-w-0 flex-1 truncate text-xs tracking-wide",
                // 父级不能比子级（会话名 `text-foreground/90`）更弱：
                // 非当前组用 /70 而不是 muted，否则展开后「子比父更黑」。
                group.isCurrent ? "text-foreground" : "text-foreground/70",
              )}
            >
              {group.label === UNKNOWN_WORKSPACE ? t("sidebar.unknownWorkspace") : group.label}
            </span>

            {/* 运行中数量：折叠时也显示，提醒用户这组里有会话在跑（§7.7）。 */}
            {runningCount > 0 ? (
              <span
                data-workspace-running={runningCount}
                title={runningLabel}
                className="flex shrink-0 items-center gap-0.5 font-mono text-2xs tabular-nums leading-none text-emerald-600 dark:text-emerald-400"
              >
                <span className="size-1.5 rounded-full bg-emerald-500" />
                {runningCount}
              </span>
            ) : null}

            {/* 计数不再画成带边框的小方块（看起来像输入框/按钮，和右侧 + 抢注意力）：
                纯数字、等宽、偏弱；0 条会话时不显示，免得每行都挂一个 0。 */}
            {group.sessions.length > 0 ? (
              <span className="t-meta shrink-0 tabular-nums text-muted-foreground">
                {group.sessions.length}
              </span>
            ) : null}
          </button>
        </Tooltip>

        {/* 历史工作区的新建会话入口：图标 + tooltip（§7.7）。
            未知 workspace（没有绝对路径）不能开会话，直接不渲染该入口。 */}
        {group.fullPath === "" ? null : (
          <Tooltip
            label={t("sidebar.newSessionInWorkspace")}
            side="top"
            align="end"
            className="shrink-0"
          >
            <button
              type="button"
              onClick={onNewSession}
              disabled={busy}
              aria-label={t("sidebar.newSessionInWorkspace")}
              // `size-4 + p-1` = 24×24 命中区（WCAG 2.2 SC 2.5.8 的下限）：
              // 原来 22×22 且紧贴折叠区，差 1px 就会误把组收起。
              // **只在 hover / 键盘聚焦时出现**：一组一个 `＋` 会让列表很吵，
              // 而这是低频动作（§7.7）。`focus-visible` 保证键盘用户也能用。
              // 禁用态不能靠 `disabled:opacity-0` + `group-hover:opacity-100`：
              // 后者特异性更高，会把禁用的 `+` 悬停时显示成满不透明但点不动的样子。
              // 这里按 busy 直接算类名（§7.7 要求禁用用 opacity-60，不是整颗消失）。
              className={cn(
                "shrink-0 rounded p-1 text-muted-foreground opacity-0 transition-[color,opacity] duration-150 hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                busy ? "group-hover:opacity-60 disabled:hover:bg-transparent" : "group-hover:opacity-100",
              )}
              data-new-session-in-workspace=""
            >
              <Plus className="size-4" />
            </button>
          </Tooltip>
        )}
      </div>

      {/* 展开 / 收起的高度过渡（§7.2.1）：用 `grid-template-rows: 0fr ↔ 1fr`
          而不是条件渲染 —— 后者会把子树卸载，滚动位置与子组件内的局部状态都会丢；
          内层必须写 `min-h-0 overflow-hidden`，否则 0fr 那侧内容仍会撑开。 */}
      <div
        className="grid transition-[grid-template-rows] duration-150 ease-out"
        style={{ gridTemplateRows: open ? "1fr" : "0fr" }}
        aria-hidden={!open}
      >
        <div ref={bodyRef} className="min-h-0 overflow-hidden">
        <div className="pb-1">
          {/* 尚未落盘的新会话：放在当前组顶部，避免用户以为没新建成功（§7.7）。 */}
          {newSessionPending ? (
            // 占位项用 `bg-muted` + 内描边：与选中行的 `bg-accent` 只差 2pp 亮度时
            // 根本看不出区别，而它恰恰是需要被注意的那一条。
            <div
              data-current-session=""
              className="ml-4 flex items-center gap-2 rounded-md bg-muted py-1.5 pl-2 pr-2 text-xs"
            >
              <span className="size-1.5 shrink-0 rounded-full bg-foreground" />
              <span className="truncate">{t("sidebar.newSessionBadge")}</span>
            </div>
          ) : null}

          {group.sessions.map((session) => (
            <SessionItem
              key={session.path}
              session={session}
              active={session.path === currentSessionFile}
              onSelect={() => onSelectSession(session.path)}
              // 只有当前会话能被 Pi 重命名（set_session_name 作用于已加载会话）。
              onRename={session.path === currentSessionFile ? onRenameCurrent : undefined}
              onCopyPath={() => onCopyPath(session.path)}
              running={running.has(baseName(session.path))}
              onCloseRuntime={() => onCloseRuntime(session.path)}
            />
          ))}
        </div>
        </div>
      </div>
    </div>
  );
}
