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
  Loader2,
  Search,
  Terminal,
  Wrench,
} from "lucide-react";
import { useMemo, useState } from "react";
import { DiffView } from "@renderer/components/DiffView";
import { ToolImage, formatBytes } from "@renderer/components/ToolImage";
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
 * `bash` 的展开内容：命令、状态、输出。
 *
 * 为什么不做成参数 JSON：真正要看的是「跑的是什么、跑完什么样」。
 * 命令单独成块（等宽、可选中复制），状态用一行说明（运行中 / 完成 / 失败），
 * 输出保留可滚动的等宽块。`timeout` 这类次要参数收成行尾小字。
 *
 * @param props.run 执行状态。
 */
function BashBody({ run }: { run: ToolRun }): JSX.Element {
  const { t } = useSettings();
  const command = typeof run.args.command === "string" ? run.args.command : "";
  const timeout = typeof run.args.timeout === "number" ? run.args.timeout : undefined;

  // Pi 在非零退出时把退出码写进输出末尾，且把结果标记为 error；这里顺手提取出来。
  const exitCode = /Command exited with code (-?\d+)/u.exec(run.output)?.[1];

  return (
    <div className="space-y-2">
      {/* 命令：这是 bash 卡片的主体信息。 */}
      <div>
        <div className="mb-1 text-[0.6875rem] uppercase tracking-wide text-muted-foreground">
          {t("tool.command")}
        </div>
        <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded border border-border/60 bg-muted/40 px-2 py-1.5 font-mono text-[0.75rem] leading-relaxed">
          <span className="select-none text-muted-foreground">$ </span>
          {command}
        </pre>
      </div>

      {/* 状态行：运行中 / 完成 / 失败，附耗时与退出码。 */}
      <div className="flex items-center gap-2 text-[0.6875rem]">
        {run.status === "running" ? (
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <Loader2 className="size-3 animate-spin" />
            {t("tool.statusRunning")}
          </span>
        ) : run.status === "error" ? (
          <span className="flex items-center gap-1.5 text-destructive">
            <AlertCircle className="size-3.5" />
            {exitCode ? t("tool.statusFailedCode", { code: exitCode }) : t("tool.statusFailed")}
          </span>
        ) : (
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <Check className="size-3.5" />
            {t("tool.statusDone")}
          </span>
        )}

        {run.durationMs !== undefined ? (
          <span className="font-mono text-muted-foreground">{formatDuration(run.durationMs)}</span>
        ) : null}
        {timeout !== undefined ? (
          <span className="ml-auto font-mono text-muted-foreground">
            {t("tool.timeout", { s: timeout })}
          </span>
        ) : null}
      </div>

      {/* 输出：没有输出时也要说清楚（空输出 ≠ 还在跑）。 */}
      <div>
        <div className="mb-1 text-[0.6875rem] uppercase tracking-wide text-muted-foreground">
          {t("tool.output")}
        </div>
        {run.output.trim() === "" ? (
          <p className="rounded border border-border/60 bg-muted/30 px-2 py-1.5 text-[0.6875rem] text-muted-foreground">
            {run.status === "running" ? t("tool.outputPending") : t("tool.outputEmpty")}
          </p>
        ) : (
          <pre
            className={cn(
              "max-h-72 overflow-auto whitespace-pre-wrap break-words rounded border border-border/60 bg-muted/40 px-2 py-1.5 font-mono text-[0.75rem] leading-relaxed",
              run.status === "error" && "text-destructive",
            )}
          >
            {run.output}
          </pre>
        )}
        {run.outputFullChars !== undefined ? (
          <p className="mt-1 text-[0.6875rem] text-muted-foreground">
            {t("chat.truncated", { n: run.outputFullChars.toLocaleString() })}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * `read` 的展开内容：读取摘要 + 文本预览 + 图片缩略图。
 *
 * @param props.run 执行状态。
 */
function ReadBody({ run }: { run: ToolRun }): JSX.Element {
  const { t } = useSettings();
  /** 文本预览默认展示多少行；超过时提供「显示全部」。 */
  const PREVIEW_LINES = 24;
  const [showAll, setShowAll] = useState(false);

  const path = typeof run.args.path === "string" ? run.args.path : "";
  const offset = typeof run.args.offset === "number" ? run.args.offset : undefined;
  const limit = typeof run.args.limit === "number" ? run.args.limit : undefined;

  // 有缩略图时不再重复 `[图片 …]` 占位行（那是给没有缩略图的场景兜底的）。
  const text = useMemo(
    () =>
      run.images && run.images.length > 0
        ? run.output
            .split("\n")
            .filter((line) => !/^\[图片 .+\]$/u.test(line.trim()))
            .join("\n")
            .trim()
        : run.output,
    [run.images, run.output],
  );
  const lines = useMemo(() => text.split("\n"), [text]);
  const preview = showAll ? lines : lines.slice(0, PREVIEW_LINES);
  const hiddenLines = lines.length - preview.length;

  return (
    <div className="space-y-2">
      {/* 摘要：读了哪个文件、读了哪一段、拿到多少内容。 */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.6875rem] text-muted-foreground">
        <span className="font-mono text-foreground">{baseName(path) || path}</span>
        {offset !== undefined || limit !== undefined ? (
          <span className="font-mono">
            {t("tool.readRange", {
              from: offset ?? 1,
              to: limit !== undefined ? (offset ?? 1) + limit - 1 : "…",
            })}
          </span>
        ) : null}
        {/* 图片没有「行数」的概念，改为显示类型与大小。 */}
        {run.images && run.images.length > 0 ? (
          <span className="font-mono">
            {run.images[0].mimeType} · {formatBytes(run.images[0].chars)}
          </span>
        ) : (
          <span className="font-mono">{t("tool.lines", { n: lines.length })}</span>
        )}
        {run.status === "running" ? (
          <span className="flex items-center gap-1 text-muted-foreground">
            <Loader2 className="size-3 animate-spin" />
            {t("tool.statusRunning")}
          </span>
        ) : run.status === "error" ? (
          <span className="text-destructive">{t("tool.statusFailed")}</span>
        ) : null}
      </div>

      {/* 图片：直接给缩略图，点开看大图。 */}
      {run.images?.map((image) => (
        <ToolImage key={image.ref} image={image} />
      ))}

      {/* 文本预览：默认只给前若干行，避免一张卡片吞掉整屏。 */}
      {text.trim() !== "" ? (
        <div>
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded border border-border/60 bg-muted/40 px-2 py-1.5 font-mono text-[0.75rem] leading-relaxed">
            {preview.join("\n")}
          </pre>
          {hiddenLines > 0 ? (
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="mt-1 text-[0.6875rem] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              {t("tool.showAllLines", { n: hiddenLines })}
            </button>
          ) : null}
          {run.outputFullChars !== undefined ? (
            <p className="mt-1 text-[0.6875rem] text-muted-foreground">
              {t("chat.truncated", { n: run.outputFullChars.toLocaleString() })}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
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
          {/* bash：命令 / 状态 / 输出（不看参数 JSON）。 */}
          {run.toolName === "bash" ? <BashBody run={run} /> : null}

          {/* read：读取摘要 + 文本预览 + 图片缩略图。 */}
          {run.toolName === "read" ? <ReadBody run={run} /> : null}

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

          {/* 差异区放在参数前面：`edit` 的 `oldText/newText` 与 diff 是同一件事，
              但 diff 才是人能读的那份。参数 JSON 顶在上面会把 diff 挤出可视区（实测）。 */}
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

          {/* 参数区：bash / read 已有专用视图，这里只给其余工具。
              有 diff 时把它压得更矮 —— 它只是「原样参数」的留证，不是主视图。 */}
          {run.toolName !== "bash" &&
          run.toolName !== "read" &&
          Object.keys(argsForDisplay).length > 0 ? (
            <div>
              <div className="mb-1 text-[0.6875rem] uppercase tracking-wide text-muted-foreground">
                {t("tool.params")}
              </div>
              <pre
                className={cn(
                  "overflow-auto rounded border border-border/60 bg-muted/40 px-2 py-1.5 font-mono text-[0.75rem] leading-relaxed",
                  showDiff ? "max-h-24" : "max-h-48",
                )}
              >
                {JSON.stringify(argsForDisplay, null, 2)}
              </pre>
            </div>
          ) : null}

          {/* 输出区：只有「没有专用视图」的工具才走这条通用路径。 */}
          {run.toolName !== "bash" && run.toolName !== "read" && run.output.trim() !== "" ? (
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
