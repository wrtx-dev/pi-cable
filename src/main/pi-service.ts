/**
 * 把 Pi RPC 协议转换成一个小型类型化 API 的高层服务。
 *
 * 职责按重要性排列：
 *
 * 1. **请求关联** —— 每条命令分配一个自增 `id`，匹配的 `response` 记录
 *    结算对应 Promise（docs/rpc.md "Correlate commands and responses"）。
 * 2. **归一化** —— 原始 stdout 记录被裁剪为渲染进程认识的 `PiSessionEvent` 联合类型，
 *    渲染进程因此完全不必感知协议细节的变化。
 * 3. **生命周期** —— 子进程按需启动，状态对外广播，崩溃时让在途请求失败而不是一直挂起。
 *
 * 本服务只依赖 `PiTransport`，从不接触 `child_process`，
 * 这正是后续 SSH 传输可以无缝替换的原因（AGENTS.md §4.2）。
 */

import type {
  AgentMessage,
  BashResult,
  AssistantMessage,
  AssistantStreamEvent,
  AppSettings,
  CompactionResult,
  CompactSummary,
  ExtensionUiDialogRequest,
  ExtensionUiRequest,
  ExtensionUiResponse,
  HealthReport,
  ImageContent,
  ModelInfo,
  PiCommandInfo,
  PiSessionEvent,
  PromptDisposition,
  QueuedDisposition,
  SessionState,
  SessionStats,
  SessionSummary,
  StartResult,
  SystemPromptView,
  Target,
  TextContent,
  ToolCall,
  ToolResultMessage,
  TransportStatus,
  PiRuntimeSettings,
  Usage,
  WorkspaceResolution,
  SessionTreeNode,
  SessionTreeView,
} from "../shared/types";
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { trimEventPayload, truncateForDisplay } from "./display-payload";
import { buildDisplayMessagesFromEntries } from "./session-history";
import type { ExitInfo, PiRecord, PiTransport } from "./pi-transport";
import { LocalProcessTransport } from "./pi-transport";
import { tm } from "./i18n";
import { createToolUpdateThrottle } from "./stream-throttle";
import { runPiVersion } from "./probe";
import { buildSystemPromptView, appendPromptPath, hasAppendPrompt } from "./system-prompt";
import { checkWritableTargetReal } from "./pi-agent-config";
import { resolveSessionDir } from "./session-dir";
import { resolveInitialWorkspace } from "./workspace";
import { normalize, resolve as resolvePath } from "node:path";
import type { SessionIndex } from "./session-index";

/** 一条等待 `response` 记录的待办命令。 */
interface PendingRequest {
  /** 命令名，用于错误信息中的上下文。 */
  command: string;
  /** 结算调用方的 Promise。 */
  resolve: (data: unknown) => void;
  /** 让调用方的 Promise 失败。 */
  reject: (error: Error) => void;
  /** 用于超时保护，避免遗留在 pending 表中。 */
  timer: NodeJS.Timeout;
}

/**
 * `pi --version` 探测结果的缓存时长。
 *
 * 版本号只在用户重装 / 升级 `pi` 时变化，30 秒足够覆盖「切会话期间连问两次 +
 * 来回切几次」的场景，又不会让刚装好的用户等太久（设置页「检测」另有实时通道）。
 */
const HEALTH_PROBE_TTL_MS = 30_000;

/** 单条命令等待响应的最长时间，超时后失败。 */
const REQUEST_TIMEOUT_MS = 120_000;

/**
 * 导出的超时。
 *
 * 超大会话（含图片与长工具输出）生成单文件 HTML 可能远超普通命令的 120s，
 * 但这又是纯本地操作，不需要 `compact` 那样的 30 分钟档。
 */
const EXPORT_TIMEOUT_MS = 300_000;

/**
 * 直接执行 shell 命令的超时。
 *
 * `!npm install` / `!cargo build` 这类命令超过两分钟很常见；沿用普通命令的
 * 120s 会让界面显示「失败」而命令其实还在跑。与 `prompt` 同档（30 分钟）。
 */
const BASH_TIMEOUT_MS = 30 * 60_000;

/**
 * `prompt` 的专用超时。
 *
 * 为什么不一样：扩展命令（`/mycommand`）的响应要等**处理函数结束**才发出
 * （`data.disposition === "handled"`），而处理函数常常在等用户回答
 * `extension_ui_request` 对话框 —— 那是人为耗时，不能按 2 分钟判失败。
 * 给一个上限只是为了避免真挂死时永久占着 pending 表。
 */
const PROMPT_TIMEOUT_MS = 30 * 60_000;

/**
 * `compact` 的专用超时。
 *
 * 压缩要调一次模型把历史写成摘要，长会话（几十万 token）实测能跑到 2 分钟以上，
 * 按默认 120s 判失败会把「正在压缩」直接变成 `compact 在 120000ms 后超时` 的报错，
 * 而 Pi 那边其实还在跑。与 `prompt` 同档：给上限只为避免真挂死时占着 pending 表。
 */
const COMPACT_TIMEOUT_MS = 30 * 60_000;

/** 子进程在请求在途时消失所抛出的错误。 */
class TransportGoneError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TransportGoneError";
  }
}

/** 单条 RPC 请求在限定时间内没有响应所抛出的错误。 */
class RequestTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RequestTimeoutError";
  }
}

/**
 * 判断错误是否只是「Pi 版本不支持 get_entries」。
 *
 * 只认命令响应明确拒绝（`rejectedCommand === "get_entries"`）且：
 * - 错误原文以 `Unknown command` 开头（旧版 RPC 对未知命令的固定文案）；
 * - 或响应完全缺少 `error` 字段（极旧版 success:false 形状）。
 * 其它 unsupported / 权限 / 解析错误都视为真实失败，不能静默降级丢历史。
 *
 * @param error 捕获到的错误。
 * @returns 可以安全退回 `get_messages` 时 true。
 */
function isUnsupportedEntriesError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const tagged = error as Error & {
    rejectedCommand?: string;
    rejectedErrorText?: string;
  };
  if (tagged.rejectedCommand !== "get_entries") return false;
  if (tagged.rejectedErrorText === "") return true;
  return /^unknown command\b/i.test(tagged.rejectedErrorText ?? error.message);
}

/**
 * 持有一个 Pi RPC 子进程，并对外暴露类型化操作。
 *
 * 通过监听者集合对外广播：
 * - `PiSessionEvent` 形式的会话事件；
 * - `TransportStatus` 状态变化；
 * - stderr 诊断文本。
 */
export class PiService {
  /** 传输层工厂，可注入以便测试，也为将来的 SSH 支持留出替换点。 */
  private readonly createTransport: () => PiTransport;

  /** 当前活动的传输层；停止后为 null。 */
  private transport: PiTransport | null = null;

  /**
   * 当前子进程实际使用的 workspace（§7.10）。
   *
   * 为什么单独记：`start()` 允许临时覆盖 cwd（不写配置），此时
   * 从配置推导出的 workspace 与真实运行目录不一致。
   * 运行中报告状态必须以这个字段为准。
   */
  private activeWorkspace: WorkspaceResolution | null = null;

  /**
   * 自动重试开关的本地镜像。
   *
   * 原因：Pi 的 `get_state` 只回报 `autoCompactionEnabled`，**不回报重试开关**。
   * 若完全依赖 `get_state`，界面上这个开关会永远显示「开」。
   * 因此这里记住本进程设过的值，并入运行时视图（§19.2 第一层）。
   */
  private autoRetryEnabled = true;

  /** 在途命令，按请求 id 索引。 */
  private readonly pending = new Map<string, PendingRequest>();

  /** 生成请求 id 的自增计数器。 */
  private nextRequestId = 1;

  /** 当前状态；会回放给新订阅者，确保它们不会错过状态。 */
  private status: TransportStatus = { phase: "idle" };

  /** 当前传输层各个监听器的解绑函数。 */
  private detachers: Array<() => void> = [];

  /** 正在运行的 `!command` 数量（`runBash` 通过 RPC 等待响应期间 > 0）。 */
  private bashRunning = 0;

  /**
   * 启动代际计数：`stop()` 会递增它，使所有在途的 `start()` 立刻失效。
   *
   * 为什么必须有：`start()` 在 spawn 之前要等文件 stat / 配置目录校验（多个 await）。
   * 退出清理正好发生在这些 await 之间时，`stop()` 看到 `transport === null`
   * 会直接返回；随后 `start()` 继续执行并 spawn 出一个没人管的 pi 子进程 ——
   * 主进程退出后它成为孤儿，macOS 会据此提示「应用仍在后台运行」。
   * 每个 await 之后检查代际，失效就抛 `TransportGoneError`，绝不 spawn。
   */
  private startGeneration = 0;

  /**
   * `pi --version` 探测结果缓存（见 `health()`）。
   *
   * 键是「可执行路径 + 会话目录」：只有这两者变化才需要重新跑一次探测。
   */
  private versionProbe?: { key: string; at: number; report: HealthReport };

  /** 会话事件监听者。 */
  private readonly eventListeners = new Set<(event: PiSessionEvent) => void>();

  /** 状态监听者。 */
  private readonly statusListeners = new Set<(status: TransportStatus) => void>();

  /** stderr 监听者。 */
  private readonly stderrListeners = new Set<(chunk: string) => void>();

  /** 扩展 UI 请求监听者（docs/rpc-extension-ui.md）。 */
  private readonly extensionUiListeners = new Set<(request: ExtensionUiRequest) => void>();

  /**
   * 仍在等待回答的对话框请求，按到达顺序保存。
   *
   * 保留它的两个理由：
   * 1. 渲染层重载（dev HMR、窗口刷新）时能用 `getPendingExtensionUi()` 补回弹窗；
   * 2. 回答时要校验 id 是否真的在等待，避免把过期响应喂给 Pi。
   */
  private readonly pendingExtensionUi = new Map<string, ExtensionUiDialogRequest>();

  /**
   * 工具输出中间快照的节流器（每 100ms 最多转发一条）。
   *
   * 实现在 `stream-throttle.ts`，这里只创建一次并在每次 `start()` 时注入 transport。
   * 每个 `PiService` 实例对应一个子进程，因此状态天然按运行时隔离。
   */
  private readonly acceptLine = createToolUpdateThrottle();

