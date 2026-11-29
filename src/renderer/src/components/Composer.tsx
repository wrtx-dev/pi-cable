/**
 * 输入区。
 *
 * 交互约定（AGENTS.md §7.1、§7.6）：
 * - 发送键由设置决定（Enter 或 Ctrl+Enter），Shift+Enter 始终换行；
 * - 生成中「发送」变为「停止」，输入内容转为跟进消息；
 * - 输入框随内容自动增高，但设有上限，避免挤占对话空间。
 */

import { ArrowUp, Loader2, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Textarea } from "@renderer/components/ui/textarea";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";

/** 输入框最大高度（像素）；超过后内部滚动。 */
const MAX_HEIGHT_PX = 200;

/**
 * 消息输入框。
 *
 * @param props.onSend 发送消息。
 * @param props.onStop 停止当前运行。
 * @param props.streaming 是否正在生成。
 * @param props.queued 已排队的跟进消息文本，用于提示。
 * @param props.sendKey 发送快捷键。
 * @param props.escStops 按 Esc 是否中止生成。
 * @param props.prefill 扩展通过 `set_editor_text` 写入的预填内容（按 seq 去重）。
 * @param props.toolbar 输入框内的顶部控件行（模型 / 思考等级选择器）。
 */
export function Composer({
  onSend,
  onStop,
  streaming,
  queued,
  sendKey,
  escStops,
  prefill,
  toolbar,
}: {
  onSend: (text: string) => Promise<void>;
  onStop: () => Promise<void>;
  streaming: boolean;
  queued: string[];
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
      await onSend(text);
    } catch {
      // 发送失败时把文本还给用户，避免内容丢失。
      setValue(text);
    } finally {
      setBusy(false);
      // 提交后重新聚焦，保持连续输入的节奏。
      textareaRef.current?.focus();
    }
  }, [busy, onSend, value]);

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

  return (
    <div className="shrink-0 px-6 pb-4 pt-2">
      <div className="mx-auto w-full max-w-[46rem]">
        {/* 排队提示：生成中发送的消息会等当前轮结束后处理。 */}
        {queued.length > 0 ? (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {queued.map((text, index) => (
              <span
                key={`${index}-${text.slice(0, 8)}`}
                className="max-w-full truncate rounded-full border border-border bg-muted/60 px-2.5 py-1 text-[0.6875rem] text-muted-foreground"
                title={text}
              >
                {t("composer.queued", { text })}
              </span>
            ))}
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
                streaming ? t("composer.placeholderStreaming") : t("composer.placeholder")
              }
              rows={1}
              className="max-h-[200px] min-h-[24px] py-1"
            />

            {/* 生成中显示「停止」，否则显示「发送」。 */}
            {streaming ? (
              <button
                type="button"
                onClick={() => void onStop()}
                className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground transition-colors hover:bg-secondary/80"
                aria-label={t("composer.stop")}
                title={t("composer.stopTooltip")}
              >
                <Square className="size-3.5 fill-current" />
              </button>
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
          <span>{streaming && escStops ? t("composer.hintStop") : ""}</span>
        </div>
      </div>
    </div>
  );
}
