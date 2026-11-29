/**
 * 输入区。
 *
 * 交互约定（AGENTS.md §7.1、§7.6）：
 * - 发送键由设置决定（Enter 或 Ctrl+Enter），Shift+Enter 始终换行；
 * - **生成中**发送不再走 `prompt`，而是二选一（docs/rpc-commands.md）：
 *   `引导（steer）` 在本轮工具调用后立刻插入，`跟进（follow-up）` 等本轮结束；
 *   默认语义来自设置，输入区可临时切换，切换只影响这一次发送；
 * - 已排队的消息以 chip 形式挂在输入框上方，可一键清空（清掉的文本回填输入框）；
 * - 输入框随内容自动增高，但设有上限，避免挤占对话空间。
 */

import { ArrowUp, Loader2, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Textarea } from "@renderer/components/ui/textarea";
import { useSettings } from "@renderer/hooks/useSettings";
import {
  type QueuedMessages,
  flattenQueue,
  hasQueued,
  mergeClearedIntoDraft,
} from "@renderer/lib/queue";
import { cn } from "@renderer/lib/utils";
import type { StreamingSendMode } from "@shared/types";

/** 输入框最大高度（像素）；超过后内部滚动。 */
const MAX_HEIGHT_PX = 200;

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
}: {
  onSend: (text: string) => Promise<void>;
  onSteer: (text: string) => Promise<void>;
  onFollowUp: (text: string) => Promise<void>;
  onClearQueue: () => Promise<QueuedMessages>;
  onStop: () => Promise<void>;
  streaming: boolean;
  queue: QueuedMessages;
  streamingMode: StreamingSendMode;
  onStreamingModeChange: (mode: StreamingSendMode) => void;
  sendKey: "enter" | "ctrlEnter";
  escStops: boolean;
  prefill?: { text: string; seq: number } | null;
  toolbar?: React.ReactNode;
}): JSX.Element {
  const { t } = useSettings();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  /** 指向 textarea 的引用，用于自动调整高度与重新聚焦。 */
  const textareaRef = useRef<HTMLTextAreaElement>(null);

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
    element.style.height = "0px";
    const next = Math.min(element.scrollHeight, MAX_HEIGHT_PX);
    element.style.height = `${next}px`;
    // 内容超过上限时允许内部滚动。
    element.style.overflowY = element.scrollHeight > MAX_HEIGHT_PX ? "auto" : "hidden";
  }, []);

  // 内容变化后重算高度，保证粘贴大段文本时也能正确伸缩。
  useEffect(() => {
    resize();
  }, [value, resize]);

  /**
   * 提交当前输入。
   *
   * 空内容不发送；发送期间禁用重复提交，避免同一条消息被提交两次。
   */
  const submit = useCallback(async () => {
    const text = value.trim();
    if (!text || busy) return;

    setBusy(true);
    // 先清空输入框，让用户能立刻继续输入下一条。
    setValue("");
    try {
      // 生成中必须显式声明语义，否则 Pi 会直接拒绝这条 prompt。
      if (streaming) await (streamingMode === "steer" ? onSteer : onFollowUp)(text);
      else await onSend(text);
    } catch {
      // 发送失败时把文本还给用户，避免内容丢失。
      setValue(text);
    } finally {
      setBusy(false);
      // 提交后重新聚焦，保持连续输入的节奏。
      textareaRef.current?.focus();
    }
  }, [busy, onFollowUp, onSend, onSteer, streaming, streamingMode, value]);

  /**
   * 清空排队消息，并把被清掉的文本回填到输入框。
   *
   * 协议没有「删其中一条」，只能整体清空；回填保证用户的内容不会凭空消失。
   */
  const clearQueue = useCallback(async () => {
    const cleared = await onClearQueue();
    setValue((previous) => mergeClearedIntoDraft(previous, cleared));
    textareaRef.current?.focus();
  }, [onClearQueue]);

  /**
   * 处理键盘事件。
   *
   * - 按配置决定 Enter 还是 Ctrl/Cmd+Enter 提交，Shift+Enter 始终换行；
   * - Esc：生成中且允许时中止当前运行。
   */
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      // 输入法组合期间的 Enter 属于候选词确认，不能当作发送。
      if (event.nativeEvent.isComposing) return;

      if (event.key === "Enter") {
        // Shift+Enter 无条件换行，两种发送模式一致。
        if (event.shiftKey) return;

        const wantsSend =
          sendKey === "enter"
            ? // Enter 模式下，带修饰键的 Enter 不发送（留给系统/编辑器语义）。
              !event.ctrlKey && !event.metaKey && !event.altKey
            : // Ctrl+Enter 模式下才发送，单独 Enter 用于换行。
              event.ctrlKey || event.metaKey;

        if (wantsSend) {
          event.preventDefault();
          void submit();
        }
        return;
      }

      if (event.key === "Escape" && streaming && escStops) {
        event.preventDefault();
        void onStop();
      }
    },
    [escStops, onStop, sendKey, streaming, submit],
  );

  const canSend = value.trim() !== "" && !busy;
  const queuedEntries = flattenQueue(queue);

  return (
    <div className="shrink-0 px-6 pb-4 pt-2">
      <div className="mx-auto w-full max-w-[46rem]">
        {/* 排队区：引导与跟进分开显示，用户能看清「哪条会先被投递」。 */}
        {queuedEntries.length > 0 ? (
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            {queuedEntries.map((item, index) => (
              <span
                key={`${item.mode}-${index}-${item.text.slice(0, 8)}`}
                className={cn(
                  "flex max-w-full items-center gap-1 truncate rounded-full border px-2.5 py-1 text-[0.6875rem]",
                  item.mode === "steer"
                    ? "border-ring/40 bg-accent/60 text-accent-foreground"
                    : "border-border bg-muted/60 text-muted-foreground",
                )}
                title={item.text}
              >
                <span className="shrink-0 font-medium">
                  {item.mode === "steer" ? t("composer.steer") : t("composer.followUp")}
                </span>
                <span className="min-w-0 truncate">{item.text}</span>
              </span>
            ))}
            <button
              type="button"
              onClick={() => void clearQueue()}
              className="rounded-full border border-transparent px-2 py-1 text-[0.6875rem] text-muted-foreground transition-colors hover:border-border hover:text-foreground"
              title={t("composer.clearQueueHint")}
            >
              {t("composer.clearQueue")}
            </button>
          </div>
        ) : null}

        <div
          className={cn(
            // 控件行与输入行共用同一个边框容器：视觉上「模型/思考在输入框里」（§7.1）。
            "rounded-xl border bg-card px-3 py-2 shadow-sm transition-colors",
            "focus-within:border-ring",
          )}
        >
          {toolbar ? <div className="mb-1.5 flex min-w-0 items-center">{toolbar}</div> : null}

          <div className="flex items-end gap-2">
            <Textarea
              ref={textareaRef}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                streaming
                  ? t(streamingMode === "steer" ? "composer.placeholderSteer" : "composer.placeholderFollowUp")
                  : t("composer.placeholder")
              }
              rows={1}
              className="max-h-[200px] min-h-[24px] py-1"
            />

            {/* 生成中：模式切换 + 追加 + 停止；空闲时只有发送。 */}
            {streaming ? (
              <>
                <div
                  className="flex shrink-0 items-center rounded-lg border border-border p-0.5 text-[0.625rem]"
                  role="group"
                  aria-label={t("composer.streamingModeLabel")}
                >
                  {(["steer", "followUp"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onStreamingModeChange(mode)}
                      aria-pressed={streamingMode === mode}
                      title={mode === "steer" ? t("composer.steerHint") : t("composer.followUpHint")}
                      className={cn(
                        "rounded px-1.5 py-0.5 transition-colors",
                        streamingMode === mode
                          ? "bg-accent text-accent-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {mode === "steer" ? t("composer.steer") : t("composer.followUp")}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={!canSend}
                  onClick={() => void submit()}
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors",
                    canSend ? "bg-primary text-primary-foreground hover:bg-primary/90" : "bg-muted text-muted-foreground",
                  )}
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
                  onClick={() => void onStop()}
                  className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground transition-colors hover:bg-secondary/80"
                  aria-label={t("composer.stop")}
                  title={t("composer.stopTooltip")}
                >
                  <Square className="size-3.5 fill-current" />
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={!canSend}
                onClick={() => void submit()}
                className={cn(
                  "flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors",
                  canSend
                    ? "bg-primary text-primary-foreground hover:bg-primary/90"
                    : "bg-muted text-muted-foreground",
                )}
                aria-label={t("composer.send")}
                title={t("composer.sendTooltip")}
              >
                {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
              </button>
            )}
          </div>
        </div>

        {/* 快捷键提示：随配置变化，不用用户去设置页确认。 */}
        <div className="mt-1.5 flex items-center justify-between px-1 text-[0.6875rem] text-muted-foreground">
          <span>
            {t("composer.hintSend", {
              key:
                sendKey === "enter" ? t("composer.sendKeyEnter") : t("composer.sendKeyCtrlEnter"),
            })}
          </span>
          <span>
            {streaming
              ? [escStops ? t("composer.hintStop") : "", t("composer.hintAppend")]
                  .filter(Boolean)
                  .join(" · ")
              : hasQueued(queue)
                ? t("composer.hintQueued")
                : ""}
          </span>
        </div>
      </div>
    </div>
  );
}