  /**
   * @param sessionIndex 用于列出已持久化会话的扫描器。
   * @param readSettings 读取当前配置（启动参数与默认模型都来自它）。
   * @param userDataDir 用于定位附加系统指令文件（§7.8）。
   * @param createTransport 传输层工厂。默认启动本地子进程；
   *   将来的 SSH 版本在这里注入 SSH 传输层即可。
   */
  constructor(
    private readonly sessionIndex: SessionIndex,
    private readonly readSettings: () => AppSettings,
    private readonly userDataDir: string,
    createTransport: () => PiTransport = () => new LocalProcessTransport(),
  ) {
    this.createTransport = createTransport;
  }

  // -------------------------------------------------------------------------
  // 生命周期
  // -------------------------------------------------------------------------

  /**
   * 启动子进程，并返回渲染进程所需的初始快照。
   *
   * 运行参数全部来自配置（§9.2）：可执行路径、工作目录、附加系统指令。
   * 把 `get_state`、`getMessages()`（`get_entries` 重建完整历史）、`get_available_models`、
   * `get_available_thinking_levels` 四个请求合并，使首屏只需一轮往返。
   *
   * @param options.cwd 临时覆盖工作目录（§7.10）。不写配置，仅本次启动生效。
   * @returns 用户在输入任何内容之前的界面所需全部数据。
   * @throws 进程无法启动或初始快照获取失败时抛出。
   */
  async start(
    options: {
      cwd?: string;
      host?: string;
      remotePiPath?: string;
      remotePathPrefix?: string;
      /** 追加到命令行的参数（`/trust` 的 `--approve`）。 */
      extraCliArgs?: string[];
    } = {},
  ): Promise<StartResult> {
    // 先取代际、再停旧进程：本方法自己触发的停止走 stopCurrent()，不会把自己作废；
    // 但若这个 await 期间有外部 stop()（退出清理），代际会被递增，
    // 下面的检查会发现并立刻放弃，绝不 spawn。
    const generation = ++this.startGeneration;
    await this.stopCurrent();
    this.assertStartCurrent(generation);

    this.setStatus({ phase: "starting" });

    const settings = this.readSettings();

    // 远程主机：本机的文件与路径一律不参与（附加指令是本地 userData 文件，
    // 远端看不到它；传本地路径只会让远端 Pi 去找一个不存在的文件）。
    const host = options.host?.trim() || undefined;

    // 附加指令只在文件存在时追加。`--append-system-prompt` 的语义是
    // 「文本或已存在的文件」，文件缺失时传路径可能被当成字面文本。
    const extraArgs = host ? [] : (await this.appendPromptArgs()).slice();
    this.assertStartCurrent(generation);
    // 调用方追加的参数（`--approve` 等）：本地与远端都要带上。
    extraArgs.push(...(options.extraCliArgs ?? []));

    // 工作目录决议（§7.10）：
    // 1. 显式覆盖（切换 workspace，不写配置）；
    // 2. 否则走统一决议（config.cwd → lastWorkspace → 进程 cwd）。
    // 这里**必须**与 health() 用同一套决议，否则会出现
    // 「界面显示项目 A、Pi 实际跑在目录 B」的错位。
    const override = options.cwd?.trim();
    const resolved = resolveInitialWorkspace(settings);
    const effectiveCwd = override || resolved.path || undefined;
    const target: Target = host
      ? { kind: "ssh", host, cwd: effectiveCwd }
      : { kind: "local", cwd: effectiveCwd };

    // §0.1 第 3 条：workspace 不能是 Pi 的配置目录（否则 Pi 与 bash 工具会在里面写东西）。
    // 注意这里是**用户可能手填**的 `config.cwd`，与渲染层传来的 workspace 走同一套校验。
    // 远程不做这项校验：它保护的是**本机**的 Pi 配置目录，远端路径在这里无从 realpath。
    if (!host && effectiveCwd !== undefined) {
      const cwdGuard = await checkWritableTargetReal(effectiveCwd);
      this.assertStartCurrent(generation);
      if (cwdGuard) {
        this.setStatus({ phase: "error", message: cwdGuard });
        throw new Error(cwdGuard);
      }
    }

    // 会话目录必须传给 Pi。否则界面里配置的「会话目录」只影响本应用的列表扫描，
    // Pi 仍把会话写到它自己的默认目录 —— 列表与真实落盘位置对不上（§7.6、§9.1）。
    // 只读 `settings.backend.sessionDir`：主进程的 `settingsView` 已把环境变量并入、
    // 并在 bootstrap 时解析成绝对路径。这里若再读 env，相对路径会按运行时 workspace
    // 重新解析，与列表扫描的目录分叉（正是要消除的缺陷）。
    // 远程不传 `--session-dir`：配置里的会话目录是本机路径，传给远端只会让 Pi
    // 往一个远端不存在的目录写。远端暂用 Pi 自己的默认目录（`~/.pi/agent/sessions`）。
    const configuredSessionDir = host ? "" : settings.backend.sessionDir.trim();
    if (configuredSessionDir) {
      // **必须先绝对化再检查、并且把同一个字符串传给 Pi**：相对路径在应用进程
      // 与 Pi 子进程（cwd = workspace）里会解析成不同目录，否则守卫会判错基准。
      const sessionDir = resolveSessionDir(configuredSessionDir, effectiveCwd) ?? configuredSessionDir;

      // §0.2 第 1 条的例外：`--session-dir` 不得把 Pi 的写入目标指进它自己的配置目录
      //（唯一豁免：Pi 自己的 `<agentDir>/sessions`）。
      const guard = await checkWritableTargetReal(sessionDir, { allowDefaultSessions: true });
      this.assertStartCurrent(generation);
      if (guard) {
        this.setStatus({ phase: "error", message: guard });
        throw new Error(guard);
      }
      extraArgs.push("--session-dir", sessionDir);
    }

    // 先校验工作目录：`spawn` 在 cwd 不存在时同样报 ENOENT，
    // 若不预检会被误判成「找不到 pi」，把用户引向错误方向。
    if (!host && target.cwd !== undefined) {
      const isDirectory = await stat(target.cwd).then(
        (info) => info.isDirectory(),
        () => false,
      );
      this.assertStartCurrent(generation);
      if (!isDirectory) {
        this.setStatus({ phase: "error", message: tm("main.cwdMissing", { path: target.cwd }) });
        throw new Error(tm("main.cwdMissing", { path: target.cwd }));
      }
    }

    // 最后一处 await 之后、spawn 之前再确认一次：退出清理期间绝不留下新进程。
    this.assertStartCurrent(generation);
    const transport = this.createTransport();
    this.transport = transport;

    // 先挂监听再启动，避免错过任何早期记录。
    this.detachers = [
      transport.onRecord((record) => this.handleRecord(record)),
      transport.onExit((info) => this.handleExit(info)),
      transport.onStderr((chunk) => this.emitStderr(chunk)),
    ];

    try {
      await transport.start(target, {
        piPath: settings.backend.piPath.trim() || undefined,
        // 远端用它自己探测到的绝对路径（本机配置里的 piPath 对远端没有意义）。
        remotePiPath: host ? options.remotePiPath : undefined,
        // 远端 PATH 前缀：让 nvm / 启动器能找到 node。
        remotePathPrefix: host ? options.remotePathPrefix : undefined,
        extraArgs,
        // 解析前丢弃工具输出的中间累计快照（§6.2、§7.9）。
        acceptLine: (line) => this.acceptLine(line),
      });
    } catch (error) {
      this.detachTransport();
      // 失败后不要把半启动的传输层留在字段里：isRunning() 虽然会是 false，
      // 但任何依赖「transport 即运行中」的代码都不该看到它。
      if (this.transport === transport) this.transport = null;
      // 若这轮启动已被 stop() 作废：保持 stop() 写入的 idle 状态，不再报错成 error。
      if (generation !== this.startGeneration) {
        throw new TransportGoneError(tm("main.transportNotRunning"));
      }
      const message = error instanceof Error ? error.message : String(error);
      this.setStatus({ phase: "error", message });
      throw error;
    }

    // 进程刚启动就被 stop() 作废（退出清理 / 重启）：把刚拉起的传输层停掉。
    if (generation !== this.startGeneration) {
      this.detachTransport();
      if (this.transport === transport) this.transport = null;
      await transport.stop().catch(() => undefined);
      throw new TransportGoneError(tm("main.transportNotRunning"));
    }

    // 记录真实生效的 workspace：临时覆盖时配置里还是旧值，不能从配置反推。
    // 覆盖来自「切换 workspace」，其语义就是上次使用的项目，故标为 last。
    // 远端 workspace 是 POSIX 路径：本机 `resolve`/`normalize` 只会改写它
    // （Windows 上会变成 `C:\home\…`），与运行时的键也不一致（§4.2）。
    this.activeWorkspace = override
      ? { path: host ? override : normalize(resolvePath(override)), source: "last" }
      : resolved;

    this.setStatus({ phase: "ready" });

    // 四个请求彼此独立，并发发出。
    const [, messages, models, thinkingLevels] = await Promise.all([
      this.getState(),
      this.getMessages(),
      this.getModels(),
      this.getThinkingLevels(),
    ]);

    // 应用默认模型 / 思考等级（§7.6）。失败不阻断启动：
    // 一个无效的默认模型不应该让整个界面打不开。
    await this.applyDefaultModel(settings);
    const [finalState, finalLevels] = await Promise.all([
      this.getState(),
      this.getThinkingLevels(),
    ]);

    return {
      state: finalState,
      messages,
      models,
      thinkingLevels: finalLevels.length > 0 ? finalLevels : thinkingLevels,
    };
  }

  /**
   * 构造附加系统指令的启动参数。
   *
   * @returns 需要追加的参数数组；文件缺失或为空时返回空数组。
   */
  private async appendPromptArgs(): Promise<string[]> {
    if (!(await hasAppendPrompt(this.userDataDir))) return [];
    return ["--append-system-prompt", appendPromptPath(this.userDataDir)];
  }

  /**
   * 应用配置里的默认模型与思考等级。
   *
   * 只在配置了默认值、且与当前状态不一致时才调用，避免无意义地重置用户手动选择。
   * 失败仅记录到 stderr，不影响启动流程。
   *
   * @param settings 当前配置。
   */
  private async applyDefaultModel(settings: AppSettings): Promise<void> {
    const model = settings.model.defaultModel;
    const level = settings.model.defaultThinkingLevel;

    if (model) {
      try {
        await this.setModel(model.provider, model.id);
      } catch (error) {
        this.emitStderr(`[start] ${tm("main.defaultModelFailed", { detail: String(error) })}\n`);
      }
    }

    if (level) {
      try {
        await this.setThinkingLevel(level);
      } catch (error) {
        this.emitStderr(`[start] ${tm("main.defaultThinkingFailed", { detail: String(error) })}\n`);
      }
    }
  }

