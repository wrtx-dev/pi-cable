/**
 * 扩展的「问题抽屉」（AGENTS.md §7.11）。
 *
 * 为什么不做成模态：`ask_user_question` 这类工具是在**任务进行中要数据**
 * （选一个选项 / 补一段文字），用户往往还想翻上面的对话确认上下文。
 * 所以它贴着输入框上方展开，不遮挡任何东西 —— 参考 opencode 桌面端的做法。
 *
 * 交互约定：
 * - 多个「要数据」的请求可以前后翻页（`‹ 2/3 ›`），回答顺序不受限制；
 * - `select` 支持 ↑/↓ 移动高亮 + Enter 选中，鼠标点击等价；
 * - `input` 单行 Enter 提交；`editor` 多行 Ctrl/Cmd+Enter 提交；
 * - `Esc` 等价于「取消」，扩展收到 `undefined`。
 */

import { ChevronLeft, ChevronRight, MessageSquare } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Textarea } from "@renderer/components/ui/textarea";
import type { ExtensionUiController } from "@renderer/hooks/useExtensionUi";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";

/** 主按钮样式（提交）。 */
const PRIMARY_BUTTON = cn(
  "rounded-md bg-primary px-2.5 py-1 text-[0.6875rem] font-medium text-primary-foreground",
  "transition-colors hover:bg-primary/90",
);

/** 次按钮样式（取消）。 */
const SECONDARY_BUTTON = cn(
  "rounded-md border border-border px-2.5 py-1 text-[0.6875rem]",
  "transition-colors hover:bg-accent",
);

/** 翻页按钮样式。 */
const PAGER_BUTTON = cn(
  "flex size-5 items-center justify-center rounded text-muted-foreground",
  "transition-colors hover:bg-accent hover:text-foreground",
  "disabled:pointer-events-none disabled:opacity-30",
);

/**
 * 选项列表（select）。
 *
 * @param props.options 候选项文案。
 * @param props.highlight 当前高亮下标。
 * @param props.onPick 点击某一项。
 */
