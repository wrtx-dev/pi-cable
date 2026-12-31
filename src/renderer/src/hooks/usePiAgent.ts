/**
 * 连接 Pi 后端的 React hook。
 *
 * 这是渲染进程访问 `window.piApi` 的唯一入口：
 * - 订阅会话事件并归并到聊天状态（归并逻辑在 `lib/chat-state.ts`）；
 * - 维护会话状态、模型列表、会话列表与 workspace 归属；
 * - 维护运行统计（上下文占用、累计 token、吞吐量，见 §7.9）；
 * - 暴露用户的全部操作（发送、中止、切换会话、切换模型、重启等）。
 *
 * 组件只消费这里返回的值与函数，不直接调用 `window.piApi`，
 * 这样 IPC 细节与事件时序都收敛在一处。
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { pickPreviousModel, pickPreviousValue } from "@renderer/lib/cycle";
import { shouldRefreshGitBranchAfterTool } from "@renderer/lib/git-branch-refresh";
import {
  isAlreadyProcessing,
  isExtensionCommandCannotBeQueued,
  readableIpcError,
} from "@renderer/lib/pi-errors";
import {
  getSessionSnapshot,
  sessionSnapshotKey,
  setSessionSnapshot,
} from "@renderer/lib/pi-snapshot-cache";
import type {
  BashResult,
  ExportResult,
  ForkTarget,
  SessionTreeView,
  HealthReport,
  ModelInfo,
  CompactSummary,
  PiCommandInfo,
  PiSessionEvent,
  SessionState,
  SessionStats,
  SessionSummary,
  TransportStatus,
  WorkspaceFileEntry,
} from "@shared/types";
import {
  type ChatState,
  type ToolRun,
  chatReducer,
  initialChatState,
} from "@renderer/lib/chat-state";
import { type QueuedMessages, emptyQueue } from "@renderer/lib/queue";
import {
  finalThroughput,
  idleThroughput,
  readDurationMs,
  startThroughput,
  updateThroughput,
  type ThroughputState,
} from "@renderer/lib/throughput";

/** `!command` 实时输出最多保留的尾部字符数（与主进程文本块裁剪上限一致）。 */
const BASH_LIVE_LIMIT = 64 * 1024;

/** 停止生成时等待 Pi `abort` 响应的上限（毫秒）；超时后本地先恢复空闲。 */
const STOP_ABORT_TIMEOUT_MS = 1_500;

/** `window` 上由 preload 注入的桥接对象。 */
declare global {
  interface Window {
    piApi: import("@shared/types").PiApi;
    runtimeApi: import("@shared/types").RuntimeApi;
  }
}

/** 分叉的结果（成功带原文 / 扩展取消 / 失败）。 */
export type ForkOutcome =
  | { status: "ok"; text: string }
  | { status: "cancelled" }
  | { status: "failed" };

/** 循环切换的方向。 */
export type CycleDirection = "forward" | "backward";

/** 模型循环的结果（把「没有可切换项」与「出错」分开）。 */
export type CycleModelResult =
  | { status: "ok"; model: { provider: string; id: string; name?: string } }
  | { status: "unavailable" | "error" | "no-runtime" | "busy" };

/** 思考等级循环的结果。 */
export type CycleLevelResult =
  | { status: "ok"; level: string }
  | { status: "unavailable" | "error" | "no-runtime" | "busy" };

/** hook 对外暴露的完整接口。 */
export interface PiAgentController {
  /** 子进程状态，用于标题栏与错误提示。 */
  status: TransportStatus;
  /** 预检结果；`ok: false` 时界面显示安装引导。 */
  health: HealthReport | null;
  /** 聊天状态：消息、工具执行、队列、流式标志。 */
  chat: ChatState;
  /** 当前会话状态（模型、思考等级、会话名等）。 */
  session: SessionState | null;
  /** 可用模型列表。 */
  models: ModelInfo[];
  /** 当前模型支持的思考等级。 */
  thinkingLevels: string[];
  /** 磁盘上的历史会话。 */
  sessions: SessionSummary[];
  /** 当前会话所属 workspace 的绝对路径；无法确定时为 undefined。 */
  workspace: string | undefined;
  /** 会话级统计；尚未读取到时为 null。 */
  stats: SessionStats | null;
  /** 实时/最终吞吐量（tok/s）；样本不足为 null。 */
  tokensPerSecond: number | null;
  /** 是否是首次加载（用于骨架屏）。 */
  booting: boolean;
  /** 正在载入历史会话（切换 session 的轻量提示）。 */
  loadingSession: boolean;
  /** 当前 `!command` 的实时输出（`bash_execution_update` 累加；结束后以最终结果为准）。 */
  bashLive: string;
  /** stderr 诊断文本尾部。 */
  stderrTail: string;
  /**
   * agent 的 `bash` 工具完成时递增（`tool_execution_end`）。
   *
   * App 依赖它即时刷新 Git 分支胶囊：agent 在回合中途 `git switch/checkout`
   * 后不用等整轮结束；远程按 command 文本过滤，避免每条 bash 都 ssh。
   */
  gitBranchRevision: number;

