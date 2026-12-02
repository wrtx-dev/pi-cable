/**
 * 「用 RPC 复刻 TUI 命令」的**真实进程**冒烟测试（AGENTS.md §7.13）。
 *
 * 与 `pi-service.*.test.ts` 的分工：那些用假传输层验证归一化分支，
 * 这里用本机真实的 `pi --mode rpc` 验证「命令确实存在、协议形状如文档所述」。
 *
 * 刻意不发 `prompt`：那会真的调模型、耗 token 且依赖凭据。
 * 本文件随 §7.13 的命令逐条累积，**已覆盖**：
 * - `get_last_assistant_text`（`/copy`）。
 *
 * 断言的是**原始响应帧**（经 `RecordingTransport` 观察），而不只是归一化后的返回值 ——
 * 后者会把「字段改名」也折成合法结果（`null`），等于没验证协议形状。
 *
 * 本机没装 `pi` 时整组跳过。
 */

import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { defaultSettings } from "./config-store";
import { LocalProcessTransport } from "./pi-transport";
import { PiService } from "./pi-service";
import type { SessionIndex } from "./session-index";
import { RecordingTransport } from "./testing/recording-transport";

/**
 * 本机是否装了 `pi`。
 *
 * @returns 可执行且打印版本时为 true。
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
const base = available ? await mkdtemp(join(tmpdir(), "pi-cable-parity-")) : "";
const sessionDir = join(base, "sessions");
const userData = join(base, "userdata");
const workspace = join(base, "workspace");

afterAll(async () => {
  if (base) await rm(base, { recursive: true, force: true });
});

/**
 * 起一个真实的 pi RPC 子进程，返回服务实例与原始帧记录器。
 *
 * @returns 已 `start()` 的服务与记录型传输层；调用方负责 `stop()`。
 */
async function startService(): Promise<{ service: PiService; recorder: RecordingTransport }> {
  await Promise.all([
    mkdir(sessionDir, { recursive: true }),
    mkdir(userData, { recursive: true }),
    mkdir(workspace, { recursive: true }),
  ]);
  const settings = defaultSettings();
  settings.backend.sessionDir = sessionDir;
  // 清掉默认模型 / 思考等级的覆盖，避免 `applyDefaultModel` 干扰循环类断言。
  settings.model.defaultModel = null;
  settings.model.defaultThinkingLevel = null;
  const sessionIndex = { getRootDir: () => sessionDir } as unknown as SessionIndex;
  const recorder = new RecordingTransport(() => new LocalProcessTransport());
  const service = new PiService(sessionIndex, () => settings, userData, () => recorder);
  await service.start({ cwd: workspace });
  return { service, recorder };
}

describe.skipIf(!available)("RPC 复刻的 TUI 命令（真实 pi 子进程）", () => {
  it(
    "/copy：get_last_assistant_text 在空会话成功返回且无文本",
    async () => {
      const { service, recorder } = await startService();
      try {
        // 新会话没有任何助手消息：协议是 `data: { text: null }`，
        // 界面据此提示「没有可复制内容」。
        await expect(service.getLastAssistantText()).resolves.toBeNull();

        const frame = recorder.responseFor("get_last_assistant_text");
        expect(frame, "没有收到 get_last_assistant_text 的响应").toBeDefined();
        expect(frame?.success).toBe(true);
        // 实测（pi 1.7.0）：新会话返回 `data: {}` —— 字段被**省略**而不是 `text: null`
        // （文档写的是 null）。两种形态都必须被接受，归一化因此不能假设字段存在。
        const data = frame?.data as Record<string, unknown> | undefined;
        expect(data && typeof data === "object").toBe(true);
        expect(data?.text === undefined || data?.text === null || typeof data?.text === "string").toBe(
          true,
        );
      } finally {
        await service.stop();
      }
    },
    120_000,
  );
});
