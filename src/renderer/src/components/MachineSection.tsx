/**
 * 机器分区（AGENTS.md §7.7）。
 *
 * 会话列表的第三层已经够用，但一旦接入远程主机（§4.2 的 `SshTransport` 预留），
 * 就必须回答「这条会话跑在哪台机器上」。这里用**可折叠的分区标题**承载机器维度：
 * 机器只占一行，工作区仍然是平的二级条目，240px 宽度下不再多一层缩进。
 *
 * 只有一台机器（纯本地）时整个分区**不渲染** —— 由 `Sidebar` 决定。
 */

import { ChevronDown, ChevronRight, Laptop, Plus, RefreshCw, Server } from "lucide-react";
import { cn } from "@renderer/lib/utils";

/**
 * 机器分区。
 *
 * @param props.label 分区标题：本机显示「本机」，远程显示主机名。
 * @param props.remote 是否远程主机（决定是否带 `SSH` 标签）。
 * @param props.count 该机器下的会话总数（收起时也能看出有多少东西被藏起来）。
 * @param props.open 是否展开。
 * @param props.onToggle 折叠 / 展开回调。
 * @param props.onRefresh 有值时显示刷新按钮（远程会话列表不会自己过期）。
 * @param props.refreshLabel 刷新按钮的 tooltip / aria-label。
 * @param props.onAdd 有值时在计数左侧显示 `+`（远程主机：在该主机上新建工作区）。
 * @param props.addLabel `+` 的 tooltip / aria-label（与文案同源）。
 * @param props.first 是否是第一个分区：不给它画上方的分隔线（避免顶栏下方多一条线）。
 * @param props.children 分区内容（工作区分组）。
 */
export function MachineSection({
  label,
  remote,
  count,
  open,
  onToggle,
  onAdd,
  addLabel,
  onRefresh,
  refreshLabel,
  children,
  first = false,
}: {
  label: string;
  remote: boolean;
  count: number;
  open: boolean;
  onToggle: () => void;
  onAdd?: () => void;
  addLabel?: string;
  onRefresh?: () => void;
  refreshLabel?: string;
  children: React.ReactNode;
  first?: boolean;
}): JSX.Element {
  const Chevron = open ? ChevronDown : ChevronRight;

  const Icon = remote ? Server : Laptop;

  return (
    // 分区之间用「细线 + 更大留白」分层：机器名是**分组标题**，不是同级条目。
    // 纯靠字号区分在 240px 宽度下不够（用户实图反馈「分不清机器与文件夹」）。
    <div className={cn("mt-3", !first && "border-t border-border/60 pt-2")}>
      {/* 头部分成两个兄弟按钮：把 `+` 套进折叠按钮是非法的嵌套 button（§7.7）。 */}
      <div className="group flex items-center rounded-md hover:bg-accent">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        data-machine-section={label}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 py-1 text-left transition-colors",
        )}
      >
        <Chevron className="size-3 shrink-0 text-muted-foreground/70" />
        <Icon className="size-3 shrink-0 text-muted-foreground/60" />
        <span
          className={cn(
            "min-w-0 truncate text-2xs font-semibold uppercase tracking-[0.08em]",
            remote ? "font-mono tracking-[0.04em]" : "",
            "text-muted-foreground",
          )}
        >
          {label}
        </span>
        {remote ? (
          <span className="shrink-0 text-[9px] font-medium tracking-[0.1em] text-muted-foreground/60">
            SSH
          </span>
        ) : null}
        <span className="ml-auto shrink-0 font-mono text-2xs tabular-nums text-muted-foreground/60">
          {count === 0 ? "" : count}
        </span>
      </button>

      {onRefresh ? (
        <button
          type="button"
          onClick={onRefresh}
          aria-label={refreshLabel}
          title={refreshLabel}
          className={cn(
            "grid size-6 shrink-0 place-items-center rounded text-muted-foreground/70",
            "opacity-0 transition-opacity hover:bg-accent hover:text-foreground group-hover:opacity-100",
            "focus-visible:opacity-100",
          )}
        >
          <RefreshCw className="size-3.5" />
        </button>
      ) : null}

      {onAdd ? (
        <button
          type="button"
          onClick={onAdd}
          aria-label={addLabel}
          title={addLabel}
          className={cn(
            "mr-0.5 grid size-6 shrink-0 place-items-center rounded text-muted-foreground/70",
            "opacity-0 transition-opacity hover:bg-accent hover:text-foreground group-hover:opacity-100",
            "focus-visible:opacity-100",
          )}
        >
          <Plus className="size-3.5" />
        </button>
      ) : null}
      </div>

      {/* 折叠是条件渲染、**没有高度过渡**（与工作区分组不同）：
          机器分区只在多机时出现，目前还没接 SSH，先保持简单；
          未做项记在 PROGRESS.md 的已知问题里。 */}
      {/* 子层缩进 4px：机器名与文件夹/会话之间的层级因此一眼可辨。 */}
      {open ? <div className="pl-1">{children}</div> : null}
    </div>
  );
}