  /** 发送消息；运行中自动转为跟进消息。 */
  /** 可执行的斜杠命令（扩展 / prompt 模板 / 技能）。 */
  commands: PiCommandInfo[];
  /** 当前 workspace 的文件列表，供 `@` 补全。 */
  files: WorkspaceFileEntry[];
  /**
   * 重新拉取 workspace 文件列表（`@` 面板打开时强制刷新，看到新加入的文件）。
   *
   * @param force true 跳过主进程 5s 缓存强制重扫。
   */
  refreshFiles: (force?: boolean) => Promise<void>;
  /**
   * 导出当前会话（斜杠动作「导出会话」）。
   *
   * 保存对话框在主进程弹出，因此渲染层无法取消；结果区分成功 / 取消 / 失败。
   *
   * @returns 导出结果（路径 / 取消 / 可读原因）。
   */
  exportSession: () => Promise<ExportResult>;
  /**
   * 读取最后一条助手回复的纯文本（斜杠动作「复制最后回复」）。
   *
   * 走 RPC `get_last_assistant_text`（docs/rpc-commands.md），
   * 由 Pi 判断哪些回合算「有文本」，界面不自己从消息数组里挑。
   *
   * @returns 文本；没有可用文本时为 null。
   */
  readLastReply: () => Promise<string | null>;
  /**
   * 手动压缩上下文，返回压缩前后的估算。
   *
   * @param customInstructions 自定义压缩指令（可空）。
   */
  compact: (customInstructions?: string) => Promise<CompactSummary | null>;
  send: (text: string) => Promise<void>;
  /** 生成中插入一条引导（本轮工具调用结束后投递）。 */
  steer: (text: string) => Promise<void>;
  /** 生成中排队一条跟进（本轮结束后投递）。 */
  followUp: (text: string) => Promise<void>;
  /**
   * 清空两条队列，并把被清掉的文本返回给调用方（用于回填输入框）。
   *
   * 失败时返回 null（错误已写入横幅），调用方不能把失败当成「没有排队消息」。
   */
  clearQueue: () => Promise<QueuedMessages | null>;
  /**
   * 中止当前运行；先清空排队消息并返回给调用方恢复到输入框（TUI 同逻辑）。
   *
   * 清除失败时返回空队列；等待 abort 完成（或失败）后再把界面置为空闲，
   * 避免用户立刻发送时 Pi 仍处于运行态而拒绝 prompt。
   */
  stop: () => Promise<QueuedMessages>;
  /**
   * 取消正在等待的自动重试（`abort_retry`）。
   *
   * 只影响重试等待：不会中止整轮，也不会清空排队消息。
   */
  abortRetry: () => Promise<void>;
  /**
   * 直接执行一条 shell 命令（对齐 TUI 的 `!command`）。
   *
   * @param command 命令（已去掉 `!` 前缀）。
   * @returns 输出 / 退出码 / 中止与截断标记。
   */
  runBash: (command: string) => Promise<BashResult>;
  /**
   * 把一条已完成的 `!command` 结果追加到消息流（`bashExecution` entry）。
   *
   * 只能由当前活动运行时调用：dispatch 作用于本 hook 当前显示的会话。
   */
  appendBashExecution: (command: string, result: BashResult) => void;
  /** 中止正在运行的 bash。 */
  abortBash: () => Promise<void>;
  /** 新建会话。 */
  newSession: () => Promise<void>;
  /** 切换到指定会话文件。 */
  switchSession: (path: string) => Promise<void>;
  /**
   * 列出可分叉的历史用户消息（`get_fork_messages`）。
   *
   * 失败返回空数组：选择列表为空时界面提示「没有可分叉的消息」，
   * 不需要区分「没有」与「读失败」（错误已进横幅）。
   */
  getForkMessages: () => Promise<ForkTarget[]>;
  /**
   * 读取会话树（`get_tree`）。
   *
   * 只读：协议没有「移动 leaf」的命令。失败时返回空树（错误已进横幅）。
   */
  getTree: () => Promise<SessionTreeView>;
  /**
   * 从某条用户消息分叉（`fork`）。
   *
   * 分叉会新建会话文件并清空消息；返回被分叉的原文，供调用方预填输入框。
   *
   * @returns 成功（原文）/ 被扩展取消 / 失败。
   */
  forkFrom: (entryId: string) => Promise<ForkOutcome>;
  /**
   * 复制当前分支为新会话（`clone`）。
   *
   * @returns 成功 / 被扩展取消 / 失败（三者要分开：取消不是错误）。
   */
  cloneSession: () => Promise<"ok" | "cancelled" | "failed">;
  /** 重命名当前会话。 */
  /** 重命名当前会话；失败时返回 false（并写错误横幅）。 */
  renameSession: (name: string) => Promise<boolean>;
  /** 切换模型。 */
  setModel: (provider: string, modelId: string) => Promise<void>;
  /** 切换思考等级。 */
  setThinkingLevel: (level: string) => Promise<void>;
  /**
   * 循环切换模型（TUI Ctrl+P / Shift+Ctrl+P）。
   *
   * 正向交给 RPC `cycle_model`（顺序由 Pi 决定，含 scoped models）；
   * 反向没有对应 RPC，用「可用列表的前一项」+ `set_model` 实现。
   *
   * @param direction 方向。
   * @returns 判别式结果：切换成功（含展示名）/ 没有可切换项 / 出错。
   *   把「没有可切换项」与「出错」分开，界面才不会在请求失败时
   *   同时显示错误横幅与「没有其它可用模型」。
   */
  cycleModel: (direction: CycleDirection) => Promise<CycleModelResult>;
  /**
   * 循环切换思考等级（TUI Shift+Tab / Shift+Ctrl+Tab）。
   *
   * @param direction 方向。
   * @returns 判别式结果：新等级 / 没有其它等级 / 出错。
   */
  cycleThinkingLevel: (direction: CycleDirection) => Promise<CycleLevelResult>;
  /** 重新扫描会话列表。 */
  refreshSessions: () => Promise<void>;
  /** 重新读取会话统计（切换会话、压缩后）；返回最新值供缓存写入。 */
  refreshStats: () => Promise<SessionStats | null>;
  /** 清除错误提示。 */
  clearError: () => void;
  /** 读取工具执行状态，供工具卡片使用。 */
  getToolRun: (toolCallId: string) => ToolRun | undefined;
}

/**
 * 绑定一个运行时（一个 Pi 子进程），暴露它的状态与操作。
 *
 * 多运行时（§7.12）下，界面同一时刻只显示一个运行时，但**其他运行时继续在
 * 主进程里跑**；切回来时本 hook 会重新拉一次状态与消息，因此「切回即见」。
 *
 * @param runtimeId 运行时 id（由 `runtimeApi.ensure` 创建）。
 * @param remote 当前运行时是否远程（用于控制 Git 分支刷新的远程过滤）。
 * @param runtimeInfo 活动运行时描述（取 host / sessionFile 做快照缓存键，busy 判定离开时是否脏）。
 * @returns 控制器对象；组件通过它读取状态与触发操作。
 */
