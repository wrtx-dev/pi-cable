/**
 * 思考过程块。
 *
 * 展示模型的推理内容（`ThinkingContent`），默认折叠：
 * 推理通常很长且不是最终答案，展开是「按需查看」的行为（AGENTS.md §7.3）。
 */

import { Brain, ChevronRight } from "lucide-react";
import { useState } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@renderer/components/ui/collapsible";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";

/**
 * 可折叠的思考过程。
 *
 * @param props.text 推理文本。
 * @param props.streaming 为 true 时显示「思考中」状态。
 */
export function ThinkingBlock({
  text,
  streaming,
}: {
  text: string;
  streaming?: boolean;
}): JSX.Element {
  const { settings, t } = useSettings();
  // 默认收起，除非用户在设置里改为默认展开（§7.6）。
  const [open, setOpen] = useState(settings?.interaction.thinkingExpanded ?? false);

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="group/thinking my-2 rounded-lg border border-border/70 bg-muted/40"
    >
      <CollapsibleTrigger
        className={cn(
          "flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-muted-foreground",
          "transition-colors hover:text-foreground",
        )}
      >
        {/* 展开时箭头旋转 90 度，作为唯一的展开状态指示。 */}
        <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} />
        <Brain className={cn("size-3.5", streaming && "animate-pulse-dot")} />
        <span>{streaming ? t("thinking.streaming") : t("thinking.title")}</span>
        {/* 折叠时显示字数，给出内容规模的暗示。 */}
        <span className={cn("ml-auto font-mono text-[0.6875rem] opacity-60", open && "hidden")}>
          {t("thinking.chars", { n: text.length })}
        </span>
      </CollapsibleTrigger>

      <CollapsibleContent>
        <div className="max-h-80 overflow-y-auto border-t border-border/60 px-3 py-2">
          {/* 推理是纯文本：用 pre-wrap 保留换行，不做 Markdown 解析。 */}
          <div className="whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">
            {text}
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
