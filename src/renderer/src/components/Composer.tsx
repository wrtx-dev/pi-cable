/**
 * 输入区。
 *
 * 交互约定（AGENTS.md §7.1、§7.6）：
 * - 空闲时发送键由设置决定（Enter / Cmd/Ctrl+Enter），Shift+Enter 始终换行；
 *   生成中 Enter 始终发送当前引导/跟进选择，Cmd/Ctrl+Enter 发送相反语义；
 * - **生成中**发送普通文本不再走 `prompt`，而是二选一（docs/rpc-commands.md）：
 *   `引导（steer）` 在本轮工具调用后立刻插入，`跟进（follow-up）` 等本轮结束；
 *   默认语义来自设置，输入区切换会写回配置（后续沿用）；
 *   `!command` 例外：生成中仍直接走 RPC `bash`，不进入 steer / follow-up；
 * - 已排队的消息以 chip 形式挂在输入框上方，可一键清空（清掉的文本回填输入框）；
 * - 输入框随内容自动增高，但设有上限，避免挤占对话空间。
 */

import {
  ArrowUp,
  ArrowUpRight,
  CornerDownRight,
  Loader2,
  Square,
  SquareTerminal,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { navigateHistory } from "@renderer/lib/prompt-history";
import {
  isComposerSubmitEnter,
  isQueueDequeueKey,
  streamingEnterMode,
} from "@renderer/lib/composer-send-key";
import { composerSendHint } from "@renderer/lib/composer-hints";
import { useWindowState } from "@renderer/hooks/useWindowState";
import { isExtensionCommandInput, routeComposerInput } from "@renderer/lib/bash-input";
import { ComposerPalette } from "@renderer/components/ComposerPalette";
import {
  type PaletteItem,
  type PaletteMode,
  buildFileItems,
  buildSlashItems,
  parseAppActionInput,
} from "@renderer/lib/composer-palette";
import { Textarea } from "@renderer/components/ui/textarea";
import { useSettings } from "@renderer/hooks/useSettings";
import {
  type QueuedMessages,
  flattenQueue,
  hasQueued,
  restoreQueuedToDraft,
} from "@renderer/lib/queue";
import {
  applyCompletion,
  detectTrigger,
  filterCommands,
  filterFiles,
  mentionText,
  type TriggerMatch,
} from "@renderer/lib/composer-trigger";
import type { AppActionId } from "@renderer/lib/composer-palette";
import { cn } from "@renderer/lib/utils";
import type { PiCommandInfo, StreamingSendMode, WorkspaceFileEntry } from "@shared/types";

/** 输入框最大高度（像素）；超过后内部滚动。 */
const MAX_HEIGHT_PX = 200;
/** 扩展抽屉打开时的输入框高度上限（约 4 行）：把空间让给抽屉。 */
const DENSE_MAX_HEIGHT_PX = 96;

/**
 * 消息输入框。
 *
 * @param props.onSend 发送消息（未在生成时）。
 * @param props.onSteer 生成中插入引导。
 * @param props.onFollowUp 生成中排队跟进。
 * @param props.onClearQueue 清空排队消息，返回被清掉的文本。
 * @param props.onStop 停止当前运行。
 * @param props.streaming 是否正在生成。
 * @param props.queue 已排队的引导 / 跟进消息。
 * @param props.streamingMode 当前选中的生成中发送语义。
 * @param props.onStreamingModeChange 切换生成中发送语义（写回配置）。
 * @param props.sendKey 发送快捷键。
 * @param props.escStops 按 Esc 是否中止生成。
 * @param props.prefill 扩展通过 `set_editor_text` 写入的预填内容（按 seq 去重）。
 * @param props.toolbar 输入框内的顶部控件行（模型 / 思考等级选择器）。
 * @param props.commands 可执行的斜杠命令（来自 `get_commands`）。
 * @param props.files workspace 文件列表，供 `@` 补全。
 * @param props.onRefreshFiles 刷新 `@` 补全的文件列表（可返回 Promise；打开面板 / 查询变化 / 面板保持打开时调用）。
 * @param props.onAppAction 选中「应用动作」（压缩上下文 / 复制最后回复 / 导出会话 / 会话信息 / 新建会话 / 重命名）时的回调；
 *   第二个参数是键盘直输 `/compact <说明>`、`/name <名称>` 时的可选参数。
 * @param props.disabled 是否禁用输入与发送（没有任何运行中的会话时）。
 * @param props.history 历史发送记录（旧 → 新），用 ↑ / ↓ 浏览；含 `!command`。
 * @param props.terminalOpen 内嵌终端面板是否打开（输入框下方的终端按钮）。
 * @param props.terminalAvailable 当前是否有可启动内嵌终端的活动运行时 / workspace。
 * @param props.tabsVisible 顶部会话 tab 栏是否可见（可见时视口上限多扣 36px，§7.16）。
 * @param props.onToggleTerminal 切换内嵌终端面板。
 * @param props.onNotice 一次性轻提示（恢复排队消息 / 无排队可恢复）。
 */
export function Composer({
  onSend,
  onSteer,
  onFollowUp,
  onClearQueue,
  onStop,
  streaming,
  queue,
  streamingMode,
  onStreamingModeChange,
  sendKey,
  escStops,
  prefill,
  toolbar,
  commands,
  files,
  onRefreshFiles,
  onAppAction,
  dense = false,
  disabled = false,
  history = [],
  terminalOpen = false,
  terminalAvailable = true,
  tabsVisible = false,
  onToggleTerminal,
  onNotice,
}: {
  onSend: (text: string) => Promise<void>;
  onSteer: (text: string) => Promise<void>;
  onFollowUp: (text: string) => Promise<void>;
  onClearQueue: () => Promise<QueuedMessages | null>;
  onStop: () => Promise<QueuedMessages>;
  streaming: boolean;
  queue: QueuedMessages;
  streamingMode: StreamingSendMode;
  onStreamingModeChange: (mode: StreamingSendMode) => void;
  sendKey: "enter" | "ctrlEnter";
  escStops: boolean;
  prefill?: { text: string; seq: number } | null;
  toolbar?: React.ReactNode;
  commands: PiCommandInfo[];
  files: WorkspaceFileEntry[];
  /** 打开 `@` 补全时触发强制刷新（省略则不刷新）。 */
  onRefreshFiles?: () => void | Promise<void>;
  onAppAction: (id: AppActionId, argument?: string) => void;
  /**
   * 是否允许被压缩（扩展抽屉打开时置 true）。
   *
   * 窗口最矮 880×600 且抽屉内容较多时，输入框必须让位：它会收缩并内部滚动，
   * 而不会把抽屉或自己顶出窗口。
   */
  dense?: boolean;
  /**
   * 没有任何运行中的会话时置 true（§7.12）。
   *
   * 该状态下发送**什么也不会发生**（没有 runtimeId 可路由），
   * 与其静默吞掉用户敲的字，不如禁用输入并直接说明原因。
   */
  disabled?: boolean;
  /** 历史发送内容（旧 → 新），含 `!command` 直接执行的命令。 */
  history?: string[];
  /** 内嵌终端面板是否打开。 */
  terminalOpen?: boolean;
  /** 当前是否可启动内嵌终端。 */
  terminalAvailable?: boolean;
  /** 顶部会话 tab 栏是否可见（可见时输入区视口上限多扣 36px）。 */
  tabsVisible?: boolean;
  /** 切换内嵌终端面板；省略时不显示按钮。 */
  onToggleTerminal?: () => void;
  /** 轻提示回调（与 App 顶部成功提示同一入口）。 */
  onNotice?: (text: string) => void;
}): JSX.Element {
  const { t } = useSettings();
  const windowState = useWindowState();
  const isMac = windowState?.platform
    ? windowState.platform === "darwin"
    : /Mac/i.test(navigator.platform);
  const sendHint = composerSendHint({ streaming, mode: streamingMode, sendKey, isMac });
  const [value, setValue] = useState("");
  /** 历史浏览下标：null = 不在浏览历史（正在写新内容）。 */
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  /** 进入历史浏览前的草稿：按 ↓ 越到底部时还原它，避免把用户写了一半的内容弄丢。 */
  const historyDraftRef = useRef("");
  /** 最新输入文本的同步镜像：异步 `clear_queue` 返回时用它拼接当前草稿。 */
  const valueRef = useRef(value);
  valueRef.current = value;
  /** Alt+Up 恢复在途标记：连按只处理一次，避免重复 clear_queue。 */
  const restoringQueueRef = useRef(false);
  const [busy, setBusy] = useState(false);
  /** 指向 textarea 的引用，用于自动调整高度与重新聚焦。 */
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  /** 当前触发词（`/` 或 `@`）；null 表示补全面板关闭。 */
  const [trigger, setTrigger] = useState<TriggerMatch | null>(null);
  /** 补全面板的高亮下标。 */
  const [paletteIndex, setPaletteIndex] = useState(0);

  /** 光标位置（React 侧的状态，避免读 DOM 时撞上未提交的渲染）。 */
  const [caret, setCaret] = useState(0);

  /**
   * 用户主动关掉面板时记下「当时的位置」。
   *
   * 作用：Esc 关掉面板后，浏览器仍可能再发一次 `select`（焦点/选区变化），
   * 若直接重算就会把面板又打开 —— 看起来像 Esc 无效（实测踩过）。
   * 只要文本与光标都没变，就认为用户仍希望它关着。
   */
  const dismissedRef = useRef<{ text: string; caret: number } | null>(null);
  /** 上一次参与推导的文本，用于判断「这次是不是纯光标变化」。 */
  const lastValueRef = useRef(value);
  /**
   * 插入候选后希望光标落在的位置。
   *
   * 由 effect 在提交后落位：`requestAnimationFrame` 可能早于 React 提交，
   * 那时 textarea 里还是旧文本，setSelectionRange 会被截断到旧长度，
   * 于是下一次推导用错光标把面板又打开（实测踩过）。
   */
  const pendingCaretRef = useRef<number | null>(null);

  /**
   * 由「已提交的文本 + 光标」推导触发状态。
   *
   * 放在 effect 里而不是事件回调里：回调阶段 `value` 可能还没提交，
   * 读到的仍是旧文本，会把刚插入命令的面板又打开（实测踩过）。
   */
  useEffect(() => {
    // 只要文本变了，之前的「关闭」就不再有效：
    // 否则删光再重新输入同样的内容时，面板会因为快照相同而永远不出现（实测踩过）。
    if (value !== lastValueRef.current) {
      lastValueRef.current = value;
      dismissedRef.current = null;
    }

    // 光标一律以「提交后的 DOM」为准；插入候选时用登记的期望位置覆盖它。
    const element = textareaRef.current;
    let at = element?.selectionStart ?? caret;
    if (pendingCaretRef.current !== null && element) {
      at = pendingCaretRef.current;
      pendingCaretRef.current = null;
      element.focus();
      element.setSelectionRange(at, at);
    }

    const dismissed = dismissedRef.current;
    if (dismissed && dismissed.text === value && dismissed.caret === at) {
      setTrigger(null);
      return;
    }

    setTrigger(detectTrigger(value, at));
    setPaletteIndex(0);
  }, [caret, value]);

  /**
   * `@` 文件列表刷新（M112）：
   * - 进入 mention 触发时立即强制重扫（刚新增的文件马上可见）；
   * - 同一次打开中查询变化后 250ms 防抖重扫（新文件按名字搜索时也能出现）；
   * - 面板保持打开时每 2s 重扫一次，解决「@ 打开期间目录里又出现新文件」看不到的问题
   *   （远程没有 inotify，本地/远程统一走 force 重扫）。
   * 2s 轮询在已有在途刷新时跳过；显式触发总是发起，由请求序号与主进程 generation 丢弃旧结果。
   */
  const previousTriggerKindRef = useRef<TriggerMatch["kind"] | null>(null);
  const onRefreshFilesRef = useRef(onRefreshFiles);
  onRefreshFilesRef.current = onRefreshFiles;
  const refreshFilesActiveRef = useRef(0);
  /**
   * 触发一次文件列表刷新。
   *
   * @param onlyIfIdle true 用于 2s 轮询：已有在途刷新时跳过，避免远程慢扫描叠加；
   *   false 用于打开面板 / 查询变化等显式触发：即使旧扫描仍在飞也立即发起，
   *   由 usePiAgent 的请求序号与主进程 force 让旧结果作废（评审修复）。
   */
  const refreshFilesNow = useCallback((onlyIfIdle = false) => {
    if (onlyIfIdle && refreshFilesActiveRef.current > 0) return;
    const task = onRefreshFilesRef.current?.();
    if (task === undefined) return;
    refreshFilesActiveRef.current += 1;
    Promise.resolve(task)
      .catch(() => undefined)
      .finally(() => {
        refreshFilesActiveRef.current = Math.max(0, refreshFilesActiveRef.current - 1);
      });
  }, []);
  const triggerKind = trigger?.kind ?? null;
  const mentionQuery = trigger?.kind === "mention" ? trigger.query : null;
  useEffect(() => {
    if (triggerKind !== "mention" || mentionQuery === null) {
      previousTriggerKindRef.current = null;
      return;
    }
    const isNewMention = previousTriggerKindRef.current !== "mention";
    previousTriggerKindRef.current = "mention";
    if (isNewMention) {
      refreshFilesNow(false);
    } else {
      // 同一次面板打开内查询变化：防抖重扫（不逐字符重扫，暂停 250ms 后扫一次）。
      const debounce = window.setTimeout(() => refreshFilesNow(false), 250);
      // 面板保持打开时定期重扫，目录里新出现的文件不输入也能在 2s 内显示（在途时跳过）。
      const poll = window.setInterval(() => refreshFilesNow(true), 2000);
      return () => {
        window.clearTimeout(debounce);
        window.clearInterval(poll);
      };
    }
    const poll = window.setInterval(() => refreshFilesNow(true), 2000);
    return () => window.clearInterval(poll);
  }, [mentionQuery, refreshFilesNow, triggerKind]);

  /** 关闭面板并记住位置，直到文本或光标再次变化。 */
  const dismissPalette = useCallback(() => {
    dismissedRef.current = { text: value, caret };
    setTrigger(null);
  }, [caret, value]);

  /**
   * 候选列表：slash 模式来自命令 + 应用动作，mention 模式来自文件列表。
   */
  const paletteItems = useMemo<PaletteItem[]>(() => {
    if (!trigger) return [];
    if (trigger.kind === "slash") {
      return buildSlashItems(filterCommands(commands, trigger.query), trigger.query, t);
    }
    return buildFileItems(filterFiles(buildFileItems(files).map((item) => item.file!), trigger.query));
  }, [commands, files, t, trigger]);

  /**
   * 选中一个候选。
   *
   * - 文件：插入 `@路径`（目录只补前缀，方便继续下钻）；
   * - Pi 命令：插入 `/name `（参数由用户补，Enter 发送时由 Pi 展开）；
   * - 应用动作：直接执行，并把已输入的 `/…` 从输入框清掉。
   *
   * @param item 被选中的候选。
   */
  const pickPaletteItem = useCallback(
    (item: PaletteItem) => {
      const element = textareaRef.current;
      if (!element || !trigger) return;

      if (item.kind === "action" && item.action) {
        onAppAction(item.action);
        const applied = applyCompletion(value, trigger, "", "");
        const nextValue = applied.text.trim() === "" ? "" : applied.text;
        setValue(nextValue);
        // 光标必须一起回到 0，否则下次推导会用旧位置重新打开面板。
        setCaret(0);
        setTrigger(null);
        return;
      }

      if (item.file) {
        const replacement = mentionText(item.file.isDirectory ? `${item.file.path}/` : item.file.path);
        const applied = applyCompletion(value, trigger, replacement, item.file.isDirectory ? "" : " ");
        // 光标位置交给 effect 在提交后落位，避免读到旧文本的长度。
        pendingCaretRef.current = applied.caret;
        setValue(applied.text);
        setCaret(applied.caret);
        setTrigger(null);
        return;
      }

      if (item.command) {
        const applied = applyCompletion(value, trigger, `/${item.command.name}`, " ");
        pendingCaretRef.current = applied.caret;
        setValue(applied.text);
        setCaret(applied.caret);
        setTrigger(null);
      }
    },
    [onAppAction, trigger, value],
  );

  /**
   * 应用扩展的预填内容（`extension_ui_request` 的 `set_editor_text`）。
   *
   * 用 `seq` 而不是文本比较来判断「又设了一次」：扩展可能连续写入同一段文本。
   */
  useEffect(() => {
    if (!prefill) return;
    setValue(prefill.text);
    // 等 React 把新值写进 DOM 后再聚焦，否则光标位置会落在旧文本末尾。
    window.requestAnimationFrame(() => {
      const element = textareaRef.current;
      if (!element) return;
      element.focus();
      const end = element.value.length;
      element.setSelectionRange(end, end);
    });
  }, [prefill]);

  /**
   * 依据内容重算输入框高度。
   *
   * 先把高度归零才能正确得到 `scrollHeight`，否则只会不断增高。
   */
  const resize = useCallback(() => {
    const element = textareaRef.current;
    if (!element) return;
    // 扩展抽屉开着时（`dense`）把上限压到 4 行左右：给「必须回答」的抽屉腾地方；
    // 内嵌终端打开时按剩余视口动态限制草稿高度，保证输入框不会被终端顶出窗口（§7.11 / §7.15）。
    const terminalLimit = terminalOpen
      ? Math.max(46, Math.min(MAX_HEIGHT_PX, window.innerHeight - 416 - (tabsVisible ? 36 : 0) - 140))
      : MAX_HEIGHT_PX;
    const limit = dense ? DENSE_MAX_HEIGHT_PX : terminalLimit;
    element.style.height = "0px";
    const next = Math.min(element.scrollHeight, limit);
    element.style.height = `${next}px`;
    // 内容超过上限时允许内部滚动。
    element.style.overflowY = element.scrollHeight > limit ? "auto" : "hidden";
  }, [dense, tabsVisible, terminalOpen]);

  // 内容变化 / 窗口高度变化后重算高度，保证粘贴大段文本时也能正确伸缩。
  useEffect(() => {
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [value, resize]);

  /**
   * 当前可用的扩展斜杠命令名（`get_commands` 的 `source: "extension"`）。
   *
   * 生成中扩展命令不能进 steer / follow-up 队列（Pi 会拒绝），必须走 `prompt` 立即执行；
   * 判定收在纯函数 `routeComposerInput` 里，这里只维护集合。
   */
  const extensionCommands = useMemo(
    () =>
      new Set(
        commands.filter((command) => command.source === "extension").map((command) => command.name),
      ),
    [commands],
  );

  /**
   * 提交当前输入。
   *
   * 空内容不发送；发送期间禁用重复提交，避免同一条消息被提交两次。
   */
  const submit = useCallback(async (modeOverride?: StreamingSendMode) => {
    // 保留原始文本：`!command` 必须位于第 0 列（前导空白按普通文本），
    // 若先 trim 再解析，粘贴的缩进 `!` 片段会被误当成 shell 执行。
    const raw = value;
    const text = raw.trim();
    if (!text || busy) return;

    setBusy(true);
    // 先清空输入框，让用户能立刻继续输入下一条。
    setValue("");
    // 发送后退出历史浏览态：否则 `historyIndex` 停在中途，
    // 下次按 ↑ 会原地不动（`navigateHistory` 从上一条继续）。
    setHistoryIndex(null);
    historyDraftRef.current = "";
    try {
      // 应用动作的英文斜杠命令可以直接键盘输入并回车执行（含 `/compact <说明>`、
      // `/name <名称>` 的参数形式）；面板选中时走 pickPaletteItem，这里补上参数路径。
      const appCommand = parseAppActionInput(raw);
      if (appCommand) {
        onAppAction(appCommand.action, appCommand.argument);
        return;
      }
      // 生成中必须显式声明语义，否则 Pi 会直接拒绝普通 prompt；
      // 但 `!command` 例外：它走 onSend（RPC `bash`），可以在本轮运行中直接执行。
      const route = routeComposerInput(
        raw,
        streaming,
        modeOverride ?? streamingMode,
        extensionCommands,
      );
      if (route === "steer") await onSteer(raw);
      else if (route === "followUp") await onFollowUp(raw);
      else await onSend(raw);
    } catch {
      // 发送失败时把文本还给用户，避免内容丢失 —— 但**只在输入框仍为空时**回填：
      // await 期间用户可能已经敲了新内容，无条件 setValue 会把新草稿整块抹掉
      //（评审第 4 轮 #1）。回填原始文本，保持前导空白与 `!` 语义不变。
      setValue((current) => (current === "" ? raw : current));
    } finally {
      setBusy(false);
      // 提交后重新聚焦，保持连续输入的节奏。
      textareaRef.current?.focus();
    }
  }, [
    busy,
    extensionCommands,
    onAppAction,
    onFollowUp,
    onSend,
    onSteer,
    streaming,
    streamingMode,
    value,
  ]);

  /**
   * 把 `clear_queue` 取回的排队消息写入输入框（TUI 同逻辑）。
   *
   * @param cleared 被清掉的队列。
   * @returns 恢复的条数（0 表示没有排队消息，不改草稿）。
   */
  const applyRestoredQueue = useCallback((cleared: QueuedMessages): number => {
    const count = cleared.steering.length + cleared.followUp.length;
    if (count === 0) return 0;
    const restored = restoreQueuedToDraft(valueRef.current, cleared);
    // 光标落到恢复后的末尾（pendingCaretRef 由 value/caret effect 在提交后落位）。
    pendingCaretRef.current = restored.length;
    setHistoryIndex(null);
    setCaret(restored.length);
    setValue(restored);
    return count;
  }, []);

  /**
   * 清空排队消息，并把被清掉的文本恢复到输入框（Alt+Up / 清空队列按钮共用）。
   *
   * 对齐 TUI `restoreQueuedMessagesToEditor`：引导在前、跟进在后，逐条与当前草稿
   * 之间用空行分隔；排队文本在草稿之前。无排队时给出轻提示；请求失败返回 null，
   * 错误已由横幅展示，不能再弹「没有可恢复」轻提示。
   */
  const restoreQueuedMessages = useCallback(async () => {
    if (restoringQueueRef.current) return;
    restoringQueueRef.current = true;
    try {
      const cleared = await onClearQueue();
      if (cleared === null) return;
      const count = applyRestoredQueue(cleared);
      onNotice?.(count === 0 ? t("composer.queueEmpty") : t("composer.queueRestored", { count }));
    } finally {
      restoringQueueRef.current = false;
    }
  }, [applyRestoredQueue, onClearQueue, onNotice, t]);

  /**
   * 停止当前运行并把被清掉的排队消息恢复到输入框（Esc / 停止按钮）。
   *
   * 与 TUI `restoreQueuedMessagesToEditor({ abort: true })` 一致：不弹恢复数量提示。
   */
  const stopAndRestoreQueued = useCallback(async () => {
    try {
      const cleared = await onStop();
      applyRestoredQueue(cleared);
    } catch {
      // onStop 自身已兜底；这里不把异常抛给事件处理器。
    } finally {
      // 点击「停止」按钮时焦点原本在按钮上；停止后按钮消失，必须把焦点还给输入框。
      // 但 await 期间用户若已主动聚焦别的输入框 / 对话框，不能把焦点抢回来。
      const active = document.activeElement;
      const focusIsFree =
        active === null ||
        active === document.body ||
        active === textareaRef.current ||
        (active instanceof HTMLElement && active.closest("[data-composer-stop]") !== null);
      if (focusIsFree) textareaRef.current?.focus();
    }
  }, [applyRestoredQueue, onStop]);

  /**
   * 处理键盘事件。
   *
   * - 空闲时按配置决定 Enter 还是 Ctrl/Cmd+Enter 提交，Shift+Enter 始终换行；
   * - 生成中 Enter 发当前语义，Cmd/Ctrl+Enter 发相反语义；
   * - Esc：生成中且允许时中止当前运行。
   */
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      // 输入法组合期间的 Enter 属于候选词确认，不能当作发送。
      if (event.nativeEvent.isComposing) return;

      // ---- Alt+Up：召回全部排队消息到输入框（对齐 TUI `app.message.dequeue`） ----
      // 必须在补全面板 / 历史浏览之前消费：队列恢复优先于面板移动与普通 ↑。
      if (isQueueDequeueKey(event)) {
        event.preventDefault();
        if (!event.repeat) void restoreQueuedMessages().catch(() => undefined);
        return;
      }

      // ---- 补全面板打开时，先由面板消费方向键 / Tab / Enter / Esc ----
      if (trigger && paletteItems.length > 0) {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          setPaletteIndex((previous) => (previous + 1) % paletteItems.length);
          return;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          setPaletteIndex((previous) => (previous - 1 + paletteItems.length) % paletteItems.length);
          return;
        }
        // 只拦无修饰键的 Enter / Tab：带 Cmd/Ctrl 的 Enter 必须落到发送
        // （生成中按引导 / 跟进语义），Shift+Enter 必须落到换行，不能被面板抢走。
        const plainEnter =
          event.key === "Enter" &&
          !event.shiftKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey;
        if (event.key === "Tab" || plainEnter) {
          event.preventDefault();
          const item = paletteItems[paletteIndex];
          if (item) pickPaletteItem(item);
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          // 只关面板，不中止生成（与对话框里的 Esc 语义区分开）。
          dismissPalette();
          return;
        }
      }

      // ---- 历史命令：↑ / ↓ 浏览（含 `!command`） ----
      // 只在补全面板未打开时生效；多行草稿里光标不在首行时不抢占方向键，
      // 否则用户无法在草稿内部上下移动（与 shell 的判定一致）。
      if (!trigger && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
        const element = event.currentTarget;
        const atStart = element.selectionStart === 0 && element.selectionEnd === 0;
        // ↑：只有在「空草稿 / 光标在首行行首」时才接管，否则草稿内部还能正常用方向键；
        // ↓：只在已经处于浏览态时接管（否则单行草稿里按 ↓ 本就没有意义）。
        const canBrowse =
          history.length > 0 &&
          (event.key === "ArrowUp" ? historyIndex !== null || value === "" || atStart : historyIndex !== null);
        if (canBrowse) {
          event.preventDefault();
          const next = navigateHistory({
            history,
            index: historyIndex,
            direction: event.key === "ArrowUp" ? "up" : "down",
            draft: historyIndex === null ? value : historyDraftRef.current,
          });
          if (historyIndex === null && event.key === "ArrowUp") historyDraftRef.current = value;
          setHistoryIndex(next.index);
          setValue(next.value);
          return;
        }
      }

      if (event.key === "Enter") {
        // Shift+Enter 无条件换行，两种发送模式一致。
        if (event.shiftKey) return;

        if (streaming) {
          // 生成中：Enter 发当前语义，Cmd/Ctrl+Enter 发相反语义（§7.1）。
          const mode = streamingEnterMode(event, streamingMode);
          if (mode !== null) {
            event.preventDefault();
            void submit(mode);
          }
          return;
        }

        // 空闲时按发送键设置：Enter 模式两种 Enter 都发；Ctrl+Enter 模式仅修饰键发。
        if (isComposerSubmitEnter(event, sendKey)) {
          event.preventDefault();
          void submit();
        }
        return;
      }

      if (event.key === "Escape" && streaming && escStops) {
        event.preventDefault();
        void stopAndRestoreQueued();
      }
    },
    [
      dismissPalette,
      escStops,
      history,
      historyIndex,
      paletteIndex,
      paletteItems,
      pickPaletteItem,
      restoreQueuedMessages,
      sendKey,
      stopAndRestoreQueued,
      streaming,
      streamingMode,
      submit,
      trigger,
    ],
  );

  const canSend = value.trim() !== "" && !busy && !disabled;
  const queuedEntries = flattenQueue(queue);
  const paletteOpen = trigger !== null && paletteItems.length > 0;

  /** 主操作按钮（发送 / 追加）在不同状态下的外观：可发送才给实心，否则退成幽灵按钮。 */
  const primaryActionClass = (enabled: boolean): string =>
    cn(
      "flex size-7 shrink-0 items-center justify-center rounded-lg transition-all duration-150",
      enabled
        ? "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 active:scale-95"
        : // 禁用态用幽灵样式：灰底会像「坏了」，这里表示「还不需要按」。
          "text-muted-foreground/40",
    );

  /**
   * 切换生成中的追加语义。
   *
   * 只做一个「当前值 + 点击循环」的小胶囊：两段式切换在输入框里太抢眼，
   * 而这条只在生成中出现，放在元信息行里当状态看待更安静。
   */
  const cycleStreamingMode = (): void => {
    onStreamingModeChange(streamingMode === "steer" ? "followUp" : "steer");
  };

  return (
    // 始终 `shrink-0`：输入区（含补全面板 / 排队区 / 发送按钮）不该被压出窗口。
    // 需要给扩展抽屉让位时由 `dense` 限制输入框自身高度（见 `resize`）。
    // 再加一道「视口上限 + 内部滚动」的兜底：补全面板 + 20 行草稿 + 抽屉同时出现时，
    // 无论怎么组合都不会把输入框顶出窗口（880×600 实测溢出 62px）。
    <div
      className={cn(
        "flex shrink-0 flex-col px-6 pb-3 pt-2",
        // 视口上限：主区顶行 44 + 对话区最小 96 + 呼吸位 36 = 176；
        // dense（抽屉开着）再让出抽屉下限 150 − 4 → 322；36 是呼吸位，不是栏高
        // （状态栏已整条移除）。
        // 达到上限时由**补全面板**先收缩（它内部可滚动），输入框与发送按钮保持可见 ——
        // 让整个输入区滚动会把发送按钮滚出可视区（实测）。
        // 内嵌终端打开（且抽屉未开）时再扣掉 240px 终端高度，避免输入区被终端盖住。
        dense
          ? tabsVisible
            ? "max-h-[calc(100dvh-358px)]"
            : "max-h-[calc(100dvh-322px)]"
          : terminalOpen
            ? tabsVisible
              ? "max-h-[calc(100dvh-452px)]"
              : "max-h-[calc(100dvh-416px)]"
            : tabsVisible
              ? "max-h-[calc(100dvh-212px)]"
              : "max-h-[calc(100dvh-176px)]",
      )}
    >
      <div className="mx-auto flex min-h-0 w-full max-w-[46rem] flex-col">
        {/* 补全面板：`/` 命令与 `@` 文件引用，贴在输入框上方。
            高度按视口夹紧：铺满 256px 时，880×600 + 抽屉 + 多行草稿会把它和输入框一起挤出窗口
            （实测抽屉会盖住输入框 70px）。列表自带滚动，压矮不影响使用。 */}
        {paletteOpen ? (
          <div
            className={cn(
              "mb-2 flex min-h-0 shrink flex-col overflow-hidden",
              // 上限按「最坏情况」定死：输入框自己最高 200px，补全面板再高就会把它们
              // 一起挤出窗口（880×600 实测）。列表自带滚动，压矮不影响使用。
              // 抽屉开着时再压低一档：抽屉自己有 150px 的下限，补全面板必须让位于它。
              dense ? "max-h-[130px]" : "max-h-[200px]",
            )}
          >
            <ComposerPalette
              mode={trigger.kind as PaletteMode}
              items={paletteItems}
              index={paletteIndex}
              onPick={pickPaletteItem}
              onHover={setPaletteIndex}
            />
          </div>
        ) : null}

        {/* 排队区：引导与跟进分开显示，用户能看清「哪条会先被投递」。 */}
        {queuedEntries.length > 0 ? (
          <div className="mb-2 flex shrink-0 flex-wrap items-center gap-1.5">
            {queuedEntries.map((item, index) => {
              const Icon = item.mode === "steer" ? ArrowUpRight : CornerDownRight;
              return (
                <span
                  key={`${item.mode}-${index}-${item.text.slice(0, 8)}`}
                  className={cn(
                    "flex max-w-[24rem] items-center gap-1 rounded-md border px-2 py-0.5 text-2xs",
                    item.mode === "steer"
                      ? "border-ring/30 bg-accent/50 text-accent-foreground"
                      : "border-border bg-muted/50 text-muted-foreground",
                  )}
                  title={item.text}
                >
                  <Icon className="size-3 shrink-0 opacity-60" />
                  <span className="shrink-0 font-medium">
                    {item.mode === "steer" ? t("composer.steer") : t("composer.followUp")}
                  </span>
                  <span className="min-w-0 truncate">{item.text}</span>
                </span>
              );
            })}
            <button
              type="button"
              onClick={() => void restoreQueuedMessages().catch(() => undefined)}
              className="rounded-md px-2 py-0.5 text-2xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              title={t("composer.clearQueueHint")}
            >
              {t("composer.clearQueue")}
            </button>
            <span className="text-2xs text-muted-foreground/70">
              {t("composer.queueDequeueHint")}
            </span>
          </div>
        ) : null}

        <div
          className={cn(
            // 一个边框容器装两行：上面写字，下面左元信息 / 右动作（§7.1）。
            //
            // 「浮起白卡」（原型 composer-a）：它是全窗唯一带**边框 + 阴影**的元素，
            // 靠阴影而不是线来告诉用户「这里可以打字」。之前的 `shadow-sm` 太弱，
            // 白卡和白底之间几乎没有明度差，一眼看下去找不到落点。
            "shrink-0 rounded-[14px] border border-border bg-card",
            "shadow-[0_2px_6px_rgba(24,20,16,0.08)]",
            "transition-[border-color,box-shadow] duration-150",
            // 聚焦：描边加深 + 3px 外圈光晕 + 阴影上浮，三件事同时发生（只换边框色不够）。
            "focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/15",
            "focus-within:shadow-[0_4px_14px_rgba(24,20,16,0.16)]",
          )}
        >
          {/* 输入行：占满整宽，文字不再被控件挤窄。 */}
          <div className="px-5 pt-4">
            <Textarea
              ref={textareaRef}
              // 语言无关锚点：快捷键据此判断「焦点在输入框内」，自动化也靠它定位。
              data-composer-input=""
              value={value}
              onChange={(event) => {
                // 手动输入即退出历史浏览态（否则下一次按 ↑ 会从旧下标继续）。
                setHistoryIndex(null);
                setValue(event.target.value);
                setCaret(event.target.selectionStart ?? event.target.value.length);
              }}
              // 光标移动也要重算：用户可能把光标移回某段 `@` 后面继续输入。
              onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
              onClick={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
              onKeyDown={handleKeyDown}
              placeholder={
                disabled
                  ? t("composer.placeholderNoRuntime")
                  : streaming
                    ? t(streamingMode === "steer" ? "composer.placeholderSteer" : "composer.placeholderFollowUp")
                    : t("composer.placeholder")
              }
              rows={1}
              disabled={disabled}
              // 默认就给两行高度：一行高的输入框看起来像搜索框，不像「写任务」的地方。
              className="max-h-[200px] min-h-[46px] px-0.5 py-0.5 placeholder:font-normal placeholder:text-muted-foreground/60"
            />
          </div>

          {/* 元信息行：左侧模型 / 思考 +（生成中）追加语义，右侧发送 / 追加与停止。
              与输入行之间一条极细线：把「写什么」和「用什么写」分开，读起来有层次。 */}
          {/* 元信息行：与原型 composer-a 对齐 —— **不再画内部分隔线**，
              靠 8px 留白与字号差分层；左右内边距与文字区一致（20px 级）。 */}
          <div className="flex min-w-0 items-center gap-1 px-5 pb-3.5 pt-2">
            {toolbar}

            {streaming ? (
              <button
                type="button"
                onClick={cycleStreamingMode}
                className={cn(
                  "flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-2xs",
                  "text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
                )}
                title={streamingMode === "steer" ? t("composer.steerHint") : t("composer.followUpHint")}
                aria-label={t("composer.streamingModeLabel")}
              >
                {streamingMode === "steer" ? (
                  <ArrowUpRight className="size-3 opacity-70" />
                ) : (
                  <CornerDownRight className="size-3 opacity-70" />
                )}
                <span className="font-medium">
                  {streamingMode === "steer" ? t("composer.steer") : t("composer.followUp")}
                </span>
              </button>
            ) : null}

            <div className="ml-auto flex shrink-0 items-center gap-1">
              {streaming ? (
                <>
                  <button
                    type="button"
                    disabled={!canSend}
                    onClick={() => void submit()}
                    className={primaryActionClass(canSend)}
                    aria-label={t("composer.append")}
                    title={
                      streamingMode === "steer"
                        ? t("composer.appendSteerTooltip")
                        : t("composer.appendFollowUpTooltip")
                    }
                  >
                    {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
                  </button>

                  <button
                    type="button"
                    data-composer-stop=""
                    onClick={() => void stopAndRestoreQueued()}
                    className={cn(
                      "flex size-7 shrink-0 items-center justify-center rounded-lg border border-border transition-colors",
                      "text-muted-foreground hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive",
                    )}
                    aria-label={t("composer.stop")}
                    title={t("composer.stopTooltip")}
                  >
                    <Square className="size-3 fill-current" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={!canSend}
                  onClick={() => void submit()}
                  className={primaryActionClass(canSend)}
                  aria-label={t("composer.send")}
                  title={t("composer.sendTooltip")}
                >
                  {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 发送提示（§7.1）：空闲 / 生成中按模式与系统显示（macOS Cmd / 其它 Ctrl）。
            页脚右侧仅保留 `!` 直接执行 / 排队上下文提示与内嵌终端入口（§7.15）。 */}
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 text-2xs text-muted-foreground">
          <span className="min-w-0">
            {t(sendHint.key, sendHint.params)}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            {streaming && value.startsWith("!") ? (
              <span>{t("composer.hintBashStreaming")}</span>
            ) : streaming && isExtensionCommandInput(value, extensionCommands) ? (
              <span>{t("composer.hintExtensionStreaming")}</span>
            ) : !streaming && hasQueued(queue) ? (
              <span>{t("composer.hintQueued")}</span>
            ) : null}
            {onToggleTerminal ? (
              <button
                type="button"
                data-embedded-terminal-toggle=""
                aria-pressed={terminalOpen}
                aria-label={terminalOpen ? t("terminal.hide") : t("terminal.show")}
                title={terminalOpen ? t("terminal.hide") : t("terminal.show")}
                disabled={!terminalAvailable}
                onClick={onToggleTerminal}
                className={cn(
                  "flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors",
                  terminalOpen
                    ? "bg-accent text-foreground"
                    : "hover:bg-accent hover:text-foreground",
                  "disabled:pointer-events-none disabled:opacity-40",
                )}
              >
                <SquareTerminal className="size-3.5" aria-hidden />
                <span>{t("terminal.title")}</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
