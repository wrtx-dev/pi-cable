import { readableIpcError } from "@renderer/lib/pi-errors";
/**
 * 多运行时管理（AGENTS.md §7.12）。
 *
 * 界面同一时刻只显示一个运行时，但**主进程里的其他运行时继续跑**：
 * 侧边栏用圆点标出正在生成的会话，点一下就把界面切过去（`usePiAgent` 会重新拉快照，
 * 因此切回即见）。
 *
 * 这里只负责「有哪些运行时、当前是哪个、怎么开/关」，不碰会话内容。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { HealthReport, RuntimeInfo, RuntimeTarget } from "@shared/types";

/** `ensure` 的结果：成功带 id，失败带可读原因。 */
export type EnsureResult = { ok: true; id: string } | { ok: false; error: string };

/** 对外暴露的运行时控制器。 */
export interface RuntimesController {
  /** 全部正在运行的会话（按创建顺序）。 */
  runtimes: RuntimeInfo[];
  /** 当前显示的运行时 id；没有运行时为 null。 */
  activeId: string | null;
  /** 预检结果（`pi` 是否可用、解析出的 workspace）。 */
  health: HealthReport | null;
  /** 是否需要用户先选一个项目（§7.10）：没有运行时且没有可信 workspace。 */
  needsWorkspace: boolean;
  /** 是否正在切换/创建运行时（期间禁用输入）。 */
  switching: boolean;
  /** 最近一次失败原因（可读文本）。 */
  error: string | null;
  /**
   * 确保某个会话有进程在跑，并切过去。
   *
   * 返回判别式结果：成功带运行时 id，失败带可读原因（同时写入错误横幅）。
   * 调用方需要就地展示失败原因时（例如「新建工作区」对话框）直接用 `error`。
   */
  ensure: (target: RuntimeTarget) => Promise<EnsureResult>;
  /** 切到已有运行时。 */
  activate: (runtimeId: string) => void;
  /**
   * 结束一个运行时（内部会先中止正在进行的生成）。
   *
   * @param runtimeId 运行时 id。
   */
  dispose: (runtimeId: string) => Promise<void>;
  /** 重启全部运行时（后端类配置变更后使用）。 */
  restartAll: () => Promise<void>;
  /**
   * 重载某个运行时（对齐 TUI `/reload`）：重启子进程并切回原会话。
   *
   * 运行时 id 会变，这里负责把列表与活动 id 一起换掉。
   *
   * @returns 成功为 true；失败为 false（原因已写入错误横幅）。
   */
  reload: (runtimeId: string) => Promise<boolean>;
  /** 清空错误提示。 */
  clearError: () => void;
}

/**
 * 订阅并管理全部运行时。
 *
 * @returns 控制器。
 */
