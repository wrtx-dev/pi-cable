/**
 * 单条消息渲染。
 *
 * 三类消息分别处理（AGENTS.md §7.3）：
 * - 用户消息：右对齐、浅底气泡，保持阅读节奏；
 * - 助手消息：Markdown 正文 + 思考块 + 工具卡片，按内容块顺序交错渲染；
 * - shell 执行消息：等宽命令输出块；
 * - 压缩摘要：可折叠卡片（历史与实时同一组件）。
 *
 * `toolResult` 消息不产生气泡：它已由工具卡片承载。
 */

import { Suspense, lazy, memo } from "react";
import { ThinkingBlock } from "@renderer/components/ThinkingBlock";
import { CompactionSummaryCard } from "@renderer/components/CompactionCard";
import { ToolCallCard } from "@renderer/components/ToolCallCard";
import type { ChatEntry, ToolRun } from "@renderer/lib/chat-state";
import { imageMarkerText } from "@renderer/lib/image-marker";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";

/**
 * Markdown 渲染器懒加载。
 *
 * 它把 react-markdown + remark + rehype + highlight.js 整条链带进来，
 * 是产物里最大的一块；用 `lazy` 让它只在真正要渲染消息时才下载/解析。
 */
const MarkdownContent = lazy(() =>
  import("@renderer/components/Markdown").then((module) => ({ default: module.MarkdownContent })),
);
import type {
  AssistantMessage,
  BashExecutionMessage,
  TextContent,
  UserMessage,
} from "@shared/types";

/**
 * 提取用户消息的纯文本用于展示。
 *
 * 用户消息的 content 可能是字符串，也可能是文本/图片块数组。
 *
 * @param message 用户消息。
 * @returns 可直接渲染的文本。
 */
function userText(message: UserMessage): string {
  if (typeof message.content === "string") return message.content;
  return message.content
    .filter((block): block is TextContent => block.type === "text")
    .map((block) => block.text)
    .join("\n");
}

/**
 * 用户消息气泡。
 *
 * @param props.message 用户消息。
 */
function UserBubble({ message }: { message: UserMessage }): JSX.Element {
  return (
    <div className="flex animate-fade-in justify-end">
      <div
        className={cn(
          "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md",
          // 用户消息是内容不是操作：显式打开选中与复制（body 默认 user-select:none，§7.2）。
          "selectable",
          // 字号跟随设置里的「消息字号」，行高与正文保持一致（1.55）。
          "bg-secondary px-3.5 py-2 text-[length:var(--font-size-message,0.9375rem)] leading-[1.55] text-secondary-foreground",
        )}
      >
        {userText(message)}
      </div>
    </div>
  );
}

/**
 * 助手消息：按内容块顺序渲染思考、正文与工具卡片。
 *
 * @param props.message 助手消息。
 * @param props.streaming 是否仍在流式输出。
 * @param props.getToolRun 按工具调用 id 读取执行状态。
 */
