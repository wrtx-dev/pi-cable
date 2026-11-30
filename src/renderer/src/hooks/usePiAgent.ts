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

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type {
  HealthReport,
  ModelInfo,
  CompactSummary,
  PiCommandInfo,
  PiSessionEvent,
  SessionState,
  SessionStats,
  SessionSummary,
  StartResult,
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
  idleThroughput,
  readDurationMs,
  startThroughput,
  updateThroughput,
  type ThroughputState,
} from "@renderer/lib/throughput";

/** `window` 上由 preload 注入的桥接对象。 */
declare global {
  interface Window {
    piApi: import("@shared/types").PiApi;
  }
}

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
  /**
   * 需要用户先选一个项目（§7.10）：首次启动且没有可信的工作目录，
   * 或用户主动切换中的过渡态。
   */
  needsWorkspace: boolean;
  /** 正在切换 workspace（重启子进程期间禁用输入）。 */
  switching: boolean;
  /** 正在载入历史会话（切换 session 的轻量提示，不卸载对话区）。 */
  loadingSession: boolean;
  /** stderr 诊断文本尾部。 */
  stderrTail: string;

  /** 发送消息；运行中自动转为跟进消息。 */
  /** 可执行的斜杠命令（扩展 / prompt 模板 / 技能）。 */
  commands: PiCommandInfo[];
  /** 当前 workspace 的文件列表，供 `@` 补全。 */
  files: WorkspaceFileEntry[];
  /** 手动压缩上下文，返回压缩前后的估算。 */
  compact: () => Promise<CompactSummary | null>;
  send: (text: string) => Promise<void>;
  /** 生成中插入一条引导（本轮工具调用结束后投递）。 */
  steer: (text: string) => Promise<void>;
  /** 生成中排队一条跟进（本轮结束后投递）。 */
  followUp: (text: string) => Promise<void>;
  /** 清空两条队列，并把被清掉的文本返回给调用方（用于回填输入框）。 */
  clearQueue: () => Promise<QueuedMessages>;
  /** 中止当前运行，并丢弃排队消息。 */
  stop: () => Promise<void>;
  /** 新建会话。 */
  newSession: () => Promise<void>;
  /** 切换到指定会话文件。 */
  switchSession: (path: string) => Promise<void>;
  /** 重命名当前会话。 */
  renameSession: (name: string) => Promise<void>;
  /** 切换模型。 */
  setModel: (provider: string, modelId: string) => Promise<void>;
  /** 切换思考等级。 */
  setThinkingLevel: (level: string) => Promise<void>;
  /** 重新扫描会话列表。 */
  refreshSessions: () => Promise<void>;
  /** 重启 Pi 子进程（让后端类配置生效）。 */
  restart: () => Promise<void>;
  /**
   * 在指定 workspace 新建会话（§7.10）。
   * @param cwd 绝对路径；调用方应先经 `workspaceApi.resolve` 校验。
   */
  newSessionIn: (cwd: string) => Promise<void>;
  /** 重新读取会话统计（切换会话、压缩后）。 */
  refreshStats: () => Promise<void>;
  /** 清除错误提示。 */
  clearError: () => void;
  /** 读取工具执行状态，供工具卡片使用。 */
  getToolRun: (toolCallId: string) => ToolRun | undefined;
}

/**
 * 把一个 `start()` 结果应用到各项状态上。
 *
 * 启动与重启走同一条路径，避免两处逻辑分叉。
 *
 * @param result `start()` 或 `restart()` 的返回值。
 * @param apply 各状态的设置函数集合。
 */
async function applyStartResult(
  result: StartResult,
  apply: {
    resetChat: (messages: StartResult["messages"]) => void;
    setSession: (state: SessionState) => void;
    setModels: (models: ModelInfo[]) => void;
    setThinkingLevels: (levels: string[]) => void;
  },
): Promise<void> {
  apply.resetChat(result.messages);
  apply.setSession(result.state);
  apply.setModels(result.models);
  apply.setThinkingLevels(result.thinkingLevels);
}

