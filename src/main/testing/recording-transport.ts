/**
 * 记录型传输层：真进程链路上的「原始帧」观察者（测试专用）。
 *
 * 为什么需要它：归一化后的返回值看不出协议形状 —— 例如
 * `getLastAssistantText()` 把 `null` / 缺字段 / 非字符串统一折成 `null`，
 * 所以「断言它返回 null」无法证明 `data.text` 这个字段存在。
 * 这里把真实 `LocalProcessTransport` 包一层，转发的同时记下每条 stdout 记录，
 * 让冒烟测试能直接核对响应里到底有什么键。
 */

import type { Target } from "../../shared/types";
import type { ExitInfo, PiRecord, PiTransport, TransportStartOptions } from "../pi-transport";

/** 一条被观察到的原始记录。 */
export interface RecordedFrame {
  /** 完整记录对象（`response` 或事件）。 */
  record: PiRecord;
}

/**
 * 包装真实传输层并记录所有入站记录。
 *
 * 只用于测试：不改变任何行为，纯观察。
 */
export class RecordingTransport implements PiTransport {
  /** 按到达顺序记录的原始帧。 */
  readonly frames: RecordedFrame[] = [];

  /** 内层传输层。 */
  private readonly inner: PiTransport;

  /** 记录监听者的转发绑定。 */
  private readonly listeners = new Set<(record: PiRecord) => void>();

  /**
   * @param createInner 内层传输层工厂（默认由调用方给出真实实现）。
   */
  constructor(createInner: () => PiTransport) {
    this.inner = createInner();
    this.inner.onRecord((record) => {
      this.frames.push({ record });
      for (const listener of this.listeners) listener(record);
    });
  }

  /** {@inheritDoc} */
  start(target: Target, options?: TransportStartOptions): Promise<void> {
    return this.inner.start(target, options);
  }

  /** {@inheritDoc} */
  stop(): Promise<void> {
    return this.inner.stop();
  }

  /** {@inheritDoc} */
  send(command: Record<string, unknown>): void {
    this.inner.send(command);
  }

  /** {@inheritDoc} */
  onRecord(listener: (record: PiRecord) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** {@inheritDoc} */
  onExit(listener: (info: ExitInfo) => void): () => void {
    return this.inner.onExit(listener);
  }

  /** {@inheritDoc} */
  onStderr(listener: (chunk: string) => void): () => void {
    return this.inner.onStderr(listener);
  }

  /** {@inheritDoc} */
  getStderr(): string {
    return this.inner.getStderr();
  }

  /** {@inheritDoc} */
  isRunning(): boolean {
    return this.inner.isRunning();
  }

  /**
   * 找出某条命令**最后一次**的响应帧。
   *
   * 取最后一次而不是第一次：同一条命令可能先失败后成功（例如先对空会话
   * `export_html` 失败，再切到有内容的会话成功），断言应当看最近那条。
   *
   * @param command 命令名（例如 `get_last_assistant_text`）。
   * @returns 响应记录；没有收到时为 undefined。
   */
  responseFor(command: string): PiRecord | undefined {
    for (let index = this.frames.length - 1; index >= 0; index -= 1) {
      const record = this.frames[index]?.record;
      if (record?.type === "response" && record.command === command) return record;
    }
    return undefined;
  }
}