function AssistantBubble({
  message,
  streaming,
  getToolRun,
}: {
  message: AssistantMessage;
  streaming: boolean;
  getToolRun: (toolCallId: string) => ToolRun | undefined;
}): JSX.Element {
  const { t } = useSettings();
  // 最后一个内容块是否仍在生成：用于决定是否显示光标式指示。
  const isLastBlockStreaming = (index: number): boolean =>
    streaming && index === message.content.length - 1;

  return (
    <div className="animate-fade-in space-y-1">
      {message.content.map((block, index) => {
        // 思考块：默认折叠，流式中显示进行状态。
        if (block.type === "thinking") {
          // 脱敏的思考块没有可见文本，跳过以免出现空面板。
          if (!block.thinking.trim()) return null;
          return (
            <ThinkingBlock
              key={`thinking-${index}`}
              text={block.thinking}
              streaming={isLastBlockStreaming(index)}
            />
          );
        }

        // 正文块：Markdown 渲染。
        if (block.type === "text") {
          if (!block.text.trim()) return null;
          return (
            <div key={`text-wrap-${index}`}>
            <Suspense
              key={`text-${index}`}
              fallback={
                // 首帧先给纯文本占位：Markdown 分块加载完成后自动替换，避免闪空。
                <div className="whitespace-pre-wrap break-words text-[length:var(--font-size-message,0.9375rem)] leading-relaxed">
                  {imageMarkerText(block.text, t)}
                </div>
              }
            >
              <MarkdownContent content={block.text} streaming={isLastBlockStreaming(index)} />
            </Suspense>
            {/* 主进程裁剪过载荷时说明一下，避免用户以为内容真的只有这么点。 */}
            {block.truncated ? (
              <p className="mt-1 text-2xs text-muted-foreground">
                {t("chat.truncated", { n: block.truncated.fullChars.toLocaleString() })}
              </p>
            ) : null}
            </div>
          );
        }

        // 工具调用块：查执行状态后渲染卡片；状态未就绪时跳过。
        if (block.type === "toolCall") {
          const run = getToolRun(block.id);
          if (!run) return null;
          return <ToolCallCard key={`tool-${block.id}`} run={run} />;
        }

        // 图片块暂不内联渲染（非目标，见 AGENTS.md §2.3）。
        return null;
      })}

      {/* 流式但还没产生任何可渲染内容时，给出等待指示。 */}
      {streaming && message.content.length === 0 ? (
        <div className="flex items-center gap-1.5 py-2 text-xs text-muted-foreground">
          <span className="size-1.5 animate-pulse-dot rounded-full bg-foreground" />
          {t("chat.generating")}
        </div>
      ) : null}

      {/* 错误停止原因：把失败原因直接写在消息下方，不必翻诊断日志。 */}
      {message.stopReason === "error" && message.errorMessage ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {message.errorMessage}
        </div>
      ) : null}
    </div>
  );
}

/**
 * 直接执行 shell 命令的消息块。
 *
 * @param props.message shell 执行消息。
 */
function BashBubble({ message }: { message: BashExecutionMessage }): JSX.Element {
  const { t } = useSettings();
  return (
    <div className="my-2 overflow-hidden rounded-lg border border-border">
      <div className="flex items-center gap-2 border-b border-border bg-muted/50 px-3 py-1.5">
        <span className="font-mono text-2xs text-muted-foreground">$</span>
        <span className="truncate font-mono text-xs">{message.command}</span>
        {/* 退出码非 0 时用危险色提示，便于快速定位失败命令。 */}
        <span
          className={cn(
            "ml-auto shrink-0 font-mono text-2xs",
            message.exitCode === 0 ? "text-muted-foreground" : "text-destructive",
          )}
        >
          {message.cancelled ? t("tool.failed") : `exit ${message.exitCode ?? "?"}`}
        </span>
      </div>
      {message.output.trim() !== "" ? (
        <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words px-3 py-2 font-mono text-xs leading-relaxed">
          {message.output}
        </pre>
      ) : null}
      {message.truncated ? (
        <div className="border-t border-border px-3 py-1 text-2xs text-muted-foreground">
          {t("tool.truncated")}
          {message.fullOutputPath ? ` ${message.fullOutputPath}` : ""}
        </div>
      ) : null}
    </div>
  );
}

/**
 * 按消息角色分派到对应渲染分支。
 *
 * @param props.entry 消息条目。
 * @param props.getToolRun 按工具调用 id 读取执行状态。
 */
function MessageItemInner({
  entry,
  getToolRun,
}: {
  entry: ChatEntry;
  getToolRun: (toolCallId: string) => ToolRun | undefined;
}): JSX.Element | null {
  const { message } = entry;

  switch (message.role) {
    case "user":
      return <UserBubble message={message} />;

    case "assistant":
      return (
        <AssistantBubble
          message={message}
          streaming={entry.streaming}
          getToolRun={getToolRun}
        />
      );

    case "bashExecution":
      return <BashBubble message={message} />;

    case "compactionSummary":
      // 压缩摘要：历史会话里由 `get_messages` 提供，实时压缩时由归并器插入。
      return <CompactionSummaryCard message={message} />;

    case "toolResult":
      // 工具结果由工具卡片承载，不单独成气泡。
      return null;

    default:
      return null;
  }
}

/**
 * 记忆化导出：虚拟列表里的行在 chat 状态每次变化时都会重渲染，
 * 而未变化的行（entry 引用不变）不该重跑 content.map / Markdown / Suspense 构建
 * （性能评审 #8）。
 */
export const MessageItem = memo(MessageItemInner);
