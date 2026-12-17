/**
 * 会话信息弹窗（AGENTS.md §7.13，对齐 TUI 的 `/session`）。
 *
 * 只读展示：身份（名字 / id / 文件 / workspace / 模型 / 思考等级）、
 * 消息计数、token 与费用明细、上下文占用。
 *
 * 数据全部来自已有 RPC：`get_state` 与 `get_session_stats`，
 * 因此本组件不新增任何后端能力，只负责把两处的信息放在一屏里。
 * 打开时刷新一次统计（`onRefresh`）—— 用户点这一项通常就是想看「现在」的数字。
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Copy, Loader2 } from "lucide-react";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { useSettings } from "@renderer/hooks/useSettings";
import {
  buildSessionInfoSections,
  toPlainText,
  type SessionInfoInput,
} from "@renderer/lib/session-info";
import type { SessionState, SessionStats } from "@shared/types";

/**
 * 会话信息弹窗。
 *
 * @param props.open 是否打开。
 * @param props.onOpenChange 开关变化。
 * @param props.session 当前会话状态。
 * @param props.stats 会话统计。
 * @param props.workspace 当前 workspace 绝对路径。
 * @param props.homeDir 家目录（路径缩写用）。
 * @param props.onRefresh 打开时刷新统计（返回 Promise，用于显示加载态）。
 * @param props.onCopyError 复制全文失败（剪贴板被拒）时的回调，由调用方统一提示。
 */
export function SessionInfoDialog({
  open,
  onOpenChange,
  session,
  stats,
  workspace,
  homeDir,
  onRefresh,
  onCopyError,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: SessionState | null;
  stats: SessionStats | null;
  workspace?: string;
  homeDir?: string;
  onRefresh: () => Promise<void>;
  onCopyError: () => void;
}): JSX.Element {
  const { t, language } = useSettings();
  /** 正在刷新统计（打开后的首次拉取）。 */
  const [loading, setLoading] = useState(false);
  /** 刚刚复制过全文，用于按钮上的对勾。 */
  const [copied, setCopied] = useState(false);

  // 打开时刷新一次：统计是 `agent_settled` 之后才更新的，用户可能刚看完工具输出就点进来。
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    void onRefresh()
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      // 关闭时收掉加载态：否则下次打开前若恰好没有触发刷新，会看到一直转圈。
      setLoading(false);
    };
  }, [onRefresh, open]);

  // 流式期间 App 会持续重渲染：分区必须记忆化，否则每帧重建二十来个行对象。
  const sections = useMemo(() => {
    const input: SessionInfoInput = { session, stats, workspace, homeDir, language };
    return buildSessionInfoSections(input, t);
  }, [homeDir, language, session, stats, t, workspace]);

  /**
   * 复制全文（便于把会话信息贴给别人）。
   */
  const copyAll = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(toPlainText(sections));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // 剪贴板被拒时用户仍可手动选中（表格是 `.selectable`），
      // 但失败必须可见：交给调用方统一走错误横幅（与「复制最后回复」同一文案）。
      onCopyError();
    }
  }, [onCopyError, sections]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" closeLabel={t("common.close")} data-session-info="">
        <div className="mb-3 flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <DialogTitle>{t("sessionInfo.title")}</DialogTitle>
            <DialogDescription>{t("sessionInfo.desc")}</DialogDescription>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void copyAll()}
            className="shrink-0 gap-1.5"
            aria-label={t("sessionInfo.copy")}
            title={t("sessionInfo.copy")}
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            <span className="text-2xs">{t("sessionInfo.copy")}</span>
          </Button>
        </div>

        {/* 刷新指示放在标题下方（顶部），窗口矮时不会被滚出视野，也便于朗读。 */}
        {loading ? (
          <p
            className="mb-2 flex items-center gap-1.5 text-2xs text-muted-foreground"
            role="status"
            aria-live="polite"
          >
            <Loader2 className="size-3 animate-spin" />
            {t("sessionInfo.refreshing")}
          </p>
        ) : null}

        <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
          {sections.map((section) => (
            <section key={section.id}>
              <h3 className="t-section mb-1">{section.title}</h3>
              <dl className="rounded-lg border border-border bg-muted/30 px-3 py-1.5">
                {section.rows.map((row) => (
                  <div
                    key={row.id}
                    className="flex items-baseline justify-between gap-4 py-0.5"
                    data-session-info-row={row.id}
                  >
                    {/* 标签属于元信息，用 §7.2 定义的 `.t-meta`（等宽数字 + 弱色）。 */}
                    <dt className="t-meta shrink-0">{row.label}</dt>
                    <dd
                      className="selectable min-w-0 truncate text-right font-mono text-2xs text-foreground"
                      // 长值（路径 / id）会截断：完整值放 title，避免把行撑破。
                      // 悬停给出完整值：被截断的长 id / 路径，以及内联被挤掉的补充说明。
                      title={[row.title ?? row.value, row.hint].filter(Boolean).join(" ")}
                    >
                      {row.value}
                      {row.hint ? (
                        <span className="ml-1.5 text-muted-foreground">{row.hint}</span>
                      ) : null}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}

        </div>
      </DialogContent>
    </Dialog>
  );
}
