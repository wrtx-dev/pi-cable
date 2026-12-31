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
import { tm } from "./i18n";
import type { PiService } from "./pi-service";

/**
 * 新建 / 复用后的保护窗口。
 *
 * `ensure` 返回与渲染层调用 `setActive` 之间隔着一次 IPC，这期间若发生空闲回收
 * （后台会话刚 `agent_settled`、或另一次 `setActive` 触发的回收），
 * 刚创建/刚点开的进程会被当场杀掉，界面拿到的就是一个已经死掉的 runtimeId。
 *
 * 因此新建与复用时给一个短保护窗口，**渲染层一 `setActive` 就解除**：
 * 解除之后由「活动运行时」这个身份本身保护它（回收永远跳过活动运行时），
 * 这样既能挡住启动 / 切换途中的误回收，又不会让空闲进程挂到保护期结束才被清理。
 */
const PIN_MS = 5_000;

/** 一个运行中的 Pi 子进程及其上下文。 */
interface RuntimeEntry {
  /** 运行时的稳定 id（`rt-1`）。 */
  id: string;
  /** 该进程的工作目录（绝对路径）。 */
  workspace: string;
  /** 当前加载的会话文件；新建未落盘时为 undefined。 */
  sessionFile?: string;
  /**
   * 「再开一个新会话」的去重令牌（未落盘时用于区分同 workspace 的多个新会话）。
   *
   * 必须跟着条目走：`reindex()` 会按当前状态重算会话键，
   * 少了它就会把 `<ws>#new#<token>` 退回成 `<ws>#new`，
   * 再点一次「新建会话」就变成复用旧进程（点了没反应）。
   */
  freshKey?: string;
  /** 底层服务：一对一持有子进程。 */
  service: PiService;
  /** 是否在生成中（由状态事件维护）。 */
  streaming: boolean;
  /** 是否有任务：生成中，或正在等扩展 UI 回答。 */
  busy: boolean;
  /** 会话显示名（侧边栏用）。 */
  title?: string;
  /** 是否正在进行 `start()`：启动期间不允许回收，否则会杀掉半个进程。 */
  starting: boolean;
  /** 保护窗口的截止时间戳（见 `PIN_MS`）：在此之前不允许空闲回收。 */
  pinnedUntil: number;
  /** 远程主机别名；本机时为 undefined。参与会话键与路径决议。 */
  host?: string;
  /** 远端 `pi` 的绝对路径（探测结果）。`reload` 重建进程时必须复用，否则远端 PATH 里找不到 pi。 */
  remotePiPath?: string;
  /** 远端启动时前置到 PATH 的目录（见 ssh-probe）。 */
  remotePathPrefix?: string;
}

/** 创建运行时所需的参数。 */
export interface EnsureRuntimeOptions {
  /** 目标 workspace 绝对路径。 */
  workspace: string;
  /** 要载入的会话文件；省略表示在该 workspace 新建会话。 */
  sessionFile?: string;
  /** 远程主机别名（`~/.ssh/config` 的 Host）；省略表示本机。 */
  host?: string;
  /** 追加到 pi 命令行的参数（如 `/trust` 的 `--approve`）。 */
  extraCliArgs?: string[];
  /** 远端 `pi` 的绝对路径（探测结果）；缺省时远端用裸 `pi`。 */
  remotePiPath?: string;
  /** 远端启动时前置到 PATH 的目录（让 nvm 装的 node 可见）。 */
  remotePathPrefix?: string;
  /**
   * 「再开一个新会话」的去重令牌。
   *
   * 没有它时，同一 workspace 的新会话共用一个 `<workspace>#new` 键，
   * 再点一次「新建会话」会**复用**那个还没发过消息的运行时，
   * 用户看到的是「点了没反应」。带上唯一令牌后每个新会话各自一个键；
   * 会话落盘后 `update()` 会把键改写成会话文件路径。
   */
  freshKey?: string;
}

