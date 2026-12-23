/**
 * 内嵌终端面板（实验分支，AGENTS.md §7.15）。
 *
 * 前端只负责 xterm.js 的渲染与输入捕获：
 * - 终端实例与 FitAddon 负责显示 / 自动适配面板尺寸；
 * - 键盘输入经 `window.terminalApi.write` 送往主进程 PTY；
 * - 主进程输出经 `terminalApi.onData` 写回 xterm；
 * - 卸载 / 关闭 / 重启时 dispose PTY，避免留下孤儿 shell。
 *
 * 主题（背景 / 前景 / ANSI 色）与字号跟随应用现有的 CSS 变量与代码字号；
 * 根元素 `html` 的 class / style 变化通过 MutationObserver 同步到 xterm。
 */

import { FitAddon } from "@xterm/addon-fit";
import { Terminal, type ITheme } from "@xterm/xterm";
import { ExternalLink, Loader2, RotateCw, SquareTerminal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Tooltip } from "@renderer/components/ui/tooltip";
import { useSettings } from "@renderer/hooks/useSettings";
import { readableIpcError } from "@renderer/lib/pi-errors";
import { splitTerminalInput } from "@renderer/lib/terminal-input";
import { cn, tilde } from "@renderer/lib/utils";
import type { EmbeddedTerminalExit } from "@shared/types";

/** 面板 props。 */
interface EmbeddedTerminalProps {
  /** 当前 workspace（本地绝对路径或远端 POSIX 路径），只用于展示。 */
  workspace: string;
  /** 远端主机别名；本地终端省略。 */
  host?: string;
  /** 用户家目录（把本机路径缩写为 `~`）。 */
  homeDir?: string;
  /** 关闭面板（卸载组件即回收 PTY）。 */
  onClose: () => void;
  /** 在系统终端中打开同一 workspace / 主机（保留旧入口）。 */
  onOpenExternal: () => void;
}

/** 终端生命周期状态。 */
type TerminalStatus = "connecting" | "ready" | "exited" | "error";

