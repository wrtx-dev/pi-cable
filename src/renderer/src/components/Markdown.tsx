/**
 * Markdown 渲染。
 *
 * 使用 react-markdown + remark-gfm 支持 GFM 语法，
 * rehype-highlight 负责代码高亮（token 颜色由 globals.css 中的
 * `.hljs-*` 规则映射到主题变量，因此深浅色自动适配）。
 *
 * 代码块额外提供语言标签与复制按钮（AGENTS.md §7.3）。
 */

import { Check, Copy } from "lucide-react";
import * as React from "react";
import Markdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import { useSettings } from "@renderer/hooks/useSettings";
import { normalizeGfmAutolinks } from "@renderer/lib/markdown-autolink-fix";
import { cn } from "@renderer/lib/utils";

/**
 * 代码块容器：语言标签 + 复制按钮 + 高亮内容。
 *
 * @param props.className 代码元素上的类名，形如 `hljs language-ts`。
 * @param props.children 已由高亮插件转换好的节点树。
 */
function CodeBlock({
  className,
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}): JSX.Element {
  const { t } = useSettings();
  const [copied, setCopied] = React.useState(false);
  /** 指向 <pre> 的引用，复制时用 innerText 取得纯文本。 */
  const preRef = React.useRef<HTMLPreElement>(null);

  // 从 `language-xx` 类名中取出语言标识，用于角标显示。
  const language = /language-([\w+-]+)/.exec(className ?? "")?.[1];

  /**
   * 把当前代码块内容写入剪贴板，并短暂显示成功状态。
   */
  const handleCopy = async (): Promise<void> => {
    const text = preRef.current?.innerText ?? "";
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      // 1.6 秒后恢复，够用户看到反馈又不至于长期占用视觉。
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // 剪贴板权限被拒绝时静默失败：用户仍可手动选中复制。
    }
  };

  return (
    <div
      className={cn(
        "group relative my-3 overflow-hidden rounded-lg border border-border bg-[hsl(var(--code-bg))]",
        // 外层（语言角标 + 复制按钮）是「操作」，不可选中；内容只有 <pre> 可选。
        "cursor-default select-none",
      )}
    >
      {/* 顶部条：左侧语言，右侧复制按钮。始终占位，避免悬停时布局跳动。 */}
      <div className="flex items-center justify-between border-b border-border/60 px-3 py-1.5">
        <span className="font-mono text-2xs uppercase tracking-wide text-muted-foreground">
          {language ?? "text"}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className={cn(
            "flex items-center gap-1 rounded px-1.5 py-0.5 text-2xs text-muted-foreground",
            "transition-colors hover:bg-accent hover:text-foreground",
          )}
          aria-label={t("common.copy")}
        >
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
          {copied ? t("common.copied") : t("common.copy")}
        </button>
      </div>

      <pre
        ref={preRef}
        className="overflow-x-auto px-3 py-2 font-mono leading-[1.5]"
        // 代码字号由设置下发（§7.2），不要写死：14px 的等宽在正文 15px 旁边会显得过大。
        style={{ fontSize: "var(--font-size-code, 0.8125rem)" }}
      >
        <code className={className}>{children}</code>
      </pre>
    </div>
  );
}

/**
 * 渲染一段 Markdown 文本。
 *
 * @param props.content Markdown 源码。
 * @param props.className 附加类名；默认套用 `.message-prose` 排版。
 * @param props.streaming 是否仍在流式输出：流式中**跳过语法高亮**。
 */
export const MarkdownContent = React.memo(function MarkdownContent({
  content,
  className,
  streaming = false,
}: {
  content: string;
  className?: string;
  streaming?: boolean;
}): JSX.Element {
  /*
   * 流式节流：`content` 每个合帧（33ms）变一次，直接解析等于每秒 30 次全量 mdast。
   * 这里把「用于解析的文本」限到最多每 140ms 更新一次（尾帧必达，不会丢内容），
   * 帧间不解析 —— 2 万字回答从 ~600 次解析降到 ~150 次（性能评审 #3）。
   */
  const [parsedContent, setParsedContent] = React.useState(content);
  /** 上一次真正解析的时间：用于「到点立即放行」，避免被连续增量一直推迟。 */
  const lastFlushRef = React.useRef(0);
  React.useEffect(() => {
    if (!streaming) {
      setParsedContent(content);
      lastFlushRef.current = Date.now();
      return;
    }
    const elapsed = Date.now() - lastFlushRef.current;
    if (elapsed >= 140) {
      lastFlushRef.current = Date.now();
      setParsedContent(content);
      return;
    }
    const timer = window.setTimeout(() => {
      lastFlushRef.current = Date.now();
      setParsedContent(content);
    }, 140 - elapsed);
    return () => window.clearTimeout(timer);
  }, [content, streaming]);

  return (
    <div className={cn("message-prose selectable", className)}>
      <Markdown
        // 用**节流后的文本**渲染：直接用 `content` 会让节流变成死代码。
        remarkPlugins={[remarkGfm]}
        /*
         * 流式期间不做语法高亮：每个 delta 都会重跑一遍 mdast → hast → highlight，
         * 一个 12KB、60 个代码块的回答实测会出现 ~90ms 的长任务（掉帧）。
         * 文本结束时再补上高亮即可，用户几乎察觉不到。
         * detect: false —— 不自动猜测语言，避免高亮错误地改变配色。
         */
        rehypePlugins={
          streaming ? [] : [[rehypeHighlight, { detect: false, ignoreMissing: true }]]
        }
        components={{
          // 链接在应用内不跳转：由主进程的 setWindowOpenHandler 交给系统浏览器。
          a: ({ children, href }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
          // 代码块的容器替换为带工具栏的自定义组件；
          // 行内代码继续使用 CSS 中的基础样式。
          pre: ({ children }) => {
            const firstChild = React.Children.toArray(children)[0];
            if (!React.isValidElement(firstChild)) {
              return <pre>{children}</pre>;
            }
            const childProps = firstChild.props as {
              className?: string;
              children?: React.ReactNode;
            };
            return <CodeBlock className={childProps.className}>{childProps.children}</CodeBlock>;
          },
        }}
      >
        {normalizeGfmAutolinks(parsedContent)}
      </Markdown>
    </div>
  );
});
