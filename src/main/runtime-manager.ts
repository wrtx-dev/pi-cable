/**
 * 多运行时管理（AGENTS.md §7.12）。
 *
 * Pi 的一个子进程只持有一个会话：`switch_session` 会把当前会话换掉，而不是并行。
 * 所以「多个 workspace / 多个会话同时跑」的唯一方式就是**每个会话一个子进程**。
 *
 * 这里的职责边界：
 * - 只管生命周期与路由（创建 / 查找 / 关闭 / 列举），不碰协议细节 —— 协议仍在 `PiService`；
 * - `PiService` 已经是「一个子进程 + 它的事件/请求/状态」的封装，直接复用，不改它的语义；
 * - 运行时的键是**会话文件路径**（新会话用 `workspace + "#new"`），因为同一 workspace
 *   下的两个会话也必须各占一个进程。
 */

import { normalize, resolve } from "node:path";
import type { RuntimeInfo, SessionState } from "../shared/types";
import type { PiService } from "./pi-service";

/** 一个运行中的 Pi 子进程及其上下文。 */
interface RuntimeEntry {
  /** 运行时的稳定 id（`rt-1`）。 */
  id: string;
  /** 该进程的工作目录（绝对路径）。 */
  workspace: string;
  /** 当前加载的会话文件；新建未落盘时为 undefined。 */
  sessionFile?: string;
  /** 底层服务：一对一持有子进程。 */
  service: PiService;
  /** 是否在生成中（由状态事件维护）。 */
  streaming: boolean;
  /** 是否有任务：生成中，或正在等扩展 UI 回答。 */
  busy: boolean;
  /** 会话显示名（侧边栏用）。 */
  title?: string;
}

/** 创建运行时所需的参数。 */
export interface EnsureRuntimeOptions {
  /** 目标 workspace 绝对路径。 */
  workspace: string;
  /** 要载入的会话文件；省略表示在该 workspace 新建会话。 */
  sessionFile?: string;
}

/** `ensure` 的结果。 */
export interface EnsureRuntimeResult {
  /** 运行时描述（给渲染层用）。 */
  info: RuntimeInfo;
  /** 该进程的初始快照。 */
  state: SessionState;
}

/**
 * 运行时管理器。
 *
 * 不做并发上限（用户明确要求）：需要时由界面的「结束运行」来释放。
 * 但**同一个会话不会起两个进程** —— 重复 `ensure` 会复用已有运行时。
 */
export class RuntimeManager {
  private readonly entries = new Map<string, RuntimeEntry>();

  /** 会话键 → 运行时 id（`ensure` 的复用依据）。 */
  private readonly byKey = new Map<string, string>();

  private nextId = 1;

  /**
   * @param createService 创建 `PiService` 的工厂（注入以便测试）。
   * @param onStatus 任务状态变化回调（生成 / 等待扩展 UI 回答），用于侧边栏圆点。
   * @param onCreate 运行时创建后的回调，用来挂事件监听（此时 id 已就绪）。
   */
  constructor(
    private readonly createService: (workspace: string) => PiService,
    private readonly onStatus: (runtimeId: string, busy: boolean) => void,
    /**
     * 运行时创建后（id 已分配、尚未启动）的回调。
     *
     * 用来挂事件监听：事件里必须带 runtimeId，所以得等 id 分配后再接。
     */
    private readonly onCreate?: (runtimeId: string, service: PiService) => void,
  ) {}

  /**
   * 运行时键：同一会话（或同一 workspace 下的新会话）只应存在一个进程。
   *
   * @param options 目标。
   * @returns 稳定的键。
   */
  private static keyOf(options: EnsureRuntimeOptions): string {
    const workspace = normalize(resolve(options.workspace));
    return options.sessionFile ? normalize(resolve(options.sessionFile)) : `${workspace}#new`;
  }

