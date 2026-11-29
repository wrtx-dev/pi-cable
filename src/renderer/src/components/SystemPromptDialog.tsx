/**
 * System Prompt 查看器（AGENTS.md §7.8）。
 *
 * 内容来自 `get_entries` 重放后的 `SystemPromptView`。这里只做展示：
 * 分段手风琴（默认全开）、复制全文、总字符数。
 *
 * 刻意不做 Markdown 渲染 —— system prompt 本身就是纯文本 + 标签，
 * 交给 Markdown 反而会把 `<tools>` 一类的标签吃成 HTML。
 */

import { Braces, Check, Copy, Loader2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@renderer/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@renderer/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";
import type { MessageKey, SystemPromptView } from "@shared/types";

/**
 * 段名 → 文案键。
 *
 * 段名来自 Pi（`preamble` / `tools` / ...），标签必须随界面语言切换（§18）；
 * 未知段回退到主进程给的原始 label，保证内容永远可见。
 */
const SECTION_LABEL_KEYS: Record<string, MessageKey> = {
  preamble: "prompt.section.preamble",
  tools: "prompt.section.tools",
  rules: "prompt.section.rules",
  docs: "prompt.section.docs",
  addendum: "prompt.section.addendum",
  project_context: "prompt.section.project_context",
  skills: "prompt.section.skills",
  cwd: "prompt.section.cwd",
};

/**
 * 把视图拼成可复制的纯文本。
 *
 * 段落之间插入分隔线，方便粘到编辑器里继续处理。
 *
 * @param view System Prompt 视图。
 * @returns 完整文本。
 */
function toPlainText(view: SystemPromptView): string {
  return view.sections.map((section) => section.text).join("\n\n---\n\n");
}

/**
 * System Prompt 弹窗。
 *
 * @param props.open 是否打开。
 * @param props.onOpenChange 打开状态变化回调。
 * @param props.appendPromptPath 附加指令文件路径，用于说明 addendum 的来源。
 */
export function SystemPromptDialog({
  open,
  onOpenChange,
  appendPromptPath,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appendPromptPath: string | null;
}): JSX.Element {
  const { t, language } = useSettings();
  const [view, setView] = useState<SystemPromptView | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  /** 已折叠的段落名集合；默认空集 = 全部展开。 */
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  // 每次打开都重新读取：system prompt 会随会话进展与工具变更而变化。
  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    setLoading(true);
    void window.piApi
      .getSystemPrompt()
      .then((next) => {
        if (!cancelled) setView(next);
      })
      .catch(() => {
        if (!cancelled) setView(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  /**
   * 复制完整 prompt 文本。
   */
  const copyAll = useCallback(async () => {
    if (!view) return;
    try {
      await navigator.clipboard.writeText(toPlainText(view));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // 剪贴板失败时用户仍可手动选中。
    }
  }, [view]);

  /**
   * 切换某个段落的展开状态。
   *
   * @param name 段落名。
   */
  const toggleSection = (name: string): void => {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[80vh] max-w-3xl flex-col"
        closeLabel={t("common.close")}
      >
        <div className="flex items-start gap-3 pr-8">
          <Braces className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <DialogTitle>{t("prompt.title")}</DialogTitle>
            <DialogDescription>{t("prompt.desc")}</DialogDescription>
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => void copyAll()}
            disabled={!view}
            className="shrink-0"
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? t("common.copied") : t("prompt.copyAll")}
          </Button>
        </div>

        <div className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1">
          {loading ? (
            <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              {t("prompt.loading")}
            </div>
          ) : view === null ? (
            // 新会话尚未发送消息时 Pi 还没有写入 system 消息。
            <p className="py-8 text-center text-xs leading-relaxed text-muted-foreground">
              {t("prompt.emptyTitle")}
              <br />
              {t("prompt.emptyHint")}
            </p>
          ) : (
            <div className="space-y-1.5">
              {view.sections.map((section) => {
                const isCollapsed = collapsed.has(section.name);
                return (
                  <Collapsible
                    key={section.name}
                    open={!isCollapsed}
                    onOpenChange={() => toggleSection(section.name)}
                    className="overflow-hidden rounded-lg border border-border"
                  >
                    <CollapsibleTrigger className="flex w-full items-center gap-2 bg-muted/40 px-3 py-2 text-left transition-colors hover:bg-accent/40">
                      <span className="text-xs font-medium">
                        {SECTION_LABEL_KEYS[section.name]
                          ? t(SECTION_LABEL_KEYS[section.name]!)
                          : section.label}
                      </span>
                      <span className="font-mono text-[0.625rem] text-muted-foreground">
                        {section.name}
                      </span>
                      <span className="ml-auto font-mono text-[0.6875rem] text-muted-foreground">
                        {t("thinking.chars", { n: section.text.length })}
                      </span>
                    </CollapsibleTrigger>

                    <CollapsibleContent>
                      <div className="border-t border-border/60">
                        {/* 附加指令段额外标注来源，避免与本应用无关的误会。 */}
                        {section.name === "addendum" && appendPromptPath ? (
                          <div className="flex items-center gap-1.5 border-b border-border/60 px-3 py-1 text-[0.625rem] text-muted-foreground">
                            {t("prompt.addendumSource")}
                            <code className="truncate font-mono">{appendPromptPath}</code>
                          </div>
                        ) : null}
                        <pre
                          className={cn(
                            "max-h-72 overflow-auto whitespace-pre-wrap break-words px-3 py-2 font-mono leading-relaxed text-muted-foreground",
                          )}
                          style={{ fontSize: "var(--font-size-code)" }}
                        >
                          {section.text}
                        </pre>
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                );
              })}

              {/* 工具清单以名字形式给出，比在 tools 段里翻标签更快。 */}
              {view.tools.length > 0 ? (
                <div className="rounded-lg border border-border px-3 py-2">
                  <div className="mb-1.5 text-xs font-medium">
                    {t("prompt.tools")}
                    <span className="ml-1.5 font-mono text-[0.625rem] text-muted-foreground">
                      {view.tools.length}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {view.tools.map((tool) => (
                      <span
                        key={tool}
                        className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground"
                      >
                        {tool}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* 底部：规模摘要。 */}
        {view ? (
          <div className="mt-3 shrink-0 border-t border-border pt-2 text-[0.6875rem] text-muted-foreground">
            {t("prompt.summary", {
              sections: view.sections.length,
              // 用当前界面语言格式化，避免出现「英文界面 + 中文数字分隔符」。
              chars: view.totalChars.toLocaleString(language),
            })}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