  /**
   * 当前生效的 workspace（供 `health()` 与主进程快捷动作共用，§7.8）。
   *
   * 决议规则与启动时完全一致，区别只是同步返回、不发起任何探测：
   * 运行中优先用实际记录的目录（`switch_session` 可能换过 cwd），
   * 未运行时按配置与进程目录推导。
   *
   * @returns 决议结果；`path` 为 null 表示还没有可信目录。
   */
  resolveWorkspace(): WorkspaceResolution {
    if (this.transport?.isRunning() && this.activeWorkspace) return this.activeWorkspace;
    return resolveInitialWorkspace(this.readSettings());
  }

  /**
   * 重启子进程，让后端类配置生效（§7.6）。
   *
   * @returns 重启后的初始快照。
   */
  async restart(): Promise<StartResult> {
    await this.stop();
    return this.start();
  }

  /**
   * 让本轮（或正在进行的）启动失效：退出清理与 stop() 据此拦住 spawn。
   *
   * @param generation `start()` 捕获的代际。
   * @throws 代际已变（被 stop() 作废）时抛出 `TransportGoneError`。
   */
  private assertStartCurrent(generation: number): void {
    if (generation === this.startGeneration) return;
    throw new TransportGoneError(tm("main.transportNotRunning"));
  }

  /**
   * 停止子进程，并让所有在途请求失败。
   *
   * 可重复调用；已停止时是空操作。即使还没 spawn（transport 为 null），
   * 也会递增启动代际，让在途的 `start()` 在下一个 await 之后立刻放弃。
   */
  async stop(): Promise<void> {
    // 无论当前有没有 transport，都作废在途的 start()（见 startGeneration 注释）。
    this.startGeneration += 1;
    await this.stopCurrent();
  }

  /**
   * 停掉当前传输层（不递增启动代际）。
   *
   * 仅供 `stop()` 与 `start()` 开头复用：`start()` 需要停旧进程，但不能作废
   * 自己刚捕获的代际；外部 `stop()` 仍通过递增代际使在途 `start()` 失效。
   */
  private async stopCurrent(): Promise<void> {
    const transport = this.transport;
    if (!transport) {
      this.setStatus({ phase: "idle" });
      return;
    }

    this.transport = null;
    this.activeWorkspace = null;
    // 子进程即将消失，任何等待中的扩展对话框都不会再有回答者。
    this.pendingExtensionUi.clear();
    // 子进程重建后运行时状态回到 Pi 的默认值，镜像也要复位。
    this.autoRetryEnabled = true;
    this.detachTransport();

    // 在等待进程退出之前就拒掉在途请求，
    // 避免调用方被 `STOP_GRACE_MS` 拖住。
    this.rejectAll(new TransportGoneError(tm("main.transportNotRunning")));

    await transport.stop();
    this.setStatus({ phase: "idle" });
  }

  /** 解绑上一个传输层的监听器，但不停止它。 */
  private detachTransport(): void {
    for (const detach of this.detachers) detach();
    this.detachers = [];
  }

  /**
   * 处理非预期的进程退出：让在途请求失败并汇报状态。
   *
   * @param info 来自传输层的退出码与信号。
   */
  private handleExit(info: ExitInfo): void {
    const intentional = this.transport === null;
    this.transport = null;
    // 进程已消失：任何等待回答的扩展对话框都不会再有回答者，必须清掉，
    // 否则渲染层会留着一个永远无法完成的模态。
    this.pendingExtensionUi.clear();
    this.detachTransport();

    this.rejectAll(
      new TransportGoneError(
        tm("main.piExitedDuringStartupSignal", {
          code: info.code ?? "null",
          signal: info.signal ?? "null",
          stderr: "",
        }),
      ),
    );

    // 主动 stop() 已经在 teardown 中发布过 "idle"，不要覆盖它。
    if (intentional) return;

    this.setStatus({ phase: "exited", code: info.code, signal: info.signal });
  }

  // -------------------------------------------------------------------------
  // 记录处理
  // -------------------------------------------------------------------------

  /**
   * 把一条解码后的 stdout 记录路由到对应消费者。
   *
   * 记录只有两类（docs/rpc.md "Protocol records"）：
   * 带 `id` 可关联的 `response`，以及不带 `id` 的会话事件。
   *
   * @param record 子进程输出的已解析 JSON 记录。
   */
  private handleRecord(record: PiRecord): void {
    if (record.type === "response") {
      this.settleResponse(record);
      return;
    }

    // 扩展 UI 走独立子协议：既不是命令响应，也不是会话事件（docs/rpc-extension-ui.md）。
    if (record.type === "extension_ui_request") {
      this.handleExtensionUiRequest(record);
      return;
    }

    // 其余都是事件。`bash_execution_update`（RPC-only）也带 `id`：归一化后
    // `commandId` 保留在事件上，供合帧器按命令区分并送往渲染层。
    const normalized = normalizeEvent(record);
    if (!normalized) return;

    // 事件里同样可能带几十 MB 的图片 / 超长输出：与 getMessages 共用一套裁剪规则，
    // 否则实时工具结果会把帧撑爆，界面的缩略图也拿不到 ref（§7.9 性能）。
    const event = trimEventPayload(normalized);

    for (const listener of this.eventListeners) listener(event);
  }

  /**
   * 结算某条 `response` 记录对应的 Promise。
   *
   * `success: false` 的响应会以协议给出的 `error` 文本拒绝。
   * 解析失败的响应不带 id，因此只能作为诊断输出（docs/rpc.md "Errors"）。
   *
   * @param record 该 `response` 记录。
   */
  private settleResponse(record: PiRecord): void {
    const id = typeof record.id === "string" ? record.id : undefined;
    const command = typeof record.command === "string" ? record.command : "unknown";

    if (!id) {
      // 命令格式错误时返回的响应不带 id，无法关联到任何请求。
      this.emitStderr(`${tm("main.commandRejected", { command, detail: String(record.error ?? "unknown") })}\n`);
      return;
    }

    const pending = this.pending.get(id);
    if (!pending) return;

    this.pending.delete(id);
    clearTimeout(pending.timer);

    if (record.success === false) {
      const errorText = typeof record.error === "string" ? record.error : "";
      const error = new Error(
        errorText || tm("main.commandFailed", { command }),
      ) as Error & {
        rejectedCommand?: string;
        rejectedErrorText?: string;
      };
      // 标记拒绝来源命令与原始错误文本（缺失时为空串），供调用方精确区分
      // 「旧版不支持该命令」与真实失败。
      error.rejectedCommand = command;
      error.rejectedErrorText = errorText;
      pending.reject(error);
      return;
    }

    pending.resolve(record.data);
  }

  /**
   * 发送一条命令，并以响应的 `data` 载荷结算。
   *
   * @typeParam T 期望的 `data` 结构。协议本身是无类型 JSON，
   *   因此类型收窄只在这个边界发生。
   * @param command 命令名，例如 `prompt`。
   * @param payload 合并进记录的其他命令字段。
   * @returns 响应中的 `data` 字段。
   * @throws 传输层已消失、命令失败或超时时抛出。
   */
  private request<T>(
    command: string,
    payload: Record<string, unknown> = {},
    timeoutMs: number = REQUEST_TIMEOUT_MS,
  ): Promise<T> {
    const transport = this.transport;
    if (!transport) {
      return Promise.reject(new TransportGoneError(tm("main.transportNotRunning")));
    }

    const id = `req-${this.nextRequestId++}`;

    return new Promise<T>((resolve, reject) => {
      // 先登记再发送：响应极快时不能与登记产生竞态。
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new RequestTimeoutError(tm("main.commandTimeout", { command, ms: timeoutMs })));
      }, timeoutMs);

      this.pending.set(id, {
        command,
        resolve: (data) => resolve(data as T),
        reject,
        timer,
      });