  /**
   * 重建某个运行时的会话键。
   *
   * 一个运行时在任一时刻只应对应**一个**键：有会话文件时是文件路径，
   * 没有（新建未落盘）时是 `<workspace>#new`。早期版本只增不删，
   * 于是新建会话拿到文件后 `#new` 仍指向它、切换会话后旧路径也仍指向它 ——
   * 再 `ensure` 就会复用到「其实是另一个会话」的进程（实测能把消息发错会话）。
   *
   * @param entry 运行时条目。
   */
  private reindex(entry: RuntimeEntry): void {
    for (const [key, id] of this.byKey) if (id === entry.id) this.byKey.delete(key);
    this.byKey.set(
      RuntimeManager.keyOf({ workspace: entry.workspace, sessionFile: entry.sessionFile }),
      entry.id,
    );
  }

  /**
   * 找一个已存在的运行时（按会话键或 id）。
   *
   * @param ref 运行时 id 或会话文件路径。
   * @returns 条目；不存在时 undefined。
   */
  private find(ref: string): RuntimeEntry | undefined {
    if (this.entries.has(ref)) return this.entries.get(ref);
    // 也允许用会话文件路径直接找（侧边栏按会话点击时方便）。
    const target = normalize(resolve(ref));
    for (const entry of this.entries.values()) {
      if (entry.sessionFile && normalize(resolve(entry.sessionFile)) === target) return entry;
    }
    return undefined;
  }

  /**
   * 确保某个会话有正在运行的进程；已有则直接复用。
   *
   * @param options 目标 workspace 与可选会话文件。
   * @param start 启动函数（由调用方提供，便于复用启动参数逻辑）。
   * @returns 运行时描述与当前状态。
   */
  async ensure(
    options: EnsureRuntimeOptions,
    start: (service: PiService, options: EnsureRuntimeOptions) => Promise<SessionState>,
    existingId?: string,
  ): Promise<EnsureRuntimeResult> {
    const existing = existingId ? this.entries.get(existingId) : undefined;
    if (existing) {
      const state = await existing.service.getState();
      this.refreshFlags(existing, state.isStreaming);
      return { info: this.toInfo(existing), state };
    }

    const key = RuntimeManager.keyOf(options);
    const existingIdByKey = this.byKey.get(key);
    const byKey = existingIdByKey ? this.entries.get(existingIdByKey) : undefined;
    if (byKey) {
      const state = await byKey.service.getState();
      this.refreshFlags(byKey, state.isStreaming);
      return { info: this.toInfo(byKey), state };
    }

    const workspace = normalize(resolve(options.workspace));
    const service = this.createService(workspace);
    const entry: RuntimeEntry = {
      id: `rt-${this.nextId++}`,
      workspace,
      sessionFile: options.sessionFile,
      service,
      streaming: false,
      busy: false,
    };
    this.entries.set(entry.id, entry);
    this.byKey.set(key, entry.id);
    this.onCreate?.(entry.id, service);
    // 会话文件也可能被按路径查到，这里同时登记（键用 id，查找走 find）。

    try {
      const state = await start(service, options);
      entry.sessionFile = state.sessionFile ?? entry.sessionFile;
      this.reindex(entry);
      this.refreshFlags(entry, state.isStreaming);
      entry.title = state.sessionName;
      return { info: this.toInfo(entry), state };
    } catch (error) {
      // 启动失败就别把半死的运行时留在表里。
      this.entries.delete(entry.id);
      this.byKey.delete(key);
      throw error;
    }
  }

  /**
   * 按 id 取运行时。
   *
   * @param runtimeId 运行时 id。
   * @returns 条目；不存在时 undefined。
   */
  get(runtimeId: string): RuntimeEntry | undefined {
    return this.find(runtimeId);
  }

  /**
   * 取单个运行时的描述（可直接送去 IPC —— 不含 `service` 这类不可克隆的字段）。
   *
   * @param runtimeId 运行时 id。
   * @returns 描述；不存在时 null。
   */
  info(runtimeId: string): RuntimeInfo | null {
    const entry = this.find(runtimeId);
    return entry ? this.toInfo(entry) : null;
  }

