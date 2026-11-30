/**
 * 工具调用卡片。
 *
 * 把一次工具调用呈现为可折叠卡片：折叠态给出「工具 + 目标」的摘要，
 * 展开后显示参数、输出与（对写操作）差异。这是「工具调用透明」的核心
 * 展示面（AGENTS.md §2.1、§7.3）。
 */

import {
  AlertCircle,
  Check,
  ChevronRight,
  FilePen,
  FilePlus,
  FileText,
  Search,
  Terminal,
  Wrench,
} from "lucide-react";
import { useMemo, useState } from "react";
import { DiffView } from "@renderer/components/DiffView";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@renderer/components/ui/collapsible";
import { useSettings } from "@renderer/hooks/useSettings";
import type { ToolRun } from "@renderer/lib/chat-state";
import { baseName, cn, formatDuration } from "@renderer/lib/utils";

/**
 * 根据工具名选择图标。
 *
 * @param toolName 工具名。
 * @returns 对应的图标组件。
 */
function iconFor(toolName: string) {
  switch (toolName) {
    case "bash":
      return Terminal;
    case "read":
      return FileText;
    case "edit":
      return FilePen;
    case "write":
      return FilePlus;
    case "grep":
    case "glob":
      return Search;
    default:
      return Wrench;
  }
}

/**
 * 生成折叠态的一行摘要。
 *
 * 不同工具的参数结构不同，这里只提取「用户最想先看到的那一项」：
 * 命令内容、文件路径或检索模式。
 *
 * @param toolName 工具名。
 * @param args 工具参数。
 * @returns 单行摘要文本。
 */
function summarize(
  toolName: string,
  args: Record<string, unknown>,
  t: (key: import("@shared/i18n").MessageKey, params?: Record<string, string | number>) => string,
): string {
  const asString = (value: unknown): string | undefined =>
    typeof value === "string" ? value : undefined;

  if (toolName === "bash") {
    return asString(args.command) ?? "";
  }

  // read / edit / write 都用 path 参数。
  const path = asString(args.path);
  if (path) return path;

  // grep / glob 之类的检索类工具。
  const pattern = asString(args.pattern) ?? asString(args.query);
  if (pattern) return pattern;

  // 其他工具：退回参数个数提示，总比空着好。
  const keyCount = Object.keys(args).length;
  return keyCount > 0 ? t("tool.paramCount", { n: keyCount }) : "";
}

/**
 * 判断该工具的结果是否包含可渲染的差异。
 *
 * 只有 `edit` 会从 RPC 拿到权威的 `patch`（Pi 侧计算好）。
 * `write` 不提供修改前内容，因此不伪造差异，而是直接展示写入内容。
 *
 * @param toolName 工具名。
 * @param run 执行状态。
 * @returns 需要展示差异视图时返回 true。
 */
function hasDiff(toolName: string, run: ToolRun): boolean {
  if (toolName !== "edit") return false;
  return !!run.details;
}

/**
 * 取出 `write` 工具写入的完整文件内容。
 *
 * 内容很长时不直接塞进参数 JSON 展示，否则几千行文本会把卡片揉烂。
 *
 * @param toolName 工具名。
 * @param args 工具参数。
 * @returns 写入内容；不适用时返回 null。
 */
function writtenContent(toolName: string, args: Record<string, unknown>): string | null {
  if (toolName !== "write") return null;
  return typeof args.content === "string" ? args.content : null;
}

/**
 * 单个工具调用卡片。
 *
 * @param props.run 工具执行状态；未就绪时由父组件跳过渲染。
 */