      try {
        transport.send({ id, type: command, ...payload });
      } catch (error) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  /**
   * 用同一个错误让所有在途请求失败。
   *
   * @param error 呈现给每个调用方的失败原因。
   */
  private rejectAll(error: Error): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
      this.pending.delete(id);
    }
  }

  // -------------------------------------------------------------------------
  // 订阅
  // -------------------------------------------------------------------------

  /**
   * 订阅归一化后的会话事件。
   * @returns 取消订阅函数。
   */
  onEvent(listener: (event: PiSessionEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  /**
   * 订阅扩展 UI 请求（notify / setStatus 等一次性请求也走这里）。
   *
   * 不回放历史请求：调用方挂载后应再调 `getPendingExtensionUi()` 补齐对话框，
   * 否则窗口重载会丢掉正在等待的弹窗，扩展会一直阻塞到超时。
   *
   * @returns 取消订阅函数。
   */
  onExtensionUi(listener: (request: ExtensionUiRequest) => void): () => void {
    this.extensionUiListeners.add(listener);
    return () => {
      this.extensionUiListeners.delete(listener);
    };
  }

  /**
   * 仍在等待回答的对话框请求（按到达顺序）。
   *
   * @returns 请求数组的副本。
   */
  getPendingExtensionUi(): ExtensionUiDialogRequest[] {
    return [...this.pendingExtensionUi.values()];
  }

  /**
   * 回答一个对话框请求。
   *
   * 校验纪律：只接受当前确实在等待的 id，且响应形态必须是三种合法形态之一。
   * 过期响应（扩展已超时）直接丢弃，不写进 Pi 的 stdin —— 否则会污染协议流。
   *
   * @param response 渲染层给出的回答。
   * @throws 传输层已停止时抛出。
   */
  respondExtensionUi(response: ExtensionUiResponse): void {
    const transport = this.transport;
    if (!transport) throw new TransportGoneError(tm("main.transportNotRunning"));

    // 渲染层同样不可全信：id 必须是字符串，且三个载荷字段只能出现一个（§10）。
    const id = (response as { id?: unknown }).id;
    if (typeof id !== "string" || id === "") {
      throw new Error(tm("main.extensionUiInvalidResponse"));
    }
    const hasValue = typeof (response as { value?: unknown }).value === "string";
    const hasConfirmed = typeof (response as { confirmed?: unknown }).confirmed === "boolean";
    const hasCancelled = (response as { cancelled?: unknown }).cancelled === true;
    if ([hasValue, hasConfirmed, hasCancelled].filter(Boolean).length !== 1) {
      throw new Error(tm("main.extensionUiInvalidResponse"));
    }

    // 只接受已登记的 id：既防注入，也避免把超时后的迟到回答发给 Pi。
    if (!this.pendingExtensionUi.delete(response.id)) {
      this.emitStderr(`[extension-ui] ${response.id} 已不在等待队列，响应被丢弃\n`);
      return;
    }

    // 显式构造线上结构：三种形态互斥，且不允许渲染层塞入额外字段。
    const payload: Record<string, unknown> = { type: "extension_ui_response", id: response.id };
    if ("value" in response) payload.value = response.value;
    else if ("confirmed" in response) payload.confirmed = response.confirmed;
    else payload.cancelled = true;
    transport.send(payload);
  }

  /**
   * 处理一条 `extension_ui_request`。
   *
   * 对话框方法登记进待答表并广播；通知类方法只广播。
   * 结构不合法（缺 id / 未知方法）时只写 stderr，不影响主流程。
   *
   * @param record 原始记录。
   */
  private handleExtensionUiRequest(record: PiRecord): void {
    const request = normalizeExtensionUiRequest(record);
    if (!request) {
      this.emitStderr(`[extension-ui] 无法解析的请求：${JSON.stringify(record).slice(0, 200)}\n`);
      return;
    }

    if (
      request.method === "select" ||
      request.method === "confirm" ||
      request.method === "input" ||
      request.method === "editor"
    ) {
      this.pendingExtensionUi.set(request.id, request);
    }

    for (const listener of this.extensionUiListeners) listener(request);
  }

  /**
   * 当前传输状态（供运行时的首次订阅补齐，避免界面显示「未连接」）。
   *
   * @returns 最近一次状态。
   */
  getStatus(): TransportStatus {
    return this.status;
  }

  /**
   * 订阅传输状态变化。
   *
   * @param listener 状态回调。
   * @returns 取消订阅函数。
   */
  onStatus(listener: (status: TransportStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  /**
   * 订阅 stderr 诊断输出。
   * @returns 取消订阅函数。
   */
  onStderr(listener: (chunk: string) => void): () => void {
    this.stderrListeners.add(listener);
    return () => {
      this.stderrListeners.delete(listener);
    };
  }

  /**
   * 向监听者发布一次状态变化。
   * @param status 新状态。
   */
  private setStatus(status: TransportStatus): void {
    this.status = status;
    for (const listener of this.statusListeners) listener(status);
  }

  /**
   * 向监听者发布一段 stderr 文本。
   * @param chunk 解码后的诊断文本。
   */
  private emitStderr(chunk: string): void {
    for (const listener of this.stderrListeners) listener(chunk);
  }

  /**
   * 往 stderr 诊断流里写一条应用侧消息。
   *
   * 主进程的辅助模块（例如 `@` 展开）需要把「跳过了什么」告诉界面，
   * 但它们不持有 service 引用；这里提供一个受控入口，复用同一条诊断通道。
   *
   * @param chunk 文本（自带换行）。
   */
  emitStderrMessage(chunk: string): void {
    this.emitStderr(chunk);
  }

  // -------------------------------------------------------------------------
  // 消息发送（docs/rpc-commands.md#prompt）
  // -------------------------------------------------------------------------

  /**
   * 发送用户消息。
   *
   * 运行进行中时协议强制要求显式 `streamingBehavior`；
   * GUI 选择 `followUp`，使运行中输入的内容不会丢失。
   *
   * @param message 消息文本。斜杠命令与模板由 Pi 负责展开。
   * @param streaming 调用方已确认存在活动运行时传入。
   * @returns Pi 对该消息的处置结果。
   */
  async prompt(message: string, streaming?: "steer" | "followUp"): Promise<PromptDisposition> {
    const data = await this.request<{ disposition: PromptDisposition }>(
      "prompt",
      {
        message,
        ...(streaming ? { streamingBehavior: streaming } : {}),
      },
      PROMPT_TIMEOUT_MS,
    );
    return data?.disposition ?? "started";
  }

  /**
   * 排队一条引导消息，在当前轮次的工具调用结束后投递。
   *
   * @param message 指令文本。
   * @returns Pi 是排队还是自行处理了它。
   */
  async steer(message: string): Promise<QueuedDisposition> {
    const data = await this.request<{ disposition: QueuedDisposition }>("steer", { message });
    return data?.disposition ?? "queued";
  }

  /**
   * 排队一条跟进消息，在 agent 本该停止时投递。
   *
   * @param message 指令文本。
   * @returns Pi 是排队还是自行处理了它。
   */
  async followUp(message: string): Promise<QueuedDisposition> {
    const data = await this.request<{ disposition: QueuedDisposition }>("follow_up", { message });
    return data?.disposition ?? "queued";
  }

  /**
   * 中止当前运行。Pi 会等到空闲后才响应，
   * 因此该方法仅在没有任何流式输出后才会 resolve。
   */
  async abort(): Promise<void> {
    await this.request("abort");
  }

  /**
   * 直接执行一条 shell 命令（docs/rpc-commands.md#bash）。
   *
   * 对应 TUI 输入框里的 `!command`：输出会**进入会话上下文**（下一条 prompt 时
   * 变成一条 user 消息），与模型自己调用 bash 工具的区别是——这里是用户直接执行。
   *
   * 输出通过 `bash_execution_update` 事件流式送往渲染层（每 chunk 一条 `delta`），
   * 卡片在运行中实时追加；本方法的最终响应仍是权威结果（含退出码与截断标记）。
   *
   * @param command 要执行的命令（去掉前缀 `!` 之后的内容）。
   * @returns 输出、退出码与中止 / 截断标记。
   */
  async runBash(command: string): Promise<BashResult> {
    this.bashRunning += 1;
    try {
      const data = await this.request<{
        output?: unknown;
        exitCode?: unknown;
        cancelled?: unknown;
        truncated?: unknown;
        fullOutputPath?: unknown;
      }>("bash", { command }, BASH_TIMEOUT_MS);

      return {
        output: typeof data?.output === "string" ? data.output : "",
        exitCode: typeof data?.exitCode === "number" ? data.exitCode : undefined,
        cancelled: data?.cancelled === true,
        truncated: data?.truncated === true,
        ...(typeof data?.fullOutputPath === "string"
          ? { fullOutputPath: data.fullOutputPath }
          : {}),
      };
    } finally {
      this.bashRunning = Math.max(0, this.bashRunning - 1);
    }
  }

  /**
   * 是否有 `!command` 正在运行。
   *
   * 运行时管理器据此把会话视为「有任务」：切走时不能回收子进程，否则
   * `!sleep …` 会被连带杀掉、结果丢失（§7.12 / §7.13）。
   *
   * @returns 正在运行 bash 时 true。
   */
  isBashRunning(): boolean {
    return this.bashRunning > 0;
  }

  /**
   * 中止正在运行的 bash（docs/rpc-commands.md#abort_bash）。
   *
   * 没有命令在跑时调用是安全的（Pi 返回成功）。
   */
  async abortBash(): Promise<void> {
    await this.request("abort_bash");
  }

  /**
   * 取消正在进行的自动重试（docs/rpc-commands.md#abort_retry）。
   *
   * 对应 TUI 里「不想等这次重试」的动作：没有这个命令，用户只能 `abort` 整轮。
   * 没有重试在进行时调用它是安全的（Pi 返回成功，幂等）。
   *
   * **只覆盖助手回合的重试**：实测 Pi 1.7.0 的 `abort_retry` 只 abort 回合重试的
   * sleep 控制器，压缩 / 分支摘要的重试走另一条通路（`summarization_retry_*`），
   * 因此界面对那类重试不显示这个按钮（见 `lib/retry.ts` 的 `canCancelRetry`）。
   *
   * 取消成功时 Pi 会发一条 `auto_retry_end {success:false, finalError:"Retry cancelled"}`；
   * 那是**预期结果**，界面不能把它当错误显示（`chat-state` 用「用户已取消」标记吸收）。
   */
  async abortRetry(): Promise<void> {
    await this.request("abort_retry");
  }

  /**
   * 丢弃排队中的引导与跟进消息。
   *
   * 返回的文本让输入框能恢复用户已输入的内容，
   * 与文档描述的 Esc 行为一致（docs/rpc-commands.md#clear_queue）。
   */
  async clearQueue(): Promise<{ steering: string[]; followUp: string[] }> {
    const data = await this.request<{ steering?: string[]; followUp?: string[] }>("clear_queue");
    return { steering: data?.steering ?? [], followUp: data?.followUp ?? [] };
  }

  // -------------------------------------------------------------------------
  // 状态与历史
  // -------------------------------------------------------------------------

  /**
   * 读取当前会话状态。
   * @returns 包含模型、思考等级与流式标志的快照。
   */
  async getState(): Promise<SessionState> {
    const data = await this.request<Record<string, unknown>>("get_state");
    return normalizeState(data);
  }

  /**
   * 读取当前分支上的完整界面历史（含压缩前原始消息）。
   *
   * 不用 `get_messages` 作为主路径：它返回模型当前上下文，压缩后压缩前的消息
   * 已被摘要替换，重开会话会只剩压缩点之后的内容（§7.9）。这里以 `get_entries`
   * 的原始 entry 按当前 leaf 重建活动分支，`compaction` entry 还原成摘要卡片；
   * 仅当响应缺少 `entries`（旧版 / 假传输层）或 Pi 明确不支持 `get_entries` 时退回
   * `get_messages`（超时 / 传输层消失 / 普通协议错误原样上抛，不二次等待）。
   *
   * @returns 按对话顺序排列的消息；已做展示载荷裁剪（只影响 IPC，不改会话内容）。
   */
  async getMessages(): Promise<AgentMessage[]> {
    try {
      const data = await this.request<{ entries?: unknown; leafId?: unknown }>("get_entries");
      if (Array.isArray(data?.entries)) {
        const messages = buildDisplayMessagesFromEntries(
          data.entries,
          data.leafId,
          (warning) => this.emitStderr(`[history] ${warning}\n`),
        );
        // 裁剪只影响「传给界面」的这一份：历史会话里可能有几十 MB 的 base64 图片
        // 与超长工具输出，而界面一次只显示一屏（§12 性能）。
        return truncateForDisplay(messages);
      }
      this.emitStderr("[history] get_entries 响应缺少 entries，回退 get_messages\n");
    } catch (error) {
      // 只对「旧版 Pi 不支持 get_entries」降级；超时、传输层消失、普通拒绝必须原样上抛，
      // 否则会再等一轮 120s 超时并掩盖真实错误。
      if (!isUnsupportedEntriesError(error)) throw error;
      const detail = error instanceof Error ? error.message : String(error);
      this.emitStderr(`[history] get_entries 不可用，回退 get_messages：${detail}\n`);
    }
    const data = await this.request<{ messages?: AgentMessage[] }>("get_messages");
    return truncateForDisplay(data?.messages ?? []);
  }

  /**
   * 读取最后一条助手消息的纯文本（docs/rpc-commands.md#get_last_assistant_text）。
   *
   * 对应 TUI 的 `/copy`：只取文本内容，工具调用与思考块不算，「中止 / 失败 / 只调工具」
   * 的回合会被 Pi 自己跳过。界面用它实现「复制最后回复」，比让渲染层
   * 从消息数组里自己挑最后一条更可靠 —— 后者要重复判断「哪些回合没有文本」。
   *
   * **刻意不做裁剪**（与 `getMessages` 的展示裁剪不同）：这条命令的用途就是复制全文，
   * 截断会让用户拿到残缺内容。超长文本由 IPC 结构化克隆与剪贴板承担，
   * 实测一段两万字的回复走完整条链路没有可感知延迟。
   *
   * 实测形状（pi 1.7.0）：新会话返回 `data: {}`，即字段被**省略**而不是 `text: null`；
   * 文档写的是 null，两种都必须接受。
   *
   * @returns 文本；没有可用文本（新会话、上一轮无输出）时为 null。
   */
  async getLastAssistantText(): Promise<string | null> {
    const data = await this.request<{ text?: unknown }>("get_last_assistant_text");
    const text = typeof data?.text === "string" ? data.text : "";
    // 协议允许 `text: null`；空字符串同样视为「没有内容」，
    // 否则界面会复制出一段空文本而毫无反馈。
    return text.trim() === "" ? null : text;
  }

  // -------------------------------------------------------------------------
  // 会话（docs/rpc-commands.md#new_session 及其后）
  // -------------------------------------------------------------------------

  /**
   * 开始一个全新会话，并脱离当前会话。
   * @returns 扩展否决切换时 `cancelled` 为 true。
   */
  async newSession(): Promise<{ cancelled: boolean }> {
    const data = await this.request<{ cancelled?: boolean }>("new_session");
    return { cancelled: data?.cancelled ?? false };
  }

  /**
   * 列出可用来分叉的用户消息（docs/rpc-commands.md#get_fork_messages）。
   *
   * 对应 TUI 的 `/fork`：选中一条历史用户消息，从那里开一个新会话。
   *
   * @returns 消息文本与对应的 entry id（按会话顺序）。
   */
  async getForkMessages(): Promise<Array<{ entryId: string; text: string }>> {
    const data = await this.request<{ messages?: unknown[] }>("get_fork_messages");
    const list = Array.isArray(data?.messages) ? data.messages : [];

    return list.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const record = item as Record<string, unknown>;
      const entryId = typeof record.entryId === "string" ? record.entryId : "";
      if (entryId === "") return [];
      return [{ entryId, text: typeof record.text === "string" ? record.text : "" }];
    });
  }

  /**
   * 读取会话树（docs/rpc-commands.md#get_tree）。
   *
   * **只读**：协议没有「移动 leaf / 切分支」的命令，因此界面只能展示结构 +
   * 从某条用户消息 fork，不能就地切换分支（§7.13）。
   *
   * 节点里的文本会被截断成预览：整棵树可能包含几十万字的工具输出，
   * 原样过 IPC 会让打开树变成一次大传输。
   *
   * @returns 归一化后的树与当前叶子 id。
   */
  async getTree(): Promise<SessionTreeView> {
    const data = await this.request<{ tree?: unknown[]; leafId?: unknown }>("get_tree");
    const nodes = Array.isArray(data?.tree)
      ? data.tree
          .map(normalizeTreeNode)
          .filter((item): item is SessionTreeNode => item !== null)
      : [];
    return {
      nodes,
      leafId: typeof data?.leafId === "string" ? data.leafId : null,
    };
  }

  /**
   * 从某个历史用户消息分叉出新会话（docs/rpc-commands.md#fork）。
   *
   * 实测（pi 1.7.0）：分叉会**新建一个空会话文件**，并把被分叉的消息文本返回给
   * 调用方 —— TUI 就是把它放回编辑器让用户改完再发。因此界面要在分叉后
   * 同步运行时的会话文件，并把文本预填进输入框。
   *
   * @param entryId 来自 `getForkMessages` 的 entry id。
   * @returns 被分叉的消息文本；扩展否决时为 `cancelled`。
   */
  async fork(entryId: string): Promise<{ text: string; cancelled: boolean }> {
    const data = await this.request<{ text?: unknown; cancelled?: boolean }>("fork", { entryId });
    return {
      text: typeof data?.text === "string" ? data.text : "",
      cancelled: data?.cancelled === true,
    };
  }

  /**
   * 复制当前分支为新会话（docs/rpc-commands.md#clone）。
   *
   * 与 `fork` 的区别：`clone` 保留整段对话，只是换一个会话文件继续写。
   *
   * @returns 扩展否决时为 `cancelled`。
   */
  async clone(): Promise<{ cancelled: boolean }> {
    const data = await this.request<{ cancelled?: boolean }>("clone");
    return { cancelled: data?.cancelled === true };
  }

  /**
   * 按绝对文件路径加载已持久化会话。
   * @param sessionPath 来自 `SessionSummary.path` 的路径。
   * @returns 扩展否决切换时 `cancelled` 为 true。
   */
  async switchSession(sessionPath: string): Promise<{ cancelled: boolean }> {
    const data = await this.request<{ cancelled?: boolean }>("switch_session", { sessionPath });
    return { cancelled: data?.cancelled ?? false };
  }

  /**
   * 重命名当前会话。
   * @param name 新的显示名。
   */
  async setSessionName(name: string): Promise<void> {
    await this.request("set_session_name", { name });
  }

  /**
   * 扫描会话目录，列出已持久化会话。
   *
   * 这里直接读文件系统而不是走 RPC：Pi 只暴露它已加载的会话，
   * 而侧边栏需要列出磁盘上的全部会话。
   *
   * @returns 按时间倒序排列的会话摘要。
   */
  async listSessions(): Promise<SessionSummary[]> {
    return this.sessionIndex.list();
  }

  // -------------------------------------------------------------------------
  // 模型与思考等级（docs/rpc-commands.md#model）
  // -------------------------------------------------------------------------

  /**
   * 列出已配置的模型。
   * @returns 带显示名、上下文窗口与推理支持信息的模型列表。
   */
  async getModels(): Promise<ModelInfo[]> {
    const data = await this.request<{ models?: Array<Record<string, unknown>> }>(
      "get_available_models",
    );
    return (data?.models ?? []).map(normalizeModel);
  }

  /**
   * 选择一个模型。
   * @param provider 提供方 id，例如 `anthropic`。
   * @param modelId 来自 `ModelInfo.id` 的模型 id。
   */
  async setModel(provider: string, modelId: string): Promise<void> {
    await this.request("set_model", { provider, modelId });
  }

  /**
   * 列出当前模型支持的思考等级。
   * @returns 诸如 `off`、`low`、`high` 的等级；不支持时为 `["off"]`。
   */
  async getThinkingLevels(): Promise<string[]> {
    const data = await this.request<{ levels?: string[] }>("get_available_thinking_levels");
    return data?.levels ?? ["off"];
  }

  /**
   * 切到下一个可用模型（docs/rpc-commands.md#cycle_model）。
   *
   * 顺序由 Pi 决定（会考虑 scoped models），界面不自己猜。
   * 同时会返回切换后的思考等级：不同模型支持的范围不同，Pi 会顺手调整。
   *
   * @returns 新模型与思考等级；只有一个模型时（协议返回 null data）为 null。
   */
  async cycleModel(): Promise<{ provider: string; id: string; thinkingLevel?: string } | null> {
    const data = await this.request<{
      model?: { provider?: unknown; id?: unknown };
      thinkingLevel?: unknown;
    } | null>("cycle_model");

    const provider = typeof data?.model?.provider === "string" ? data.model.provider : "";
    const id = typeof data?.model?.id === "string" ? data.model.id : "";
    if (provider === "" || id === "") return null;

    return {
      provider,
      id,
      thinkingLevel:
        typeof data?.thinkingLevel === "string" ? data.thinkingLevel : undefined,
    };
  }

  /**
   * 循环到下一个思考等级（docs/rpc-commands.md#cycle_thinking_level）。
   *
   * @returns 新等级；模型不支持思考时（协议返回 null data）为 null。
   */
  async cycleThinkingLevel(): Promise<string | null> {
    const data = await this.request<{ level?: unknown } | null>("cycle_thinking_level");
    return typeof data?.level === "string" ? data.level : null;
  }

  /**
   * 设置当前思考等级。
   * @param level 来自 `getThinkingLevels()` 的等级值。
   */
  async setThinkingLevel(level: string): Promise<void> {
    await this.request("set_thinking_level", { level });
  }

  // -------------------------------------------------------------------------
  // 健康检查
  // -------------------------------------------------------------------------

  /**
   * 汇报 `pi` 是否已安装（以及会话目录位置）。
   *
   * 在界面依赖活动传输层之前先跑一次，
   * 这样「未安装」会给出可操作提示，而不是让界面停在「启动中」。
   *
   * **`pi --version` 的结果带缓存**：它是真实 spawn 一个进程（几百毫秒），
   * 而渲染层在每次切会话时会问两次（`ensure` 收尾 + 运行时载入）。多会话并行
   * 本来就是「频繁切换」的用法，不缓存等于每次点击都多付一次进程启动的延迟。
   * 缓存只覆盖「版本探测」这一段：`running` / `cwd` / `workspace` 每次都现算，
   * 因为工作目录会随会话切换而变化。设置页的「检测」走 `probePath`，不经过缓存。
   *
   * @returns 健康报告；`ok: false` 时携带可读原因。
   */
  async health(): Promise<HealthReport> {
    const settings = this.readSettings();
    const sessionDir = this.sessionIndex.getRootDir();
    // 与 start() 保持同一套解析规则，否则界面显示的目录可能与实际运行目录不一致。
    const cwd = settings.backend.cwd.trim() || process.cwd();
    // workspace 决议（§7.10）：path 为 null 时界面显示启动欢迎页（§7.10.1）。
    // 与 start() / 快捷动作共用 resolveWorkspace()，避免三处各自推导出现漂移。
    const workspace = this.resolveWorkspace();

    const running = this.transport?.isRunning() === true;
    if (running) {
      return {
        ok: true,
        running,
        sessionDir,
        cwd: workspace.path ?? cwd,
        homeDir: homedir(),
        workspace,
      };
    }

    // 用与传输层完全相同的启动器进行探测（带缓存，见上方说明）。
    const piPath = settings.backend.piPath.trim() || undefined;
    const probeKey = `${piPath ?? ""}\u0000${sessionDir}`;
    const cached = this.versionProbe;
    const report =
      cached && cached.key === probeKey && Date.now() - cached.at < HEALTH_PROBE_TTL_MS
        ? cached.report
        : await this.probeVersion(probeKey, sessionDir, cwd, piPath);
    // `runPiVersion` 的 `cwd` 只决定「在哪儿执行 `pi --version`」，
    // 不一定是界面该展示的 workspace（例如 lastWorkspace 与进程 cwd 不同）。
    // 这里以决议结果为准，否则渲染层拿 health.cwd 做兜底时会显示错的目录，
    // 连带把「终端 / 文件夹 / 复制路径」指向错的项目（§7.9、§7.10）。
    return { ...report, running, cwd: workspace.path ?? cwd, workspace };
  }

  /**
   * 真正跑一次 `pi --version` 并写入缓存。
   *
   * 失败结果同样缓存：`pi` 不存在时每次切会话都要再等一次 ENOENT，
   * 而「装好了没」这件事在缓存窗口内不会变（设置页的「检测」不走缓存）。
   *
   * @param key 缓存键（可执行路径 + 会话目录）。
   * @param sessionDir 会话目录（仅用于组装报告）。
   * @param cwd 执行探测时的目录（仅用于组装报告）。
   * @param piPath 可执行路径覆盖值。
   * @returns 探测报告。
   */
  private async probeVersion(
    key: string,
    sessionDir: string,
    cwd: string,
    piPath: string | undefined,
  ): Promise<HealthReport> {
    const report = await runPiVersion(sessionDir, cwd, piPath);
    this.versionProbe = { key, at: Date.now(), report };
    return report;
  }

  // -------------------------------------------------------------------------
  // 运行时设置（第一层，§19.2）
  // -------------------------------------------------------------------------

  /**
   * 读取运行时设置。
   *
   * 直接取 `get_state` 的真值而不是读配置文件：这些开关由 Pi 运行时持有，
   * 配置文件里的值可能还没生效（§19.1）。
   *
   * @returns 运行时设置视图。
   */
  async getRuntimeSettings(): Promise<PiRuntimeSettings> {
    const data = await this.request<Record<string, unknown>>("get_state");
    const { buildRuntimeSettings } = await import("./pi-runtime-settings");
    // get_state 不回报重试开关，用本地镜像补齐。
    return { ...buildRuntimeSettings(data), autoRetry: this.autoRetryEnabled };
  }

  /**
   * 修改运行时设置，立即生效。
   *
   * 每个开关对应一个 RPC 命令（docs/rpc-commands.md）：
   * `set_steering_mode` / `set_follow_up_mode` / `set_auto_compaction` / `set_auto_retry`。
   *
   * @param patch 部分更新。
   * @returns 更新后的运行时设置。
   */
  async updateRuntimeSettings(patch: Partial<PiRuntimeSettings>): Promise<PiRuntimeSettings> {
    if (patch.steeringMode !== undefined) {
      await this.request("set_steering_mode", { mode: patch.steeringMode });
    }
    if (patch.followUpMode !== undefined) {
      await this.request("set_follow_up_mode", { mode: patch.followUpMode });
    }
    if (patch.autoCompaction !== undefined) {
      await this.request("set_auto_compaction", { enabled: patch.autoCompaction });
    }
    if (patch.autoRetry !== undefined) {
      await this.request("set_auto_retry", { enabled: patch.autoRetry });
      this.autoRetryEnabled = patch.autoRetry;
    }
    return this.getRuntimeSettings();
  }

  /**
   * 用指定可执行文件探测版本。
   *
   * 存在的理由：设置页的「检测」必须能验证**还没保存的路径**，
   * 否则用户要先把错路径存下来才能发现它错。
   *
   * @param piPath 可执行文件路径；空字符串表示走 PATH。
   * @returns 健康报告。
   */
  async probePath(piPath: string): Promise<HealthReport> {
    const settings = this.readSettings();
    const sessionDir = this.sessionIndex.getRootDir();
    const cwd = settings.backend.cwd.trim() || process.cwd();
    const override = piPath.trim() || undefined;
    const report = await runPiVersion(sessionDir, cwd, override);
    // 顺手刷新缓存：用户在设置页「检测」成功后就装好了 `pi`（或填对了路径），
    // 若这一条不写进缓存，`health()` 可能还拿着 30 秒内的旧失败结果，
    // 界面上就会在「检测通过」之后继续显示安装引导页（自相矛盾）。
    this.versionProbe = {
      key: `${override ?? ""}\u0000${sessionDir}`,
      at: Date.now(),
      report,
    };
    return { ...report, workspace: resolveInitialWorkspace(settings) };
  }

  // -------------------------------------------------------------------------
  // 统计与 System Prompt（§7.9、§7.8）
  // -------------------------------------------------------------------------

  /**
   * 读取会话级统计（docs/rpc-commands.md#get_session_stats）。
   *
   * 与单条消息的 `usage` 不同：这里覆盖整个会话，
   * 含工具内部的嵌套模型调用与压缩摘要的用量。
   *
   * @returns 归一化后的统计；`contextUsage` 可能缺席或含 null 字段。
   */
  async getSessionStats(): Promise<SessionStats> {
    const data = await this.request<Record<string, unknown>>("get_session_stats");
    return normalizeStats(data);
  }

  /**
   * 列出可执行的斜杠命令（docs/rpc-commands.md#get_commands）。
   *
   * 只返回**能通过 `prompt` 执行**的命令：扩展命令、prompt 模板、技能。
   * Pi 的内置 TUI 命令不在其中（它们只在交互模式里有意义）。
   *
   * @returns 命令列表；上游返回异常结构时为空数组。
   */
  async getCommands(): Promise<PiCommandInfo[]> {
    const data = await this.request<{ commands?: unknown[] }>("get_commands");
    const list = Array.isArray(data?.commands) ? data.commands : [];

    return list.flatMap<PiCommandInfo>((item) => {
      if (!item || typeof item !== "object") return [];
      const record = item as Record<string, unknown>;
      const name = typeof record.name === "string" ? record.name : "";
      if (name === "") return [];

      const source =
        record.source === "extension" || record.source === "prompt" || record.source === "skill"
          ? record.source
          : "extension";

      return [
        {
          name,
          source,
          description: typeof record.description === "string" ? record.description : undefined,
          argumentHint:
            typeof record.argumentHint === "string" ? record.argumentHint : undefined,
        },
      ];
    });
  }

  /**
   * 手动压缩当前上下文（docs/rpc-commands.md#compact）。
   *
   * 压缩过程会发 `compaction_start` / `compaction_end` 事件，
   * 界面据此显示「压缩中」并刷新统计。
   *
   * @param customInstructions 自定义压缩指令（TUI `/compact <instructions>`）。
   *   只在去掉首尾空白后非空时发送 —— 空字符串会被 Pi 当成「有指令」，
   *   而它的语义是「按这段要求重写摘要」，空串等于让摘要变空。
   * @returns 压缩前后的 token 估算；上游未给出对应字段时为 undefined。
   */
  async compact(customInstructions?: string): Promise<CompactSummary | null> {
    // `trim()` 之后真值即非空：不需要再判 `!== ""`。
    const instructions = customInstructions?.trim();
    const payload = instructions ? { customInstructions: instructions } : {};
    const data = await this.request<Record<string, unknown>>(
      "compact",
      payload,
      COMPACT_TIMEOUT_MS,
    );
    if (!data) return null;

    const num = (value: unknown): number | undefined =>
      typeof value === "number" && Number.isFinite(value) ? value : undefined;

    return {
      tokensBefore: num(data.tokensBefore),
      estimatedTokensAfter: num(data.estimatedTokensAfter),
    };
  }

  /**
   * 把会话导出为单文件 HTML（docs/rpc-commands.md#export_html）。
   *
   * 对应 TUI 的 `/export`。会话为空时 Pi 返回
   * `Nothing to export yet - start a conversation first`，界面映射成可读提示。
   *
   * @param outputPath 目标文件绝对路径（由保存对话框给出）。
   * @returns Pi 报告的实际写入路径；上游未给出时返回 null。
   */
  async exportHtml(outputPath: string): Promise<string | null> {
    const data = await this.request<{ path?: unknown }>(
      "export_html",
      { outputPath },
      EXPORT_TIMEOUT_MS,
    );
    return typeof data?.path === "string" ? data.path : null;
  }

  /**
   * 读取重放后的 System Prompt。
   *
   * 通过 `get_entries` 拿到带 `sections` 的 system 消息，
   * 由 `buildSystemPromptView` 按名覆盖重放。
   *
   * @returns 生效视图；新会话尚无 system 消息时返回 null。
   */
  async getSystemPrompt(): Promise<SystemPromptView | null> {
    const data = await this.request<{ entries?: unknown[] }>("get_entries");
    /*
     * 先过滤再重放：`get_entries` 会把整条会话（含几十 MB 的工具结果）搬进内存，
     * 而 system prompt 只来自 `role: "system"` 的消息。64MB 会话点「System Prompt」
     * 会因此出现数十 MB 峰值与明显卡顿（性能评审 #10）。
     */
    const entries = (data?.entries ?? []).filter((entry) => {
      if (entry === null || typeof entry !== "object") return false;
      const record = entry as { type?: unknown; message?: { role?: unknown } };
      return record.type === "message" && record.message?.role === "system";
    });
    return buildSystemPromptView(entries);
  }
}

// ---------------------------------------------------------------------------
// 归一化函数
//
// 这里是唯一知道原始线上结构的地方。集中放置使协议变化易于审计。
// ---------------------------------------------------------------------------

/**
 * 把原始 `get_state` 载荷转换成渲染进程使用的 `SessionState`。
 *
 * 只复制界面真正用到的字段，其余丢弃，让渲染进程状态保持精简
 * （docs/rpc-commands.md#get_state）。
 *
 * @param data 响应中的原始 `data` 对象。
 * @returns 归一化后的状态。
 */
/**
 * 把一个 `get_tree` 节点归一化成界面用的结构。
 *
 * 只保留展示所需字段：整棵树可能很大，unknown 字段一律不透传。
 *
 * @param raw 原始节点（`{ entry, children, label? }`）。
 * @returns 归一化节点；结构不合法时返回 null。
 */
function normalizeTreeNode(raw: unknown): SessionTreeNode | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const entry = record.entry as Record<string, unknown> | undefined;
  if (!entry || typeof entry !== "object") return null;

  const entryId = typeof entry.id === "string" ? entry.id : "";
  if (entryId === "") return null;

  const message = entry.message as Record<string, unknown> | undefined;
  const role = typeof message?.role === "string" ? message.role : undefined;

  return {
    entryId,
    parentId: typeof entry.parentId === "string" ? entry.parentId : null,
    type: typeof entry.type === "string" ? entry.type : "unknown",
    role,
    preview: previewEntryText(entry),
    timestamp: typeof entry.timestamp === "string" ? entry.timestamp : undefined,
    label: typeof record.label === "string" ? record.label : undefined,
    children: Array.isArray(record.children)
      ? record.children
          .map(normalizeTreeNode)
          .filter((item): item is SessionTreeNode => item !== null)
      : [],
  };
}

