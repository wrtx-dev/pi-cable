/**
 * 工具结果里的图片（AGENTS.md §7.3）。
 *
 * 历史会话的图片 base64 在主进程就被裁掉了（否则一个 82MB 的会话会拖垮加载），
 * 这里按引用按需取回：
 * - 折叠时什么都不做（组件在展开区域里才挂载）；
 * - 展开后取回并显示缩略图；
 * - 点击缩略图用模态看大图（Esc / 点关闭退出）。
 */

import { ImageOff } from "lucide-react";
import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";

/** 一张图片的元信息（来自 `ToolRun.images`）。 */
export interface ToolImageRef {
  /** 主进程图片缓存的引用。 */
  ref: string;
  /** 媒体类型。 */
  mimeType: string;
  /** base64 字符数（约等于字节数 × 4/3）。 */
  chars: number;
}

/**
 * 把 base64 字符数换算成人类可读大小。
 *
 * @param chars base64 字符数。
 * @returns 例如 `368KB`。
 */
export function formatBytes(chars: number): string {
  const bytes = Math.round((chars * 3) / 4);
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${bytes}B`;
}

/**
 * 图片缩略图 + 大图查看。
 *
 * @param props.image 图片引用。
 * @param props.inline 为 true 时不加外边距（用于消息内嵌）。
 */
export function ToolImage({ image, inline = false }: { image: ToolImageRef; inline?: boolean }): JSX.Element {
  const { t } = useSettings();
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [expanded, setExpanded] = useState(false);

  // 展开工具卡时才挂载到这里，因此直接取图即可，不必额外做可见性判断。
  useEffect(() => {
    let cancelled = false;
    void window.piApi
      .getImage(image.ref)
      .then((result) => {
        if (cancelled) return;
        if (result) setDataUrl(result.dataUrl);
        else setMissing(true);
      })
      .catch(() => {
        if (!cancelled) setMissing(true);
      });
    return () => {
      cancelled = true;
    };
  }, [image.ref]);

  if (missing) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded border border-border bg-muted/40 px-2 py-1 text-[0.6875rem] text-muted-foreground">
        <ImageOff className="size-3.5" />
        {t("tool.imageUnavailable", { size: formatBytes(image.chars) })}
      </span>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setExpanded(true)}
        className={cn(
          "group relative block overflow-hidden rounded-md border border-border transition-colors hover:border-ring",
          inline ? "" : "my-1",
        )}
        title={t("tool.imageOpen")}
      >
        {dataUrl ? (
          <img
            src={dataUrl}
            alt={t("tool.imageAlt")}
            className="max-h-40 max-w-full object-contain"
          />
        ) : (
          // 取图期间占位，避免布局跳动。
          <span className="flex h-24 w-40 items-center justify-center bg-muted/40 text-[0.6875rem] text-muted-foreground">
            {t("common.loading")}
          </span>
        )}
        <span className="absolute bottom-1 right-1 rounded bg-background/85 px-1.5 py-0.5 font-mono text-[0.625rem] text-muted-foreground">
          {formatBytes(image.chars)}
        </span>
      </button>

      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent
          // 宽度按内容自适应：图片是横是竖都不该留一大片空白。
          className="w-auto max-w-[92vw] p-3"
          closeLabel={t("common.close")}
          aria-describedby={undefined}
        >
          <DialogTitle className="mb-2 pr-8 text-xs font-medium">{t("tool.imageTitle")}</DialogTitle>
          <DialogDescription className="sr-only">
            {image.mimeType} · {formatBytes(image.chars)}
          </DialogDescription>
          {dataUrl ? (
            <img
              src={dataUrl}
              alt={t("tool.imageAlt")}
              className="mx-auto block max-h-[75vh] w-auto max-w-[calc(92vw-3rem)] rounded object-contain"
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
