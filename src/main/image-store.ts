/**
 * 图片展示缓存（AGENTS.md §7.9 性能、§10 安全）。
 *
 * 为什么需要它：历史会话里图片的 base64 会占掉载荷的绝大部分（实测一个 82MB
 * 会话里 50MB 是图片），所以 `display-payload` 会把图片数据从 IPC 载荷里清空。
 * 但用户又需要「点开看大图」—— 于是主进程把最近用到的图片留在内存里，
 * 渲染层拿到的是 `ref` 字符串，按需取回 data URL。
 *
 * 边界：
 * - 只保留最近若干张、总量有上限，超出按 LRU 淘汰（不做持久化）；
 * - 渲染层只能凭 ref 取图，**不能传任意路径**，因此不构成任意文件读取（§10）。
 */

/** 最多保留的图片张数。 */
const MAX_ENTRIES = 8;

/** 最多保留的总字节数（base64 字符数近似）。 */
const MAX_TOTAL_CHARS = 24 * 1024 * 1024;

interface StoredImage {
  /** data URL，可直接给 `<img src>`。 */
  dataUrl: string;
  /** 原始 base64 长度，用于统计与淘汰。 */
  chars: number;
  /** 最近一次被读取的时间，用于 LRU。 */
  usedAt: number;
}

/**
 * 最近使用图片的缓存。
 *
 * 单例即可：只服务一个渲染进程的展示需求。
 */
class ImageStore {
  private readonly entries = new Map<string, StoredImage>();

  private nextId = 1;

  /**
   * 存入一张图片并返回引用。
   *
   * @param base64 不含 data URL 前缀的 base64 数据。
   * @param mimeType 媒体类型，例如 `image/png`。
   * @returns 形如 `img-3` 的引用。
   */
  put(base64: string, mimeType: string): string {
    const ref = `img-${this.nextId++}`;
    this.entries.set(ref, {
      dataUrl: `data:${mimeType};base64,${base64}`,
      chars: base64.length,
      usedAt: Date.now(),
    });
    this.evict();
    return ref;
  }

  /**
   * 按引用取回 data URL。
   *
   * @param ref `put` 返回的引用。
   * @returns data URL；引用已过期时返回 null（界面显示「已省略」占位）。
   */
  get(ref: string): { dataUrl: string; mimeType: string; bytes: number } | null {
    const entry = this.entries.get(ref);
    if (!entry) return null;
    entry.usedAt = Date.now();

    const mimeType = /^data:([^;]+);/u.exec(entry.dataUrl)?.[1] ?? "image/*";
    return {
      dataUrl: entry.dataUrl,
      mimeType,
      // base64 长度 × 3/4 ≈ 原始字节数。
      bytes: Math.round((entry.chars * 3) / 4),
    };
  }

  /** 清空（停止子进程 / 切换会话时调用，避免留着上一个会话的图片）。 */
  clear(): void {
    this.entries.clear();
  }

  /** 超出上限时按「最久未使用」淘汰。 */
  private evict(): void {
    const total = [...this.entries.values()].reduce((sum, entry) => sum + entry.chars, 0);
    if (this.entries.size <= MAX_ENTRIES && total <= MAX_TOTAL_CHARS) return;

    const ordered = [...this.entries.entries()].sort((a, b) => a[1].usedAt - b[1].usedAt);
    let size = total;
    for (const [ref, entry] of ordered) {
      if (this.entries.size <= MAX_ENTRIES && size <= MAX_TOTAL_CHARS) break;
      this.entries.delete(ref);
      size -= entry.chars;
    }
  }
}

/** 进程内共享的图片缓存。 */
export const imageStore = new ImageStore();
