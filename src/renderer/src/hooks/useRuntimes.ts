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
  /** 确保某个会话有进程在跑，并切过去；失败返回 null。 */
  ensure: (target: RuntimeTarget) => Promise<string | null>;
  /** 切到已有运行时。 */
  activate: (runtimeId: string) => void;
  /**
   * 结束一个运行时。
   *
   * @param runtimeId 运行时 id。
   * @param abort 是否先中止正在进行的生成（默认 true）。
   */
  dispose: (runtimeId: string, abort?: boolean) => Promise<void>;
  /** 重启全部运行时（后端类配置变更后使用）。 */
  restartAll: () => Promise<void>;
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

      setSwitching(true);
      try {
        const created = await window.runtimeApi.ensure({ workspace: report.workspace.path });
        if (cancelled) return;
        upsert(created.info);
        activate(created.info.id);
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        if (!cancelled) setSwitching(false);
      }
    };

    void boot();
    return () => {
      cancelled = true;
    };
  }, [activate, upsert]);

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
    async (target: RuntimeTarget): Promise<string | null> => {
      setSwitching(true);
      setError(null);
      try {
        const created = await window.runtimeApi.ensure(target);
        upsert(created.info);
        activate(created.info.id);
        return created.info.id;
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
        return null;
      } finally {
        setSwitching(false);
        void window.piApi.health().then(setHealth).catch(() => undefined);
      }
    },
    [activate, upsert],
  );

  const dispose = useCallback(async (runtimeId: string, abort = true) => {
    try {
      // `abort` 先礼后兵：让 Pi 把这一轮收尾（工具进程、会话落盘），
      // 再停子进程；主进程在 `dispose` 里也会兜一次，这里显式说明意图。
      if (abort) await window.runtimeApi.abort(runtimeId).catch(() => undefined);
      await window.runtimeApi.dispose(runtimeId);
    } catch {
      // 子进程可能已经退出：从列表里移除即可。
    }
    setRuntimes((previous) => previous.filter((item) => item.id !== runtimeId));
    if (activeRef.current === runtimeId) setActiveId(null);
  }, []);

  const restartAll = useCallback(async () => {
    // 以**当前活动**运行时为准（不是列表第一个）：重启后要回到用户正在看的那个项目。
    const active = runtimes.find((item) => item.id === activeRef.current) ?? runtimes[0];
    const workspace = active?.workspace ?? health?.cwd;
    const sessionFile = active?.sessionFile;

    await Promise.all(
      runtimes.map((item) => window.runtimeApi.dispose(item.id).catch(() => undefined)),
    );
    setRuntimes([]);
    setActiveId(null);
    if (!workspace) return;

    // §7.8：只有 workspace 没变时才恢复原会话；改过 cwd 就保持全新会话，
    // 否则切回旧会话会把 Pi 的工作目录退回旧值，抵消用户的改动。
    const report = await window.piApi.health().catch(() => null);
    const sameWorkspace = !report?.cwd || report.cwd === workspace;
    await ensure({ workspace, sessionFile: sameWorkspace ? sessionFile : undefined });
  }, [ensure, health?.cwd, runtimes]);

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
    clearError,
  };
}
