/**
 * 直接执行的 shell 结果卡片（AGENTS.md §7.13，对齐 TUI 的 `!command`）。
 *
 * 与工具卡片（§7.3）的区别：这是**用户自己**敲的命令，不是模型发起的工具调用，
 * 所以单独一张卡：命令、状态（运行中 / 退出码）、输出，运行中可以中止。
 *
 * 输出原样展示（可选中复制）：它是命令的真实结果，不做任何裁剪以外的加工。
 */

import { Terminal } from "lucide-react";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";
import type { BashResult } from "@shared/types";

/** 一次 `!command` 执行的状态。 */
export interface BashExecution {
  /** 执行的命令（不含 `!`）。 */
  command: string;
  /** 运行中 / 已结束。 */
  running: boolean;
  /** 最终结果（结束时才有）。 */
  result?: BashResult;
}

/**
 * bash 结果卡片。
 *
 * @param props.execution 当前执行。
 * @param props.onAbort 中止正在运行的命令（历史消息不传）。
 * @param props.onDismiss 关闭卡片（历史消息不传）。
 * @param props.historical 是否为历史 / 已落盘消息（不显示关闭按钮与运行态属性）。
 */
export function BashCard({
  execution,
  liveOutput = "",
  onAbort,
  onDismiss,
  historical = false,
}: {
  execution: BashExecution;
  /** 运行中由 `bash_execution_update` 累加的实时输出。 */
  liveOutput?: string;
  onAbort?: () => void;
  onDismiss?: () => void;
  /** 历史 / 已落盘消息：与实时卡片同一外观，但没有关闭按钮。 */
  historical?: boolean;
}): JSX.Element {
  const { t } = useSettings();
  const { command, running, result } = execution;

  /** 状态文案：运行中 / 成功 / 失败（带退出码）/ 已中止 / 输出被截断。 */
  // 五种结束形态：运行中 / 失败（没有结果）/ 已中止 / 非零退出码 / 成功。
  const status = running
    ? t("bash.running")
    : result?.error
      ? t("bash.failed", { detail: result.error })
      : result?.cancelled
        ? t("bash.cancelled")
        : result?.exitCode !== undefined && result.exitCode !== 0
          ? t("bash.exitCode", { code: result.exitCode })
          : t("bash.done");

  const failed =
    !running && (Boolean(result?.error) || (!result?.cancelled && (result?.exitCode ?? 0) !== 0));

  return (
    <div
      className={cn(
        "my-1.5 rounded-lg px-3 py-1.5",
        // 无边框（§7.2）：失败态用左侧 2px 竖条 + 淡红底表达，不再画一圈红框。
        failed ? "border-l-2 border-l-destructive bg-destructive/5" : "bg-muted/40",
      )}
      data-bash-card={historical ? undefined : ""}
      data-bash-history={historical ? "" : undefined}
    >
      <div className="flex items-center gap-2">
        <Terminal className="size-3.5 shrink-0 opacity-60" />
        <span className="t-label shrink-0 text-xs">{t("bash.title")}</span>
        <code className="selectable min-w-0 flex-1 truncate font-mono text-2xs" title={command}>
          <span className="opacity-60">$ </span>
          {command}
        </code>
        <span className={cn("t-meta shrink-0", failed && "text-destructive")}>{status}</span>
        {running && onAbort ? (
          <button
            type="button"
            onClick={onAbort}
            className="shrink-0 rounded bg-foreground/5 px-1.5 text-2xs transition-colors hover:bg-accent"
            title={t("bash.abortHint")}
            data-bash-abort=""
          >
            {t("bash.abort")}
          </button>
        ) : !running && onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            className="shrink-0 rounded px-1 text-2xs text-muted-foreground transition-colors hover:bg-accent"
            aria-label={t("error.close")}
            data-bash-dismiss=""
          >
            ×
          </button>
        ) : null}
      </div>

      {(running ? liveOutput : result?.output ?? "") !== "" ? (
        <pre
          className="selectable mt-1 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded bg-background/60 px-2 py-1 font-mono text-2xs leading-relaxed"
          data-bash-live={running ? "" : undefined}
        >
          {running ? liveOutput : result?.output ?? ""}
        </pre>
      ) : running ? (
        <p className="mt-1 text-2xs text-muted-foreground">{t("bash.waiting")}</p>
      ) : result?.error ? null : (
        <p className="mt-1 text-2xs text-muted-foreground">{t("bash.noOutput")}</p>
      )}

      {result?.truncated ? (
        <p className="mt-1 text-2xs text-muted-foreground">
          {t("bash.truncated")}
          {result?.fullOutputPath ? ` ${result.fullOutputPath}` : ""}
        </p>
      ) : null}
    </div>
  );
}