export function useRuntimes(): RuntimesController {
  const [runtimes, setRuntimes] = useState<RuntimeInfo[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthReport | null>(null);
  const [needsWorkspace, setNeedsWorkspace] = useState(false);
  const [switching, setSwitching] = useState(false);
  /**
   * 正在进行的「切换 / 创建」次数。
   *
   * 并发 ensure（连点两个会话、或新建会话时又点了另一个）下不能用单个布尔：
   * 先完成的那次会把开关置假，界面上的输入框于是在另一次还没准备好时就被放开了。
   */
  const switchingRef = useRef(0);
  const [error, setError] = useState<string | null>(null);

  /** 当前活动 id 的镜像，避免回调里读到旧值。 */
  const activeRef = useRef<string | null>(null);
  activeRef.current = activeId;

  /** 运行时列表镜像：主进程推送「已关闭」时要在这里找「还剩谁」。 */
  const runtimesRef = useRef<RuntimeInfo[]>([]);
  runtimesRef.current = runtimes;

  /**
   * 合并一个运行时到列表（新建或更新）。
   *
   * @param info 运行时描述。
   */
  const upsert = useCallback((info: RuntimeInfo) => {
    setRuntimes((previous) => {
      const index = previous.findIndex((item) => item.id === info.id);
      if (index === -1) return [...previous, info];
      const next = [...previous];
      next[index] = { ...next[index], ...info };
      return next;
    });
  }, []);

  /**
   * 切换到某个运行时。
   *
   * @param runtimeId 运行时 id。
   */
  const activate = useCallback((runtimeId: string) => {
    setActiveId(runtimeId);
    setNeedsWorkspace(false);
    // 主进程据此决定「当前 workspace」（终端 / 技能 / MCP 的作用范围）。
    void window.runtimeApi.setActive(runtimeId);
  }, []);

  /**
   * 开始一次「切换 / 创建」：引用计数 +1 并置 `switching`。
   *
   * @returns 结束函数（引用计数 -1，归零时复位 `switching`）。
   */
  const beginSwitching = useCallback((): (() => void) => {
    switchingRef.current += 1;
    setSwitching(true);
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      switchingRef.current = Math.max(0, switchingRef.current - 1);
      if (switchingRef.current === 0) setSwitching(false);
    };
  }, []);

  // 首屏：读健康状态与已有运行时；没有就按 workspace 决议开一个。
  useEffect(() => {
    let cancelled = false;

    const boot = async (): Promise<void> => {
      const report = await window.piApi.health().catch(() => null);
      if (cancelled) return;
      setHealth(report);

      const existing = await window.runtimeApi.list().catch(() => []);
      if (cancelled) return;

      if (existing.length > 0) {
        setRuntimes(existing);
        activate(existing[0].id);
        return;
      }

      if (!report || !report.ok) return;

      // §7.10：没有可信工作目录时不自动开会话，先让用户选项目。
      if (report.workspace.path === null) {
        setNeedsWorkspace(true);
        return;
      }

      const end = beginSwitching();
      try {
        // 不创建目录：`config.cwd` 填错时必须报「工作目录不存在」（§7.10），
        // 静默 mkdir 会让 agent 在拼错的空目录里工作。
        const created = await window.runtimeApi.ensure({
          workspace: report.workspace.path,
          createDirectory: false,
        });
        if (cancelled) return;
        upsert(created.info);
        activate(created.info.id);
      } catch (cause) {
        // 统一去掉 IPC 包装（`Error invoking remote method '…': Error: …`），
        // 否则用户看到的是调用栈外的技术噪声而不是「工作目录不存在」。
        if (!cancelled) setError(readableIpcError(cause));
      } finally {
        end();
      }
    };

    void boot();
    return () => {
      cancelled = true;
    };
  }, [activate, beginSwitching, upsert]);

  // 运行时列表变化（新建 / 更名 / 生成状态 / 关闭）。
  useEffect(
    () =>
      window.runtimeApi.onRuntime((payload) => {
        if ("closed" in payload) {
          setRuntimes((previous) => previous.filter((item) => item.id !== payload.id));
          if (activeRef.current === payload.id) {
            // 当前这个被关掉（用户点了「结束运行」，或进程崩溃被主进程摘除）：
            // 还有别的运行时就直接切过去，否则界面会停在「未连接」这个死路上。
            const next = runtimesRef.current.find((item) => item.id !== payload.id);
            if (next) activate(next.id);
            else setActiveId(null);
          }
          return;
        }
        upsert(payload);
      }),
    [upsert],
  );

  const ensure = useCallback(
    async (target: RuntimeTarget): Promise<EnsureResult> => {
      const end = beginSwitching();
      setError(null);
      try {
        const created = await window.runtimeApi.ensure(target);
        upsert(created.info);
        activate(created.info.id);
        return { ok: true, id: created.info.id };
      } catch (cause) {
        const message = readableIpcError(cause);
        setError(message);
        return { ok: false, error: message };
      } finally {
        end();
        void window.piApi.health().then(setHealth).catch(() => undefined);
      }
    },
    [activate, beginSwitching, upsert],
  );

  /**
   * 结束一个运行时。
   *
   * 中止（abort）由主进程的 `runtime:dispose` 内部完成 —— 这里不再单独发一次：
   * 两次 abort 会让 Pi 收到两条重复命令，第二次必然报错，白白多一次往返。
   *
   * @param runtimeId 运行时 id。
   */
  const dispose = useCallback(
    async (runtimeId: string) => {
      try {
        await window.runtimeApi.dispose(runtimeId);
      } catch {
        // 子进程可能已经退出：从列表里移除即可。
      }
      // 先算再改：setState 的 updater 里不能带副作用（StrictMode 会跑两次）。
      const remaining = runtimesRef.current.filter((item) => item.id !== runtimeId);
      setRuntimes(remaining);
      if (activeRef.current !== runtimeId) return;
      // 关掉的正是当前显示的会话：还有别的运行时就切过去，别把界面停在「没有会话」上
      // （后台可能还有正在生成的会话，用户显然是在等它）。与进程崩溃被摘除时同一套处理。
      const next = remaining[0];
      if (next) activate(next.id);
      else setActiveId(null);
    },
    [activate],
  );

  const restartAll = useCallback(async () => {
    // 以**当前活动**运行时为准（不是列表第一个）：重启后要回到用户正在看的那个项目。
    const active = runtimes.find((item) => item.id === activeRef.current) ?? runtimes[0];
    const workspace = active?.workspace ?? health?.cwd;
    const sessionFile = active?.sessionFile;

    // 重启期间必须给反馈：停进程 + 重建可能要几秒，不发 switching 的话
    // 输入框仍可输入，消息会发给一个已经不存在的运行时。
    const end = beginSwitching();
    setError(null);
    try {
      await Promise.all(
        runtimes.map((item) => window.runtimeApi.dispose(item.id).catch(() => undefined)),
      );
      setRuntimes([]);
      setActiveId(null);
      if (!workspace) return;

      // §7.8：只有 workspace 没变时才恢复原会话；改过 cwd 就保持全新会话，
      // 否则切回旧会话会把 Pi 的工作目录退回旧值，抵消用户的改动。
      const report = await window.piApi.health().catch(() => null);
      setHealth(report);
      const sameWorkspace = !report?.cwd || report.cwd === workspace;
      await ensure({
        workspace,
        sessionFile: sameWorkspace ? sessionFile : undefined,
        // 重启前的工作目录可能已被删除：报错而不是悄悄重建。
        createDirectory: false,
      });
    } finally {
      end();
    }
  }, [beginSwitching, ensure, health?.cwd, runtimes]);

  /**
   * 重载单个运行时（重启子进程，重新读取扩展 / 技能 / 模板 / 设置）。
   *
   * @param runtimeId 目标运行时。
   */
  const reload = useCallback(
    async (runtimeId: string): Promise<boolean> => {
      const end = beginSwitching();
      try {
        const { info } = await window.runtimeApi.reload(runtimeId);
        // 进程换了，id 也换了：列表里替换掉旧条目并切到新的那个。
        setRuntimes((previous) => [
          ...previous.filter((item) => item.id !== runtimeId && item.id !== info.id),
          info,
        ]);
        activate(info.id);
        return true;
      } catch (error) {
        // 旧进程已经被 dispose：不管失败原因是什么，都不能把它留在列表里
        // （否则界面看起来正常，但每条命令都报「运行时已结束」）。
        setRuntimes((previous) => previous.filter((item) => item.id !== runtimeId));
        if (activeRef.current === runtimeId) setActiveId(null);
        setError(readableIpcError(error));
        return false;
      } finally {
        end();
      }
    },
    [activate, beginSwitching],
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    runtimes,
    activeId,
    health,
    needsWorkspace,
    switching,
    error,
    ensure,
    activate,
    dispose,
    restartAll,
    reload,
    clearError,
  };
}