/**
 * 建立并维护与 Pi 后端的连接。
 *
 * @returns 控制器对象；组件通过它读取状态与触发操作。
 */
export function usePiAgent(): PiAgentController {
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
  /**
   * 是否已经执行过启动序列。
   *
   * StrictMode 会双跑 effect，而启动会 spawn 子进程：不加这层守卫，
   * dev 下每次挂载都会先起一个再杀掉一个，留下多余会话文件。
   */
  const bootStartedRef = useRef(false);
  const [throughput, setThroughput] = useState<ThroughputState>(idleThroughput);
  const [booting, setBooting] = useState(true);
  const [needsWorkspace, setNeedsWorkspace] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [loadingSession, setLoadingSession] = useState(false);
  const [stderrTail, setStderrTail] = useState("");

  /** 最新会话状态的镜像，供事件回调读取（避免重建订阅）。 */
  const sessionRef = useRef<SessionState | null>(null);
  sessionRef.current = session;

  /** 本轮运行的真实起点，用于 `durationMs` 缺失时兜底。 */
  const turnStartedAtRef = useRef<number | null>(null);

  /**
   * 重新扫描历史会话列表。
   *
   * 失败时保留旧列表：会话目录临时不可读不应清空侧边栏。
   */
  const refreshSessions = useCallback(async () => {
    try {
      setSessions(await window.piApi.listSessions());
    } catch {
      // 保持旧列表。
    }
  }, []);

  /**
   * 读取并同步会话统计（§7.9）。
   */
  const refreshStats = useCallback(async () => {
    try {
      setStats(await window.piApi.getSessionStats());
    } catch {
      // 统计失败不影响主流程，保留上一次的值。
    }
  }, []);

  /**
   * 拉取斜杠命令与 workspace 文件列表（补全数据源）。
   *
   * 两者都随会话 / workspace 变化：技能与模板可能只在某个项目里存在，
   * 因此切换会话、切换 workspace 后都要重取。
   */
  const refreshPaletteSources = useCallback(async () => {
    const [nextCommands, nextFiles] = await Promise.all([
      window.piApi.getCommands().catch(() => []),
      window.piApi.listWorkspaceFiles().catch(() => []),
    ]);
    setCommands(nextCommands);
    setFiles(nextFiles);
  }, []);

  /**
   * 拉取一次会话状态并同步到界面。
   *
   * @returns 最新的会话状态。
   */
  const syncSessionState = useCallback(async () => {
    const next = await window.piApi.getState();
    setSession(next);
    return next;
  }, []);

  // ---- 启动：先预检，再启动（或复用）子进程 ----
  useEffect(() => {
    if (bootStartedRef.current) return;
    bootStartedRef.current = true;

    /**
     * 执行启动序列。
     *
     * 先做预检，让「未安装 pi」这类问题立刻可见，
     * 而不是让界面停在「启动中」。
     */
    const boot = async (): Promise<void> => {
      try {
        const report = await window.piApi.health();
        setHealth(report);

        if (!report.ok) {
          setBooting(false);
          return;
        }

        // 页面重载 / 热更新后 Pi 可能仍在运行：直接复用，避免重启丢掉当前会话。
        if (report.running) {
          await applyStartResult(
            {
              state: await window.piApi.getState(),
              messages: await window.piApi.getMessages(),
              models: await window.piApi.getModels(),
              thinkingLevels: await window.piApi.getThinkingLevels(),
            },
            {
              resetChat: (messages) => dispatch({ type: "reset", entries: messages }),
              setSession,
              setModels,
              setThinkingLevels,
            },
          );
          await Promise.all([refreshSessions(), refreshStats(), refreshPaletteSources()]);
          setBooting(false);
          return;
        }

        // §7.10：没有可信的工作目录时不自动启动 —— 宁可让用户选一次，
        // 也不要在 $HOME 或 / 里开会话，让 agent 的读写范围失控。
        if (report.workspace.path === null) {
          setNeedsWorkspace(true);
          // 引导页要展示「最近的项目」，因此即使不启动 Pi 也要扫一次会话目录。
          await refreshSessions();
          setBooting(false);
          return;
        }

        const result = await window.piApi.start();

        await applyStartResult(result, {
          resetChat: (messages) => dispatch({ type: "reset", entries: messages }),
          setSession,
          setModels,
          setThinkingLevels,
        });

        await Promise.all([refreshSessions(), refreshStats(), refreshPaletteSources()]);
      } catch (error) {
        setStatus({
          phase: "error",
          message: error instanceof Error ? error.message : String(error),
        });
      } finally {
        setBooting(false);
      }
    };

    void boot();

    // 刻意不在 unmount 时停止子进程：
    // - 应用退出由主进程的 `before-quit` 负责（否则会漏杀）；
    // - dev 的整页重载 / StrictMode 二次挂载会让 Pi 白白重启一次，丢掉当前会话。
  }, [refreshPaletteSources, refreshSessions, refreshStats]);

  // ---- 订阅：会话事件 / 状态 / stderr ----
  useEffect(() => {
    /**
     * 处理一个会话事件。
     *
     * 先交给归并器（纯函数），再处理需要额外同步到外层状态的部分。
     *
     * @param event 归一化后的事件。
     */
    const handleEvent = (event: PiSessionEvent): void => {
      dispatch({ type: "event", event });

      switch (event.type) {
        case "agent_start": {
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

          // Pi 记录的 durationMs 更准确，优先使用它。
          const durationMs = readDurationMs(message);
          if (durationMs !== undefined && durationMs >= 500 && outputTokens > 0) {
            setThroughput((previous) => ({
              ...previous,
              tokensPerSecond: Math.round((outputTokens / durationMs) * 1000),
            }));
            break;
          }

          if (startedAt) {
            const measured = updateThroughput(
              { ...idleThroughput, startedAt },
              outputTokens,
              Date.now(),
            ).tokensPerSecond;
            if (measured !== null) {
              setThroughput((previous) => ({ ...previous, tokensPerSecond: measured }));
            }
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

    const unsubscribeEvent = window.piApi.onSessionEvent(handleEvent);
    const unsubscribeStatus = window.piApi.onStatus(setStatus);
    const unsubscribeStderr = window.piApi.onStderr((chunk) => {
      // 只保留尾部，足够诊断又不至于无限增长。
      setStderrTail((previous) => (previous + chunk).slice(-8000));
    });

    return () => {
      unsubscribeEvent();
      unsubscribeStatus();
      unsubscribeStderr();
    };
  }, [refreshSessions, refreshStats, syncSessionState]);

  // ---- 操作 ----
  /**
   * 把一个失败转成界面可见的错误提示。
   *
   * @param error 捕获到的异常。
   */
  const reportError = useCallback((error: unknown) => {
    dispatch({
      type: "event",
      event: { type: "auto_retry_end", success: false, attempt: 0, finalError: String(error) },
    });
  }, []);

  const send = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      try {
        // 运行中必须显式声明排队语义（docs/rpc-commands.md#prompt），
        // 这里只处理「没在运行」的情况；生成中由 steer / followUp 负责。
        await window.piApi.prompt(trimmed);
      } catch (error) {
        reportError(error);
      }
    },
    [reportError],
  );

  const steer = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      try {
        await window.piApi.steer(trimmed);
      } catch (error) {
        reportError(error);
      }
    },
    [reportError],
  );

  const followUp = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      try {
        await window.piApi.followUp(trimmed);
      } catch (error) {
        reportError(error);
      }
    },
    [reportError],
  );

  const clearQueue = useCallback(async () => {
    try {
      // 主进程返回被清掉的文本（协议本身只回数组，顺序即投递顺序）。
      return await window.piApi.clearQueue();
    } catch (error) {
      reportError(error);
      return emptyQueue;
    }
  }, [reportError]);

  /**
   * 手动压缩上下文（`compact`）。
   *
   * 压缩期间 Pi 会发 `compaction_start` / `compaction_end`，
   * 状态栏据此显示「压缩中」；结束后刷新统计（上下文占用会明显下降）。
   */
  const compact = useCallback(async () => {
    try {
      const summary = await window.piApi.compact();
      await refreshStats();
      return summary;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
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
  }, [refreshStats]);

  const stop = useCallback(async () => {
    try {
      // 先清队列再中止：文档建议的顺序，
      // 使中止后不会立刻被排队消息继续驱动（docs/rpc-commands.md#clear_queue）。
      await window.piApi.clearQueue();
      await window.piApi.abort();
    } catch {
      // 中止失败通常意味着进程已退出，继续走本地状态收尾。
    } finally {
      dispatch({ type: "markStopped" });
      turnStartedAtRef.current = null;
      // 中止后用量已定稿，刷新一次统计。
      void refreshStats();
    }
  }, [refreshStats]);

  const newSession = useCallback(async () => {
    const result = await window.piApi.newSession();
    if (result.cancelled) return;
    dispatch({ type: "reset", entries: [] });
    setThroughput(idleThroughput);
    await syncSessionState();
    await Promise.all([refreshSessions(), refreshStats(), refreshPaletteSources()]);
  }, [refreshPaletteSources, refreshSessions, refreshStats, syncSessionState]);

  const switchSession = useCallback(
    async (path: string) => {
      // 载入大历史会话需要几百毫秒到数秒：给一个轻量提示，
      // 但**不卸载**对话区（否则会丢掉滚动位置，看起来更慢）。
      setLoadingSession(true);
      try {
        const result = await window.piApi.switchSession(path);
        if (result.cancelled) return;

        // 切换后整体回填：历史消息与工具状态都从服务端重新推导。
        const messages = await window.piApi.getMessages();
        dispatch({ type: "reset", entries: messages });
        setThroughput(idleThroughput);
        turnStartedAtRef.current = null;
        await syncSessionState();
        setThinkingLevels(await window.piApi.getThinkingLevels());
        // 列表 / 统计 / 补全数据源不阻塞：先让消息出来，再后台刷新。
        void Promise.all([refreshSessions(), refreshStats(), refreshPaletteSources()]);
      } finally {
        setLoadingSession(false);
      }
    },
    [refreshPaletteSources, refreshSessions, refreshStats, syncSessionState],
  );

  const renameSession = useCallback(
    async (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      await window.piApi.setSessionName(trimmed);
      setSession((previous) => (previous ? { ...previous, sessionName: trimmed } : previous));
      await refreshSessions();
    },
    [refreshSessions],
  );

  const setModel = useCallback(async (provider: string, modelId: string) => {
    await window.piApi.setModel(provider, modelId);
    // 换模型会改变可用的思考等级与上下文窗口，因此状态与统计一起刷新。
    const [nextState, levels] = await Promise.all([
      window.piApi.getState(),
      window.piApi.getThinkingLevels(),
    ]);
    setSession(nextState);
    setThinkingLevels(levels);
  }, []);

  const setThinkingLevel = useCallback(async (level: string) => {
    await window.piApi.setThinkingLevel(level);
    setSession((previous) => (previous ? { ...previous, thinkingLevel: level } : previous));
  }, []);

  /**
   * 重启子进程：让 `pi` 路径、会话目录、工作目录、附加系统指令生效。
   *
   * 重启必然新建一个子进程会话，因此会先记下当前会话文件，
   * 启动完成后切回去把对话内容恢复出来 —— 否则用户为了改一个设置
   * 就要丢失整段上下文。
   *
   * 但「工作目录变了」时不恢复：新会话落在新的 workspace 桶里，
   * 把旧会话切回来会让 Pi 的工作目录退回旧值，
   * 用户改 cwd 的意图就被静默抵消了。此时保持全新会话，
   * 旧会话仍能从侧边栏切回。
   */
  const restart = useCallback(async () => {
    // 必须在 stop 之前取：重启后这个字段就变成新会话的了。
    const previousFile = sessionRef.current?.sessionFile;

    const result = await window.piApi.restart();
    await applyStartResult(result, {
      resetChat: (messages) => dispatch({ type: "reset", entries: messages }),
      setSession,
      setModels,
      setThinkingLevels,
    });
    setThroughput(idleThroughput);
    turnStartedAtRef.current = null;

    // 会话文件位于 `<sessionDir>/<encoded-cwd>/<ts>.jsonl`，
    // 因此父目录相同即表示仍在同一个 workspace。
    const sameWorkspace =
      !!previousFile &&
      !!result.state.sessionFile &&
      parentDirectory(previousFile) === parentDirectory(result.state.sessionFile);

    if (previousFile && sameWorkspace) {
      // 切回原会话；被扩展取消时保留重启后的空会话，不强行覆盖。
      const switched = await window.piApi.switchSession(previousFile).catch(() => null);
      if (switched && !switched.cancelled) {
        const messages = await window.piApi.getMessages();
        dispatch({ type: "reset", entries: messages });
        setSession(await window.piApi.getState());
        setThinkingLevels(await window.piApi.getThinkingLevels());
      }
    }

    setHealth(await window.piApi.health());
    await Promise.all([refreshSessions(), refreshStats()]);
  }, [refreshSessions, refreshStats]);

  /**
   * 在指定 workspace 新建会话。
   *
   * 必须重启子进程（Pi 没有 set_cwd），因此这里负责过渡态：
   * 期间禁用输入，失败时把错误交给归并器展示。
   *
   * @param cwd 已校验的绝对路径。
   */
  const newSessionIn = useCallback(
    async (cwd: string) => {
      setSwitching(true);
      try {
        const result = await window.piApi.startInWorkspace(cwd);
        await applyStartResult(result, {
          resetChat: (messages) => dispatch({ type: "reset", entries: messages }),
          setSession,
          setModels,
          setThinkingLevels,
        });
        setThroughput(idleThroughput);
        turnStartedAtRef.current = null;
        setNeedsWorkspace(false);
        setHealth(await window.piApi.health());
        await Promise.all([refreshSessions(), refreshStats()]);
      } catch (error) {
        dispatch({
          type: "event",
          event: {
            type: "auto_retry_end",
            success: false,
            attempt: 0,
            finalError: error instanceof Error ? error.message : String(error),
          },
        });
      } finally {
        setSwitching(false);
      }
    },
    [refreshSessions, refreshStats],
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
      compact,
      tokensPerSecond: throughput.tokensPerSecond,
      booting,
      needsWorkspace,
      switching,
      loadingSession,
      stderrTail,
      send,
      steer,
      followUp,
      clearQueue,
      stop,
      newSession,
      switchSession,
      renameSession,
      setModel,
      setThinkingLevel,
      refreshSessions,
      restart,
      newSessionIn,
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
      compact,
      throughput.tokensPerSecond,
      booting,
      needsWorkspace,
      switching,
      stderrTail,
      send,
      steer,
      followUp,
      clearQueue,
      stop,
      newSession,
      switchSession,
      renameSession,
      setModel,
      setThinkingLevel,
      refreshSessions,
      restart,
      newSessionIn,
      refreshStats,
      clearError,
      getToolRun,
    ],
  );
}

/**
 * 取路径的父目录。
 *
 * 只在比较「会话文件是否属于同一个 workspace 桶」时使用，
 * 因此不需要处理 Windows 反斜杠之外的特殊情况。
 *
 * @param path 绝对路径。
 * @returns 父目录路径。
 */
function parentDirectory(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? path : path.slice(0, index);
}
