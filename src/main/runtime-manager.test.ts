/**
 * 多运行时管理器的单元测试（AGENTS.md §7.12）。
 *
 * 覆盖的都是**只有多会话并行时才会暴露**的路径：
 * - 同一会话被连点两次时不能起两个进程，也不能在进程起来之前去 `getState()`；
 * - 启动中 / 刚被点开的运行时不能被「空闲回收」杀掉；
 * - 复用失败（进程刚好退出）要自动摘掉重建，而不是把报错推给用户；
 * - 任何摘除路径都要回调 `onDispose`（合帧器等附属资源靠它释放）；
 * - 会话键随会话一起搬（新建 / 切换会话后不能复用错进程）。
 */

import { describe, expect, it, vi } from "vitest";
import type { SessionState } from "../shared/types";
import type { PiService } from "./pi-service";
import { RuntimeManager } from "./runtime-manager";

/** 构造一个最小的会话状态。 */
function state(patch: Partial<SessionState> = {}): SessionState {
  return {
    sessionFile: undefined,
    sessionName: undefined,
    model: { provider: "test", id: "test" },
    thinkingLevel: "off",
    isStreaming: false,
    isCompacting: false,
    ...patch,
  } as SessionState;
}

/** 假的 `PiService`：只实现管理器会碰到的成员。 */
interface FakeService {
  /** 记录 stop 是否被调用。 */
  stopped: boolean;
  /** 是否已经「启动」（仅用于断言不应该在启动前拉状态）。 */
  started: boolean;
  /** 模拟 `!command` 是否正在跑。 */
  bashRunning: boolean;
  isBashRunning(): boolean;
  getState(): Promise<SessionState>;
  stop(): Promise<void>;
  getPendingExtensionUi(): unknown[];
}

/**
 * 造一个运行时管理器与它的假服务集合。
 *
 * @param options.sessionFile 启动后返回的会话文件。显式传 `undefined` 表示
 *   「新建未落盘」：此时运行时的会话键停在 `<workspace>#new`（「复用同一进程」的场景）；
 *   省略该字段则默认返回 `/s/new.jsonl`（会话键变成文件路径）。
 * @returns 管理器、创建过的服务列表、`onDispose` 的调用记录。
 */
function setup(options: { sessionFile?: string } = {}): {
  manager: RuntimeManager;
  created: FakeService[];
  disposed: string[];
  start: (service: PiService, options: { workspace: string; sessionFile?: string }) => Promise<SessionState>;
} {
  // 注意不能用「默认参数」表达「未落盘」：显式传 undefined 会触发默认值。
  const sessionFile = "sessionFile" in options ? options.sessionFile : "/s/new.jsonl";
  const created: FakeService[] = [];
  const disposed: string[] = [];

  const manager: RuntimeManager = new RuntimeManager(
    () => {
      const service: FakeService = {
        stopped: false,
        started: false,
        bashRunning: false,
        isBashRunning: () => service.bashRunning,
        getState: async () => {
          // 真实实现里 transport 还没起来时 `getState()` 会抛「Pi 未运行」，
          // 这里用同一语义模拟：调用方（ensure）必须在启动完成之后才拉状态。
          if (!service.started) throw new Error("Pi 未运行");
          return state({ sessionFile });
        },
        stop: async () => {
          service.stopped = true;
        },
        getPendingExtensionUi: () => [],
      };
      created.push(service);
      return service as unknown as PiService;
    },
    () => undefined,
    () => undefined,
    (runtimeId) => disposed.push(runtimeId),
  );

  const start = async (service: PiService): Promise<SessionState> => {
    const fake = service as unknown as FakeService;
    // 模拟 spawn + 握手耗时：这段时间里运行时是「启动中」，不可回收。
    await new Promise((resolve) => setTimeout(resolve, 5));
    fake.started = true;
    return state({ sessionFile });
  };

  return { manager, created, disposed, start };
}