/** 预览的最大字符数：足够看清「这条是什么」，又不至于把树撑大。 */
const TREE_PREVIEW_LIMIT = 200;

/**
 * 按字符截断（不是按 UTF-16 码元）：中文与 emoji 都不能被劈开。
 *
 * @param text 原文。
 * @returns 截断后的预览。
 */
function truncatePreview(text: string): string {
  return Array.from(text).slice(0, TREE_PREVIEW_LIMIT).join("");
}

/**
 * 取节点的一句话预览。
 *
 * 会话里有多种 entry：消息看 `message.content`，压缩 / 分支摘要看 `summary`，
 * 再回退到 `text` / `name`。都没有时用内容块类型占位（例如 `[image, toolCall]`），
 * 这样「看图 / 只调工具」的节点也能看出是什么。
 *
 * @param entry 原始 entry 对象。
 * @returns 预览文本。
 */
function previewEntryText(entry: Record<string, unknown>): string {
  const message = entry.message as Record<string, unknown> | undefined;
  const content = message?.content;

  if (typeof content === "string") return truncatePreview(content);
  if (Array.isArray(content)) {
    for (const block of content) {
      if (!block || typeof block !== "object") continue;
      const item = block as Record<string, unknown>;
      if (item.type === "text" && typeof item.text === "string") {
        return truncatePreview(item.text);
      }
    }
    const kinds = content
      .map((block) =>
        block && typeof block === "object"
          ? String((block as Record<string, unknown>).type ?? "")
          : "",
      )
      .filter((kind) => kind !== "");
    if (kinds.length > 0) return `[${kinds.join(", ")}]`;
  }

  // 压缩 / 分支摘要等非消息 entry：摘要就是它的「正文」。
  for (const key of ["summary", "text", "name"] as const) {
    const value = entry[key];
    if (typeof value === "string" && value.trim() !== "") return truncatePreview(value);
  }
  return "";
}