  /**
   * 列出全部运行时。
   *
   * @returns 按创建顺序排列的描述列表。
   */
  list(): RuntimeInfo[] {
    return [...this.entries.values()].map((entry) => this.toInfo(entry));
  }

  /**
   * 把运行时迁到另一个工作目录（`switch_session` 会带来别的 workspace 的会话）。
   *
   * @param runtimeId 运行时 id。
   * @param workspace 新的绝对路径。
   * @returns 迁过去了返回 true；运行时不存在返回 false。
   */
  moveTo(runtimeId: string, workspace: string): boolean {
    const entry = this.entries.get(runtimeId);
    if (!entry) return false;
    entry.workspace = normalize(resolve(workspace));
    this.reindex(entry);
    return true;
  }

  /**
   * 同步「生成中 / 有任务」两个标记。
   *
   * `busy` 由 `streaming` 与「是否有等待回答的扩展请求」共同决定（§7.12）。
   *
   * @param entry 运行时条目。
   * @param streaming 当前是否在生成。
   */
  private refreshFlags(entry: RuntimeEntry, streaming: boolean): void {
    entry.streaming = streaming;
    entry.busy = streaming || entry.service.getPendingExtensionUi().length > 0;
  }

  /**
   * 关闭一个运行时：先尝试优雅停止子进程，再从表中移除。
   *
   * @param runtimeId 运行时 id。
   * @returns 关闭成功时返回 true；不存在时 false。
   */
  async dispose(runtimeId: string): Promise<boolean> {
    const entry = this.find(runtimeId);
    if (!entry) return false;
    this.entries.delete(entry.id);
    for (const [key, id] of this.byKey) if (id === entry.id) this.byKey.delete(key);
    // 停止失败（进程已退出）不该让「关闭」在界面上变成红色报错：条目已经摘除，
    // 调用方的目的（释放这个运行时）已经达成。
    await entry.service.stop().catch(() => undefined);
    return true;
  }

  /**
   * 关闭全部运行时（应用退出、配置重启时用）。
   */
  async disposeAll(): Promise<void> {
    const entries = [...this.entries.values()];
    this.entries.clear();
    this.byKey.clear();
    await Promise.all(entries.map((entry) => entry.service.stop().catch(() => undefined)));
  }

  /**
   * 更新某个运行时的会话信息（切换会话 / 重命名 / 状态事件后调用）。
   *
   * @param runtimeId 运行时 id。
   * @param patch 需要更新的字段。
   */
  update(
    runtimeId: string,
    patch: {
      /** 新的会话文件；传 `null` 表示「回到新建未落盘状态」（`new_session` 之后）。 */
      sessionFile?: string | null;
      title?: string;
      streaming?: boolean;
      busy?: boolean;
    },
  ): void {
    const entry = this.entries.get(runtimeId);
    if (!entry) return;
    if (patch.sessionFile !== undefined) {
      entry.sessionFile = patch.sessionFile ?? undefined;
      // 键必须随会话一起搬：否则旧路径与 `#new` 都会指向这个进程。
      this.reindex(entry);
    }
    if (patch.title !== undefined) entry.title = patch.title;
    // 只有**真的变了**才推送：圆点点亮与熄灭都要推，否则界面会残留一个亮着的圆点
    // （早期版本只在 busy 为真时推送，熄灭事件被吞掉，实测踩到过）。
    const changed =
      (patch.streaming !== undefined && patch.streaming !== entry.streaming) ||
      (patch.busy !== undefined && patch.busy !== entry.busy);
    if (patch.streaming !== undefined) entry.streaming = patch.streaming;
    if (patch.busy !== undefined) entry.busy = patch.busy;
    if (changed) this.onStatus(runtimeId, entry.busy);
  }

  /**
   * 把内部条目转成共享类型。
   *
   * @param entry 内部条目。
   * @returns 序列化后的描述。
   */
  private toInfo(entry: RuntimeEntry): RuntimeInfo {
    return {
      id: entry.id,
      workspace: entry.workspace,
      sessionFile: entry.sessionFile,
      title: entry.title,
      streaming: entry.streaming,
      busy: entry.busy,
    };
  }
}