describe("RuntimeManager.ensure", () => {
  it("同一会话并发 ensure 只起一个进程", async () => {
    const { manager, created, start } = setup();

    const [a, b] = await Promise.all([
      manager.ensure({ workspace: "/w" }, start),
      manager.ensure({ workspace: "/w" }, start),
    ]);

    expect(created).toHaveLength(1);
    expect(a.info.id).toBe(b.info.id);
    expect(manager.list()).toHaveLength(1);
  });

  it("moveTo 对远端 workspace 不做本机 normalize/resolve", async () => {
    const { manager, start } = setup();
    const { info } = await manager.ensure(
      { workspace: "/srv/remote//app", host: "thinkpad" },
      start,
    );
    expect(manager.moveTo(info.id, "/srv/remote//next")).toBe(true);
    expect(manager.info(info.id)?.workspace).toBe("/srv/remote//next");
    expect(manager.info(info.id)?.host).toBe("thinkpad");
  });

  it("不同 freshKey 的新会话各自起一个进程（点了要有反应）", async () => {
    // 未落盘的新会话：会话键停在 `#new`，正是会「点了没反应」的场景。
    const { manager, created, start } = setup({ sessionFile: undefined });

    const a = await manager.ensure({ workspace: "/w", freshKey: "1" }, start);
    const b = await manager.ensure({ workspace: "/w", freshKey: "2" }, start);

    expect(created).toHaveLength(2);
    expect(a.info.id).not.toBe(b.info.id);

    // 同一个 freshKey 仍然复用：连点只开一个。
    const again = await manager.ensure({ workspace: "/w", freshKey: "2" }, start);
    expect(created).toHaveLength(2);
    expect(again.info.id).toBe(b.info.id);
  });

  it("带 freshKey 的会话落盘后再回到未落盘，键仍带令牌（不会撞上别的会话）", async () => {
    const { manager, created, start } = setup({ sessionFile: undefined });
    const { info } = await manager.ensure({ workspace: "/w", freshKey: "7" }, start);

    // 会话落盘：键搬去文件路径。
    manager.update(info.id, { sessionFile: "/s/a.jsonl" });
    const another = await manager.ensure({ workspace: "/w", freshKey: "8" }, start);
    expect(another.info.id).not.toBe(info.id);

    // 再 new_session：回到 `#new#7`，不能复用到 `#new#8` 那个进程。
    manager.update(info.id, { sessionFile: null });
    const again = await manager.ensure({ workspace: "/w", freshKey: "7" }, start);
    expect(again.info.id).toBe(info.id);
    expect(created).toHaveLength(2);
  });

  it("同一会话并发 ensure 只起一个进程（带 freshKey 也一样）", async () => {
    const { manager, created, start } = setup({ sessionFile: undefined });

    const [a, b] = await Promise.all([
      manager.ensure({ workspace: "/w", freshKey: "x" }, start),
      manager.ensure({ workspace: "/w", freshKey: "x" }, start),
    ]);

    expect(created).toHaveLength(1);
    expect(a.info.id).toBe(b.info.id);
  });

  it("启动中的运行时不可回收（否则会杀掉半个进程）", async () => {
    const { manager, start } = setup();

    const booting = manager.ensure({ workspace: "/w" }, start);
    await Promise.resolve();
    const id = manager.list()[0]?.id;

    expect(id).toBeDefined();
    expect(manager.canRecycle(id as string)).toBe(false);

    await booting;
    // 启动完成但仍在「刚被认领」的保护窗口内：切走时也不该被当场回收。
    expect(manager.canRecycle(id as string)).toBe(false);
  });

  it("渲染层 setActive 之后立即解除保护（否则空闲进程会多挂 5 秒）", async () => {
    const { manager, start } = setup();
    const { info } = await manager.ensure({ workspace: "/w" }, start);
    expect(manager.canRecycle(info.id)).toBe(false);

    manager.acknowledge(info.id);
    expect(manager.canRecycle(info.id)).toBe(true);
  });

  it("保护窗口到期后空闲运行时可以回收，有任务时不行", async () => {
    const { manager, start } = setup();
    const { info } = await manager.ensure({ workspace: "/w" }, start);

    // 有任务：生成中 / 等扩展回答，都不回收。
    manager.update(info.id, { busy: true });
    expect(manager.canRecycle(info.id)).toBe(false);
    manager.update(info.id, { busy: false, streaming: true });
    expect(manager.canRecycle(info.id)).toBe(false);
    manager.update(info.id, { streaming: false });

    // 空闲但还在保护窗口内。
    expect(manager.canRecycle(info.id)).toBe(false);

    // 把保护窗口推到过去，模拟「已经用过一段时间」。
    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.now() + 60_000);
      expect(manager.canRecycle(info.id)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("tab 保活的运行时不会被空闲回收；取消保活后恢复可回收", async () => {
    const { manager, start } = setup();
    const { info } = await manager.ensure({ workspace: "/w" }, start);
    manager.acknowledge(info.id);
    expect(manager.canRecycle(info.id)).toBe(true);

    manager.setPinnedRuntimeIds([info.id, "rt-unknown", 123 as unknown as string]);
    expect(manager.isPinned(info.id)).toBe(true);
    expect(manager.canRecycle(info.id)).toBe(false);

    manager.setPinnedRuntimeIds([]);
    expect(manager.isPinned(info.id)).toBe(false);
    expect(manager.canRecycle(info.id)).toBe(true);
  });

  it("有 `!command` 在跑时不能按空闲回收", async () => {
    const { manager, created, start } = setup();
    const { info } = await manager.ensure({ workspace: "/w" }, start);
    manager.acknowledge(info.id);
    // 刚 ensure 完仍在保护窗口；这里直接构造一个已过保护窗口的条目验证 bash 判据。
    const fake = created[0] as FakeService;
    fake.bashRunning = true;
    expect(manager.canRecycle(info.id)).toBe(false);
    // 即使 busy 未同步，也要动态检查 service.isBashRunning()。
    manager.update(info.id, { busy: false });
    expect(manager.canRecycle(info.id)).toBe(false);
    fake.bashRunning = false;
    manager.refreshBusy(info.id);
    expect(manager.canRecycle(info.id)).toBe(true);
  });

  it("复用失败（进程刚好退出）时摘掉重建，而不是把报错抛给界面", async () => {
    // 用「新建未落盘」的会话：会话键停在 `<workspace>#new`，第二次 ensure 会走复用分支。
    const { manager, created, start } = setup({ sessionFile: undefined });
    const first = await manager.ensure({ workspace: "/w" }, start);
    // 进程后来死掉：`getState()` 开始抛错。
    created[0].started = false;

    const second = await manager.ensure({ workspace: "/w" }, start);

    expect(created).toHaveLength(2);
    expect(second.info.id).not.toBe(first.info.id);
    expect(manager.list()).toHaveLength(1);
  });

  it("复用时进程已死 + 并发 ensure：只重建一个进程（共用 in-flight）", async () => {
    const { manager, created, start } = setup({ sessionFile: undefined });
    await manager.ensure({ workspace: "/w" }, start);
    // 让复用分支的 getState 统一失败（模拟刚退出），并发两次 ensure。
    created[0].started = false;
    const [a, b] = await Promise.all([
      manager.ensure({ workspace: "/w" }, start),
      manager.ensure({ workspace: "/w" }, start),
    ]);

    expect(created).toHaveLength(2);
    expect(a.info.id).toBe(b.info.id);
    expect(manager.list()).toHaveLength(1);
  });

  it("复用等待 getState 期间被 disposeAll：不返回死运行时也不重建进程", async () => {
    const { manager, created, start } = setup({ sessionFile: undefined });
    await manager.ensure({ workspace: "/w" }, start);
    const first = created[0]!;
    let release: ((value: SessionState) => void) | undefined;
    first.getState = () =>
      new Promise<SessionState>((resolve) => {
        release = resolve;
      });

    const pending = manager.ensure({ workspace: "/w" }, start);
    await manager.disposeAll();
    release?.(state({ sessionFile: undefined }));
    await expect(pending).rejects.toThrow();
    expect(created).toHaveLength(1);
  });

  it("复用等待 getState 期间被 disposeAll 且 getState 失败：不重建进程", async () => {
    // 真实的 `PiService.stop()` 会用 TransportGoneError 拒掉在途 getState；
    // 旧实现把这次失败当成「进程刚好死掉」，随即在 disposeAll 之后重建一个。
    const { manager, created, start } = setup({ sessionFile: undefined });
    await manager.ensure({ workspace: "/w" }, start);
    const first = created[0]!;
    let fail: ((error: Error) => void) | undefined;
    first.getState = () =>
      new Promise<SessionState>((_resolve, reject) => {
        fail = reject;
      });

    const pending = manager.ensure({ workspace: "/w" }, start);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await manager.disposeAll();
    fail?.(new Error("Pi 未运行"));

    await expect(pending).rejects.toThrow();
    expect(created).toHaveLength(1);
  });

  it("disposeAll 之后再 ensure 直接拒绝，不再起新进程", async () => {
    const { manager, created, start } = setup();
    await manager.disposeAll();

    await expect(manager.ensure({ workspace: "/w" }, start)).rejects.toThrow();
    expect(created).toHaveLength(0);
  });

  it("create 正在启动时 disposeAll：启动完成后不放回索引也不重建", async () => {
    const { manager, created, start } = setup();
    let releaseStart: (() => void) | undefined;
    const slowStart: typeof start = async (service, options) => {
      await new Promise<void>((resolve) => {
        releaseStart = resolve;
      });
      return start(service, options);
    };

    const pending = manager.ensure({ workspace: "/w" }, slowStart);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await manager.disposeAll();
    releaseStart?.();

    await expect(pending).rejects.toThrow();
    expect(created).toHaveLength(1);
    expect(created[0]?.stopped).toBe(true);
    expect(manager.list()).toHaveLength(0);
  });

  it("同一会话复用已有进程，不重复启动", async () => {
    const { manager, created, start } = setup({ sessionFile: undefined });
    const first = await manager.ensure({ workspace: "/w" }, start);
    const second = await manager.ensure({ workspace: "/w" }, start);

    expect(created).toHaveLength(1);
    expect(second.info.id).toBe(first.info.id);
  });
});

describe("RuntimeManager 远程主机（§4.2）", () => {
  it("同一 workspace 在不同主机上是两个运行时（不会复用到本机进程）", async () => {
    const { manager, created, start } = setup({ sessionFile: undefined });

    const local = await manager.ensure({ workspace: "/w", freshKey: "1" }, start);
    const remote = await manager.ensure({ workspace: "/w", freshKey: "1", host: "thinkpad" }, start);

    expect(created).toHaveLength(2);
    expect(local.info.id).not.toBe(remote.info.id);
    expect(local.info.host).toBeUndefined();
    expect(remote.info.host).toBe("thinkpad");
  });

  it("远端会话文件路径按主机区分，且不被本机 resolve 改写", async () => {
    const { manager, created, start } = setup({ sessionFile: "/home/u/.pi/agent/sessions/a/b.jsonl" });

    const a = await manager.ensure(
      { workspace: "/w", sessionFile: "/home/u/.pi/agent/sessions/a/b.jsonl", host: "thinkpad" },
      start,
    );
    const b = await manager.ensure(
      { workspace: "/w", sessionFile: "/home/u/.pi/agent/sessions/a/b.jsonl", host: "ser" },
      start,
    );
    // 同一台机器上的同一会话仍然复用。
    const again = await manager.ensure(
      { workspace: "/w", sessionFile: "/home/u/.pi/agent/sessions/a/b.jsonl", host: "thinkpad" },
      start,
    );

    expect(created).toHaveLength(2);
    expect(a.info.id).toBe(again.info.id);
    expect(a.info.id).not.toBe(b.info.id);
    // 远端路径原样保留（若被 resolve 处理，尾段结构会变）。
    expect(a.info.sessionFile).toBe("/home/u/.pi/agent/sessions/a/b.jsonl");
  });
});

describe("RuntimeManager 会话键", () => {
  it("新建会话后旧键不再指向该进程", async () => {
    const { manager, created, start } = setup();
    const { info } = await manager.ensure({ workspace: "/w" }, start);
    // `new_session` 之后：会话文件清空，键回到 `#new`。
    manager.update(info.id, { sessionFile: null });

    const again = await manager.ensure({ workspace: "/w" }, start);
    expect(created).toHaveLength(1);
    expect(again.info.id).toBe(info.id);
    expect(again.info.sessionFile).toBeUndefined();
  });

  it("切到另一个会话文件时按路径复用同一个进程", async () => {
    const { manager, created, start } = setup();
    const { info } = await manager.ensure({ workspace: "/w" }, start);
    manager.update(info.id, { sessionFile: "/s/other.jsonl" });

    const byPath = await manager.ensure(
      { workspace: "/w", sessionFile: "/s/other.jsonl" },
      start,
    );
    expect(created).toHaveLength(1);
    expect(byPath.info.id).toBe(info.id);

    // 旧路径不应该再被复用（否则会把消息发错会话）。
    const old = await manager.ensure({ workspace: "/w", sessionFile: "/s/new.jsonl" }, start);
    expect(old.info.id).not.toBe(info.id);
    expect(created).toHaveLength(2);
  });
});

describe("RuntimeManager 摘除路径", () => {
  it("dispose / disposeAll 都回调 onDispose 并停掉进程", async () => {
    const { manager, created, disposed, start } = setup();
    const a = await manager.ensure({ workspace: "/w1" }, start);
    const b = await manager.ensure({ workspace: "/w2" }, start);

    await manager.dispose(a.info.id);
    expect(disposed).toEqual([a.info.id]);
    expect(created[0].stopped).toBe(true);

    await manager.disposeAll();
    expect(disposed).toEqual([a.info.id, b.info.id]);
    expect(created[1].stopped).toBe(true);
    expect(manager.list()).toHaveLength(0);
  });

  it("重复 dispose 不会重复回调", async () => {
    const { manager, disposed, start } = setup();
    const { info } = await manager.ensure({ workspace: "/w" }, start);

    expect(await manager.dispose(info.id)).toBe(true);
    expect(await manager.dispose(info.id)).toBe(false);
    expect(disposed).toEqual([info.id]);
  });
});

describe("RuntimeManager 对外描述", () => {
  it("list / info 不含 service 等不可克隆字段（IPC 结构化克隆会直接失败）", async () => {
    const { manager, start } = setup();
    const { info } = await manager.ensure({ workspace: "/w" }, start);

    for (const item of [...manager.list(), manager.info(info.id)]) {
      expect(item).not.toBeNull();
      expect(Object.keys(item as object).sort()).toEqual(
        ["busy", "host", "id", "sessionFile", "streaming", "title", "workspace"].sort(),
      );
    }
  });

  it("busy 变化只在真的变化时通知一次（圆点点亮与熄灭都要推）", async () => {
    const statuses: Array<{ id: string; busy: boolean }> = [];
    const manager = new RuntimeManager(
      () =>
        ({
          getState: async () => state(),
          stop: async () => undefined,
          getPendingExtensionUi: () => [],
        }) as unknown as PiService,
      (runtimeId, busy) => statuses.push({ id: runtimeId, busy }),
    );
    const { info } = await manager.ensure({ workspace: "/w" }, async () => state());

    manager.update(info.id, { busy: true });
    manager.update(info.id, { busy: true });
    manager.update(info.id, { busy: false });

    expect(statuses.map((item) => item.busy)).toEqual([true, false]);
  });
});