function normalizeState(data: Record<string, unknown> | undefined): SessionState {
  const raw = data ?? {};
  const rawModel = raw.model as Record<string, unknown> | undefined;

  return {
    model: rawModel ? normalizeModel(rawModel) : undefined,
    thinkingLevel: typeof raw.thinkingLevel === "string" ? raw.thinkingLevel : "off",
    isStreaming: raw.isStreaming === true,
    isCompacting: raw.isCompacting === true,
    sessionFile: typeof raw.sessionFile === "string" ? raw.sessionFile : undefined,
    sessionId: typeof raw.sessionId === "string" ? raw.sessionId : undefined,
    sessionName: typeof raw.sessionName === "string" ? raw.sessionName : undefined,
    messageCount: typeof raw.messageCount === "number" ? raw.messageCount : 0,
    pendingMessageCount:
      typeof raw.pendingMessageCount === "number" ? raw.pendingMessageCount : 0,
  };
}

/**
 * 把原始模型对象转换成渲染进程的 `ModelInfo`。
 *
 * 协议返回的是完整模型定义；界面只需要身份信息，
 * 外加两个会影响输入区与状态栏的能力字段。
 *
 * @param raw 来自 `get_available_models` 或 `get_state` 的原始模型对象。
 * @returns 归一化后的模型信息。
 */