/**
 * 启动函数：真正 spawn 子进程并返回初始快照。
 *
 * 由调用方注入（主进程负责拼会话目录、附加指令等启动参数），
 * 这样管理器不必知道任何 CLI 细节，测试里也能换成假实现。
 */
export type EnsureRuntimeOperation = (
  service: PiService,
  options: EnsureRuntimeOptions,
) => Promise<SessionState>;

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

  /**
   * 会话键 → 正在进行的启动。
   *
   * 同一会话被连点两次（双击、快速在会话间来回切）会并发调用 `ensure`：
   * 第二次若直接走「复用已有运行时」，会在进程还没启动完时调 `getState()`，
   * 拿到的是一条 `Pi 未运行` 的报错 —— 界面上表现为点不开会话。
   * 这里让它们共享同一次启动。
   */
  private readonly inflight = new Map<string, Promise<EnsureRuntimeResult>>();

  /**
   * 需要保活的运行时 id（打开的会话 tab，§7.16）。
   *
   * 列表内的运行时即使空闲也不回收；tab 关闭 / 结束运行时后由渲染层更新列表。
   */
  private readonly pinnedIds = new Set<string>();

  private nextId = 1;

  /**
   * 是否已执行「全部关闭」（应用退出）。
   *
   * 置位后 `ensure()` 一律拒绝：退出清理期间渲染层可能还有在途的
   * `runtime:ensure`（例如刚点完会话就按 Cmd+Q），若允许它继续走到 `create()`，
   * 就会在 `disposeAll()` 的快照之外新起一个 pi 子进程 —— 主进程退出后成为孤儿，
   * macOS 会据此提示「应用仍在后台运行」。只用于退出，不是临时的「重启」状态：
   * 设置页的「保存并重启」走的是逐个 `dispose(id)`，不调用 `disposeAll()`。
   */
  private disposed = false;

  /**
   * @param createService 创建 `PiService` 的工厂（注入以便测试）。
   * @param onStatus 任务状态变化回调（生成 / 等待扩展 UI 回答），用于侧边栏圆点。
   * @param onCreate 运行时创建后的回调，用来挂事件监听（此时 id 已就绪）。
   */
  constructor(
    private readonly createService: (workspace: string, host?: string) => PiService,
    private readonly onStatus: (runtimeId: string, busy: boolean) => void,
    /**
     * 运行时创建后（id 已分配、尚未启动）的回调。
     *
     * 用来挂事件监听：事件里必须带 runtimeId，所以得等 id 分配后再接。
     */
    private readonly onCreate?: (runtimeId: string, service: PiService) => void,
    /**
     * 运行时被摘除（无论显式关闭、空闲回收还是进程退出）后的回调。
     *
     * 用来清理**运行时之外的**附属资源（事件合帧器等）。集中在这里，
     * 而不是让每个调用点自己记得清 —— 早先只在两条路径上清了，
     * 另外两条（`agent_settled` 自动回收、进程退出）漏掉，合帧器与它的定时器
     * 就永久留在主进程里，多开会话时会一直累积。
     */
    private readonly onDispose?: (runtimeId: string) => void,
  ) {}

  /**
   * 运行时键：同一会话（或同一 workspace 下的新会话）只应存在一个进程。
   *
   * @param options 目标。
   * @returns 稳定的键。
   */
  private static keyOf(options: EnsureRuntimeOptions): string {
    const host = options.host?.trim();
    // 远端路径是 POSIX 绝对路径，直接用它本身：`resolve()` 在本机（尤其 Windows）
    // 会改写它，导致同一个远端会话算出两个键。
    const workspace = host ? options.workspace : normalize(resolve(options.workspace));
    const prefix = host ? `${host}|` : "";
    if (options.sessionFile) {
      const file = host ? options.sessionFile : normalize(resolve(options.sessionFile));
      return `${prefix}${file}`;
    }
    const base = `${prefix}${workspace}`;
    return options.freshKey ? `${base}#new#${options.freshKey}` : `${base}#new`;
  }

  /**
   * 重建某个运行时的会话键。
   *
   * 一个运行时在任一时刻只应对应**一个**键：有会话文件时是文件路径，
   * 没有（新建未落盘）时是 `<workspace>#new`（`freshKey` 存在时带上令牌）。早期版本只增不删，
   * 于是新建会话拿到文件后 `#new` 仍指向它、切换会话后旧路径也仍指向它 ——
   * 再 `ensure` 就会复用到「其实是另一个会话」的进程（实测能把消息发错会话）。
   *
   * @param entry 运行时条目。
   */
  private reindex(entry: RuntimeEntry): void {
    for (const [key, id] of this.byKey) if (id === entry.id) this.byKey.delete(key);
    this.byKey.set(
      RuntimeManager.keyOf({
        workspace: entry.workspace,
        sessionFile: entry.sessionFile,
        freshKey: entry.freshKey,
        host: entry.host,
      }),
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
      if (!entry.sessionFile) continue;
      // 远端路径不做 resolve：本机的路径规范化规则不适用于远端（见 keyOf）。
      const same = entry.host ? entry.sessionFile === ref : normalize(resolve(entry.sessionFile)) === target;
      if (same) return entry;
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
    start: EnsureRuntimeOperation,
  ): Promise<EnsureRuntimeResult> {
    if (this.disposed) throw new Error(tm("main.runtimeGone"));
    const key = RuntimeManager.keyOf(options);

    // ① 同一次会话已经有 ensure 在进行：复用它，绝不再起第二个进程。
    const inflight = this.inflight.get(key);
    if (inflight) return inflight;

    // 整个 ensure（复用 + 失败后重建）都在同一个 in-flight Promise 里：
    // 只保护「新建」会让并发的复用同时失败后各建一个进程（评审第 1 轮 #4）。
    const task = (async (): Promise<EnsureRuntimeResult> => {
      if (this.disposed) throw new Error(tm("main.runtimeGone"));
      // ② 复用已存在的运行时；它已经死了（进程刚退出）就摘掉重建。
      const existingId = this.byKey.get(key);
      const existing = existingId ? this.entries.get(existingId) : undefined;
      if (existing) {
        const reused = await this.reuse(existing);
        if (reused) return reused;
      }
      // 等待复用期间可能已经开始退出清理：不能再新建进程。
      if (this.disposed) throw new Error(tm("main.runtimeGone"));
      // ③ 新起一个进程。
      return this.create(key, options, start);
    })();

    this.inflight.set(key, task);
    try {
      return await task;
    } finally {
      // 只清理自己登记的那条：正常路径别人不会再覆盖；保留这层判断防未来改动。
      if (this.inflight.get(key) === task) this.inflight.delete(key);
    }
  }

  /**
   * 复用已有运行时：拉一次状态，顺便把「刚被认领」的保护窗口续上。
   *
   * 状态拉取失败说明这个进程其实已经不可用了（正在退出、启动未完成等）：
   * 把它从表里摘掉并返回 null，让调用方重建一个新的 —— 用户点开会话不该
   * 看到一条「Pi 未运行」然后什么也没有。
   *
   * @param entry 候选运行时。
   * @returns 运行时描述与状态；不可复用时为 null（已摘除）。
   */
  private async reuse(entry: RuntimeEntry): Promise<EnsureRuntimeResult | null> {
    this.pin(entry);
    let state: SessionState;
    try {
      state = await entry.service.getState();
    } catch {
      // 退出清理已经摘除它 / 已开始退出：不能走「复用失败就重建」，
      // 否则会在 disposeAll 之后重新 spawn 一个进程。
      if (this.disposed || !this.entries.has(entry.id)) {
        throw new Error(tm("main.runtimeGone"));
      }
      // 进程刚好自己死掉：摘掉死条目，由调用方重建一个新进程。
      await this.dispose(entry.id);
      return null;
    }
    // 等待 getState 期间运行时可能已被显式关闭 / disposeAll 摘除：
    // 不能把已摘除的 runtimeId 交回渲染层，也不应重新建一个新进程。
    if (this.disposed || !this.entries.has(entry.id)) {
      throw new Error(tm("main.runtimeGone"));
    }
    this.refreshFlags(entry, state.isStreaming);
    return { info: this.toInfo(entry), state };
  }

  /**
   * 真正创建并启动一个运行时。
   *
   * @param key 会话键（用于登记复用索引）。
   * @param options 目标。
   * @param start 启动函数。
   * @returns 运行时描述与状态。
   */
  private async create(
    key: string,
    options: EnsureRuntimeOptions,
    start: EnsureRuntimeOperation,
  ): Promise<EnsureRuntimeResult> {
    if (this.disposed) throw new Error(tm("main.runtimeGone"));
    const host = options.host?.trim() || undefined;
    const workspace = host ? options.workspace : normalize(resolve(options.workspace));
    const service = this.createService(workspace, host);
    const entry: RuntimeEntry = {
      id: `rt-${this.nextId++}`,
      workspace,
      host,
      remotePiPath: options.remotePiPath,
      remotePathPrefix: options.remotePathPrefix,
      sessionFile: options.sessionFile,
      freshKey: options.freshKey,
      service,
      streaming: false,
      busy: false,
      starting: true,
      pinnedUntil: Date.now() + PIN_MS,
    };
    this.entries.set(entry.id, entry);
    this.byKey.set(key, entry.id);
    this.onCreate?.(entry.id, service);

    try {
      const state = await start(service, options);
      // 启动期间整个运行时可能已被一并关闭（「保存并重启」/ 退出 / 显式的结束运行）：
      // 这时**不能**把它登记回索引，否则会把一个已经不存在的 runtimeId 交给渲染层，
      // 之后每条命令都只能报「运行时已结束」。
      if (this.disposed || !this.entries.has(entry.id)) {
        throw new Error(tm("main.runtimeGone"));
      }
      entry.sessionFile = state.sessionFile ?? entry.sessionFile;
      entry.starting = false;
      this.reindex(entry);
      this.refreshFlags(entry, state.isStreaming);
      entry.title = state.sessionName;
      return { info: this.toInfo(entry), state };
    } catch (error) {
      // 启动失败就别把半死的运行时留在表里。
      entry.starting = false;
      const disposed = await this.dispose(entry.id);
      // 条目可能已经被别人摘掉（那边也会 stop）；这里再兜一次，保证不留孤儿进程。
      if (!disposed) await service.stop().catch(() => undefined);
      throw error;
    }
  }

  /**
   * 给运行时续上保护窗口（被 `ensure` / `setActive` 认领时调用）。
   *
   * @param entry 运行时条目。
   */
  private pin(entry: RuntimeEntry): void {
    entry.pinnedUntil = Date.now() + PIN_MS;
  }

  /**
   * 渲染层已经认领了这个运行时（`setActive` 到达）：解除保护窗口。
   *
   * 从这一刻起它就是「活动运行时」，回收逻辑本身会跳过它；
   * 继续留着保护窗口只会让用户切走的空闲进程多活几秒。
   *
   * @param runtimeId 运行时 id。
   */
  acknowledge(runtimeId: string): void {
    const entry = this.entries.get(runtimeId);
    if (entry) entry.pinnedUntil = 0;
  }

  /**
   * 设置需要保活的运行时 id 集合（打开的会话 tab）。
   *
   * 只接受当前真实存在的 id（渲染层不可信）；不存在 / 非字符串被忽略。
   *
   * @param runtimeIds 完整保活列表。
   */
  setPinnedRuntimeIds(runtimeIds: readonly string[]): void {
    this.pinnedIds.clear();
    for (const id of runtimeIds) {
      if (typeof id === "string" && this.entries.has(id)) this.pinnedIds.add(id);
    }
  }

  /**
   * 某个运行时是否被 tab 保活。
   *
   * @param runtimeId 运行时 id。
   * @returns 在保活集合中时 true。
   */
  isPinned(runtimeId: string): boolean {
    return this.pinnedIds.has(runtimeId);
  }

  /**
   * 现在可以把这个运行时按「空闲」回收吗？
   *
   * 三个条件缺一不可（§7.12）：没有任务、不在启动中、不在被认领后的保护窗口里。
   *
   * @param runtimeId 运行时 id。
   * @returns 可以回收返回 true；不存在时返回 false。
   */
  canRecycle(runtimeId: string): boolean {
    const entry = this.entries.get(runtimeId);
    if (!entry) return false;
    // 打开的 tab 绑定运行时保活：切走不回收（§7.16），关闭 tab / 结束运行才释放。
    if (this.pinnedIds.has(runtimeId)) return false;
    if (entry.starting) return false;
    if (entry.streaming || entry.busy) return false;
    // `!command` 正在执行也算有任务（空闲会话切走时不能把它的 shell 一起回收杀）。
    if (entry.service.isBashRunning?.() === true) return false;
    return Date.now() >= entry.pinnedUntil;
  }

  /**
   * 重新计算并广播某个运行时的 `busy` 标记（例如 `!command` 开始 / 结束时）。
   *
   * 只有真的变化才通知，避免侧边栏圆点与 `runtime:info` 抖动。
   *
   * @param runtimeId 运行时 id。
   */
  refreshBusy(runtimeId: string): void {
    const entry = this.entries.get(runtimeId);
    if (!entry) return;
    const busy =
      entry.streaming ||
      entry.service.getPendingExtensionUi().length > 0 ||
      entry.service.isBashRunning?.() === true;
    if (busy === entry.busy) return;
    entry.busy = busy;
    this.onStatus(runtimeId, busy);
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
    // 远端 workspace 是 POSIX 路径：本机 resolve/normalize 会改写它
    //（尤其 Windows 会变成 C:\…），导致会话键与运行时查找错乱。
    entry.workspace = entry.host ? workspace : normalize(resolve(workspace));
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
    entry.busy =
      streaming ||
      entry.service.getPendingExtensionUi().length > 0 ||
      entry.service.isBashRunning?.() === true;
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
    this.pinnedIds.delete(entry.id);
    this.entries.delete(entry.id);
    for (const [key, id] of this.byKey) if (id === entry.id) this.byKey.delete(key);
    // 附属资源（合帧器及其定时器）必须在这里一次清干净：所有摘除路径都经过本方法。
    this.onDispose?.(entry.id);
    // 停止失败（进程已退出）不该让「关闭」在界面上变成红色报错：条目已经摘除，
    // 调用方的目的（释放这个运行时）已经达成。
    await entry.service.stop().catch(() => undefined);
    return true;
  }

  /**
   * 关闭全部运行时（应用退出、配置重启时用）。
   *
   * 并行停止而不是逐个 await：每个进程的优雅退出最多等 2s（`STOP_GRACE_MS`），
   * 开过五六个会话时串行会让「保存并重启」卡上十多秒。
   */
  async disposeAll(): Promise<void> {
    // 先置位再摘表：在途的 ensure / reuse 看到 disposed 后只会抛「运行时已结束」，
    // 不会走「复用失败就重建」分支再 spawn 一个新进程。
    this.disposed = true;
    const entries = [...this.entries.values()];
    this.entries.clear();
    this.byKey.clear();
    this.inflight.clear();
    this.pinnedIds.clear();
    await Promise.all(
      entries.map((entry) => {
        this.onDispose?.(entry.id);
        return entry.service.stop().catch(() => undefined);
      }),
    );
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
      /** 新的显示名；传 `null` 表示「没有名字」（例如刚 fork 出的会话）。 */
      title?: string | null;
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
    if (patch.title !== undefined) entry.title = patch.title ?? undefined;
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
      host: entry.host,
      title: entry.title,
      streaming: entry.streaming,
      busy: entry.busy,
    };
  }
}