function OptionList({
  options,
  highlight,
  onPick,
  listRef,
}: {
  options: string[];
  highlight: number;
  onPick: (value: string) => void;
  listRef: React.RefObject<HTMLDivElement>;
}): JSX.Element {
  return (
    <div ref={listRef} className="mt-2 space-y-1">
      {options.map((option, index) => (
        <button
          key={`${index}-${option.slice(0, 16)}`}
          type="button"
          // 键盘上下移动时要能把它滚进可视区（题干区整体滚动，见下方 effect）。
          data-option-index={index}
          onClick={() => onPick(option)}
          // 高亮项加边框与底色：键盘操作时用户需要看到「回车会选哪个」。
          className={cn(
            "w-full rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors",
            index === highlight
              ? "border-ring bg-accent text-accent-foreground"
              : "border-border hover:border-ring hover:bg-accent/60",
          )}
        >
          <span className="block whitespace-pre-wrap break-words">{option}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * 问题抽屉。
 *
 * @param props.controller `useExtensionUi()` 的返回值。
 */
export function ExtensionUiDrawer({
  controller,
}: {
  controller: ExtensionUiController;
}): JSX.Element | null {
  const { t } = useSettings();
  const { drawer, respondDrawer, cancelDrawer, prevDrawer, nextDrawer } = controller;

  /** 输入类题目的草稿；切题时重置。 */
  const [draft, setDraft] = useState("");
  /** select 的高亮下标。 */
  const [highlight, setHighlight] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  /** 选项容器：键盘移动高亮时用它把目标项滚进可视区。 */
  const listRef = useRef<HTMLDivElement>(null);

  const question = drawer?.request ?? null;
  const questionId = question?.id ?? null;

  // 换题就重置草稿与高亮，并让输入框接管焦点（选择题则聚焦容器）。
  useEffect(() => {
    if (!question) return;
    setHighlight(0);
    setDraft(question.method === "editor" ? (question.prefill ?? "") : "");
    if (question.method === "input" || question.method === "editor") {
      const element = textareaRef.current;
      if (element) {
        element.focus();
        const end = element.value.length;
        element.setSelectionRange(end, end);
      }
    }
    // 只依赖题目 id：同一题内输入不应被重置。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questionId]);

  // 键盘移动高亮后把它滚进可视区：题干区是整体滚动的，
  // 选项多、抽屉矮时高亮项会跑到可视区外，用户看不到「回车会选哪个」（实测）。
  useEffect(() => {
    if (question?.method !== "select") return;
    const node = listRef.current?.querySelector<HTMLElement>(
      `[data-option-index="${highlight}"]`,
    );
    node?.scrollIntoView({ block: "nearest" });
  }, [highlight, question?.id, question?.method]);

  if (!drawer || !question) return null;

  const isSelect = question.method === "select";
  const isEditor = question.method === "editor";

  /**
   * 处理抽屉内的键盘操作。
   *
   * 只在「焦点在抽屉内」或「选择题」时生效：输入类题目不能抢用户的按键。
   *
   * @param event 键盘事件。
   */
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      cancelDrawer();
      return;
    }
    if (!isSelect) return;

    const count = question.options.length;
    if (event.key === "ArrowDown" || event.key === "j") {
      event.preventDefault();
      setHighlight((previous) => (count === 0 ? 0 : (previous + 1) % count));
      return;
    }
    if (event.key === "ArrowUp" || event.key === "k") {
      event.preventDefault();
      setHighlight((previous) => (count === 0 ? 0 : (previous - 1 + count) % count));
      return;
    }
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      const value = question.method === "select" ? question.options[highlight] : undefined;
      if (value !== undefined) respondDrawer(value);
    }
  };

  /**
   * 输入类题目的提交。
   */
  const submitDraft = (): void => {
    respondDrawer(draft);
  };

  /**
   * 输入框上的键盘处理：单行 Enter 提交，多行 Ctrl/Cmd+Enter 提交。
   *
   * @param event 键盘事件。
   */
  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      cancelDrawer();
      return;
    }
    if (event.key !== "Enter") return;
    const withModifier = event.metaKey || event.ctrlKey;
    if (isEditor && !withModifier) return;
    event.preventDefault();
    submitDraft();
  };

  return (
    // 只有一层：外层 `w-full` 包装会让卡片退回「按内容撑高」，
    // 从而溢出父容器、盖住输入框（实测）。卡片自己就是被压缩的那一项。
    <div
      className={cn(
        // 抽屉是「输入区」里唯一可收缩的块：窗口矮（最小 880×600）时有多个选项 +
        // 上下 widget + 多行草稿一起出现，抽屉必须让位并内部滚动，
        // 否则会把输入框顶出窗口（实测溢出 160px）。
        "flex min-h-[150px] w-full flex-col overflow-hidden rounded-xl border border-border",
        "bg-card shadow-sm",
        "mb-1.5",
        // 边框用主题 ring 色：让用户一眼看出「这里在等你回答」，但不抢视觉。
        "ring-1 ring-ring/40",
      )}
      onKeyDown={handleKeyDown}
      role="group"
      // `data-ext-ui` 是不随语言变化的锚点：自动化与未来的快捷键都靠它定位，
      // 用 aria-label 定位会在切语言后失效（实测踩过）。
      data-ext-ui="drawer"
      aria-label={t("extUi.drawerLabel")}
    >
        {/* 头部：来源 + 进度 + 翻页 */}
        <div className="flex items-center gap-2 border-b border-border/60 px-3 py-1.5">
          <MessageSquare className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="text-[0.6875rem] font-medium text-muted-foreground">
            {t("extUi.drawerFrom")}
          </span>
          {drawer.total > 1 ? (
            <>
              <span className="font-mono text-[0.6875rem] text-muted-foreground">
                {drawer.index + 1}/{drawer.total}
              </span>
              <span className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={prevDrawer}
                  disabled={drawer.index === 0}
                  className={PAGER_BUTTON}
                  title={t("extUi.prevQuestion")}
                  aria-label={t("extUi.prevQuestion")}
                >
                  <ChevronLeft className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={nextDrawer}
                  disabled={drawer.index >= drawer.total - 1}
                  className={PAGER_BUTTON}
                  title={t("extUi.nextQuestion")}
                  aria-label={t("extUi.nextQuestion")}
                >
                  <ChevronRight className="size-3.5" />
                </button>
              </span>
            </>
          ) : null}
          <span className="ml-auto shrink-0 text-[0.625rem] text-muted-foreground">
            {isSelect ? t("extUi.selectHint") : isEditor ? t("extUi.editorHint") : t("extUi.inputHint")}
          </span>
        </div>

        {/* 题干区：可压缩且**可滚动**。
            窗口矮 + 标题很长时，如果把滚动放在选项列表上，列表会被压成 0 高 ——
            用户连选项都看不到（实测）。改成整块滚动：标题滚走，选项仍在。 */}
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-2 pt-2">
          <p className="whitespace-pre-wrap break-words text-xs font-medium">
            {question.title || t("extUi.untitled")}
          </p>

          {isSelect ? (
            <OptionList
              options={question.options}
              highlight={highlight}
              onPick={respondDrawer}
              listRef={listRef}
            />
          ) : (
            <Textarea
              ref={textareaRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder={question.method === "input" ? question.placeholder : undefined}
              rows={isEditor ? 6 : 1}
              className={cn("mt-2 resize-none", isEditor ? "min-h-[88px]" : "min-h-[32px]")}
            />
          )}
        </div>

        {/* 底部操作 */}
        <div className="flex items-center justify-end gap-2 border-t border-border/60 px-3 py-1.5">
          <button type="button" onClick={cancelDrawer} className={SECONDARY_BUTTON}>
            {t("common.cancel")}
          </button>
          {isSelect ? (
            // 选择题点选项即提交，但仍给一个显式按钮：键盘用户与「我不确定点哪」的人。
            <button
              type="button"
              onClick={() => {
                if (question.method === "select") respondDrawer(question.options[highlight]);
              }}
              className={PRIMARY_BUTTON}
            >
              {t("extUi.submit")}
            </button>
          ) : (
            <button type="button" onClick={submitDraft} className={PRIMARY_BUTTON}>
              {isEditor ? t("common.save") : t("extUi.submit")}
            </button>
          )}
        </div>
    </div>
  );
}
