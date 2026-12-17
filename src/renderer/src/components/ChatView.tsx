/**
 * 消息流视图。
 *
 * 负责滚动行为（AGENTS.md §7.1）：
 * - 用户停留在底部时，新内容自动跟随；
 * - 用户向上滚动查看历史时停止跟随，并显示「回到底部」按钮。
 */

import { ArrowDown, ChevronRight, Sparkles, Terminal } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CompactionRunningCard } from "@renderer/components/CompactionCard";
import { BashCard, type BashExecution } from "@renderer/components/BashCard";
import { RetryCard } from "@renderer/components/RetryCard";
import { canCancelRetry } from "@renderer/lib/retry";
import { MessageItem } from "@renderer/components/MessageItem";
import type { ChatEntry, RetryState, ToolRun } from "@renderer/lib/chat-state";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@renderer/components/ui/collapsible";
import { splitIntoSections, type ChatSection } from "@renderer/lib/chat-sections";
import { revealCollapsedHeaderScrollTop } from "@renderer/lib/chat-scroll";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn, tilde } from "@renderer/lib/utils";
import type { SessionState } from "@shared/types";

/** 判定「贴底」的像素容差：小于该距离视为在底部。 */
const BOTTOM_THRESHOLD_PX = 48;

/**
 * 空会话占位内容。
 *
 * 首次启动或新建会话时给出可上手的提示，而不是一片空白。
 */
function EmptyState({
  session,
  workspace,
}: {
  session: SessionState | null;
  workspace: string | undefined;
}): JSX.Element {
  const { t } = useSettings();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
      <div className="flex size-11 items-center justify-center rounded-xl bg-muted/60">
        <Sparkles className="size-5 text-muted-foreground" />
      </div>

      <div className="space-y-2">
        <h2 className="t-display text-sm">{t("chat.emptyTitle")}</h2>
        <p className="mx-auto max-w-sm text-xs leading-relaxed text-muted-foreground">
          {t("chat.emptyDesc")}
        </p>
      </div>

      {/* 展示当前工作目录，让用户确认 agent 的操作范围。 */}
      {workspace ? (
        <div className="flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-1">
          <Terminal className="size-3 shrink-0 text-muted-foreground" />
          <code className="max-w-sm truncate font-mono text-2xs text-muted-foreground">
            {tilde(workspace, undefined)}
          </code>
        </div>
      ) : session?.sessionId ? (
        <div className="font-mono text-2xs text-muted-foreground">
          {session.sessionId.slice(0, 8)}
        </div>
      ) : null}
    </div>
  );
}

/**
 * 消息流容器。
 *
 * @param props.entries 消息列表。
 * @param props.getToolRun 按工具调用 id 读取执行状态。
 * @param props.session 当前会话状态，用于空态展示。
 * @param props.workspace 当前 workspace 路径，空态时展示，让用户确认操作范围。
 * @param props.streaming 是否正在生成，用于底部留白。
 */
