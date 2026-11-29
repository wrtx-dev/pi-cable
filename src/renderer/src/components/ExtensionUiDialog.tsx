/**
 * 扩展 UI 对话框（docs/rpc-extension-ui.md）。
 *
 * 四类对话框共用一个模态壳：`select` / `confirm` / `input` / `editor`。
 * 约定：
 * - 一次只展示队首（多个模态叠在一起会互相遮挡，用户不知道答的是哪个）；
 * - `Esc` 与右上角关闭都等价于「取消」，扩展会收到 `cancelled: true`；
 * - 标题由扩展提供，按纯文本渲染（可能是多行），不解析 Markdown。
 */

import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Textarea } from "@renderer/components/ui/textarea";
import type { ExtensionUiController } from "@renderer/hooks/useExtensionUi";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";
import type { ExtensionUiSelectRequest } from "@shared/types";

/**
 * 只读文本块：保留换行、允许长文滚动。
 *
 * @param props.children 内容。
 * @param props.className 追加类名。
 */
function TextBlock({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}): JSX.Element {
  return (
    <p
      className={cn(
        "max-h-60 overflow-y-auto whitespace-pre-wrap break-words text-sm",
        className,
      )}
    >
      {children}
    </p>
  );
}

/**
 * 单选列表：点一项即回答，不需要再点「确定」。
 *
 * @param props.request select 请求。
 * @param props.onPick 选中回调。
 */
function SelectBody({
  request,
  onPick,
}: {
  request: ExtensionUiSelectRequest;
  onPick: (value: string) => void;
}): JSX.Element {
  return (
    <div className="mt-3 max-h-80 space-y-1 overflow-y-auto">
      {request.options.map((option, index) => (
        <button
          key={`${index}-${option.slice(0, 24)}`}
          type="button"
          onClick={() => onPick(option)}
          className={cn(
            "w-full rounded-md border border-border px-3 py-2 text-left text-xs",
            "transition-colors hover:border-ring hover:bg-accent",
          )}
        >
          <span className="block whitespace-pre-wrap break-words">{option}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * 文本输入（单行 input 与多行 editor 共用）。
 *
 * 单行：Enter 提交；多行：Ctrl/Cmd+Enter 提交，Enter 换行。
 *
 * @param props.multiline 是否多行。
 * @param props.value 当前草稿。
 * @param props.onChange 草稿变化。
 * @param props.placeholder 占位提示。
 * @param props.onSubmit 提交回调。
 * @param props.textareaRef 供自动聚焦。
 */
function TextInputBody({
  multiline,
  value,
  onChange,
  placeholder,
  onSubmit,
  textareaRef,
}: {
  multiline: boolean;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  onSubmit: () => void;
  textareaRef: React.RefObject<HTMLTextAreaElement>;
}): JSX.Element {
  /**
   * 键盘处理：区分单行 / 多行的提交键。
   *
   * @param event 键盘事件。
   */
  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== "Enter") return;
    const withModifier = event.metaKey || event.ctrlKey;
    if (multiline && !withModifier) return;
    event.preventDefault();
    onSubmit();
  };

  return (
    <Textarea
      ref={textareaRef}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={handleKeyDown}
      placeholder={placeholder}
      rows={multiline ? 10 : 1}
      className={cn("mt-3", multiline ? "min-h-[180px]" : "min-h-[36px]")}
    />
  );
}

/** 主按钮样式（确认 / 提交）。 */
const PRIMARY_BUTTON = cn(
  "rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground",
  "transition-colors hover:bg-primary/90",
);

/** 次按钮样式（取消）。 */
const SECONDARY_BUTTON = cn(
  "rounded-md border border-border px-3 py-1.5 text-xs",
  "transition-colors hover:bg-accent",
);

/**
 * 扩展对话框容器。
 *
 * @param props.controller `useExtensionUi()` 的返回值。
 */
export function ExtensionUiDialog({
  controller,
}: {
  controller: ExtensionUiController;
}): JSX.Element | null {
  const { t } = useSettings();
  const { dialog, queued, respond, cancel } = controller;
  const [draft, setDraft] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // 换一个请求就重置草稿，并把焦点放进输入框（编辑器预填变成初始草稿）。
  const requestId = dialog?.id ?? null;
  useEffect(() => {
    if (!dialog) {
      setDraft("");
      return;
    }
    setDraft(dialog.method === "editor" ? (dialog.prefill ?? "") : "");
    const element = textareaRef.current;
    if (element) {
      element.focus();
      const end = element.value.length;
      element.setSelectionRange(end, end);
    }
    // 只依赖 requestId：同一 id 内不需要重置。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestId]);

  if (!dialog) return null;

  const isInput = dialog.method === "input" || dialog.method === "editor";

  return (
    <Dialog open onOpenChange={(open) => (!open ? cancel() : undefined)}>
      <DialogContent
        className="max-w-lg"
        closeLabel={t("common.close")}
        // Esc 默认会关闭 Radix 弹层；这里先拦截，统一走「取消并告知扩展」。
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          cancel();
        }}
      >
        <DialogTitle className="pr-8 text-sm">
          <span className="block whitespace-pre-wrap break-words">
            {dialog.title || t("extUi.untitled")}
          </span>
        </DialogTitle>
        <DialogDescription className="mt-1 text-[0.6875rem]">
          {queued > 0 ? t("extUi.queued", { n: queued }) : t("extUi.fromExtension")}
        </DialogDescription>

        {dialog.method === "select" ? <SelectBody request={dialog} onPick={respond} /> : null}

        {dialog.method === "confirm" && dialog.message ? (
          <TextBlock className="mt-2 text-xs text-muted-foreground">{dialog.message}</TextBlock>
        ) : null}

        {isInput ? (
          <TextInputBody
            multiline={dialog.method === "editor"}
            value={draft}
            onChange={setDraft}
            placeholder={dialog.method === "input" ? dialog.placeholder : undefined}
            onSubmit={() => respond(draft)}
            textareaRef={textareaRef}
          />
        ) : null}

        <div className="mt-4 flex items-center justify-end gap-2">
          <button type="button" onClick={cancel} className={SECONDARY_BUTTON}>
            {t("common.cancel")}
          </button>

          {dialog.method === "confirm" ? (
            <button type="button" onClick={() => respond(true)} className={PRIMARY_BUTTON}>
              {t("extUi.confirm")}
            </button>
          ) : null}

          {isInput ? (
            <button type="button" onClick={() => respond(draft)} className={PRIMARY_BUTTON}>
              {dialog.method === "editor" ? t("common.save") : t("extUi.submit")}
            </button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
