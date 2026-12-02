/**
 * 测试用传输层：不 spawn 任何进程，按脚本回放 RPC 记录。
 *
 * 为什么需要它：`PiService` 的每个命令都要「编命令 → 收 `response` → 归一化」
 * 三步，真实 `pi` 只能验证第一步与第二步（且需要凭据与 token 才能产出真实内容）。
 * 归一化分支（字段缺失、`null`、类型错误、`success: false`）必须能确定性触发，
 * 所以这里用一个可编程的假传输层。
 *
 * 真实进程链路由 `runtime-manager.smoke.test.ts` 覆盖（需要本机装好 `pi`），
 * 两者分工：这个文件管「协议边界」，那个文件管「真的能连上 Pi」。
 *
 * 用法：
 * ```ts
 * const fake = new FakeTransport();
 * const service = new PiService(index, () => settings, userData, () => fake);
 * fake.handle = (command) => ({ success: true, data: { text: "hi" } });
 * await service.start();
 * await service.getLastAssistantText();
 * expect(fake.sent.map((item) => item.type)).toContain("get_last_assistant_text");
 * ```
 */

import type { Target } from "../../shared/types";
import type { ExitInfo, PiRecord, PiTransport, TransportStartOptions } from "../pi-transport";

/**
 * 假传输层的命令处理器。
 *
 * 返回值的三种形态：
 * - 返回对象 → 作为该命令的 `response.data`（默认 `success: true`）；
 * - 返回 `{ success: false, error }` → 作为失败响应；
 * - 返回 `undefined` → 不回任何记录（模拟 Pi 卡住，用于验证超时）。
 *
 * 也可以返回 `records` 数组，直接追加任意记录（用于插入事件）。
 */
export type FakeCommandResult =
  | { data?: unknown; success?: boolean; error?: string; records?: PiRecord[] }
  | undefined;

/** 命令处理器：拿到已解析的命令对象。 */
export type FakeHandler = (command: Record<string, unknown>) => FakeCommandResult;

/** 一条被写入 stdin 的命令（按发送顺序保存）。 */
export interface SentCommand {
  /** 命令名（`type` 字段）。 */
  type: string;
  /** 完整命令对象。 */
  payload: Record<string, unknown>;
}

/**
 * 进程内传输层。
 *
 * 记录全部发出命令，并在 `send()` 之后**异步**回放响应：
 * 真实子进程的记录一定晚于写入 stdin（要经过管道与事件循环），
 * 同步回放则是「调用栈里立刻返回」，会掩盖依赖「先登记再发送」的时序问题。
 */
export class FakeTransport implements PiTransport {
  /** 已发出的命令，按顺序保存。 */
  readonly sent: SentCommand[] = [];

  /** 命令处理器；默认什么也不回（模拟无响应）。 */
  handle: FakeHandler = () => undefined;

  /** 是否处于运行态（`start` 之后、`stop` 之前）。 */
  private running = false;

  /** 记录监听者。 */
  private readonly recordListeners = new Set<(record: PiRecord) => void>();

  /** 退出监听者。 */
  private readonly exitListeners = new Set<(info: ExitInfo) => void>();

  /** stderr 监听者。 */
  private readonly stderrListeners = new Set<(chunk: string) => void>();

  /** 累积的 stderr。 */
  private stderr = "";

  /** `start()` 收到的工作目录，供断言。 */
  started: { target: Target; options?: TransportStartOptions } | null = null;

  /**
   * 启动（什么都不 spawn）。
   *
   * @param target 运行位置。
   * @param options 启动参数。
   */
  async start(target: Target, options?: TransportStartOptions): Promise<void> {
    this.started = { target, options };
    this.running = true;
  }

  /** 停止并通知退出监听者（模拟正常退出）。 */
  async stop(): Promise<void> {
    if (!this.running) return;
    this.running = false;
    this.emitExit({ code: 0, signal: null });
  }

  /**
   * 发送一条命令并按处理器回放。
   *
   * @param command 已带 `id` 的命令对象。
   */
  send(command: Record<string, unknown>): void {
    if (!this.running) throw new Error("FakeTransport: 未启动");
    this.sent.push({ type: String(command.type ?? ""), payload: command });

    const result = this.handle(command);
    if (!result) return;

    const id = command.id;
    // 微任务排队：让调用方先完成 `pending` 登记再收响应。
    queueMicrotask(() => {
      if (result.records) {
        for (const record of result.records) this.emitRecord(record);
        return;
      }
      this.emitRecord({
        id,
        type: "response",
        command: command.type,
        success: result.success !== false,
        ...(result.success === false ? { error: result.error ?? "fake error" } : {}),
        ...(result.data === undefined ? {} : { data: result.data }),
      });
    });
  }

  /**
   * 订阅记录。
   *
   * @param listener 记录监听者。
   * @returns 取消订阅函数。
   */
  onRecord(listener: (record: PiRecord) => void): () => void {
    this.recordListeners.add(listener);
    return () => this.recordListeners.delete(listener);
  }

  /**
   * 订阅退出。
   *
   * @param listener 退出监听者。
   * @returns 取消订阅函数。
   */
  onExit(listener: (info: ExitInfo) => void): () => void {
    this.exitListeners.add(listener);
    return () => this.exitListeners.delete(listener);
  }

  /**
   * 订阅 stderr 数据块。
   *
   * @param listener stderr 监听者。
   * @returns 取消订阅函数。
   */
  onStderr(listener: (chunk: string) => void): () => void {
    this.stderrListeners.add(listener);
    return () => this.stderrListeners.delete(listener);
  }

  /** 返回累积的 stderr 文本。 */
  getStderr(): string {
    return this.stderr;
  }

  /** 当前是否处于运行态。 */
  isRunning(): boolean {
    return this.running;
  }

  /**
   * 主动推一条记录（例如模拟服务端事件或迟到的响应）。
   *
   * @param record 记录对象。
   */
  push(record: PiRecord): void {
    this.emitRecord(record);
  }

  /**
   * 模拟进程崩溃退出。
   *
   * @param info 退出信息。
   */
  crash(info: ExitInfo = { code: 1, signal: null }): void {
    this.running = false;
    this.emitExit(info);
  }

  /**
   * 记录 stderr 并转发。
   *
   * @param chunk 数据块。
   */
  writeStderr(chunk: string): void {
    this.stderr = (this.stderr + chunk).slice(-64 * 1024);
    for (const listener of this.stderrListeners) listener(chunk);
  }

  /**
   * 分发一条记录。
   *
   * @param record 记录对象。
   */
  private emitRecord(record: PiRecord): void {
    for (const listener of this.recordListeners) listener(record);
  }

  /**
   * 分发退出。
   *
   * @param info 退出信息。
   */
  private emitExit(info: ExitInfo): void {
    for (const listener of this.exitListeners) listener(info);
  }
}
