/**
 * 「用 RPC 复刻 TUI 命令」的**真实进程**冒烟测试（AGENTS.md §7.13）。
 *
 * 与 `pi-service.*.test.ts` 的分工：那些用假传输层验证归一化分支，
 * 这里用本机真实的 `pi --mode rpc` 验证「命令确实存在、协议形状如文档所述」。
 *
 * 刻意不发 `prompt`：那会真的调模型、耗 token 且依赖凭据。
 * 本文件随 §7.13 的命令逐条累积，**已覆盖**：
 * - `get_last_assistant_text`（`/copy`）；
 * - `get_state` + `get_session_stats`（`/session`）；
 * - `compact` + `customInstructions`（`/compact [instructions]`）；
 * - `abort_retry`（取消自动重试）；
 * - `cycle_model` / `cycle_thinking_level`（模型与思考等级循环）；
 * - `export_html`（`/export`，用一份手工构造的会话文件导出真实 HTML）；
 * - `get_fork_messages` / `fork` / `clone`（`/fork`、`/clone`）；
 * - `get_tree`（`/tree` 只读视图）；
 * - `bash` / `abort_bash`（`!command`）；
 *
 * 断言的是**原始响应帧**（经 `RecordingTransport` 观察），而不只是归一化后的返回值 ——
 * 后者会把「字段改名」也折成合法结果（`null`），等于没验证协议形状。
 *
 * 本机没装 `pi` 时整组跳过。
 */

import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { defaultSettings } from "./config-store";
import { LocalProcessTransport } from "./pi-transport";
import { PiService } from "./pi-service";
import { runPiVersion } from "./probe";
import type { SessionIndex } from "./session-index";
import { RecordingTransport } from "./testing/recording-transport";

// 本机是否装了 `pi`：复用探针（Windows 上需经 windows-spawn 解析 pi.cmd，
// 直接 execFileSync("pi") 会得到 ENOENT/EINVAL，导致整组冒烟在 Windows 上静默跳过）。
const available = (
  await runPiVersion("", process.cwd(), process.env.PI_GUI_PI_PATH?.trim() || undefined)
).ok;
const base = available ? await mkdtemp(join(tmpdir(), "pi-cable-parity-")) : "";
const sessionDir = join(base, "sessions");
const userData = join(base, "userdata");
const workspace = join(base, "workspace");

