/**
 * 消息流视图。
 *
 * 负责滚动行为（AGENTS.md §7.1）：
 * - 用户停留在底部时，新内容自动跟随；
 * - 用户向上滚动查看历史时停止跟随，并显示「回到底部」按钮。
 */

import { ArrowDown, Sparkles, Terminal } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { CompactionRunningCard } from "@renderer/components/CompactionCard";
import { BashCard, type BashExecution } from "@renderer/components/BashCard";
import { RetryCard } from "@renderer/components/RetryCard";
import { canCancelRetry } from "@renderer/lib/retry";
import { MessageItem } from "@renderer/components/MessageItem";
import type { ChatEntry, RetryState, ToolRun } from "@renderer/lib/chat-state";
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
   * 滚动到底部。
   *
   * @param behavior 滚动行为；新消息用 `smooth`，切会话用 `auto`。
   */
  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTo({ top: element.scrollHeight, behavior });
  }, []);

  /**
   * 监听滚动，判断是否仍在底部。
   */
  const handleScroll = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    setFollowing(distance <= BOTTOM_THRESHOLD_PX);
  }, []);

  // 内容增长时，仅在处于「跟随」状态才滚动，避免打断用户的回看。
  useEffect(() => {
    if (following) scrollToBottom("auto");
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
      if (followingRef.current) scroller.scrollTo({ top: scroller.scrollHeight });
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  // 切换会话（消息数量骤变）时强制回到底部。
  useEffect(() => {
    setFollowing(true);
    scrollToBottom("auto");
    // 仅在首次挂载时执行，后续由上面的跟随逻辑处理。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isEmpty = entries.length === 0;

  /**
   * 初始只渲染最近多少条。
   *
   * 实测 1849 条历史会渲染出 2.2 万个 DOM 节点、切换耗时 1.4s；
   * 一次只挂一屏（40 条）就够读，更早的内容按需加载（§12 性能）。
   */
  const PAGE_SIZE = 40;
  const [visible, setVisible] = useState(PAGE_SIZE);

  // 换会话（entries 被整体替换）时窗口重置，避免沿用上一会话的「已展开」状态。
  const sessionKey = session?.sessionFile ?? session?.sessionId ?? "";
  useEffect(() => {
    setVisible(PAGE_SIZE);
  }, [sessionKey]);

  /**
   * 上一次看到的条目数：非跟随态下用它把「窗口起点」钉在原地。
   *
   * 窗口是从尾部切的（`hidden = length - visible`），生成中每来一条新 entry，
   * 起点就往后挪一格 —— 正在向上回看的用户会看到文字整体上跳、读到的那段被裁掉。
   * 因此在非跟随态按「新增条数」把 `visible` 一起增大，起点保持不变。
   */
  const previousCountRef = useRef(entries.length);

  useEffect(() => {
    const delta = entries.length - previousCountRef.current;
    previousCountRef.current = entries.length;
    if (delta > 0 && !following) setVisible((previous) => previous + delta);
  }, [entries.length, following]);

  const hidden = Math.max(0, entries.length - visible);
  const shown = hidden > 0 ? entries.slice(hidden) : entries;

  /**
   * 再往前加载一屏，并保持当前视口位置（否则内容会突然往下跳）。
   */
  const loadEarlier = useCallback(() => {
    const element = scrollRef.current;
    const before = element?.scrollHeight ?? 0;
    const offset = element?.scrollTop ?? 0;
    setVisible((previous) => previous + PAGE_SIZE);
    window.requestAnimationFrame(() => {
      if (!element) return;
      element.scrollTop = element.scrollHeight - before + offset;
    });
  }, []);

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
        onScroll={handleScroll}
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
                    onAbort={() => onAbortBash?.()}
                    onDismiss={() => onDismissBash?.()}
                  />
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          // 阅读宽度居中，避免长行在宽屏上难以扫读。
          <div className="mx-auto w-full max-w-[46rem] space-y-3 px-6 py-4">
            {/* 更早的消息按需展开：默认只挂最近一屏，避免上千条一起渲染。 */}
            {hidden > 0 ? (
              <button
                type="button"
                onClick={loadEarlier}
                className="mx-auto flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-2xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                {t("chat.loadEarlier", { n: Math.min(PAGE_SIZE, hidden) })}
              </button>
            ) : null}

            {shown.map((entry) => (
              <MessageItem key={entry.key} entry={entry} getToolRun={getToolRun} />
            ))}

            {/* 压缩进行中：在消息流末尾给一张卡片，用户能看见它什么时候结束。 */}
            {compacting ? <CompactionRunningCard /> : null}
            {/* 重试卡片跟在压缩卡片之后：两者都表示「这一轮还没真正结束」。 */}
            {retry ? (
              <RetryCard
                retry={retry}
                onCancel={onCancelRetry && canCancelRetry(retry) ? onCancelRetry : undefined}
              />
            ) : null}
            {/* 直接执行的 shell 命令：与「这一轮是否结束」无关，单独一张卡。 */}
            {bash ? (
              <BashCard
                execution={bash}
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
            scrollToBottom("smooth");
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
