/**
 * 差异视图。
 *
 * 数据来源是 Pi `edit` 工具结果中的 `details.patch`（unified patch），
 * 由 `lib/diff.ts` 解析后按块渲染。不自行计算差异，
 * 保证展示与实际写入文件的内容一致（AGENTS.md §7.4）。
 */

import { FileCode } from "lucide-react";
import { useMemo } from "react";
import { extractDiffTarget, extractDiffText, parseUnifiedPatch } from "@renderer/lib/diff";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";

/**
 * 渲染一个 unified patch。
 *
 * @param props.details 工具结果中的 `details` 字段。
 * @param props.fallbackPath 无法从 patch 中解析路径时的回退文件名。
 */
export function DiffView({
  details,
  fallbackPath,
}: {
  details: unknown;
  fallbackPath?: string;
}): JSX.Element | null {
  const { t } = useSettings();
  // 解析开销与 patch 长度线性相关，用 useMemo 避免每次渲染重算。
  const parsed = useMemo(() => {
    const text = extractDiffText(details);
    if (!text) return null;
    const diff = parseUnifiedPatch(text);
    const target = extractDiffTarget(diff.fileHeaders);
    return { diff, target, text };
  }, [details]);

  if (!parsed) return null;

  const { diff, target, text } = parsed;
  const path = target.path || fallbackPath;

  // 没有任何可解析的块时，退化为等宽原文展示，避免丢失信息。
  const hasHunks = diff.hunks.length > 0;

  return (
    <div className="overflow-hidden rounded-lg border border-border">
      {/* 头部：文件名 + 增删统计。 */}
      <div className="flex items-center gap-2 border-b border-border bg-muted/50 px-3 py-1.5">
        <FileCode className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate font-mono text-xs text-muted-foreground" title={path}>
          {path ?? t("diff.title")}
        </span>
        {target.created ? (
          <span className="rounded bg-[hsl(var(--diff-add))] px-1.5 py-0.5 text-[0.625rem] text-[hsl(var(--diff-add-foreground))]">
            {t("diff.created")}
          </span>
        ) : null}
        <span className="ml-auto flex shrink-0 items-center gap-1.5 font-mono text-[0.6875rem]">
          <span className="text-[hsl(var(--diff-add-foreground))]">+{diff.additions}</span>
          <span className="text-[hsl(var(--diff-del-foreground))]">-{diff.deletions}</span>
        </span>
      </div>

      {hasHunks ? (
        <div className="max-h-96 overflow-auto">
          <table className="w-full border-collapse font-mono text-[0.75rem] leading-[1.6]">
            <tbody>
              {diff.hunks.map((hunk, hunkIndex) => (
                <>
                  {/* 块头单独一行，用强调底色与代码行区分。 */}
                  <tr key={`hunk-${hunkIndex}`} className="bg-muted/40">
                    <td colSpan={3} className="px-2 py-1 text-[0.6875rem] text-muted-foreground">
                      {hunk.header}
                    </td>
                  </tr>
                  {hunk.lines.map((line, lineIndex) => (
                    <tr
                      key={`hunk-${hunkIndex}-line-${lineIndex}`}
                      className={cn(
                        line.kind === "add" && "bg-[hsl(var(--diff-add))]",
                        line.kind === "del" && "bg-[hsl(var(--diff-del))]",
                      )}
                    >
                      {/* 旧行号列：删除行有值，新增行为空。 */}
                      <td className="w-10 select-none px-1.5 text-right align-top text-[0.6875rem] text-muted-foreground/60">
                        {line.oldLine ?? ""}
                      </td>
                      {/* 新行号列：新增行有值，删除行为空。 */}
                      <td className="w-10 select-none px-1.5 text-right align-top text-[0.6875rem] text-muted-foreground/60">
                        {line.newLine ?? ""}
                      </td>
                      <td
                        className={cn(
                          "whitespace-pre-wrap break-words px-2 align-top",
                          line.kind === "add" && "text-[hsl(var(--diff-add-foreground))]",
                          line.kind === "del" && "text-[hsl(var(--diff-del-foreground))]",
                        )}
                      >
                        {/* 前缀符号保留，让增减在只看颜色之外也能区分。 */}
                        <span className="select-none opacity-60">
                          {line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}
                        </span>
                        {line.text}
                      </td>
                    </tr>
                  ))}
                </>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <pre className="max-h-96 overflow-auto px-3 py-2 font-mono text-[0.75rem] leading-relaxed">
          {text}
        </pre>
      )}
    </div>
  );
}