/** 面板内的小图标按钮。 */
function TerminalAction({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <Tooltip label={label} align="end">
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          "flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors",
          "hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40",
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

/**
 * 把 CSS 颜色变量（`H S% L%` 三元组）转成 xterm 可咀嚼的十六进制颜色。
 *
 * 用隐藏探针交给浏览器解析：主题变量可能是 hsl / 未来换成别的 CSS 颜色语法，
 * 不手工做 HSL→RGB 的数学换算，得到 `rgb(...)` 后再转 `#rrggbb`。
 *
 * @param name CSS 自定义属性名（如 `--background`）。
 * @param fallback 解析失败时的兜底色。
 * @returns `#rrggbb`。
 */
function cssVarColor(name: string, fallback: string): string {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!raw) return fallback;
  const probe = document.createElement("span");
  probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;color:hsl(${raw})`;
  document.body.appendChild(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  const match = computed.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/u);
  if (!match) return fallback;
  return `#${[match[1], match[2], match[3]]
    .map((value) => Number(value).toString(16).padStart(2, "0"))
    .join("")}`;
}

/**
 * 读取当前主题下的 xterm 配色。
 *
 * 背景 / 前景跟随应用 token；ANSI 16 色给浅色与深色各一套，
 * 避免浅色背景下 brightWhite 等颜色发白不可读。
 *
 * @returns xterm ITheme。
 */
function buildXtermTheme(): ITheme {
  const dark = document.documentElement.classList.contains("dark");
  const background = cssVarColor("--background", dark ? "#16161a" : "#ffffff");
  const foreground = cssVarColor("--foreground", dark ? "#e8e8ea" : "#1b1b1e");
  const palette: Partial<ITheme> = dark
    ? {
        black: "#1f2026",
        red: "#f07178",
        green: "#a6d189",
        yellow: "#e5c07b",
        blue: "#82aaff",
        magenta: "#c792ea",
        cyan: "#86e1fc",
        white: "#d7dae0",
        brightBlack: "#5c6370",
        brightRed: "#ff8b94",
        brightGreen: "#b9e6a0",
        brightYellow: "#f2d39c",
        brightBlue: "#9ab8ff",
        brightMagenta: "#d9a9f5",
        brightCyan: "#a1ecff",
        brightWhite: "#ffffff",
      }
    : {
        black: "#1b1b1e",
        red: "#c92a2a",
        green: "#2b8a3e",
        yellow: "#a67c00",
        blue: "#1864ab",
        magenta: "#862e9c",
        cyan: "#0b7285",
        white: "#adb5bd",
        brightBlack: "#5c5f66",
        brightRed: "#e03131",
        brightGreen: "#2f9e44",
        brightYellow: "#b08900",
        brightBlue: "#1971c2",
        brightMagenta: "#9c36b5",
        brightCyan: "#0c8599",
        brightWhite: "#f8f9fa",
      };
  return {
    background,
    foreground,
    cursor: foreground,
    cursorAccent: background,
    selectionBackground: dark ? "#3b3b46" : "#cfd8e6",
    ...palette,
  };
}

/**
 * 读取应用当前代码字号（px），夹到可用的终端字号范围。
 *
 * @returns 字号像素值（10–20）。
 */
function resolveFontSize(): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--font-size-code");
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed)) return 13;
  return Math.min(20, Math.max(10, parsed));
}

/**
 * 读取等宽字体栈（跟随应用的 `--font-mono`）。
 *
 * @returns 字体族字符串。
 */
function resolveFontFamily(): string {
  return (
    getComputedStyle(document.documentElement).getPropertyValue("--font-mono").trim() ||
    "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
  );
}

/**
 * 内嵌终端面板。
 */
export function EmbeddedTerminal({
  workspace,
  host,
  homeDir,
  onClose,
  onOpenExternal,
}: EmbeddedTerminalProps): JSX.Element {
  const { t } = useSettings();
  // 翻译函数随语言变化；用 ref 读取，避免切换界面语言时 effect 重跑把终端重启。
  const tRef = useRef(t);
  tRef.current = t;
  const hostRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<TerminalStatus>("connecting");
  const [error, setError] = useState<string | null>(null);
  const [exit, setExit] = useState<{ code: number; signal: number } | null>(null);
  const [shell, setShell] = useState<string | null>(null);
  const [restartToken, setRestartToken] = useState(0);

  /**
   * 建立 xterm ↔ PTY 双向连接。
   *
   * 依赖 `restartToken`：点「重启终端」递增它，effect 清理旧 PTY 后重新创建。
   * StrictMode 双执行时用 `cancelled` 兜住：先到的 create 响应会主动 dispose。
   */
  useEffect(() => {
    let cancelled = false;
    let terminal: Terminal | null = null;
    let fit: FitAddon | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let themeObserver: MutationObserver | null = null;
    let unsubscribeData: (() => void) | null = null;
    let unsubscribeExit: (() => void) | null = null;
    let activeId: string | null = null;
    let localPhase: "connecting" | "ready" | "exited" = "connecting";
    /** 创建响应到达前收到的 data / exit（按 id 缓冲，防止首屏提示符或快速退出丢失）。 */
    const pendingEvents = new Map<
      string,
      Array<{ kind: "data"; data: string } | { kind: "exit"; exit: EmbeddedTerminalExit }>
    >();
    /** 打开面板那一刻的焦点：用于判断用户是否已经主动把焦点移去 Composer。 */
    const initialActive =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    /** 系统「减弱动态效果」变化时同步关闭 / 开启 xterm 光标闪烁。 */
    const onMotionChange = (event: MediaQueryListEvent): void => {
      if (terminal) terminal.options.cursorBlink = !event.matches;
    };

    setStatus("connecting");
    setError(null);
    setExit(null);
    setShell(null);

    /** 写入一批 xterm 输出，并在解析完成后向主进程 ack（流控）。 */
    const writeOutput = (data: string): void => {
      if (!terminal) return;
      terminal.write(data, () => {
        if (!cancelled && activeId !== null) window.terminalApi.ack(activeId);
      });
    };

    /** 标记终端已退出（子进程自行退出或缓冲的 exit 事件）。 */
    const markExited = (payload: EmbeddedTerminalExit): void => {
      activeId = null;
      localPhase = "exited";
      setStatus("exited");
      setExit({ code: payload.exitCode, signal: payload.signal });
    };

    /** 把创建响应前缓冲到的事件按 id 交付给 xterm（保持原顺序）。 */
    const flushBuffered = (): void => {
      if (activeId === null) return;
      const queued = pendingEvents.get(activeId);
      if (!queued) return;
      pendingEvents.delete(activeId);
      for (const item of queued) {
        if (item.kind === "data") {
          if (activeId !== null) writeOutput(item.data);
        } else if (activeId !== null) {
          markExited(item.exit);
        }
      }
    };

    /** 初始化 xterm 并创建后端 PTY。 */
    const boot = async (): Promise<void> => {
      const container = hostRef.current;
      if (!container) return;
      if (!window.terminalApi) {
        setStatus("error");
        setError(tRef.current("terminal.notReady"));
        return;
      }

      terminal = new Terminal({
        // 系统要求减弱动效时关闭光标闪烁（xterm 自带动画不受全局 CSS 媒体查询影响）。
        cursorBlink: !motionQuery.matches,
        fontFamily: resolveFontFamily(),
        fontSize: resolveFontSize(),
        theme: buildXtermTheme(),
        scrollback: 5_000,
        // macOS 上 Option 作为 Meta（终端里的 Alt 键语义：Alt+B / Alt+F 等）。
        macOptionIsMeta: true,
      });
      fit = new FitAddon();
      terminal.loadAddon(fit);

      try {
        terminal.open(container);
        fit.fit();
      } catch (cause) {
        setStatus("error");
        setError(readableIpcError(cause));
        terminal.dispose();
        return;
      }

      motionQuery.addEventListener("change", onMotionChange);

      unsubscribeData = window.terminalApi.onData((payload) => {
        if (activeId !== null) {
          if (payload.id === activeId) writeOutput(payload.data);
          return;
        }
        // 创建响应还没回来（或已经退出）：处于 connecting 时先按 id 缓冲。
        if (localPhase !== "connecting") return;
        const queue = pendingEvents.get(payload.id) ?? [];
        queue.push({ kind: "data", data: payload.data });
        pendingEvents.set(payload.id, queue);
      });
      unsubscribeExit = window.terminalApi.onExit((payload) => {
        if (activeId !== null) {
          if (payload.id === activeId) markExited(payload);
          return;
        }
        if (localPhase !== "connecting") return;
        const queue = pendingEvents.get(payload.id) ?? [];
        queue.push({ kind: "exit", exit: payload });
        pendingEvents.set(payload.id, queue);
      });

      terminal.onData((data) => {
        if (activeId === null) return;
        const id = activeId;
        // 超长粘贴（>1MB）先分片，避免主进程按单次 IPC 上限整段丢弃。
        for (const chunk of splitTerminalInput(data)) window.terminalApi.write(id, chunk);
      });
      terminal.onResize(({ cols, rows }) => {
        if (activeId !== null) window.terminalApi.resize(activeId, cols, rows);
      });

      resizeObserver = new ResizeObserver(() => {
        if (cancelled) return;
        try {
          fit?.fit();
        } catch {
          // 面板隐藏（切到设置页）时尺寸为 0：忽略，回到对话后 ResizeObserver 会再触发。
        }
      });
      resizeObserver.observe(container);

      themeObserver = new MutationObserver(() => {
        if (cancelled || !terminal) return;
        terminal.options.theme = buildXtermTheme();
        terminal.options.fontSize = resolveFontSize();
        terminal.options.fontFamily = resolveFontFamily();
        try {
          fit?.fit();
        } catch {
          // 隐藏态尺寸为 0：忽略。
        }
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class", "style"],
      });

      const createdCols = terminal.cols;
      const createdRows = terminal.rows;
      try {
        const info = await window.terminalApi.create({
          cols: createdCols,
          rows: createdRows,
        });
        if (cancelled) {
          void window.terminalApi.dispose(info.id).catch(() => undefined);
          return;
        }
        activeId = info.id;
        localPhase = "ready";
        setShell(info.shell);
        setStatus("ready");
        // 先交付创建前就到达的输出 / 快速退出事件，再决定是否抢焦点。
        flushBuffered();
        // 创建期间面板可能刚完成布局（甚至已收到尺寸变化但 activeId 还没有，
        // onResize 被丢弃）：再 fit 一次后必须显式把当前 cols/rows 同步给 PTY，
        // 否则 PTY 会一直停在 create 请求时的旧尺寸。
        if (activeId !== null) {
          const beforeCols = terminal.cols;
          const beforeRows = terminal.rows;
          try {
            fit.fit();
          } catch {
            // 忽略。
          }
          const fitChanged =
            terminal.cols !== beforeCols || terminal.rows !== beforeRows;
          // fit 若刚改变尺寸会同步触发 onResize（此时 activeId 已就位）并已发送；
          // 只有 fit 无变化、但创建期间 ResizeObserver 已改过 terminal.cols/rows
          //（当时 onResize 因 activeId 为空被丢弃）才补发，避免重复 IPC。
          if (
            !fitChanged &&
            (terminal.cols !== createdCols || terminal.rows !== createdRows)
          ) {
            window.terminalApi.resize(activeId, terminal.cols, terminal.rows);
          }
          // 只在用户没有把焦点移到其它输入控件时聚焦终端：异步 create 期间
          // 可能已经在 Composer 里打字，无条件 focus 会把按键送进 shell。
          const current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
          const inTerminal = current?.closest("[data-embedded-terminal]") !== null;
          const inOtherField =
            current?.closest("input, textarea, [contenteditable='true']") !== null &&
            !inTerminal;
          const stillInitial = current === initialActive;
          if (
            inTerminal ||
            current === null ||
            current === document.body ||
            (stillInitial && !inOtherField)
          ) {
            terminal.focus();
          }
        }
      } catch (cause) {
        if (cancelled) return;
        localPhase = "exited";
        pendingEvents.clear();
        setStatus("error");
        setError(readableIpcError(cause));
      }
    };

    void boot();

    return () => {
      cancelled = true;
      motionQuery.removeEventListener("change", onMotionChange);
      pendingEvents.clear();
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
      unsubscribeData?.();
      unsubscribeExit?.();
      const id = activeId;
      activeId = null;
      if (id !== null) void window.terminalApi.dispose(id).catch(() => undefined);
      try {
        terminal?.dispose();
      } catch {
        // 已销毁。
      }
      terminal = null;
      fit = null;
    };
  }, [restartToken]);

  const targetTitle = host ? `${host}:${workspace}` : workspace;
  const targetLabel = host
    ? `${host} · ${workspace}`
    : homeDir
      ? tilde(workspace, homeDir)
      : workspace;
  const statusText =
    status === "exited" && exit
      ? exit.signal > 0
        ? t("terminal.exitedSignal", { signal: exit.signal })
        : t("terminal.exited", { code: exit.code })
      : null;
  const restartDisabled = status === "connecting";

  return (
    <section
      data-embedded-terminal=""
      aria-label={t("terminal.title")}
      className="flex h-60 shrink-0 flex-col border-t border-border bg-background"
    >
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border bg-muted/40 px-3">
        <SquareTerminal className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="t-section shrink-0 text-muted-foreground">{t("terminal.title")}</span>
        {shell ? (
          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
            {shell}
          </span>
        ) : null}
        <span
          className="min-w-0 flex-1 truncate font-mono text-2xs text-muted-foreground"
          title={targetTitle}
        >
          {targetLabel}
        </span>
        {statusText ? (
          <span role="status" className="shrink-0 text-2xs text-muted-foreground">
            {statusText}
          </span>
        ) : null}
        <div className="flex shrink-0 items-center gap-0.5">
          <TerminalAction
            label={t("terminal.restart")}
            disabled={restartDisabled}
            onClick={() => setRestartToken((value) => value + 1)}
          >
            {status === "connecting" ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <RotateCw className="size-3.5" />
            )}
          </TerminalAction>
          <TerminalAction label={t("terminal.openSystem")} onClick={onOpenExternal}>
            <ExternalLink className="size-3.5" />
          </TerminalAction>
          <TerminalAction label={t("terminal.close")} onClick={onClose}>
            <X className="size-3.5" />
          </TerminalAction>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        {/* 内层留 padding；xterm 挂到无 padding 的容器上，FitAddon 计算列数才精确。 */}
        <div className="h-full w-full p-2">
          <div ref={hostRef} data-terminal-xterm="" className="h-full w-full" />
        </div>
        {status === "connecting" ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-background/70 text-2xs text-muted-foreground">
            {t("terminal.connecting")}
          </div>
        ) : null}
        {status === "error" ? (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-background/95 px-4 text-center">
            <p role="alert" className="selectable max-w-lg break-all text-2xs text-destructive">
              {error ?? t("common.unknown")}
            </p>
            <button
              type="button"
              onClick={() => setRestartToken((value) => value + 1)}
              className="rounded-md border border-border px-2.5 py-1 text-2xs text-foreground transition-colors hover:bg-accent"
            >
              {t("terminal.restart")}
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
