/**
 * 多运行时的**集成**冒烟测试（需要本机装好 `pi`，否则整组跳过）。
 *
 * 单元测试用的是假服务，验证的是管理器自己的逻辑；这里用真实的
 * `pi --mode rpc` 验证「多会话并行」这条链确实成立：
 * 1. 两个不同 workspace 的会话各起一个子进程，同时存活；
 * 2. 会话文件互不相同，各自落在自己的会话桶里；
 * 3. 关掉其中一个，另一个仍然能响应请求（进程与请求路由没有互相牵连）。
 *
 * 刻意不发 `prompt`：那会真的调模型、耗 token 且依赖凭据，
 * 而这里要验证的是进程管理而不是模型输出。
 */

import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { defaultSettings } from "./config-store";
import { PiService } from "./pi-service";
import { RuntimeManager, type EnsureRuntimeOperation } from "./runtime-manager";
import type { SessionIndex } from "./session-index";

/**
 * 本机是否装了 `pi`。
 *
 * 路径与传输层一致（默认走 PATH，可用 `PI_GUI_PI_PATH` 覆盖）。
 */
function hasPi(): boolean {
  try {
    execFileSync(process.env.PI_GUI_PI_PATH?.trim() || "pi", ["--version"], {
      stdio: "ignore",
      timeout: 10_000,
    });
    return true;
  } catch {
    return false;
  }
}

const available = hasPi();
const base = available ? await mkdtemp(join(tmpdir(), "pi-cable-smoke-")) : "";
const sessionDir = join(base, "sessions");
const userData = join(base, "userdata");

afterAll(async () => {
  if (base) await rm(base, { recursive: true, force: true });
});

describe.skipIf(!available)("多运行时冒烟（真实 pi 子进程）", () => {
  it(
    "两个 workspace 的会话同时运行，关闭其中一个不影响另一个",
    async () => {
      const projectA = join(base, "proj-a");
      const projectB = join(base, "proj-b");
      await Promise.all([
        mkdir(projectA, { recursive: true }),
        mkdir(projectB, { recursive: true }),
        mkdir(sessionDir, { recursive: true }),
        mkdir(userData, { recursive: true }),
      ]);

      const settings = defaultSettings();
      settings.backend.sessionDir = sessionDir;
      const sessionIndex = { getRootDir: () => sessionDir } as unknown as SessionIndex;

      const manager = new RuntimeManager(
        () => new PiService(sessionIndex, () => settings, userData),
        () => undefined,
        (runtimeId, service) => {
          // 挂一个空监听：真实主进程会给每个运行时接事件总线，这里只确认能挂上。
          service.onEvent(() => undefined);
          void runtimeId;
        },
      );

      /** 与 `registerRuntimeHandlers` 里的 `startRuntime` 同构。 */
      const start: EnsureRuntimeOperation = async (service, target) => {
        const result = await service.start({ cwd: target.workspace });
        if (target.sessionFile) {
          const switched = await service.switchSession(target.sessionFile);
          if (!switched.cancelled) return service.getState();
        }
        return result.state;
      };

      const first = await manager.ensure({ workspace: projectA }, start);
      const second = await manager.ensure({ workspace: projectB }, start);

      expect(first.info.id).not.toBe(second.info.id);
      expect(first.info.workspace).not.toBe(second.info.workspace);
      expect(first.state.sessionFile).toBeTruthy();
      expect(second.state.sessionFile).toBeTruthy();
      expect(first.state.sessionFile).not.toBe(second.state.sessionFile);

      // 两个进程各自存活且能响应请求。
      const [stateA, stateB] = await Promise.all([
        manager.get(first.info.id)!.service.getState(),
        manager.get(second.info.id)!.service.getState(),
      ]);
      expect(stateA.sessionFile).toBe(first.state.sessionFile);
      expect(stateB.sessionFile).toBe(second.state.sessionFile);

      // 按会话文件复用：不会起第二个进程。
      const reused = await manager.ensure(
        { workspace: projectB, sessionFile: second.state.sessionFile as string },
        start,
      );
      expect(reused.info.id).toBe(second.info.id);
      expect(manager.list()).toHaveLength(2);

      // 关掉第一个，第二个仍然可用。
      await manager.dispose(first.info.id);
      expect(manager.get(first.info.id)).toBeUndefined();
      const afterDispose = await manager.get(second.info.id)!.service.getState();
      expect(afterDispose.sessionFile).toBe(second.state.sessionFile);

      await manager.disposeAll();
      expect(manager.list()).toHaveLength(0);
    },
    120_000,
  );
});