function normalizeModel(raw: Record<string, unknown>): ModelInfo {
  const id = typeof raw.id === "string" ? raw.id : "unknown";
  return {
    provider: typeof raw.provider === "string" ? raw.provider : "unknown",
    id,
    // 提供方未给显示名时，回退到 id。
    name: typeof raw.name === "string" ? raw.name : id,
    contextWindow: typeof raw.contextWindow === "number" ? raw.contextWindow : 0,
    reasoning: raw.reasoning === true,
  };
}

/**
 * 把一条 `extension_ui_request` 收窄为渲染进程认识的联合类型。
 *
 * 扩展是第三方代码，载荷不可信：缺字段、类型不对、选项为空一律返回 null，
 * 由调用方写 stderr 并丢弃，绝不让半截数据进入界面。
 *
 * 参考 docs/rpc-extension-ui.md 的字段表。
 *
 * @param record 原始 stdout 记录。
 * @returns 归一化后的请求；无法识别时返回 null。
 */
export function normalizeExtensionUiRequest(record: PiRecord): ExtensionUiRequest | null {
  const id = typeof record.id === "string" ? record.id : undefined;
  const method = typeof record.method === "string" ? record.method : undefined;
  if (!id || !method) return null;

  /** 可选超时：非正数或非数字一律视为没有。 */
  const timeout =
    typeof record.timeout === "number" && record.timeout > 0 ? record.timeout : undefined;
  const title = typeof record.title === "string" ? record.title : "";

  switch (method) {
    case "select": {
      // 没有可选项的 select 无法呈现，直接判定为无效载荷。
      const options = Array.isArray(record.options)
        ? record.options.filter((item): item is string => typeof item === "string")
        : [];
      if (options.length === 0) return null;
      return { id, method, title, options, timeout };
    }

    case "confirm":
      return {
        id,
        method,
        title,
        message: typeof record.message === "string" ? record.message : undefined,
        timeout,
      };

    case "input":
      return {
        id,
        method,
        title,
        placeholder: typeof record.placeholder === "string" ? record.placeholder : undefined,
        timeout,
      };

    case "editor":
      return {
        id,
        method,
        title,
        prefill: typeof record.prefill === "string" ? record.prefill : undefined,
        timeout,
      };

    case "notify": {
      if (typeof record.message !== "string") return null;
      const kind = record.notifyType;
      return {
        id,
        method,
        message: record.message,
        notifyType: kind === "warning" || kind === "error" ? kind : "info",
      };
    }

    case "setStatus": {
      if (typeof record.statusKey !== "string") return null;
      // statusText 缺省表示清除该键的条目。
      return {
        id,
        method,
        statusKey: record.statusKey,
        statusText: typeof record.statusText === "string" ? record.statusText : undefined,
      };
    }

    case "setWidget": {
      if (typeof record.widgetKey !== "string") return null;
      const lines = Array.isArray(record.widgetLines)
        ? record.widgetLines.filter((line): line is string => typeof line === "string")
        : undefined;
      return {
        id,
        method,
        widgetKey: record.widgetKey,
        widgetLines: lines,
        widgetPlacement: record.widgetPlacement === "belowEditor" ? "belowEditor" : "aboveEditor",
      };
    }

    case "setTitle":
      return typeof record.title === "string" ? { id, method, title: record.title } : null;

    case "set_editor_text":
      return typeof record.text === "string" ? { id, method, text: record.text } : null;

    default:
      // 未知方法（未来新增）：静默忽略即可，不值得报错刷屏。
      return null;
  }
}

/**
 * 把一条原始 stdout 记录收窄为 `PiSessionEvent`，不关心则丢弃。
 *
 * 对未知类型返回 `null` 是有意为之：Pi 可能会新增事件，
 * 而一个未知事件绝不能破坏归并逻辑。下面每个分支都标注了
 * docs/json.md 中定义它的对应章节。
 *
 * @param record 带 `type` 字段的原始记录。
 * @returns 归一化后的事件；界面不关心时返回 null。
 */
export function normalizeEvent(record: PiRecord): PiSessionEvent | null {
  switch (record.type) {
    // ---- agent 与轮次生命周期（docs/json.md "Agent and turn events"）----
    case "agent_start":
      return { type: "agent_start" };

    case "agent_end":
      return { type: "agent_end", willRetry: record.willRetry === true };

    case "agent_settled":
      return { type: "agent_settled", aborted: record.aborted === true };

    case "turn_start":
      return { type: "turn_start" };

    case "turn_end":
      return {
        type: "turn_end",
        message: asAssistantMessage(record.message),
        toolResults: asToolResults(record.toolResults),
      };

    // ---- 消息生命周期（docs/json.md "Message events"）------------------
    case "message_start":
      return { type: "message_start", message: asAgentMessage(record.message) };

    case "message_end":
      // 这是权威的最终消息，渲染进程会用它整体替换流式重建结果。
      return { type: "message_end", message: asAgentMessage(record.message) };

    case "message_update": {
      const nested = normalizeAssistantStreamEvent(record.assistantMessageEvent);
      if (!nested) return null;
      return {
        type: "message_update",
        usage: isUsage(record.usage) ? record.usage : undefined,
        assistantMessageEvent: nested,
      };
    }

    // ---- 工具执行（docs/json.md "Tool execution events"）---------------
    case "tool_execution_start":
      return {
        type: "tool_execution_start",
        toolCallId: String(record.toolCallId ?? ""),
        toolName: String(record.toolName ?? ""),
        args: asArgs(record.args),
      };

    case "tool_execution_update":
      return {
        type: "tool_execution_update",
        toolCallId: String(record.toolCallId ?? ""),
        toolName: String(record.toolName ?? ""),
        args: asArgs(record.args),
        partialResult: asToolPayload(record.partialResult),
      };

    case "tool_execution_end":
      return {
        type: "tool_execution_end",
        toolCallId: String(record.toolCallId ?? ""),
        toolName: String(record.toolName ?? ""),
        result: asToolPayload(record.result),
        isError: record.isError === true,
        durationMs: typeof record.durationMs === "number" ? record.durationMs : undefined,
      };

    // ---- 队列（docs/json.md "Queue and state events"）------------------
    case "queue_update":
      return {
        type: "queue_update",
        steering: (record.steering as string[]) ?? [],
        followUp: (record.followUp as string[]) ?? [],
      };

    // ---- 压缩（docs/json.md "Compaction events"）----------------------
    case "compaction_start":
      return {
        type: "compaction_start",
        reason: normalizeCompactionReason(record.reason),
      };

    case "compaction_end":
      return {
        type: "compaction_end",
        reason: normalizeCompactionReason(record.reason),
        result: asCompactionResult(record.result),
        aborted: record.aborted === true,
        // 失败原因（Pi 在非 aborted 的失败里给出），用于区分「没必要压缩」与真故障。
        errorMessage:
          typeof record.errorMessage === "string" ? record.errorMessage : undefined,
      };

    // ---- 重试（docs/json.md "Retry events"）--------------------------
    case "auto_retry_start":
      return {
        type: "auto_retry_start",
        attempt: Number(record.attempt ?? 0),
        maxAttempts: Number(record.maxAttempts ?? 0),
        delayMs: Number(record.delayMs ?? 0),
        errorMessage: String(record.errorMessage ?? ""),
      };

    case "auto_retry_end":
      return {
        type: "auto_retry_end",
        success: record.success === true,
        attempt: Number(record.attempt ?? 0),
        finalError: typeof record.finalError === "string" ? record.finalError : undefined,
      };

    // 压缩 / 分支摘要的重试：与助手回合的重试是两条独立通道（docs/json.md）。
    case "summarization_retry_scheduled":
      return {
        type: "summarization_retry_scheduled",
        attempt: Number(record.attempt ?? 0),
        maxAttempts: Number(record.maxAttempts ?? 0),
        delayMs: Number(record.delayMs ?? 0),
        errorMessage: String(record.errorMessage ?? ""),
      };

    case "summarization_retry_attempt_start":
      return {
        type: "summarization_retry_attempt_start",
        source: record.source === "branchSummary" ? "branchSummary" : "compaction",
      };

    case "summarization_retry_finished":
      return { type: "summarization_retry_finished" };

    // ---- 其他状态 ------------------------------------------------------
    case "session_info_changed":
      return {
        type: "session_info_changed",
        name: typeof record.name === "string" ? record.name : undefined,
      };

    case "thinking_level_changed":
      return { type: "thinking_level_changed", level: String(record.level ?? "off") };

    // ---- RPC-only 事件（docs/json.md "RPC-only events"）----------------
    case "bash_execution_update":
      return {
        type: "bash_execution_update",
        commandId: typeof record.id === "string" ? record.id : undefined,
        // `delta` 是本次新增的原始输出片段；空/非字符串按空处理（不编造内容）。
        delta: typeof record.delta === "string" ? record.delta : "",
      };

    default:
      // 未知或界面无关的事件（`entry_appended`、`extension_error` 等）被有意忽略。
      return null;
  }
}