export function usePiAgent(
  runtimeId: string,
  remote = false,
  runtimeInfo?: { host?: string; sessionFile?: string; busy?: boolean; streaming?: boolean },
): PiAgentController {
  const [chat, dispatch] = useReducer(chatReducer, initialChatState);
  const [status, setStatus] = useState<TransportStatus>({ phase: "idle" });
  const [health, setHealth] = useState<HealthReport | null>(null);
  const [session, setSession] = useState<SessionState | null>(null);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [thinkingLevels, setThinkingLevels] = useState<string[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [stats, setStats] = useState<SessionStats | null>(null);
  const [commands, setCommands] = useState<PiCommandInfo[]>([]);
  const [files, setFiles] = useState<WorkspaceFileEntry[]>([]);
  /** 文件列表请求序号：旧请求晚到时不能覆盖新列表（例如启动加载 vs 打开 @ 强制刷新）。 */
  const filesRequestSeqRef = useRef(0);
  const [throughput, setThroughput] = useState<ThroughputState>(idleThroughput);
  const [booting, setBooting] = useState(true);
  /**
   * 是否已经完成过首次载入。
   *
   * `booting` 只用于「还没有任何内容可显示」的首屏；切会话时若再翻成 true，
   * App 会把整块聊天区换成「正在连接 Pi」占位 —— 用户看到的就是「窗口闪一下」（实测）。
   */
  const bootedRef = useRef(false);
  /** 正在载入历史会话（切换 session 的轻量提示，不卸载对话区）。 */
  const [loadingSession, setLoadingSession] = useState(false);
  /**
   * 当前 `!command` 的实时输出。
   *
   * 只保留尾部一段（与单个文本块裁剪上限一致）：Pi 的 `bash_execution_update`
   * 流的是全部输出，长命令（如 `!yes`）不能把渲染进程内存撑爆；最终结果仍以
   * `bash` 响应里的权威 `output` 为准。
   */
  const [bashLive, setBashLive] = useState("");
  const [stderrTail, setStderrTail] = useState("");
  /** agent 的 bash 工具完成计数：供 App 即时刷新 Git 分支（回合中途切分支也能更新）。 */
  const [gitBranchRevision, setGitBranchRevision] = useState(0);
  /** 进行中的 bash 工具命令文本（`tool_execution_start` 记、`end` 取并删，供远程过滤）。 */
  const bashCommandRef = useRef(new Map<string, unknown>());
  /**
   * 会话快照加载中：此时到达的 `!command` 结果先排队，等 `reset` 落地后再追加，
   * 否则会被随后返回的旧快照整体覆盖掉（切走再切回时容易撞上）。
   */
  const loadInFlightRef = useRef(false);
  const pendingBashResultsRef = useRef<Array<{ command: string; result: BashResult }>>([]);

  // 切换会话/运行时后丢弃上一条 `!command` 的实时输出（卡片状态按 runtimeId 保留在 App）。
  useEffect(() => {
    setBashLive("");
  }, [runtimeId]);

  /**
   * 是否有分叉 / 复制在途。
   *
   * 两者都不幂等（每次都新建会话文件），连点会并发两条 RPC 与两次整体回填。
   */
  const branchRef = useRef(false);

  /**
   * 是否有循环切换在途。
   *
   * 长按快捷键会按系统重复率连续触发；在途时直接忽略，
   * 否则多个 `get_state` 的响应会互相覆盖，界面停在中途某个模型上。
   */
  const cyclingRef = useRef(false);

  /** 最新会话状态的镜像，供事件回调读取（避免重建订阅）。 */
  const sessionRef = useRef<SessionState | null>(null);
  sessionRef.current = session;
  /** 最新界面状态镜像：运行时切换 cleanup 用它写会话快照缓存。 */
  const chatRef = useRef(chat);
  chatRef.current = chat;
  const statusRef = useRef(status);
  statusRef.current = status;
  const modelsRef = useRef(models);
  modelsRef.current = models;
  const thinkingLevelsRef = useRef(thinkingLevels);
  thinkingLevelsRef.current = thinkingLevels;
  const statsRef = useRef(stats);
  statsRef.current = stats;
  /** 已成功载入快照的运行时 id：layout cleanup 据此决定是否写缓存（防止半启动状态覆盖）。 */
  const loadedRuntimeRef = useRef<string | null>(null);
  /** 当前运行时是否 busy（用 effect 更新：runtimeId 变化时 cleanup 仍看到旧值）。 */
  const runtimeBusyRef = useRef(false);
  useEffect(() => {
    runtimeBusyRef.current = runtimeInfo?.busy === true;
  }, [runtimeId, runtimeInfo?.busy]);
  /** 当前 runtimeId 的镜像：丢弃跨运行时切换的迟到异步收尾。 */
  const runtimeIdRef = useRef(runtimeId);
  runtimeIdRef.current = runtimeId;

  /** 本轮运行的真实起点，用于 `durationMs` 缺失时兜底。 */
  const turnStartedAtRef = useRef<number | null>(null);
  /** 每次 `agent_start` 递增：用于丢弃迟到的 stop 收尾，避免误清随后开始的新轮。 */
  const runSeqRef = useRef(0);

  /**
   * 会话扫描的并发控制。
   *
   * 多运行时下，一个事件会同时触发几处刷新（`agent_settled` 自己刷一次、
   * 侧边栏看到 `busy` 熄灭又刷一次、切换运行时再刷一次）。
   * 并发对同一个会话目录扫描没有任何好处：主进程侧虽然按 mtime 跳过重解析，
   * 但每个文件的 `stat` 仍要跑，结果也要整份跨 IPC 克隆一遍。
   * 这里只允许一轮在跑，期间到来的请求记一个「脏」标记，结束后补扫一次。
   */
  const sessionsScanRef = useRef<Promise<void> | null>(null);
  /** 扫描期间又有新的请求（结束后需要补一轮）。 */
  const sessionsDirtyRef = useRef(false);

  /**
   * 重新扫描历史会话列表。
   *
   * 失败时保留旧列表：会话目录临时不可读不应清空侧边栏。
   */
  const refreshSessions = useCallback(async (): Promise<void> => {
    if (sessionsScanRef.current) {
      sessionsDirtyRef.current = true;
      return sessionsScanRef.current;
    }

    const scan = (async (): Promise<void> => {
      try {
        do {
          sessionsDirtyRef.current = false;
          try {
            setSessions(await window.piApi.listSessions());
          } catch {
            // 保持旧列表。
          }
        } while (sessionsDirtyRef.current);
      } finally {
        sessionsScanRef.current = null;
      }
    })();

    sessionsScanRef.current = scan;
    return scan;
  }, []);

  /**
   * 读取并同步会话统计（§7.9）。
   */
  const refreshStats = useCallback(async (): Promise<SessionStats | null> => {
    if (runtimeId === "") return null;
    try {
      const next = await window.runtimeApi.getSessionStats(runtimeId);
      setStats(next);
      return next;
    } catch {
      // 统计失败不影响主流程，保留上一次的值。
      return null;
    }
    // `runtimeId` 必须进依赖：少了它，闭包停在挂载时那个 id（启动瞬间是空串），
    // 于是 `if (runtimeId === "") return` 永远命中 —— 状态栏的 ctx / 缓存 / 累计 token
    // 一直是 `—` 与 `0 tokens`，而主进程明明返回了数据（实测踩到）。
  }, [runtimeId]);

  /**
   * 拉取斜杠命令与 workspace 文件列表（补全数据源）。
   *
   * 两者都随会话 / workspace 变化：技能与模板可能只在某个项目里存在，
   * 因此切换会话、切换 workspace 后都要重取。
   */
  const refreshFiles = useCallback(
    async (force = false): Promise<void> => {
      const seq = ++filesRequestSeqRef.current;
      const requestRuntimeId = runtimeId;
      if (runtimeId === "") {
        setFiles([]);
        return;
      }
      const nextFiles = await window.runtimeApi
        .listWorkspaceFiles(runtimeId, force)
        .catch(() => []);
      // 只接受最新一次请求且仍是同一运行时；旧运行时 / 旧扫描晚到不能污染新列表。
      if (
        seq === filesRequestSeqRef.current &&
        runtimeIdRef.current === requestRuntimeId
      ) {
        setFiles(nextFiles);
      }
    },
    [runtimeId],
  );

  const refreshPaletteSources = useCallback(async () => {
    if (runtimeId === "") return;
    const [nextCommands] = await Promise.all([
      window.runtimeApi.getCommands(runtimeId).catch(() => []),
      refreshFiles(false),
    ]);
    setCommands(nextCommands);
  }, [refreshFiles, runtimeId]);

  /**
   * 拉取一次会话状态并同步到界面。
   *
   * @returns 最新的会话状态。
   */
  const syncSessionState = useCallback(async () => {
    if (runtimeId === "") return null;
    const next = await window.runtimeApi.getState(runtimeId);
    setSession(next);
    return next;
  }, [runtimeId]);

  // ---- 离开运行时前同步写入快照缓存（layout cleanup 在新 runtime 绘制前执行，§7.16）----
  useLayoutEffect(() => {
    const leaveRuntimeId = runtimeId;
    const leaveHost = runtimeInfo?.host;
    const leaveSessionFile = runtimeInfo?.sessionFile;
    return () => {
      if (leaveRuntimeId === "" || loadedRuntimeRef.current !== leaveRuntimeId) return;
      loadedRuntimeRef.current = null;
      const latestSession = sessionRef.current;
      if (!latestSession) return;
      const file = latestSession.sessionFile ?? leaveSessionFile;
      const key = sessionSnapshotKey(leaveHost, file);
      // 未落盘新会话没有稳定会话标识，不写缓存（避免永久占用 LRU 槽位）。
      if (key === null) return;
      setSessionSnapshot(key, {
        messages: chatRef.current.entries.map((entry) => entry.message),
        state: latestSession,
        streaming: chatRef.current.streaming,
        compacting: chatRef.current.compacting,
        // 离开时仍有任务（生成 / 等扩展提问 / !command）或界面仍在流式：后台可能继续写，
        // 下次回来先用缓存上屏，但必须重新拉取消息。
        dirty: runtimeBusyRef.current || chatRef.current.streaming || chatRef.current.compacting,
        status: statusRef.current,
        models: modelsRef.current,
        thinkingLevels: thinkingLevelsRef.current,
        stats: statsRef.current,
      });
    };
    // 只在 runtimeId 变化时保存/切换；具体数据从 ref 读最新值。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtimeId]);

  // ---- 快照缓存：切换运行时先用缓存同步渲染，避免大会话切 tab 卡顿（§7.16）----
  useLayoutEffect(() => {
    if (runtimeId === "") return;
    const key = sessionSnapshotKey(runtimeInfo?.host, runtimeInfo?.sessionFile);
    if (key === null) return;
    const cached = getSessionSnapshot(key);
    if (!cached) return;
    // 在绘制前提交，避免先闪一帧上一个会话的消息。
    // 流式态用活动运行时的权威 streaming（缓存里的值可能是离开时的旧态：
    // 例如后台跑完后切回，若沿用旧 streaming=true，输入框会误走 steer）。
    dispatch({
      type: "reset",
      entries: cached.messages,
      streaming: runtimeInfo?.streaming === true,
      compacting: cached.compacting,
    });
    setStatus(cached.status);
    setSession(cached.state);
    setModels(cached.models);
    setThinkingLevels(cached.thinkingLevels);
    // 必须无条件设置：缓存 stats 为 null 时也要清掉上一个会话的统计，
    // 否则快速切到首次载入的会话会短暂显示上一个会话的数据。
    setStats(cached.stats);
    setThroughput(idleThroughput);
    turnStartedAtRef.current = null;
    // 仅在 runtimeId 变化时应用；缓存键变化（新会话落盘）由后续加载/清理处理。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtimeId]);

  // ---- 载入：运行时已由 App 确保存在，这里拉快照并校验缓存 ----
  useEffect(() => {
    const loadRuntimeId = runtimeId;
    const loadHost = runtimeInfo?.host;
    const initialSessionFile = runtimeInfo?.sessionFile;
    // 还没有活动运行时（启动瞬间 / 刚结束）：不请求任何会话级接口，
    // 同时把上一个运行时的残留状态清掉 —— 否则它的「生成中 / tok/s」会挂在状态栏上，
    // 明明进程已经没了（实测：杀掉最后一个 pi 进程后状态栏仍显示「生成中」）。
    if (runtimeId === "") {
      setBooting(false);
      dispatch({ type: "reset", entries: [] });
      setSession(null);
      setStatus({ phase: "idle" });
      setThroughput(idleThroughput);
      // 统计与选择器也要清：欢迎页（或「结束运行」后的空态）不该继续挂着
      // 刚关掉那个会话的 ctx 占用 / 缓存命中 / 累计 tokens，也不该留着它的模型列表。
      setStats(null);
      setModels([]);
      setThinkingLevels([]);
      setCommands([]);
      setFiles([]);
      turnStartedAtRef.current = null;
      return;
    }
    let cancelled = false;
    loadInFlightRef.current = true;
    pendingBashResultsRef.current = [];
    const loadKey = sessionSnapshotKey(loadHost, initialSessionFile);

    /**
     * 拉取该运行时的完整快照。
     *
     * 切换运行时（多会话并行时切回某个会话）也会走这条路径 ——
     * 期间后台可能已经生成了一大段内容，重新拉取就能「切回即见」。
     * 如果已有干净的快照缓存且主进程确认 `sessionFile` / `messageCount` 未变，
     * 则跳过 `getMessages`（大会话整段历史传输 + 重建 ChatView 是切 tab 卡顿的主要来源）。
     */
    const load = async (): Promise<void> => {
      const cachedAtStart = loadKey === null ? undefined : getSessionSnapshot(loadKey);
      // 没有缓存才先清旧统计；有缓存时保留缓存里的统计直到刷新完成，避免状态卡闪空。
      if (!cachedAtStart) setStats(null);
      try {
        const report = await window.piApi.health();
        if (cancelled) return;
        setHealth(report);

        const [currentStatus, state, nextModels, levels] = await Promise.all([
          window.runtimeApi.getStatus(loadRuntimeId).catch(() => ({ phase: "idle" }) as TransportStatus),
          window.runtimeApi.getState(loadRuntimeId),
          window.runtimeApi.getModels(loadRuntimeId),
          window.runtimeApi.getThinkingLevels(loadRuntimeId),
        ]);
        if (cancelled) return;

        const cached = loadKey === null ? undefined : getSessionSnapshot(loadKey);
        // 只有「离开时无任务、界面未在流式/压缩、状态未变」的干净缓存才能跳过
        // getMessages；其余（后台跑过 / 正在生成 / 刚 fork 等）必须重新拉取。
        const canReuseCached =
          cached !== undefined &&
          cached.dirty === false &&
          cached.streaming === false &&
          cached.compacting === false &&
          state.isStreaming !== true &&
          state.isCompacting !== true &&
          cached.state.sessionFile === state.sessionFile &&
          cached.state.messageCount === state.messageCount;
        let messages = canReuseCached ? cached.messages : null;
        if (!canReuseCached) {
          messages = await window.runtimeApi.getMessages(loadRuntimeId);
          if (cancelled) return;
          // 会话可能在后台还在跑（切回一个正在生成的会话）：运行态必须取自 get_state，
          // 否则 composer 会以为空闲、发送走 prompt，被 Pi 拒掉（§7.12）。
          dispatch({
            type: "reset",
            entries: messages,
            streaming: state.isStreaming,
            compacting: state.isCompacting === true,
          });
        }
        setStatus(currentStatus);
        setSession(state);
        setModels(nextModels);
        setThinkingLevels(levels);
        setThroughput(idleThroughput);
        turnStartedAtRef.current = null;
        loadedRuntimeRef.current = loadRuntimeId;

        // 加载期间完成的 `!command` 在 `reset` 之后按顺序补进新列表。
        const pendingBash = pendingBashResultsRef.current.splice(0);
        loadInFlightRef.current = false;
        for (const item of pendingBash) {
          dispatch({
            type: "appendBashExecution",
            command: item.command,
            result: item.result,
            timestamp: Date.now(),
          });
        }

        // 先刷统计再写缓存：避免把上一个会话的 statsRef 写进新会话的快照。
        const freshStats = await refreshStats();
        if (cancelled) return;
        if (loadKey !== null && state.sessionFile !== undefined) {
          setSessionSnapshot(loadKey, {
            messages: messages ?? cached?.messages ?? [],
            state,
            streaming: state.isStreaming,
            compacting: state.isCompacting === true,
            dirty: false,
            status: currentStatus,
            models: nextModels,
            thinkingLevels: levels,
            stats: freshStats,
          });
        }
        await Promise.all([refreshSessions(), refreshPaletteSources()]);
      } catch (error) {
        if (cancelled) return;
        setStatus({
          phase: "error",
          message: readableIpcError(error),
        });
      } finally {
        if (!cancelled) {
          loadInFlightRef.current = false;
          bootedRef.current = true;
          setBooting(false);
        }
      }
    };

    // 只在首屏置 booting：之后切换运行时保持现有内容，靠「载入中」轻提示过渡。
    if (!bootedRef.current) setBooting(true);
    void load();

    /*
     * 切换运行时 / 卸载时：
     * 1. 把旧的一轮异步结果丢弃（避免快速切 A→B 时 A 的响应覆盖 B）；
     * 2. 把离开时的界面快照写入缓存，供下次切回同步上屏。
     *
     * 只作废**渲染层状态**，不碰子进程：后台会话继续跑（§7.12）。
     */
    return () => {
      cancelled = true;
      loadInFlightRef.current = false;
      pendingBashResultsRef.current = [];
    };
  }, [refreshPaletteSources, refreshSessions, refreshStats, runtimeId]);

  // ---- 订阅：会话事件 / 状态 / stderr ----
  useEffect(() => {
    if (runtimeId === "") return;
    /**
     * 处理一个会话事件。
     *
     * 先交给归并器（纯函数），再处理需要额外同步到外层状态的部分。
     *
     * @param event 归一化后的事件。
     */
    const handleEvent = (event: PiSessionEvent): void => {
      // `at` 是重试倒计时的起算点：协议只给 delayMs，界面得自己知道「什么时候开始等」。
      dispatch({ type: "event", event, at: Date.now() });

      switch (event.type) {
        case "tool_execution_start": {
          // 记录 bash 命令原文：`tool_execution_end` 事件本身不带 args，
          // 远程需要靠这条文本判断是否值得为它起一次 ssh。
          if (event.toolName === "bash") {
            bashCommandRef.current.set(event.toolCallId, event.args?.command);
          }
          break;
        }

        case "tool_execution_end": {
          const command = bashCommandRef.current.get(event.toolCallId);
          bashCommandRef.current.delete(event.toolCallId);
          if (shouldRefreshGitBranchAfterTool({ toolName: event.toolName, command, remote })) {
            setGitBranchRevision((value) => value + 1);
          }
          break;
        }

        case "bash_execution_update": {
          if (event.delta === "") break;
          setBashLive((previous) => {
            const next = previous + event.delta;
            return next.length > BASH_LIVE_LIMIT ? next.slice(-BASH_LIVE_LIMIT) : next;
          });
          break;
        }

        case "message_start": {
          // 用户刚发出消息：会话文件被写入，侧边栏顺序应立刻反映这次活动。
          // 注意**切换会话不会触发这里**，所以列表不会因为点一下而重排（§7.7）。
          if (event.message.role === "user") void refreshSessions();
          // 每条助手消息重新计时：`usage.output` 是**本条消息**的累计值，
          // 若沿用整轮起点，中间夹着的工具执行时间会把速度算低（§7.9）。
          if (event.message.role === "assistant") {
            turnStartedAtRef.current = Date.now();
            setThroughput(startThroughput());
          }
          break;
        }

        case "agent_start": {
          runSeqRef.current += 1;
          // 记录真实起点，供 `durationMs` 缺失时计算吞吐。
          turnStartedAtRef.current = Date.now();
          setThroughput(startThroughput());
          break;
        }

        case "message_update": {
          // 只在有累计用量时更新，避免无谓的 setState。
          const output = event.usage?.output;
          if (typeof output === "number") {
            setThroughput((previous) => updateThroughput(previous, output));
          }
          break;
        }

        case "message_end": {
          // 用权威数据结案：优先 Pi 的 durationMs，回退到客户端计时。
          const message = event.message;
          if (message.role !== "assistant") break;

          const outputTokens = message.usage.output;
          const startedAt = turnStartedAtRef.current;

          /*
           * 只有**这条消息**的速度：耗时用客户端的
           * `message_start`(assistant) → 现在 的窗口，`startedAt` 在 message_start 里重置。
           * Pi 消息上的 `durationMs` 语义没有明确文档（可能包含工具执行），
           * 因此只当客户端计时不可用时才用它兜底。
           */
          const durationMs = readDurationMs(message);
          const measured = finalThroughput(
            outputTokens,
            startedAt ? Date.now() - startedAt : undefined,
            durationMs,
          );
          if (measured !== null) {
            setThroughput((previous) => ({ ...previous, tokensPerSecond: measured }));
          }
          break;
        }

        case "agent_settled": {
          turnStartedAtRef.current = null;
          // 收尾时同步真实状态与统计：模型可能运行中被切过，用量也刚更新。
          void syncSessionState().catch(() => undefined);
          void refreshSessions();
          void refreshStats();
          break;
        }

        case "compaction_end":
          // 压缩会显著改变上下文占用，必须重新取一次统计。
          void refreshStats();
          break;

        case "thinking_level_changed":
          setSession((previous) =>
            previous ? { ...previous, thinkingLevel: event.level } : previous,
          );
          break;

        case "session_info_changed":
          setSession((previous) =>
            previous ? { ...previous, sessionName: event.name } : previous,
          );
          void refreshSessions();
          break;

        default:
          break;
      }
    };

    // 只接收本运行时的事件：多会话并行时其它运行时的事件在这里被过滤掉。
    const unsubscribeEvent = window.runtimeApi.onEvent((event, id) => {
      if (id === runtimeId) handleEvent(event);
    });
    const unsubscribeStatus = window.runtimeApi.onStatus((next, id) => {
      if (id === runtimeId) setStatus(next);
    });
    const unsubscribeStderr = window.runtimeApi.onStderr((chunk, id) => {
      if (id !== runtimeId) return;
      // 只保留尾部，足够诊断又不至于无限增长。
      setStderrTail((previous) => (previous + chunk).slice(-8000));
    });

    return () => {
      unsubscribeEvent();
      unsubscribeStatus();
      unsubscribeStderr();
      bashCommandRef.current.clear();
    };
  }, [refreshSessions, refreshStats, remote, runtimeId, syncSessionState]);

  // ---- 操作 ----
  /**
   * 把错误放进 `lastError` 供横幅展示。
   *
   * `App` 的 `translateError` 只认「以 `error.` 开头」的稳定键，其余原样显示；
   * 而 `String(new Error("error.xxx"))` 会带上 `Error: ` 前缀，导致本地化失效、
   * 界面上出现 `Error: error.sentAsSteer` 这种半成品文案（实测）。这里统一剥掉前缀。
   *
   * @param error 错误对象或错误键。
   */
  const reportError = useCallback((error: unknown) => {
    // 剥掉 Electron 的 `Error invoking remote method '…':` 包装，只留真正的原因。
    const raw = readableIpcError(error).replace(/^Error:\s*/u, "");
    dispatch({
      type: "event",
      event: { type: "auto_retry_end", success: false, attempt: 0, finalError: raw },
    });
  }, []);

  const send = useCallback(
    async (text: string) => {
      // 只以 trim 判空；发送给 Pi 的原文保留前后空白/换行 —— 扩展命令与
      // prompt 模板的识别以第 0 列为准，trim 后再发给 Pi 会让 ` /goal-status`
      // 这类普通文本被误认成扩展命令（M110 独立评审）。
      if (runtimeId === "" || text.trim() === "") return;

      try {
        // 运行中必须显式声明排队语义（docs/rpc-commands.md#prompt），
        // 这里只处理「没在运行」的情况；生成中由 steer / followUp 负责。
        // 扩展命令例外：Composer 路由到 send 后走 prompt（Pi 先执行扩展命令再判流式）。
        await window.runtimeApi.prompt(runtimeId, text);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        // 兜底：本地以为空闲、Pi 其实还在跑（后台生成 / 事件丢失 / 刚切回会话）。
        // Pi 会明确拒掉这条 prompt，因此改投 steer 是安全的 —— 不会重复发送。
        // 正常路径不该走到这里：运行态已由 `get_state` 同步（见 switchSession / load）。
        if (isAlreadyProcessing(message)) {
          try {
            await window.runtimeApi.steer(runtimeId, text);
            dispatch({ type: "setRunState", streaming: true });
            reportError(new Error("error.sentAsSteer"));
            return;
          } catch {
            // 连 steer 都失败：退回原始错误，至少让用户看到真实原因。
          }
        }
        reportError(error);
      }
    },
    // `runtimeId` 必须在依赖里：少了它，切换会话后闭包仍指向旧运行时，
    // 消息会发给上一个会话（静态阅读看不出来，单测也覆盖不到）。
    [reportError, runtimeId],
  );

  /**
   * 生成中排队发送（steer / follow-up）。
   *
   * 兜底：如果命令列表没赶上扩展命令注册（或扩展刚卸载），Pi 对扩展命令的
   * 排队调用会返回 `Extension command ... cannot be queued`；此时改走无
   * `streamingBehavior` 的 `prompt` 重试（扩展命令在 Pi 侧先于流式检查执行，见 M110）。
   */
  const queueOrExecuteExtension = useCallback(
    async (text: string, error: unknown): Promise<void> => {
      const message = error instanceof Error ? error.message : String(error);
      if (isExtensionCommandCannotBeQueued(message)) {
        try {
          // 保留原文（不 trim）：只有原文确实以 `/命令` 开头时 Pi 才会执行扩展命令；
          // 前导空白 / 尾随换行属于普通文本，不应因 trim 回退而被当成扩展命令。
          await window.runtimeApi.prompt(runtimeId, text);
          return;
        } catch (retryError) {
          reportError(retryError);
          return;
        }
      }
      reportError(error);
    },
    [reportError, runtimeId],
  );

  const steer = useCallback(
    async (text: string) => {
      if (text.trim() === "") return;
      try {
        await window.runtimeApi.steer(runtimeId, text);
      } catch (error) {
        await queueOrExecuteExtension(text, error);
      }
    },
    [queueOrExecuteExtension, runtimeId],
  );

  const followUp = useCallback(
    async (text: string) => {
      if (text.trim() === "") return;
      try {
        await window.runtimeApi.followUp(runtimeId, text);
      } catch (error) {
        await queueOrExecuteExtension(text, error);
      }
    },
    [queueOrExecuteExtension, runtimeId],
  );

  const clearQueue = useCallback(async (): Promise<QueuedMessages | null> => {
    if (runtimeId === "") return null;
    try {
      // 主进程返回被清掉的文本（协议本身只回数组，顺序即投递顺序）。
      return await window.runtimeApi.clearQueue(runtimeId);
    } catch (error) {
      // 失败必须与「空队列」区分：返回 null，界面不弹「没有可恢复」成功提示。
      reportError(error);
      return null;
    }
  }, [reportError, runtimeId]);

  /**
   * 导出当前会话（HTML 或 JSONL，由保存对话框的扩展名决定）。
   */
  const exportSession = useCallback(async (): Promise<ExportResult> => {
    // 空串表示「没有活动运行时」：界面用固定文案，不把内部标记当错误显示。
    if (runtimeId === "") return { ok: false, error: "" };
    try {
      return await window.runtimeApi.exportSession(runtimeId);
    } catch (error) {
      return { ok: false, error: readableIpcError(error) };
    }
  }, [runtimeId]);

  /**
   * 读取最后一条助手回复的纯文本。
   *
   * 出错时不抛给界面，只写错误横幅：复制失败不应该阻断任何操作。
   * 没有活动运行时（`runtimeId === ""`）同样返回 null —— 这是有意的降级：
   * 调用方只需要知道「没有内容可复制」，不需要区分「没会话」与「没回复」。
   *
   * @returns 文本；没有可复制内容或读取失败时为 null。
   */
  const readLastReply = useCallback(async () => {
    if (runtimeId === "") return null;
    try {
      return await window.runtimeApi.getLastAssistantText(runtimeId);
    } catch (error) {
      reportError(error);
      return null;
    }
  }, [reportError, runtimeId]);

  /**
   * 手动压缩上下文（`compact`）。
   *
   * 压缩期间 Pi 会发 `compaction_start` / `compaction_end`，
   * 状态栏据此显示「压缩中」；结束后刷新统计（上下文占用会明显下降）。
   */
  const compact = useCallback(async (customInstructions?: string) => {
    if (runtimeId === "") return null;
    try {
      const summary = await window.runtimeApi.compact(runtimeId, customInstructions);
      await refreshStats();
      return summary;
    } catch (error) {
      const message = readableIpcError(error);
      // 「没什么可压缩」是常见且无害的结果（会话还短），
      // 用一条本地化提示代替原始 IPC 报错，免得用户以为出故障了。
      dispatch({
        type: "event",
        event: {
          type: "auto_retry_end",
          success: false,
          attempt: 0,
          finalError: /nothing to compact/i.test(message) ? "error.nothingToCompact" : message,
        },
      });
      return null;
    }
  }, [refreshStats, runtimeId]);

  const stop = useCallback(async (): Promise<QueuedMessages> => {
    if (runtimeId === "") return emptyQueue;
    // 在任何 await 之前记下当前轮次：清队列期间旧轮可能已结束并开始新轮，
    // 之后若拿新序号做比较，迟到的 markStopped 就会误清新轮。
    const runSeq = runSeqRef.current;
    let cleared: QueuedMessages = emptyQueue;
    try {
      // 先清队列再中止（docs/rpc-commands.md#clear_queue）：返回文本供编辑框恢复，
      // 与 TUI `restoreQueuedMessagesToEditor({ abort: true })` 一致。
      cleared = await window.runtimeApi.clearQueue(runtimeId);
    } catch {
      // 清队列失败（进程可能已退出）：仍继续 abort 与本地收尾，避免卡在生成态。
    }
    // 先等 abort 响应（失败不阻断本地收尾）：若立刻把界面置为空闲并恢复文本，
    // 用户马上发送会走 prompt，而 Pi 仍在运行，返回 Agent is already processing。
    // 给等待设上限：Pi 卡死时不能把队列恢复与本地空闲拖住 120s。
    // 清队列期间若旧轮已结束 / 切了运行时：迟到的 stop 不能再 abort、清态，
    // 也不能把旧会话的排队文本恢复到新输入框。
    if (runtimeIdRef.current !== runtimeId || runSeqRef.current !== runSeq) {
      return emptyQueue;
    }
    const abortPromise = window.runtimeApi.abort(runtimeId).catch(() => undefined);
    let timeout: number | null = null;
    await Promise.race([
      abortPromise,
      new Promise<void>((resolve) => {
        timeout = window.setTimeout(resolve, STOP_ABORT_TIMEOUT_MS);
      }),
    ]);
    if (timeout !== null) window.clearTimeout(timeout);
    // 若等待期间已开始新一轮（例如 agent_settled 先到、用户立即发送），
    // 迟到的 stop 收尾不能把新轮误标为已停止，也不能回填旧队列。
    if (runtimeIdRef.current !== runtimeId || runSeqRef.current !== runSeq) {
      return emptyQueue;
    }
    dispatch({ type: "markStopped" });
    turnStartedAtRef.current = null;
    void refreshStats();
    return cleared;
  }, [refreshStats, runtimeId]);

  /**
   * 直接执行 shell 命令（`!command`）。
   *
   * 与 `send` 不同：不经过模型，Pi 直接把输出记进会话上下文；
   * 界面把结果渲染成卡片（在 `App` 里维护）。
   */
  const runBash = useCallback(
    async (command: string): Promise<BashResult> => {
      if (runtimeId === "") {
        return { output: "", cancelled: false, truncated: false, error: "no-runtime" };
      }
      // 新命令开始：实时输出清零（上一条的尾部不能混进这条）。
      setBashLive("");
      try {
        return await window.runtimeApi.runBash(runtimeId, command);
      } catch (error) {
        // 失败必须与「命令以非零退出码结束」区分开：前者没有结果，后者是正常结果。
        return {
          output: "",
          cancelled: false,
          truncated: false,
          error: readableIpcError(error),
        };
      }
    },
    [reportError, runtimeId],
  );

  /**
   * 把已完成的 `!command` 追加为 `bashExecution` 消息条目。
   *
   * 卡片的短命 `BashCard` 只在运行中 / 失败时需要；正常结束后转成消息流条目，
   * 由 `MessageItem` 的 `BashBubble` 按历史会话同一形态渲染，后续消息排在后面。
   */
  const appendBashExecution = useCallback((command: string, result: BashResult): void => {
    if (result.error !== undefined) return;
    if (loadInFlightRef.current) {
      pendingBashResultsRef.current.push({ command, result });
      return;
    }
    dispatch({ type: "appendBashExecution", command, result, timestamp: Date.now() });
  }, []);

  const abortBash = useCallback(async () => {
    if (runtimeId === "") return;
    try {
      await window.runtimeApi.abortBash(runtimeId);
    } catch (error) {
      reportError(error);
    }
  }, [reportError, runtimeId]);

  const abortRetry = useCallback(async () => {
    if (runtimeId === "") return;
    try {
      await window.runtimeApi.abortRetry(runtimeId);
      // 本地先摘掉卡片：Pi 的 `auto_retry_end` 可能在下一轮重试时才到，
      // 这期间不该继续显示「N 秒后重试」。
      dispatch({ type: "clearRetry" });
    } catch (error) {
      reportError(error);
    }
  }, [reportError, runtimeId]);

  const getForkMessages = useCallback(async () => {
    if (runtimeId === "") return [];
    try {
      return await window.runtimeApi.getForkMessages(runtimeId);
    } catch (error) {
      reportError(error);
      return [];
    }
  }, [reportError, runtimeId]);

  /**
   * 分叉 / 复制之后重新载入会话。
   *
   * 两者都会**换掉会话文件**：消息可能完全不同（分叉是空会话、复制保留全部），
   * 因此必须整体回填，而不是仅追加一条。会话键的同步由主进程负责。
   */
  /**
   * 把分叉 / 复制相关的错误映射成可读文案。
   *
   * Pi 在会话尚未落盘时拒绝这两个操作，原文是英文。
   *
   * @param error 捕获到的异常。
   */
  const reportBranchError = useCallback(
    (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      reportError(/has not been saved yet/i.test(message) ? "error.sessionNotSaved" : message);
    },
    [reportError],
  );

  const reloadAfterBranch = useCallback(async () => {
    if (runtimeId === "") return;
    // 大会话的 clone 与切会话一样需要一次完整回填：给同样的「载入中」轻提示。
    setLoadingSession(true);
    try {
      const [messages, state, levels] = await Promise.all([
        window.runtimeApi.getMessages(runtimeId),
        window.runtimeApi.getState(runtimeId),
        window.runtimeApi.getThinkingLevels(runtimeId),
      ]);
      dispatch({
        type: "reset",
        entries: messages,
        streaming: state.isStreaming,
        compacting: state.isCompacting === true,
      });
      setSession(state);
      setThinkingLevels(levels);
      setThroughput(idleThroughput);
      turnStartedAtRef.current = null;
      // 列表 / 统计后台刷新：先让消息出来。
      void Promise.all([refreshSessions(), refreshStats(), refreshPaletteSources()]);
    } finally {
      setLoadingSession(false);
    }
  }, [refreshPaletteSources, refreshSessions, refreshStats, runtimeId]);

  const getTree = useCallback(async (): Promise<SessionTreeView> => {
    if (runtimeId === "") return { nodes: [], leafId: null };
    try {
      return await window.runtimeApi.getTree(runtimeId);
    } catch (error) {
      reportError(error);
      return { nodes: [], leafId: null };
    }
  }, [reportError, runtimeId]);

  const forkFrom = useCallback(
    async (entryId: string): Promise<ForkOutcome> => {
      if (runtimeId === "" || branchRef.current) return { status: "failed" };
      branchRef.current = true;
      try {
        const result = await window.runtimeApi.fork(runtimeId, entryId);
        if (result.cancelled) return { status: "cancelled" };
        await reloadAfterBranch();
        return { status: "ok", text: result.text };
      } catch (error) {
        // 分叉 / 复制要求会话已经落盘：新建但还没发过消息的会话会被 Pi 拒绝，
        // 换成可读提示，避免用户看到英文原文。
        reportBranchError(error);
        // 主进程可能已经改掉了 sessionFile：刷新列表，避免侧边栏与界面长期不一致。
        void refreshSessions();
        return { status: "failed" };
      } finally {
        branchRef.current = false;
      }
    },
    [refreshSessions, reloadAfterBranch, reportBranchError, runtimeId],
  );

  const cloneSession = useCallback(async (): Promise<"ok" | "cancelled" | "failed"> => {
    if (runtimeId === "" || branchRef.current) return "failed";
    branchRef.current = true;
    try {
      const result = await window.runtimeApi.clone(runtimeId);
      if (result.cancelled) return "cancelled";
      await reloadAfterBranch();
      return "ok";
    } catch (error) {
      reportBranchError(error);
      void refreshSessions();
      return "failed";
    } finally {
      branchRef.current = false;
    }
  }, [refreshSessions, reloadAfterBranch, reportBranchError, runtimeId]);

  const newSession = useCallback(async () => {
    if (runtimeId === "") return;
    const result = await window.runtimeApi.newSession(runtimeId);
    if (result.cancelled) return;
    dispatch({ type: "reset", entries: [] });
    setThroughput(idleThroughput);
    await syncSessionState();
    await Promise.all([refreshSessions(), refreshStats(), refreshPaletteSources()]);
  }, [refreshPaletteSources, refreshSessions, refreshStats, runtimeId, syncSessionState]);

  const switchSession = useCallback(
    async (path: string) => {
      if (runtimeId === "") return;
      // 载入大历史会话需要几百毫秒到数秒：给一个轻量提示，
      // 但**不卸载**对话区（否则会丢掉滚动位置，看起来更慢）。
      setLoadingSession(true);
      try {
        const result = await window.runtimeApi.switchSession(runtimeId, path);
        if (result.cancelled) return;

        // 切换后整体回填：历史消息与工具状态都从服务端重新推导。
        const messages = await window.runtimeApi.getMessages(runtimeId);
        // 先取状态再重置：会话可能仍在生成（多运行时下切走再切回很常见），
        // 这时候必须保持「生成中」，否则发送会走 prompt 并被拒。
        const nextState = await window.runtimeApi.getState(runtimeId);
        dispatch({
          type: "reset",
          entries: messages,
          streaming: nextState.isStreaming,
          compacting: nextState.isCompacting === true,
        });
        setSession(nextState);
        setThroughput(idleThroughput);
        turnStartedAtRef.current = null;
        setThinkingLevels(await window.runtimeApi.getThinkingLevels(runtimeId));
        // 列表 / 统计 / 补全数据源不阻塞：先让消息出来，再后台刷新。
        void Promise.all([refreshSessions(), refreshStats(), refreshPaletteSources()]);
      } finally {
        setLoadingSession(false);
      }
    },
    [refreshPaletteSources, refreshSessions, refreshStats, runtimeId],
  );

  const renameSession = useCallback(
    async (name: string): Promise<boolean> => {
      const trimmed = name.trim();
      if (!trimmed || runtimeId === "") return false;
      try {
        await window.runtimeApi.setSessionName(runtimeId, trimmed);
        setSession((previous) => (previous ? { ...previous, sessionName: trimmed } : previous));
        await refreshSessions();
        return true;
      } catch (error) {
        // 重命名失败（会话已换掉 / 进程退出）不该静默：走同一套错误横幅。
        reportError(error);
        return false;
      }
    },
    [refreshSessions, reportError, runtimeId],
  );

  const setModel = useCallback(
    async (provider: string, modelId: string) => {
      if (runtimeId === "") return;
      try {
        await window.runtimeApi.setModel(runtimeId, provider, modelId);
        // 换模型会改变可用的思考等级与上下文窗口，因此状态与统计一起刷新。
        const [nextState, levels] = await Promise.all([
          window.runtimeApi.getState(runtimeId),
          window.runtimeApi.getThinkingLevels(runtimeId),
        ]);
        setSession(nextState);
        setThinkingLevels(levels);
        // 上下文窗口随模型变化：不刷新统计的话状态卡的「占用/窗口」会用旧分母。
        void refreshStats();
      } catch (error) {
        // 切模型失败时下拉框会自己弹回旧值；不给提示用户只会以为「点不动」。
        reportError(error);
      }
    },
    [reportError, runtimeId],
  );

  const setThinkingLevel = useCallback(
    async (level: string) => {
      if (runtimeId === "") return;
      try {
        await window.runtimeApi.setThinkingLevel(runtimeId, level);
        setSession((previous) => (previous ? { ...previous, thinkingLevel: level } : previous));
      } catch (error) {
        reportError(error);
      }
    },
    [reportError, runtimeId],
  );

  /**
   * 循环切换模型。
   *
   * 正向走 RPC（Pi 决定顺序，含 scoped models）；反向在可用列表里取前一项再 `set_model`。
   * 两种方向都从 `get_state` 取权威结果，并刷新思考等级 —— `cycle_model` 会顺手
   * 调整思考等级（不同模型支持的范围不同）。
   *
   * 说明：反向切换不看 scoped models（RPC 没有暴露 scope 列表），
   * 只有正向严格遵循 Pi 的循环顺序。
   */
  const cycleModel = useCallback(
    async (direction: CycleDirection): Promise<CycleModelResult> => {
      if (runtimeId === "") return { status: "no-runtime" };
      // 长按会按系统重复率连发；一次只处理一个循环，避免多个响应互相覆盖。
      if (cyclingRef.current) return { status: "busy" };
      cyclingRef.current = true;
      try {
        if (direction === "forward") {
          const cycled = await window.runtimeApi.cycleModel(runtimeId);
          if (!cycled) return { status: "unavailable" };
        } else {
          const [available, currentState] = await Promise.all([
            window.runtimeApi.getModels(runtimeId),
            window.runtimeApi.getState(runtimeId),
          ]);
          const target = pickPreviousModel(available, currentState.model);
          if (!target) return { status: "unavailable" };
          await window.runtimeApi.setModel(runtimeId, target.provider, target.id);
        }

        // 状态以 Pi 为准（cycle_model 可能同时改思考等级）。
        const state = await window.runtimeApi.getState(runtimeId);
        setSession(state);
        setThinkingLevels(await window.runtimeApi.getThinkingLevels(runtimeId));

        const model = state.model;
        if (!model) return { status: "unavailable" };
        return { status: "ok", model: { provider: model.provider, id: model.id, name: model.name } };
      } catch (error) {
        reportError(error);
        return { status: "error" };
      } finally {
        cyclingRef.current = false;
      }
    },
    [reportError, runtimeId],
  );

  /**
   * 循环切换思考等级。
   *
   * 正向走 RPC（`cycle_thinking_level`）；反向在等级列表里取前一项再 `set_thinking_level`。
   * 反向必须重新读一次状态：连续按键时闭包里的 `session` 还是旧值，
   * 直接用它计算会「原地不动」（同一个等级被重复设置）。
   */
  const cycleThinking = useCallback(
    async (direction: CycleDirection): Promise<CycleLevelResult> => {
      if (runtimeId === "") return { status: "no-runtime" };
      if (cyclingRef.current) return { status: "busy" };
      cyclingRef.current = true;
      try {
        if (direction === "forward") {
          const level = await window.runtimeApi.cycleThinkingLevel(runtimeId);
          if (level === null) return { status: "unavailable" };
          setSession((previous) => (previous ? { ...previous, thinkingLevel: level } : previous));
          return { status: "ok", level };
        }

        const [levels, state] = await Promise.all([
          window.runtimeApi.getThinkingLevels(runtimeId),
          window.runtimeApi.getState(runtimeId),
        ]);
        const target = pickPreviousValue(levels, state.thinkingLevel);
        if (!target) return { status: "unavailable" };
        await window.runtimeApi.setThinkingLevel(runtimeId, target);
        setSession((previous) => (previous ? { ...previous, thinkingLevel: target } : previous));
        return { status: "ok", level: target };
      } catch (error) {
        reportError(error);
        return { status: "error" };
      } finally {
        cyclingRef.current = false;
      }
    },
    [reportError, runtimeId],
  );

  const clearError = useCallback(() => dispatch({ type: "clearError" }), []);

  const getToolRun = useCallback(
    (toolCallId: string) => chat.toolRuns[toolCallId],
    [chat.toolRuns],
  );

  /**
   * 当前会话所属 workspace。
   *
   * `get_state` 不返回 cwd，因此用会话文件路径在会话列表里反查；
   * 拿不到时回退到 system prompt 里的 `cwd` 段（在标题栏组件中处理）。
   */
  const workspace = useMemo(() => {
    const file = session?.sessionFile;
    if (!file) return undefined;
    return sessions.find((item) => item.path === file)?.cwd;
  }, [session?.sessionFile, sessions]);

  // 控制器对象本身做记忆化，避免每次渲染都给子组件新的引用。
  return useMemo<PiAgentController>(
    () => ({
      status,
      health,
      chat,
      session,
      models,
      thinkingLevels,
      sessions,
      workspace,
      stats,
      commands,
      files,
      refreshFiles,
      exportSession,
      readLastReply,
      compact,
      tokensPerSecond: throughput.tokensPerSecond,
      booting,
      loadingSession,
      bashLive,
      stderrTail,
      gitBranchRevision,
      send,
      steer,
      followUp,
      clearQueue,
      stop,
      runBash,
      appendBashExecution,
      abortBash,
      abortRetry,
      newSession,
      switchSession,
      getForkMessages,
      getTree,
      forkFrom,
      cloneSession,
      renameSession,
      setModel,
      setThinkingLevel,
      cycleModel,
      cycleThinkingLevel: cycleThinking,
      refreshSessions,

      refreshStats,
      clearError,
      getToolRun,
    }),
    [
      status,
      health,
      chat,
      session,
      models,
      thinkingLevels,
      sessions,
      workspace,
      stats,
      commands,
      files,
      refreshFiles,
      exportSession,
      readLastReply,
      compact,
      throughput.tokensPerSecond,
      booting,
      loadingSession,
      bashLive,
      stderrTail,
      gitBranchRevision,
      send,
      steer,
      followUp,
      clearQueue,
      stop,
      runBash,
      appendBashExecution,
      abortBash,
      abortRetry,
      newSession,
      switchSession,
      getForkMessages,
      getTree,
      forkFrom,
      cloneSession,
      renameSession,
      setModel,
      setThinkingLevel,
      cycleModel,
      cycleThinking,
      refreshSessions,
      refreshStats,
      clearError,
      getToolRun,
    ],
  );
}
