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

import { CheckSquare, ChevronLeft, ChevronRight, Circle, CircleDot, MessageSquare, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Textarea } from "@renderer/components/ui/textarea";
import type { ExtensionUiController } from "@renderer/hooks/useExtensionUi";
import { useSettings } from "@renderer/hooks/useSettings";
import {
  composeChoiceAnswer,
  isMultiSelectHint,
  parseNumberedOptions,
  type ChoiceOption,
} from "@renderer/lib/option-list";
import { cn } from "@renderer/lib/utils";

/** 主按钮样式（提交）。 */
const PRIMARY_BUTTON = cn(
  "rounded-md bg-primary px-2.5 py-1 text-2xs font-medium text-primary-foreground",
  "transition-colors hover:bg-primary/90",
);

/** 次按钮样式（取消）。 */
const SECONDARY_BUTTON = cn(
  "rounded-md border border-border px-2.5 py-1 text-2xs",
  "transition-colors hover:bg-accent",
);

/** 选项 DOM id：aria-activedescendant 指向当前高亮项（每次只有一条当前问题）。 */
function optionId(index: number): string {
  return `ext-ui-option-${index}`;
}

/** 题干标题的固定 id：抽屉与 listbox 用 aria-labelledby 关联它。 */
const QUESTION_TITLE_ID = "ext-ui-question-title";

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
  labelledBy,
}: {
  options: string[];
  highlight: number;
  onPick: (value: string) => void;
  listRef: React.RefObject<HTMLDivElement>;
  labelledBy: string;
}): JSX.Element {
  const active = Math.min(Math.max(highlight, 0), Math.max(options.length - 1, 0));
  return (
    <div
      ref={listRef}
      role="listbox"
      tabIndex={0}
      aria-labelledby={labelledBy}
      aria-activedescendant={options.length > 0 ? optionId(active) : undefined}
      // 键盘焦点落在 listbox 上，高亮由 aria-activedescendant 指向子选项；
      // 子选项本身不可聚焦，鼠标按下也不抢焦点，避免点击后方向键失效。
      className="mt-2 space-y-1 rounded-md outline-none focus-visible:ring-1 focus-visible:ring-ring"
    >
      {options.map((option, index) => (
        <div
          key={`${index}-${option.slice(0, 16)}`}
          id={optionId(index)}
          role="option"
          aria-selected={index === active}
          // 键盘上下移动时要能把它滚进可视区（题干区整体滚动，见下方 effect）。
          data-option-index={index}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(option)}
          // 高亮项加边框与底色：键盘操作时用户需要看到「回车会选哪个」。
          className={cn(
            "w-full cursor-pointer rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors",
            index === active
              ? "border-ring bg-accent text-accent-foreground"
              : "border-border hover:border-ring hover:bg-accent/60",
          )}
        >
          <span className="block whitespace-pre-wrap break-words">{option}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * 编号选项列表（`input` 题干里自带 `1) …` 列表时使用）。
 *
 * 扩展想做多选却只能调 `ctx.ui.input`，于是把选项塞进题干、让用户手敲 `1,3`。
 * 这里把它渲染成勾选项：多选用方框、单选用圆点，提交时仍回 `1,3` 这种文本。
 *
 * @param props.options 选项。
 * @param props.selected 已选编号。
 * @param props.highlight 当前高亮下标。
 * @param props.multi 是否多选。
 * @param props.onToggle 勾选 / 取消一个编号。
 * @param props.listRef 容器引用（用于把高亮项滚进可视区）。
 */
function ChoiceList({
  options,
  selected,
  highlight,
  multi,
  onToggle,
  listRef,
  labelledBy,
}: {
  options: ChoiceOption[];
  selected: string[];
  highlight: number;
  multi: boolean;
  onToggle: (key: string) => void;
  listRef: React.RefObject<HTMLDivElement>;
  labelledBy: string;
}): JSX.Element {
  const active = Math.min(Math.max(highlight, 0), Math.max(options.length - 1, 0));
  return (
    <div
      ref={listRef}
      role="listbox"
      tabIndex={0}
      aria-multiselectable={multi ? true : undefined}
      aria-labelledby={labelledBy}
      aria-activedescendant={options.length > 0 ? optionId(active) : undefined}
      className="mt-2 space-y-1 rounded-md outline-none focus-visible:ring-1 focus-visible:ring-ring"
    >
      {options.map((option, index) => {
        const checked = selected.includes(option.key);
        const Marker = multi
          ? checked
            ? CheckSquare
            : Square
          : checked
            ? CircleDot
            : Circle;
        return (
          <div
            key={`${option.key}-${option.label.slice(0, 12)}`}
            id={optionId(index)}
            role="option"
            aria-selected={checked}
            data-option-index={index}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onToggle(option.key)}
            className={cn(
              "flex w-full cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors",
              index === active
                ? "border-ring bg-accent text-accent-foreground"
                : "border-border hover:border-ring hover:bg-accent/60",
            )}
          >
            <Marker
              className={cn(
                "size-3.5 shrink-0",
                checked ? "text-foreground" : "text-muted-foreground/70",
              )}
            />
            <span className="shrink-0 rounded bg-muted px-1 font-mono text-2xs text-muted-foreground">
              {option.key}
            </span>
            <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{option.label}</span>
          </div>
        );
      })}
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
  /** 选项列表的高亮下标（select 与编号多选共用）。 */
  const [highlight, setHighlight] = useState(0);
  /** 编号多选：已选编号（按点击顺序之外的原始顺序提交）。 */
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  /** 编号多选：是否退回手动输入。 */
  const [manual, setManual] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  /** 选项容器：键盘移动高亮时用它把目标项滚进可视区。 */
  const listRef = useRef<HTMLDivElement>(null);

  const question = drawer?.request ?? null;
  const questionId = question?.id ?? null;

  // 换题就重置草稿与高亮（只依赖题目 id：同一题内输入不应被重置）。
  useEffect(() => {
    if (!question) return;
    setHighlight(0);
    setSelectedKeys([]);
    setManual(false);
    setDraft(question.method === "editor" ? (question.prefill ?? "") : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questionId]);

  // 焦点管理：文本题聚焦输入框；选择题 / 编号选项聚焦 listbox，
  // 这样 aria-activedescendant 与 ↑↓ / Enter 键盘操作始终有正确的焦点容器。
  useEffect(() => {
    if (!question) return;
    const isText = question.method === "input" || question.method === "editor";
    const numbered = question.method === "input" && parseNumberedOptions(question.title) !== null;
    if (isText && (!numbered || manual)) {
      const element = textareaRef.current;
      if (element) {
        element.focus();
        const end = element.value.length;
        element.setSelectionRange(end, end);
      }
      return;
    }
    listRef.current?.focus();
  }, [questionId, manual]);

  // 键盘移动高亮后把它滚进可视区：题干区是整体滚动的，
  // 选项多、抽屉矮时高亮项会跑到可视区外，用户看不到「回车会选哪个」（实测）。
  useEffect(() => {
    const scrollable =
      question?.method === "select" ||
      (question?.method === "input" && !manual && parseNumberedOptions(question.title) !== null);
    if (!scrollable) return;
    const node = listRef.current?.querySelector<HTMLElement>(
      `[data-option-index="${highlight}"]`,
    );
    node?.scrollIntoView({ block: "nearest" });
  }, [highlight, question?.id, question?.method]);

  if (!drawer || !question) return null;

  const isSelect = question.method === "select";
  const isEditor = question.method === "editor";
  /**
   * `input` 题干里自带编号列表时，改渲染成勾选项。
   * 扩展想做多选只能调 `ctx.ui.input`，把选项写进题干让用户手敲 `1,3`（用户反馈）。
   */
  const choiceSet = question.method === "input" ? parseNumberedOptions(question.title) : null;
  const multi = choiceSet
    ? isMultiSelectHint(
        question.title,
        question.method === "input" ? question.placeholder : undefined,
      )
    : false;
  const choiceMode = choiceSet !== null && !manual;
  /** 按选项原始顺序拼接已选编号，保证扩展拿到的顺序稳定。 */
  const orderedSelection = choiceSet
    ? choiceSet.options.map((item) => item.key).filter((key) => selectedKeys.includes(key))
    : [];
  const toggleChoice = (key: string): void => {
    if (!multi) {
      setSelectedKeys([key]);
      return;
    }
    setSelectedKeys((previous) =>
      previous.includes(key) ? previous.filter((item) => item !== key) : [...previous, key],
    );
  };
  /** 点击编号选项：单选按 §7.11「点击即提交」，多选只切换勾选。 */
  const clickChoice = (key: string): void => {
    if (!multi) {
      respondDrawer(key);
      return;
    }
    toggleChoice(key);
  };
  const submitChoice = (): void => {
    const keys = multi ? orderedSelection : selectedKeys.slice(0, 1);
    if (keys.length === 0) return;
    respondDrawer(multi ? composeChoiceAnswer(keys) : keys[0]);
  };

  /**
   * 处理抽屉内的键盘操作。
   *
   * 只在「焦点在抽屉内」或「选择题」时生效：输入类题目不能抢用户的按键。
   *
   * @param event 键盘事件。
   */
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    // 输入法组词中的按键（回车确认候选、Esc 取消候选）不能触发提交/取消。
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      cancelDrawer();
      return;
    }
    // 底部操作 / 翻页 / 手动输入等按钮的按键会冒泡到外层：不能拦截它们的
    // Enter / 空格（否则聚焦「取消」按 Enter 会误提交高亮选项）。
    if (
      event.target instanceof HTMLElement &&
      event.target.closest("button, a, [role='button']")
    ) {
      return;
    }
    // ---- 编号选项（input 题干自带列表）：↑↓ 移动、空格勾选、Enter 提交 ----
    if (choiceMode && choiceSet) {
      const count = choiceSet.options.length;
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
      if (event.key === " " || event.key === "Spacebar") {
        event.preventDefault();
        const option = choiceSet.options[highlight];
        if (option) toggleChoice(option.key);
        return;
      }
      if (event.key === "Enter" && !event.nativeEvent.isComposing) {
        event.preventDefault();
        submitChoice();
        return;
      }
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
    // 中文 / 日文等输入法组词期间，Enter 用于确认候选词，不能提交半成品草稿；
    // 组词中按 Esc 只应取消候选，不应取消整个扩展请求。
    if (event.nativeEvent.isComposing) return;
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
      // 模态标记：有扩展在等回答时，全局快捷键（Ctrl+P / Shift+Tab）必须让位，
      // 否则用户按 Tab 想移动焦点却被切了思考等级。
      data-modal="extension-drawer"
      // `data-ext-ui` 是不随语言变化的锚点：自动化与未来的快捷键都靠它定位，
      // 用 aria-label 定位会在切语言后失效（实测踩过）。
      data-ext-ui="drawer"
      aria-label={t("extUi.drawerLabel")}
    >
        {/* 头部：来源 + 进度 + 翻页 */}
        <div className="flex items-center gap-2 border-b border-border/60 px-3 py-1.5">
          <MessageSquare className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="text-2xs font-medium text-muted-foreground">
            {t("extUi.drawerFrom")}
          </span>
          {drawer.total > 1 ? (
            <>
              <span className="font-mono text-2xs text-muted-foreground">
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
          <span className="ml-auto shrink-0 text-2xs text-muted-foreground">
            {isSelect
              ? t("extUi.selectHint")
              : choiceMode
                ? multi
                  ? t("extUi.choiceMultiHint")
                  : t("extUi.choiceSingleHint")
                : isEditor
                  ? t("extUi.editorHint")
                  : t("extUi.inputHint")}
          </span>
        </div>

        {/* 题干区：可压缩且**可滚动**。
            窗口矮 + 标题很长时，如果把滚动放在选项列表上，列表会被压成 0 高 ——
            用户连选项都看不到（实测）。改成整块滚动：标题滚走，选项仍在。 */}
        <div className="selectable min-h-0 flex-1 overflow-y-auto px-3 pb-2 pt-2">
          <p
            id={QUESTION_TITLE_ID}
            className="whitespace-pre-wrap break-words text-xs font-medium"
          >
            {(choiceSet && !manual ? choiceSet.intro : "") ||
              question.title ||
              t("extUi.untitled")}
          </p>

          {isSelect ? (
            <OptionList
              options={question.options}
              highlight={highlight}
              onPick={respondDrawer}
              listRef={listRef}
              labelledBy={QUESTION_TITLE_ID}
            />
          ) : choiceMode && choiceSet ? (
            <>
              <ChoiceList
                options={choiceSet.options}
                selected={selectedKeys}
                highlight={highlight}
                multi={multi}
                onToggle={clickChoice}
                listRef={listRef}
                labelledBy={QUESTION_TITLE_ID}
              />
              <div className="mt-2 flex items-center gap-2 text-2xs text-muted-foreground">
                <span className="min-w-0 flex-1 truncate font-mono">
                  {orderedSelection.length > 0
                    ? t("extUi.choiceSelected", { values: orderedSelection.join(multi ? "," : "") })
                    : t("extUi.choiceNone")}
                </span>
                <button
                  type="button"
                  onClick={() => setManual(true)}
                  className="shrink-0 underline underline-offset-2 transition-colors hover:text-foreground"
                >
                  {t("extUi.choiceManual")}
                </button>
              </div>
            </>
          ) : (
            <>
              <Textarea
                ref={textareaRef}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder={question.method === "input" ? question.placeholder : undefined}
                rows={isEditor ? 6 : 1}
                className={cn("mt-2 resize-none", isEditor ? "min-h-[88px]" : "min-h-[32px]")}
              />
              {/* 从勾选界面退回手动输入时，给一条回得去的路（扩展也可能要补文字）。 */}
              {choiceSet && manual ? (
                <button
                  type="button"
                  onClick={() => setManual(false)}
                  className="mt-1.5 text-2xs text-muted-foreground underline underline-offset-2 transition-colors hover:text-foreground"
                >
                  {t("extUi.choiceBackToOptions")}
                </button>
              ) : null}
            </>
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
          ) : choiceMode ? (
            <button
              type="button"
              onClick={submitChoice}
              disabled={(multi ? orderedSelection : selectedKeys).length === 0}
              className={cn(PRIMARY_BUTTON, "disabled:cursor-default disabled:opacity-40")}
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