export function ChatView({
  entries,
  getToolRun,
  session,
  workspace,
  streaming,
  compacting,
  loading,
  retry = null,
  onCancelRetry,
  bash = null,
  bashLive = "",
  onAbortBash,
  onDismissBash,
  compact = false,
}: {
  entries: ChatEntry[];
  getToolRun: (toolCallId: string) => ToolRun | undefined;
  session: SessionState | null;
  workspace: string | undefined;
  streaming: boolean;
  /** 是否正在压缩上下文（在消息流末尾显示一张进行中卡片）。 */
  compacting: boolean;
  /** 是否正在载入历史会话（顶部轻提示，不遮挡内容）。 */
  loading: boolean;
  /** 正在进行的自动重试；无重试时为 null（在消息流末尾显示一张卡片）。 */
  retry?: RetryState | null;
  /** 取消自动重试（`abort_retry`，§7.13）；不传则重试卡片不显示按钮。 */
  onCancelRetry?: () => void;
  /** 最近一次直接执行的 shell 命令（`!command`，§7.13）。 */
  bash?: BashExecution | null;
  /** 当前 `!command` 的实时输出（`bash_execution_update` 累加）。 */
  bashLive?: string;
  /** 中止正在运行的命令。 */
  onAbortBash?: () => void;
  /** 关闭卡片。 */
  onDismissBash?: () => void;
  /**
   * 是否允许对话区被压到 0 高。
   *
   * 有扩展提问抽屉时置 true：那是「必须回答」的控件，窗口矮时优先给它空间。
   */
  compact?: boolean;
}): JSX.Element {
  const { t } = useSettings();
  /** 滚动容器。 */
  const scrollRef = useRef<HTMLDivElement>(null);
  /** 是否自动跟随底部；由用户滚动位置决定。 */
  const [following, setFollowing] = useState(true);
  /** `following` 的 ref 版本：给 ResizeObserver 用，避免闭包拿到旧值。 */
  const followingRef = useRef(following);
  followingRef.current = following;
  /**
   * 手动展开/收起过程分组时冻结贴底跟随。
   *
   * 展开会瞬间增加大量高度；若不冻结，ResizeObserver 会立刻把视口拉到最底部，
   * 用户点击的标题条被甩走（`scrollTop` 突跳）。展开/收起期间保持当前滚动位置，
   * 等布局与虚拟列表测量稳定后再决定是否仍处于底部。
   */
  const freezeFollowRef = useRef(false);
  /** 分组切换后的贴底判定 rAF（双层，等虚拟列表完成高度测量）。 */
  const followSettleRafRef = useRef<number | null>(null);

  /** 会话标识：虚拟列表的 key、「切会话回底」与折叠态隔离都以它为界。 */
  const sessionKey = session?.sessionFile ?? session?.sessionId ?? "";

  const isEmpty = entries.length === 0;

  /**
   * 滚动到底部。
   *
   * @param behavior 滚动行为；新消息用 `smooth`，切会话用 `auto`。
   */
  const scrollToBottom = useCallback(
    (behavior: ScrollBehavior = "auto", options: { guard?: boolean } = {}) => {
      const element = scrollRef.current;
      if (!element) return;
      // 只给**用户主动跳转**（切会话 / 回到底部）设保护窗口：
      // 流式期间内容增长每帧都会跟随滚动，若也设窗口，用户向上滚动会被一直忽略、
      // 每帧又被拉回底部（评审发现）。
      if (options.guard) programmaticUntilRef.current = performance.now() + 300;
      element.scrollTo({ top: element.scrollHeight, behavior });
    },
    [],
  );

  /**
   * 过程分组切换后，等两帧再重新判定 `following`。
   *
   * 为什么不是立即判定：`CollapsibleContent` 挂载后的高度先变化，虚拟列表的
   * ResizeObserver 还会再校正一次总高度；两层 rAF 能覆盖这两步，期间保持冻结，
   * 避免「展开后自动跟到底部」的突跳。
   */
  const settleFollowingAfterToggle = useCallback(() => {
    if (followSettleRafRef.current !== null) {
      cancelAnimationFrame(followSettleRafRef.current);
    }
    freezeFollowRef.current = true;
    followSettleRafRef.current = requestAnimationFrame(() => {
      followSettleRafRef.current = requestAnimationFrame(() => {
        followSettleRafRef.current = null;
        freezeFollowRef.current = false;
        const element = scrollRef.current;
        if (!element) return;
        const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
        const next = distance <= BOTTOM_THRESHOLD_PX;
        followingRef.current = next;
        setFollowing(next);
      });
    });
  }, []);

  /**
   * 监听滚动，判断是否仍在底部。
   */
  /** 程序化滚动的时间戳：期间忽略「用户滚上去了」的判定。 */
  const programmaticUntilRef = useRef(0);

  const handleScroll = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    // 首屏 / 切会话后的测量回填会让 scrollHeight 短暂缩水，
    // 那时距离底部会瞬间变大，若照收就会把 following 关掉、再也贴不回去（评审发现）。
    if (performance.now() < programmaticUntilRef.current) return;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    setFollowing(distance <= BOTTOM_THRESHOLD_PX);
  }, []);

  // 内容增长时，仅在处于「跟随」状态才滚动，避免打断用户的回看。
  useEffect(() => {
    if (following && !freezeFollowRef.current) scrollToBottom("auto");
  }, [bash, compacting, entries, following, scrollToBottom]);

  /**
   * 内容高度增长时保持贴底（与 TUI 一致）。
   *
   * 为什么需要：工具执行的输出是**累计快照**（`tool_execution_update`），
   * 它只改工具卡片内部的文本，不改变 `entries` 引用 —— 上面对 `entries` 的
   * 跟随 effect 因此不会触发。结果就是「工具一直在输出，画面停在旧位置，
   * 最新几行被顶到可视区之外」（用户实测）。用 `ResizeObserver` 观察内容高度变化，
   * 跟随状态下就滚到底，不依赖某类事件。
   */
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const content = scroller.firstElementChild;
    if (!(content instanceof HTMLElement)) return;

    const observer = new ResizeObserver(() => {
      if (followingRef.current && !freezeFollowRef.current) {
        scroller.scrollTo({ top: scroller.scrollHeight });
      }
    });
    observer.observe(content);
    return () => observer.disconnect();
    // 空态与非空是两棵不同的根节点：首条消息发出后必须重新订阅，
    // 否则工具输出增长不再贴底（评审发现）。
  }, [isEmpty]);

  /*
   * 切换会话（或首屏）强制回到底部。
   *
   * deps 必须是 `sessionKey`：ChatView 在切会话时不重挂（§7.6 要求保留滚动位置），
   * 空 `[]` 只在 mount 跑一次，于是「在 A 里向上翻着，切到 B」会停在 B 的半截、
   * 且不再自动回底（评审发现）。先 measure 再用真实高度定位。
   */
  useEffect(() => {
    if (followSettleRafRef.current !== null) {
      cancelAnimationFrame(followSettleRafRef.current);
      followSettleRafRef.current = null;
    }
    freezeFollowRef.current = false;
    virtualizer.measure();
    setFollowing(true);
    scrollToBottom("auto", { guard: true });
    // `virtualizer` 每次渲染都是新对象，不能进依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionKey]);

  // 卸载时清掉尚未执行的贴底判定，避免回调在空挂载后跑动。
  useEffect(
    () => () => {
      if (followSettleRafRef.current !== null) {
        cancelAnimationFrame(followSettleRafRef.current);
        followSettleRafRef.current = null;
      }
      freezeFollowRef.current = false;
    },
    [],
  );



  /**
   * 分块：user 消息为 turn 边界，turn 内「文本 + 工具调用」的助手消息作为分割点，
   * 两侧的过程消息各自收进一个折叠区（§7.3、`lib/chat-sections.ts`）。
   */
  const sections = useMemo(() => splitIntoSections(entries), [entries]);

  /**
   * 虚拟列表：只渲染视口内的分块。
   *
   * 之前的做法是「只挂最近 40 条 + 手动载入更早」，窗口从尾部切，生成中会把
   * 正在回看的内容整体顶走；虚拟列表按滚动位置渲染，这个矛盾自然消失，
   * 也不再需要「载入更早」按钮。
   */
  const virtualizer = useVirtualizer({
    count: sections.length,
    getScrollElement: () => scrollRef.current,
    // 折叠区是一行标题；可见消息高度差异大，先给个估值，随后由 measureElement 校正。
    estimateSize: (index) => (sections[index]?.kind === "collapsed" ? 40 : 160),
    overscan: 6,
    /*
     * key 必须带会话前缀：`chat-state` 的条目 key 是自增的（切换会话后会从 1 重新
     * 开始），只用一个 `entry-N` 会让 virtualizer 把上一个会话的测量高度套到新会话上
     * —— 滚动条长度与实际内容不符、`scrollToBottom` 落点偏移（评审发现）。
     */
    getItemKey: (index) => `${sessionKey}:${sections[index]?.key ?? index}`,
  });

  /**
   * 折叠区的展开状态放在这里：虚拟列表会卸载视口外的行，组件内部状态会丢。
   *
   * 键带会话前缀：`chat-state` 的 entry key 切会话后从 1 重新编号，
   * 只存 `collapsed:3` 会让 A 里展开过的折叠区在 B 里自动展开（评审发现）。
   */
  const [openSections, setOpenSections] = useState<Set<string>>(new Set());
  const sectionOpenKey = (key: string): string => `${sessionKey}:${key}`;

  /**
   * 切换过程分组的展开态。
   *
   * 用户主动展开/收起时先冻结贴底跟随：展开会在当前滚动位置下方插入大量内容，
   * 若继续跟随会把 `scrollTop` 瞬间拉到最底部，标题条被甩走、手感很突兀。
   * 冻结后由 `settleFollowingAfterToggle` 在布局稳定后按真实距离恢复判定。
   *
   * @param sectionKey 分块 key。
   * @param next 目标展开态。
   */
  const updateSectionOpen = useCallback(
    (sectionKey: string, next: boolean) => {
      freezeFollowRef.current = true;
      setOpenSections((previous) => {
        const copy = new Set(previous);
        const id = `${sessionKey}:${sectionKey}`;
        if (next) copy.add(id);
        else copy.delete(id);
        return copy;
      });
      settleFollowingAfterToggle();
    },
    [sessionKey, settleFollowingAfterToggle],
  );

  return (
    // 平时给对话区留一个最小高度（窗口最矮 880×600 时也能看到两行）；
    // 有扩展提问抽屉时改为可压到 0 —— 那是「必须回答」的东西，让它先拿到空间。
    <div
      className={cn(
        "relative flex-1 overflow-hidden",
        compact ? "min-h-0" : "min-h-[96px]",
      )}
    >
      <div
        ref={scrollRef}
        data-chat-scroller=""
        onScroll={handleScroll}
        // 用户一动手就结束程序化滚动的保护窗口：否则窗口内的上滚被静默忽略，
        // 下一次内容增长又把人拽回底部（§7.1 语义）。
        onWheel={() => {
          programmaticUntilRef.current = 0;
        }}
        onTouchStart={() => {
          programmaticUntilRef.current = 0;
        }}
        className="h-full overflow-y-auto overflow-x-hidden"
      >
        {isEmpty ? (
          // 空会话也要能显示「正在压缩 / 正在重试」：第一轮就失败时消息流里还没有任何
          // 条目，把卡片只放在非空分支里，用户就只剩状态栏那一行小字（实测过）。
          // 注意 EmptyState 自带 `h-full`：必须让它待在 `flex-1` 容器里，否则它会占满
          // 整个滚动区，把卡片挤到可视区之外（实测：卡片在 DOM 里但看不见）。
          <div className="flex h-full flex-col">
            {/* 这里必须是**块级**容器：`EmptyState` 靠 `h-full` + `items-center`
                在自身盒子里居中，一旦放进 flex 行容器，它会缩成内容宽度，
                看起来就像是「左对齐」而不是居中（实测）。 */}
            <div className="min-h-0 flex-1">
              <EmptyState session={session} workspace={workspace} />
            </div>
            {compacting || retry || bash ? (
              <div className="mx-auto w-full max-w-[46rem] shrink-0 px-6 pb-4">
                {compacting ? <CompactionRunningCard /> : null}
                {retry ? (
                  <RetryCard
                    retry={retry}
                    onCancel={onCancelRetry && canCancelRetry(retry) ? onCancelRetry : undefined}
                  />
                ) : null}
                {bash ? (
                  <BashCard
                    execution={bash}
                    liveOutput={bashLive}
                    onAbort={() => onAbortBash?.()}
                    onDismiss={() => onDismissBash?.()}
                  />
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          // 阅读宽度居中，避免长行在宽屏上难以扫读。
          <div className="mx-auto w-full max-w-[46rem] px-6 py-4">
            {/* 虚拟列表：绝对定位 + measureElement 处理高度不定的消息。 */}
            <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
              {virtualizer.getVirtualItems().map((row) => {
                const section = sections[row.index];
                if (!section) return null;
                return (
                  <div
                    // key 带会话前缀：切会话时强制重挂，`measureElement` 的
                    // ResizeObserver 才会重新测量（`virtualizer.measure()` 只清缓存）。
                    key={`${sessionKey}:${section.key}`}
                    data-index={row.index}
                    ref={virtualizer.measureElement}
                    // 用 `top` 而不是 `transform: translateY(...)`：展开后的过程标题需要
                    // `position: sticky` 吸附在滚动区顶部；被 transform 的祖先会成为新的
                    // 定位基准，导致标题条随 row.start 偏移（实测吸附位置错位）。
                    style={{
                      position: "absolute",
                      top: row.start,
                      left: 0,
                      width: "100%",
                    }}
                    className="pb-3"
                  >
                    {section.kind === "visible" ? (
                      <MessageItem entry={section.entries[0] as ChatEntry} getToolRun={getToolRun} />
                    ) : (
                      <CollapsedSection
                        section={section}
                        getToolRun={getToolRun}
                        open={openSections.has(sectionOpenKey(section.key))}
                        onOpenChange={(next) => updateSectionOpen(section.key, next)}
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {/* 进行中的卡片：压缩 / 自动重试 / `!command` 结果。
                它们不是消息流的一部分（`chat-state` 不产出对应 entry），
                必须**始终**渲染在列表之后 —— 早先只放在空态分支里，
                只要会话里有任意消息，这三类卡片就整块消失（评审发现）。 */}
            {compacting ? <CompactionRunningCard /> : null}
            {retry ? (
              <RetryCard
                retry={retry}
                onCancel={onCancelRetry && canCancelRetry(retry) ? onCancelRetry : undefined}
              />
            ) : null}
            {bash ? (
              <BashCard
                execution={bash}
                liveOutput={bashLive}
                onAbort={() => onAbortBash?.()}
                onDismiss={() => onDismissBash?.()}
              />
            ) : null}

            {/* 生成中时给底部留出一点呼吸空间。 */}
            {streaming ? <div className="h-2" /> : null}
          </div>
        )}
      </div>

      {/* 载入历史会话：顶部一条轻提示，内容保持可见（不卸载对话区）。 */}
      {loading ? (
        <div className="pointer-events-none absolute left-1/2 top-2 z-10 -translate-x-1/2">
          <span className="flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-2xs text-muted-foreground">
            <span className="size-1.5 animate-pulse-dot rounded-full bg-foreground" />
            {t("chat.loadingSession")}
          </span>
        </div>
      ) : null}

      {/* 用户向上滚动后出现「回到底部」按钮。 */}
      {!following ? (
        <button
          type="button"
          onClick={() => {
            setFollowing(true);
            // 必须带 guard：平滑动画期间的 scroll 事件会把 following 判回 false，
            // 按钮在动画中途闪回、并且期间到达的新内容不再跟随（评审第 1 轮 #1）。
            scrollToBottom("smooth", { guard: true });
          }}
          className={cn(
            "absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1.5",
            "rounded-full bg-card px-3 py-1.5 text-xs shadow-lg",
            "transition-colors hover:bg-accent",
          )}
        >
          <ArrowDown className="size-3.5" />
          {t("chat.backToBottom")}
        </button>
      ) : null}
    </div>
  );
}

/**
 * 折叠区：把 turn 内的过程消息（思考 / 连续工具调用）收起来。
 *
 * 默认收起、标题显示条数与工具调用数；展开后按原顺序渲染（内部消息仍各自可折叠）。
 *
 * @param props.section 分块（`kind === "collapsed"`）。
 * @param props.getToolRun 读取工具执行状态。
 */
function CollapsedSection({
  section,
  getToolRun,
  open,
  onOpenChange,
}: {
  section: ChatSection;
  getToolRun: (toolCallId: string) => ToolRun | undefined;
  /** 受控展开态：虚拟列表会卸载视口外的行，组件内部状态会丢。 */
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): JSX.Element {
  const { t } = useSettings();
  const stats = section.stats ?? { messages: 0, toolCalls: 0, thinking: 0 };
  const triggerRef = useRef<HTMLButtonElement>(null);
  /** 上一次的展开态：只在「展开 → 收起」时修正滚动位置。 */
  const wasOpenRef = useRef(open);

  useLayoutEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (!wasOpen || open) return;
    const trigger = triggerRef.current;
    const scroller = trigger?.closest<HTMLElement>("[data-chat-scroller]");
    if (!trigger || !scroller) return;
    const triggerRect = trigger.getBoundingClientRect();
    const scrollerRect = scroller.getBoundingClientRect();
    const next = revealCollapsedHeaderScrollTop(
      scroller.scrollTop,
      triggerRect.top,
      scrollerRect.top,
    );
    if (next !== scroller.scrollTop) scroller.scrollTop = next;
  }, [open]);

  /*
   * 有工具正在执行时，标题改成「正在执行：bash」——
   * 折叠起来之后用户看不到工具卡，只看到一个静态的计数会以为卡住了。
   */
  const running = new Set<string>();
  for (const entry of section.entries) {
    const message = entry.message;
    if (message.role !== "assistant" || !Array.isArray(message.content)) continue;
    for (const block of message.content) {
      if (block.type !== "toolCall") continue;
      if (getToolRun(block.id)?.status === "running") running.add(block.name);
    }
  }
  const label =
    running.size > 0
      ? t("chat.collapsedRunning", { tools: [...running].join(" · ") })
      : stats.messages === 0
        ? t("chat.collapsedGroupEmpty")
        : t("chat.collapsedGroup", {
            messages: String(stats.messages),
            tools: String(stats.toolCalls),
          });

  return (
    <Collapsible open={open} onOpenChange={onOpenChange} data-process-group="">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          ref={triggerRef}
          data-process-trigger=""
          className={cn(
            "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-muted-foreground transition-colors",
            open
              ? "sticky top-0 z-20 bg-muted shadow-sm"
              : "bg-muted/40 hover:bg-muted",
          )}
        >
          <ChevronRight
            className={cn(
              "size-3.5 shrink-0 transition-transform",
              open && "rotate-90",
            )}
            aria-hidden="true"
          />
          {running.size > 0 ? (
            <span className="size-1.5 shrink-0 animate-pulse-dot rounded-full bg-foreground" />
          ) : null}
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {open ? (
            <span className="shrink-0 text-2xs">{t("chat.collapseGroup")}</span>
          ) : null}
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 space-y-3 border-l-2 border-border/60 pl-3">
        {section.entries.map((entry) => (
          <MessageItem key={entry.key} entry={entry} getToolRun={getToolRun} />
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}
