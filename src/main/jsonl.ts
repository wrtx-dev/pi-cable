/**
 * Pi RPC 协议使用的严格 JSONL 分帧。
 *
 * 协议定义见 Pi 发行包的 `docs/rpc.md`（"Framing"）与 `docs/json.md`
 * （"Framing and process I/O"）。有两条规则必须遵守：
 *
 * 1. 记录之间只以一个 LF（0x0A）分隔。允许剥离紧邻其前的 CR，以兼容 CRLF 写入方。
 * 2. 除 LF 之外没有任何其他记录边界。
 */

/**
 * 把字节流增量解码为完整 JSONL 记录的解码器。
 *
 * 调用方把收到的原始数据块直接喂进来即可：解码器会缓存尚未以 LF 结尾的
 * 残余文本，只吐出完整记录。解码使用流式 UTF-8 `TextDecoder`，
 * 因此跨数据块被切断的多字节字符能被正确重组。
 */
export class JsonlDecoder {
  /** 流式解码器；`stream: true` 会保留未完成的多字节序列。 */
  private readonly decoder = new TextDecoder("utf-8", { fatal: false });

  /**
   * 尚未遇到 LF 的文本片段。
   *
   * **为什么用数组而不是字符串拼接**：一条 50MB 的记录会以 64KB 块的形式到达，
   * 若每块都 `buffer += chunk`，每次查找 `\n` 都会让 V8 把 rope 展平成完整字符串，
   * 于是整体退化成 O(n²) —— 实测 50MB 的一行要 4.5 秒才读完。
   * 分片保存、只在真正遇到换行时 join 一次，复杂度回到 O(n)。
   */
  private pending: string[] = [];

  /**
   * 解码一个数据块，返回它补齐的所有记录。
   *
   * @param chunk 子进程 stdout 送来的原始字节。
   * @returns 按到达顺序排列的完整记录，可能为空数组。
   */
  push(chunk: Buffer | Uint8Array): string[] {
    let text = this.decoder.decode(chunk, { stream: true });
    const records: string[] = [];

    while (text !== "") {
      const newlineIndex = text.indexOf("\n");

      // 本块内没有换行：整块存起来，等后续块补齐（不要在这里拼接）。
      if (newlineIndex === -1) {
        this.pending.push(text);
        break;
      }

      const head = text.slice(0, newlineIndex);
      // 只在行结束时拼一次；没有残余时直接用 head，省掉一次拷贝。
      let line = this.pending.length > 0 ? this.pending.join("") + head : head;
      this.pending = [];

      // 剥离一个紧邻的 CR，以接受 CRLF 写入方（docs/rpc.md）。
      if (line.endsWith("\r")) {
        line = line.slice(0, -1);
      }

      // 空行不携带任何记录，直接跳过，避免 JSON.parse 报错。
      if (line.trim() !== "") {
        records.push(line);
      }

      text = text.slice(newlineIndex + 1);
    }

    return records;
  }

  /**
   * 在流结束时冲刷解码器。
   *
   * 残余字节会被解码，若非空则作为最后一条记录返回。
   * 一条被截断的尾部记录属于数据丢失，因此这里将其暴露出来而不是静默丢弃。
   *
   * @returns 流未以 LF 结尾时残留的那条记录。
   */
  flush(): string[] {
    const tail = this.decoder.decode();
    if (tail !== "") this.pending.push(tail);
    const joined = this.pending.join("");
    this.pending = [];
    const remainder = joined.endsWith("\r") ? joined.slice(0, -1) : joined;
    return remainder.trim() === "" ? [] : [remainder];
  }
}

/**
 * 把一个命令对象序列化为单行、以 LF 结尾的协议记录。
 *
 * @param value 任意可 JSON 序列化的命令对象。
 * @returns 恰好以一个 LF 结尾的字符串，可直接写入 stdin。
 */
export function encodeRecord(value: unknown): string {
  // JSON.stringify 绝不会在字符串内输出裸 LF（会被转义为 \n），
  // 因此结果不可能意外包含记录边界。
  return `${JSON.stringify(value)}\n`;
}