afterAll(async () => {
  // Windows 上刚被 taskkill 的子进程可能还短暂占用 workspace 目录（EBUSY），
  // 重试几次等句柄释放（测试夹具清理失败不应变成套件失败）。
  if (base) await rm(base, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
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

/**
 * 手工写一份带两条消息的会话文件并切过去。
 *
 * @param service 已启动的服务。
 * @param suffix 文件名后缀（避免多个用例互相覆盖）。
 * @returns 会话文件路径与两条消息的 entry id。
 */
async function seedSession(
  service: PiService,
  suffix: string,
): Promise<{ path: string; userId: string; assistantId: string }> {
  const now = Date.now();
  const userId = `aaaa${suffix}`;
  const assistantId = `bbbb${suffix}`;
  const path = join(sessionDir, `2026-01-01T00-00-00-000Z_seed-${suffix}.jsonl`);
  const entries = [
    {
      type: "session",
      version: 3,
      id: `seed-${suffix}`,
      timestamp: new Date(now).toISOString(),
      cwd: workspace,
    },
    {
      type: "message",
      id: userId,
      parentId: null,
      timestamp: new Date(now).toISOString(),
      message: { role: "user", content: [{ type: "text", text: "分叉探针问题" }], timestamp: now },
    },
    {
      type: "message",
      id: assistantId,
      parentId: userId,
      timestamp: new Date(now + 1).toISOString(),
      message: {
        role: "assistant",
        content: [{ type: "text", text: "分叉探针回答" }],
        timestamp: now + 1,
        stopReason: "stop",
        usage: {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
      },
    },
  ];
  await writeFile(path, entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n", "utf8");
  const switched = await service.switchSession(path);
  expect(switched.cancelled).toBe(false);
  return { path, userId, assistantId };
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

  it(
    "/session：get_state 与 get_session_stats 的字段形状",
    async () => {
      const { service, recorder } = await startService();
      try {
        const state = await service.getState();
        const stats = await service.getSessionStats();

        // 身份：`/session` 弹窗直接展示这几项，字段改名会在这里失败。
        expect(typeof state.sessionId).toBe("string");
        expect(state.sessionFile).toBeTruthy();
        // 新会话没有名字：字段缺席或空串。
        expect(state.sessionName === undefined || state.sessionName === "").toBe(true);

        const stateFrame = recorder.responseFor("get_state");
        expect(stateFrame?.success).toBe(true);
        const stateData = stateFrame?.data as Record<string, unknown>;
        expect(typeof stateData.thinkingLevel).toBe("string");
        expect(typeof stateData.isStreaming).toBe("boolean");
        expect(typeof stateData.messageCount).toBe("number");

        // 用量：消息计数与 token 分项都存在；`contextUsage` 允许缺席
        // （没有模型或上下文窗口未知时 Pi 不返回它）。
        expect(stats.totalMessages).toBeGreaterThanOrEqual(0);
        expect(typeof stats.tokens.total).toBe("number");
        expect(typeof stats.cost).toBe("number");
        if (stats.contextUsage) {
          // 刚压缩完时 tokens / percent 为 null —— 界面必须显示占位符。
          expect(
            stats.contextUsage.tokens === null || typeof stats.contextUsage.tokens === "number",
          ).toBe(true);
          expect(typeof stats.contextUsage.contextWindow).toBe("number");
        }

        const statsFrame = recorder.responseFor("get_session_stats");
        expect(statsFrame?.success).toBe(true);
        const statsData = statsFrame?.data as Record<string, unknown>;
        for (const key of ["sessionId", "totalMessages", "tokens", "cost"]) {
          expect(statsData, `get_session_stats 缺少 ${key}`).toHaveProperty(key);
        }
      } finally {
        await service.stop();
      }
    },
    120_000,
  );

  it(
    "/compact：带 customInstructions 时 Pi 接受并按「会话太短」失败",
    async () => {
      const { service, recorder } = await startService();
      try {
        // 新会话没有可压缩的切点：Pi 返回 `success: false` + `Nothing to compact`。
        // 注意证据强度：实测 Pi 对**未知字段**是静默忽略（只对未知命令报错），
        // 所以这条用例能证明「命令存在 + 错误原样透传」，**不能**证明字段名被接受；
        // 字段名由 `pi-service.compact.test.ts` 的载荷断言与文档共同固定。
        await expect(service.compact("只保留结论")).rejects.toThrow(/Nothing to compact/i);

        const frame = recorder.responseFor("compact");
        expect(frame).toBeDefined();
        expect(frame?.success).toBe(false);
        expect(String(frame?.error ?? "")).toMatch(/Nothing to compact/i);
      } finally {
        await service.stop();
      }
    },
    120_000,
  );

  it(
    "取消重试：空闲时调用 abort_retry 也成功（幂等）",
    async () => {
      const { service, recorder } = await startService();
      try {
        // 没有重试在进行时调用必须是安全的：界面不区分「正在重试」与「已经结束」，
        // 按钮都可能被点到。Pi 对空闲状态返回成功。
        await expect(service.abortRetry()).resolves.toBeUndefined();

        const frame = recorder.responseFor("abort_retry");
        expect(frame).toBeDefined();
        expect(frame?.success).toBe(true);
      } finally {
        await service.stop();
      }
    },
    120_000,
  );

  it(
    "模型 / 思考等级循环：单模型时 cycle_model 返回 null，cycle_thinking_level 给出等级",
    async () => {
      const { service, recorder } = await startService();
      try {
        const levels = await service.getThinkingLevels();
        const cycled = await service.cycleThinkingLevel();

        if (levels.length > 1) {
          // 多等级：必须真的换到另一个等级。
          expect(typeof cycled).toBe("string");
          expect(levels).toContain(cycled as string);
        } else {
          // 只有 off：协议返回 null data。
          expect(cycled).toBeNull();
        }

        const levelFrame = recorder.responseFor("cycle_thinking_level");
        expect(levelFrame?.success).toBe(true);

        // 本机只有一个模型时协议给 `data: null`；多模型时给完整模型对象。
        const model = await service.cycleModel();
        const modelFrame = recorder.responseFor("cycle_model");
        expect(modelFrame?.success).toBe(true);
        if (model === null) {
          expect(modelFrame?.data ?? null).toBeNull();
        } else {
          expect(typeof model.provider).toBe("string");
          expect(typeof model.id).toBe("string");
          const data = modelFrame?.data as Record<string, unknown>;
          expect(data).toHaveProperty("model");
        }
      } finally {
        await service.stop();
      }
    },
    120_000,
  );

  it(
    "/export：export_html 写出真实 HTML 文件；空会话给出可读错误",
    async () => {
      const { service, recorder } = await startService();
      try {
        // 1) 空会话：Pi 拒绝导出，错误原样抛出（界面映射成「还没有内容」）。
        await expect(service.exportHtml(join(base, "empty.html"))).rejects.toThrow(
          /Nothing to export/i,
        );

        // 2) 构造一份带对话的会话文件并切过去，导出的 HTML 里应能看到这段对话。
        const sessionPath = join(sessionDir, "2026-01-01T00-00-00-000Z_export-probe.jsonl");
        const now = Date.now();
        const entries = [
          {
            type: "session",
            version: 3,
            id: "export-probe",
            timestamp: new Date(now).toISOString(),
            cwd: workspace,
          },
          {
            type: "message",
            id: "aaaa1111",
            parentId: null,
            timestamp: new Date(now).toISOString(),
            message: { role: "user", content: [{ type: "text", text: "导出探针问题" }], timestamp: now },
          },
          {
            type: "message",
            id: "bbbb2222",
            parentId: "aaaa1111",
            timestamp: new Date(now + 1).toISOString(),
            message: {
              role: "assistant",
              content: [{ type: "text", text: "导出探针回答" }],
              timestamp: now + 1,
              stopReason: "stop",
              usage: {
                input: 1,
                output: 1,
                cacheRead: 0,
                cacheWrite: 0,
                totalTokens: 2,
                cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
              },
            },
          },
        ];
        await writeFile(
          sessionPath,
          entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n",
          "utf8",
        );
        const switched = await service.switchSession(sessionPath);
        expect(switched.cancelled).toBe(false);

        const target = join(base, "exported.html");
        const written = await service.exportHtml(target);
        expect(written).toBe(target);

        const html = await readFile(target, "utf8");
        expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
        expect(html.length).toBeGreaterThan(1000);
        // 会话内容以 JSON 形式内嵌（可能被转义），因此只断言不会缺整体结构。
        expect(html).toContain("<title>");

        // 3) 用户取消 / 失败由主进程的保存对话框分支处理，这里只验证协议返回形状。
        const frame = recorder.responseFor("export_html");
        expect(frame?.success).toBe(true);
        expect(typeof (frame?.data as Record<string, unknown>)?.path).toBe("string");
      } finally {
        await service.stop();
      }
    },
    120_000,
  );

  it(
    "/fork 与 /clone：分叉出新空会话并返回原文，复制保留消息",
    async () => {
      const { service, recorder } = await startService();
      try {
        const seeded = await seedSession(service, "fork1");

        // 1) 可分叉的消息：只有用户消息，按会话顺序。
        const targets = await service.getForkMessages();
        expect(targets.map((item) => item.entryId)).toContain(seeded.userId);
        expect(targets.find((item) => item.entryId === seeded.userId)?.text).toContain("分叉探针问题");

        const before = await service.getState();

        // 2) clone：换会话文件但保留整段对话（先做 clone：分叉出来的新会话
        //    在发出第一条消息之前是「尚未保存」的，Pi 会拒绝 clone/fork 它）。
        const cloned = await service.clone();
        expect(cloned.cancelled).toBe(false);
        const afterClone = await service.getState();
        expect(afterClone.sessionFile).not.toBe(before.sessionFile);
        const clonedMessages = await service.getMessages();
        expect(clonedMessages.length).toBe(2);

        // 3) fork：新建空会话 + 返回原文（与实测一致）。
        const forked = await service.fork(seeded.userId);
        expect(forked.cancelled).toBe(false);
        expect(forked.text).toContain("分叉探针问题");

        const forkFrame = recorder.responseFor("fork");
        expect(forkFrame?.success).toBe(true);
        expect(forkFrame?.data as Record<string, unknown>).toHaveProperty("text");

        const afterFork = await service.getState();
        expect(afterFork.sessionFile).not.toBe(afterClone.sessionFile);
        expect(await service.getMessages()).toEqual([]);
        // 实测：fork 出来的会话**在发出第一条消息之前没有文件**。
        // `get_state().sessionFile` 已经是新路径，但磁盘上还没有它 —— 侧边栏因此
        // 暂时看不到这条会话（与「新建未落盘会话」同一形态）。
        const forkFile = afterFork.sessionFile;
        expect(forkFile).toBeTruthy();
        const exists = await stat(forkFile as string).then(
          () => true,
          () => false,
        );
        expect(exists).toBe(false);

        const cloneFrame = recorder.responseFor("clone");
        expect(cloneFrame?.success).toBe(true);
      } finally {
        await service.stop();
      }
    },
    120_000,
  );

  it(
    "/tree：get_tree 返回带 parentId 的嵌套结构与 leafId",
    async () => {
      const { service, recorder } = await startService();
      try {
        await seedSession(service, "tree1");
        const view = await service.getTree();

        // 注意：Pi 加载会话时会把 entry id 重新归一化（8 位十六进制），
        // 因此这里断言**结构**而不是写死的 id。
        expect(view.nodes).toHaveLength(1);
        const root = view.nodes[0];
        expect(root?.role).toBe("user");
        expect(root?.preview).toContain("分叉探针问题");
        expect(root?.children).toHaveLength(1);
        const leaf = root?.children[0];
        expect(leaf?.role).toBe("assistant");
        expect(leaf?.preview).toContain("分叉探针回答");
        // 实测差异：手工写入的会话里，`tree[*].entry.id` 保留原 id，
        // 但 `leafId` 会是 Pi 归一化后的 id（8 位十六进制），两者可能不相等。
        // 真实会话里 id 本来就是 Pi 生成的，二者一致；这里只断言 leafId 存在。
        expect(typeof view.leafId).toBe("string");
        expect(view.leafId).not.toBe("");

        const frame = recorder.responseFor("get_tree");
        expect(frame?.success).toBe(true);
        expect(frame?.data as Record<string, unknown>).toHaveProperty("tree");
      } finally {
        await service.stop();
      }
    },
    120_000,
  );

  it(
    "!command：bash 返回输出与退出码，abort_bash 在空闲时也成功",
    async () => {
      const { service, recorder } = await startService();
      try {
        // 真命令：非零退出码要原样带回来（界面据此显示「退出码 N」）。
        const result = await service.runBash("printf hi && exit 3");
        expect(result.output).toBe("hi");
        expect(result.exitCode).toBe(3);
        expect(result.cancelled).toBe(false);

        const frame = recorder.responseFor("bash");
        expect(frame?.success).toBe(true);
        expect(frame?.data as Record<string, unknown>).toHaveProperty("exitCode");

        // 输出进入会话上下文：这与「工具调用」不同，是用户直接执行的命令。
        const messages = await service.getMessages();
        expect(JSON.stringify(messages)).toContain("printf hi && exit 3");

        // 空闲时中止是安全的（按钮在任何时候都可能被点到）。
        await expect(service.abortBash()).resolves.toBeUndefined();
        expect(recorder.responseFor("abort_bash")?.success).toBe(true);
      } finally {
        await service.stop();
      }
    },
    120_000,
  );

  it(
    "压缩历史：getMessages 通过 get_entries 保留压缩前原文 + 摘要 + 压缩后消息",
    async () => {
      const { service, recorder } = await startService();
      try {
        const now = Date.now();
        const usage = {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        };
        const path = join(sessionDir, "2026-01-01T00-00-00-000Z_compacted.jsonl");
        const entries = [
          {
            type: "session",
            version: 3,
            id: "seed-compacted",
            timestamp: new Date(now).toISOString(),
            cwd: workspace,
          },
          {
            type: "message",
            id: "u1",
            parentId: null,
            timestamp: new Date(now).toISOString(),
            message: { role: "user", content: "压缩前提问", timestamp: now },
          },
          {
            type: "message",
            id: "a1",
            parentId: "u1",
            timestamp: new Date(now + 1).toISOString(),
            message: {
              role: "assistant",
              content: [{ type: "text", text: "压缩前回答" }],
              provider: "fake",
              model: "fake-model",
              stopReason: "stop",
              usage,
              timestamp: now + 1,
            },
          },
          {
            type: "compaction",
            id: "c1",
            parentId: "a1",
            timestamp: new Date(now + 2).toISOString(),
            summary: "早前对话摘要",
            firstKeptEntryId: "c1",
            tokensBefore: 4321,
          },
          {
            type: "message",
            id: "u2",
            parentId: "c1",
            timestamp: new Date(now + 3).toISOString(),
            message: { role: "user", content: "压缩后提问", timestamp: now + 3 },
          },
          {
            type: "message",
            id: "a2",
            parentId: "u2",
            timestamp: new Date(now + 4).toISOString(),
            message: {
              role: "assistant",
              content: [{ type: "text", text: "压缩后回答" }],
              provider: "fake",
              model: "fake-model",
              stopReason: "stop",
              usage,
              timestamp: now + 4,
            },
          },
        ];
        await writeFile(path, entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n", "utf8");

        const switched = await service.switchSession(path);
        expect(switched.cancelled).toBe(false);

        // 真实 Pi 的 get_messages 只返回模型当前上下文（摘要 + 压缩后消息）；
        // 界面必须走 get_entries 才能拿回完整原始历史。
        const messages = await service.getMessages();
        expect(messages.map((message) => message.role)).toEqual([
          "user",
          "assistant",
          "compactionSummary",
          "user",
          "assistant",
        ]);
        const summary = messages[2];
        expect(summary?.role).toBe("compactionSummary");
        if (summary?.role === "compactionSummary") {
          expect(summary.summary).toContain("早前对话摘要");
          expect(summary.tokensBefore).toBe(4321);
        }
        const serialized = JSON.stringify(messages);
        expect(serialized).toContain("压缩前提问");
        expect(serialized).toContain("压缩前回答");
        expect(serialized).toContain("压缩后提问");
        expect(serialized).toContain("压缩后回答");

        const frame = recorder.responseFor("get_entries");
        expect(frame?.success).toBe(true);
        const data = frame?.data as { entries?: unknown[]; leafId?: unknown };
        expect(Array.isArray(data?.entries)).toBe(true);
        expect(JSON.stringify(data?.entries)).toContain("早前对话摘要");
        expect(typeof data?.leafId).toBe("string");
      } finally {
        await service.stop();
      }
    },
    120_000,
  );
});