export function ToolCallCard({ run }: { run: ToolRun }): JSX.Element {
  const { settings, t } = useSettings();
  // 初始展开态来自设置（§7.6）；之后完全由用户控制，不被设置变动强行改变。
  const [open, setOpen] = useState(settings?.interaction.toolsExpanded ?? false);
  const Icon = iconFor(run.toolName);
  const summary = useMemo(
    () => summarize(run.toolName, run.args, t),
    [run.toolName, run.args, t],
  );

  // 差异展示优先于原始输出：用户更关心改了什么，而不是 JSON 详情。
  const showDiff = hasDiff(run.toolName, run);

  // `write` 的正文单独展示，因此参数区不再重复它。
  const content = useMemo(
    () => writtenContent(run.toolName, run.args),
    [run.toolName, run.args],
  );
  const argsForDisplay = useMemo(() => {
    if (content === null) return run.args;
    const { content: _omitted, ...rest } = run.args;
    return rest;
  }, [content, run.args]);

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn(
        "my-2 overflow-hidden rounded-lg border bg-card/50",
        run.status === "error" ? "border-destructive/40" : "border-border",
      )}
    >
      <CollapsibleTrigger className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-accent/40">
        <ChevronRight
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-90",
          )}
        />

        <Icon className="size-3.5 shrink-0 text-muted-foreground" />

        <span className="shrink-0 font-mono text-xs font-medium">{run.toolName}</span>

        {/* 摘要单行截断：路径或命令可能很长，折叠态不应换行。 */}
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
          {summary}
        </span>

        {/* 状态区：运行中显示呼吸点，结束显示耗时或错误。 */}
        <span className="ml-auto flex shrink-0 items-center gap-1.5 text-[0.6875rem] text-muted-foreground">
          {run.status === "running" ? (
            <>
              <span className="size-1.5 animate-pulse-dot rounded-full bg-foreground" />
              {t("tool.running")}
            </>
          ) : run.status === "error" ? (
            <>
              <AlertCircle className="size-3.5 text-destructive" />
              {t("tool.failed")}
            </>
          ) : (
            <>
              <Check className="size-3.5" />
              {run.durationMs !== undefined
                ? formatDuration(run.durationMs)
                : t("tool.done")}
            </>
          )}
        </span>
      </CollapsibleTrigger>

      <CollapsibleContent>
        <div className="space-y-2 border-t border-border/60 px-3 py-2.5">
          {/* 参数区：仅在有参数时展示，避免空块。 */}
          {Object.keys(argsForDisplay).length > 0 ? (
            <div>
              <div className="mb-1 text-[0.6875rem] uppercase tracking-wide text-muted-foreground">
                {t("tool.params")}
              </div>
              <pre className="max-h-48 overflow-auto rounded border border-border/60 bg-muted/40 px-2 py-1.5 font-mono text-[0.75rem] leading-relaxed">
                {JSON.stringify(argsForDisplay, null, 2)}
              </pre>
            </div>
          ) : null}

          {/* `write`：展示写入的文件内容，带行数角标便于判断规模。 */}
          {content !== null ? (
            <div>
              <div className="mb-1 flex items-center gap-2 text-[0.6875rem] uppercase tracking-wide text-muted-foreground">
                <span>{t("tool.written")}</span>
                <span className="font-mono lowercase">
                  {t("tool.lines", { n: content.split("\n").length })}
                </span>
              </div>
              <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded border border-border/60 bg-muted/40 px-2 py-1.5 font-mono text-[0.75rem] leading-relaxed">
                {content}
              </pre>
            </div>
          ) : null}

          {/* 差异区：写操作的核心展示。 */}
          {showDiff ? (
            <div>
              <div className="mb-1 text-[0.6875rem] uppercase tracking-wide text-muted-foreground">
                {t("tool.changes")}
              </div>
              <DiffView
                details={run.details}
                fallbackPath={
                  typeof run.args.path === "string" ? baseName(run.args.path) : undefined
                }
              />
            </div>
          ) : null}

          {/* 输出区：文本结果；与差异同时存在时仍然展示，便于核对摘要信息。 */}
          {run.output.trim() !== "" ? (
            <div>
              <div className="mb-1 text-[0.6875rem] uppercase tracking-wide text-muted-foreground">
                {t("tool.output")}
              </div>
              <pre
                className={cn(
                  "max-h-72 overflow-auto whitespace-pre-wrap break-words rounded border border-border/60 bg-muted/40 px-2 py-1.5 font-mono text-[0.75rem] leading-relaxed",
                  run.status === "error" && "text-destructive",
                )}
              >
                {run.output}
              </pre>
              {/* 载荷裁剪提示：完整内容仍在会话文件里，模型也仍能看到全文。 */}
              {run.outputFullChars !== undefined ? (
                <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                  {t("chat.truncated", { n: run.outputFullChars.toLocaleString() })}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