/**
 * 检查某个值是否形如协议中的 `Usage` 对象。
 *
 * `message_update` 上的用量是可选的，且在响应完成前可能一直是 0，
 * 因此界面必须容忍它缺席。
 *
 * @param value 来自线上的候选值。
 * @returns 具备界面所需数值字段时返回 true。
 */
function isUsage(value: unknown): value is Usage {
  if (!value || typeof value !== "object") return false;
  const usage = value as Record<string, unknown>;
  return typeof usage.input === "number" && typeof usage.output === "number";
}

/**
 * 把线上值强制转换为工具参数字典。
 * @param value 候选 `args` 值。
 * @returns 该字典本身；缺席时返回空对象。
 */
function asArgs(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

/**
 * 把线上值强制转换为工具结果载荷结构。
 *
 * 工具载荷总带有 `content` 数组；`details` 由工具自行定义，
 * 除可能包含的 `edit` 差异外，对界面而言是不透明的。
 *
 * @param value 候选结果或 partialResult 值。
 * @returns 保证带有 `content` 数组的载荷。
 */
function asToolPayload(value: unknown): {
  content: (TextContent | ImageContent)[];
  details?: unknown;
} {
  if (value && typeof value === "object") {
    const payload = value as Record<string, unknown>;
    return {
      content: Array.isArray(payload.content)
        ? (payload.content as (TextContent | ImageContent)[])
        : [],
      details: payload.details,
    };
  }
  return { content: [] };
}

/**
 * 把线上值强制转换为 `AgentMessage`。
 *
 * 渲染层是防御式渲染，因此这里做结构性转换而非完整校验：
 * 意外的结构只会渲染成一个空气泡。
 *
 * @param value 候选消息。
 * @returns 该消息；缺席时返回占位消息。
 */
function asAgentMessage(value: unknown): AgentMessage {
  if (value && typeof value === "object") return value as AgentMessage;
  return { role: "user", content: "", timestamp: Date.now() };
}

/**
 * 把线上值强制转换为 `AssistantMessage`。
 * @param value `turn_end` 记录中的候选消息。
 * @returns 该消息；缺席时返回最小占位消息。
 */
function asAssistantMessage(value: unknown): AssistantMessage {
  if (value && typeof value === "object") return value as AssistantMessage;
  return {
    role: "assistant",
    content: [],
    provider: "unknown",
    model: "unknown",
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "stop",
    timestamp: Date.now(),
  };
}

/**
 * 把线上值强制转换为工具结果数组。
 * @param value 候选 `toolResults` 数组。
 * @returns 该数组；缺席时返回空数组。
 */
function asToolResults(value: unknown): ToolResultMessage[] {
  return Array.isArray(value) ? (value as ToolResultMessage[]) : [];
}

/**
 * 在结构完好时提取压缩摘要。
 *
 * 压缩被中止或失败时 `result` 缺席，
 * 界面将其视为「压缩没有发生」。
 *
 * @param value 候选 `result` 值。
 * @returns 压缩结果，或 undefined。
 */
function asCompactionResult(value: unknown): CompactionResult | undefined {
  if (!value || typeof value !== "object") return undefined;
  const result = value as Record<string, unknown>;
  if (typeof result.summary !== "string") return undefined;
  return {
    summary: result.summary,
    firstKeptEntryId: String(result.firstKeptEntryId ?? ""),
    tokensBefore: Number(result.tokensBefore ?? 0),
    estimatedTokensAfter: Number(result.estimatedTokensAfter ?? 0),
  };
}

/**
 * 归一化压缩原因，未知值回退为 `manual`。
 * @param reason 原始原因字段。
 * @returns 渲染进程联合类型可接受的原因值。
 */
function normalizeCompactionReason(
  reason: unknown,
): "manual" | "threshold" | "overflow" {
  return reason === "threshold" || reason === "overflow" ? reason : "manual";
}

/**
 * 收窄 `message_update` 中嵌套的 `assistantMessageEvent`。
 *
 * 线上格式只有增量、不含累积快照
 * （docs/json.md "Reconstruct streaming messages"），
 * 这恰好就是渲染进程归并逻辑所需的形式。
 *
 * @param raw 嵌套事件对象。
 * @returns 归一化后的流式事件；无法识别时返回 null。
 */
function normalizeAssistantStreamEvent(raw: unknown): AssistantStreamEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const event = raw as Record<string, unknown>;
  const contentIndex = typeof event.contentIndex === "number" ? event.contentIndex : 0;

  switch (event.type) {
    case "start":
      return { type: "start" };
    case "text_start":
      return { type: "text_start", contentIndex };
    case "text_delta":
      return { type: "text_delta", contentIndex, delta: String(event.delta ?? "") };
    case "text_end":
      return { type: "text_end", contentIndex, content: String(event.content ?? "") };
    case "thinking_start":
      return { type: "thinking_start", contentIndex };
    case "thinking_delta":
      return { type: "thinking_delta", contentIndex, delta: String(event.delta ?? "") };
    case "thinking_end":
      return { type: "thinking_end", contentIndex, content: String(event.content ?? "") };
    case "toolcall_start":
      return {
        type: "toolcall_start",
        contentIndex,
        id: String(event.id ?? ""),
        toolName: String(event.toolName ?? ""),
      };
    case "toolcall_delta":
      return { type: "toolcall_delta", contentIndex, delta: String(event.delta ?? "") };
    case "toolcall_end":
      return { type: "toolcall_end", contentIndex, toolCall: normalizeToolCall(event.toolCall) };
    default:
      return null;
  }
}

/**
 * 归一化 `toolcall_end` 携带的 `ToolCall` 内容块。
 *
 * 该调用是该内容块的权威结果，因此会整体替换
 * `toolcall_delta` 片段累积出的内容。
 *
 * @param value 来自线上的候选工具调用。
 * @returns 保证带有 `id`、`name`、`arguments` 的工具调用。
 */
function normalizeToolCall(value: unknown): ToolCall {
  if (!value || typeof value !== "object") {
    return { type: "toolCall", id: "", name: "unknown", arguments: {} };
  }
  const call = value as Record<string, unknown>;
  return {
    type: "toolCall",
    id: String(call.id ?? ""),
    name: String(call.name ?? "unknown"),
    arguments: asArgs(call.arguments),
  };
}

/**
 * 把 `get_session_stats` 的原始载荷归一化为 `SessionStats`。
 *
 * 处理两类"合法但别扭"的情况（docs/rpc-commands.md#get_session_stats）：
 * - `contextUsage` 可能完全缺席（无模型或未知上下文窗口）；
 * - 刚压缩完时 `contextUsage.tokens` 与 `percent` 为 null。
 *
 * @param data 原始 `data` 字段。
 * @returns 归一化后的统计。
 */
function normalizeStats(data: Record<string, unknown> | undefined): SessionStats {
  const raw = data ?? {};
  const rawTokens = (raw.tokens as Record<string, unknown> | undefined) ?? {};
  const rawContext = raw.contextUsage as Record<string, unknown> | undefined;

  /**
   * 把任意值转成数字，非数字回退为 0。
   * @param value 待转换值。
   * @returns 数字。
   */
  const num = (value: unknown): number => (typeof value === "number" ? value : 0);

  return {
    sessionFile: typeof raw.sessionFile === "string" ? raw.sessionFile : undefined,
    sessionId: typeof raw.sessionId === "string" ? raw.sessionId : "",
    userMessages: num(raw.userMessages),
    assistantMessages: num(raw.assistantMessages),
    toolCalls: num(raw.toolCalls),
    toolResults: num(raw.toolResults),
    totalMessages: num(raw.totalMessages),
    tokens: {
      input: num(rawTokens.input),
      output: num(rawTokens.output),
      cacheRead: num(rawTokens.cacheRead),
      cacheWrite: num(rawTokens.cacheWrite),
      total: num(rawTokens.total),
    },
    cost: num(raw.cost),
    contextUsage: rawContext
      ? {
          // 这里必须保留 null：UI 要区分「未知」与「零占用」。
          tokens: typeof rawContext.tokens === "number" ? rawContext.tokens : null,
          contextWindow: num(rawContext.contextWindow),
          percent: typeof rawContext.percent === "number" ? rawContext.percent : null,
        }
      : undefined,
  };
}
