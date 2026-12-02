/**
 * 红线守卫（AGENTS.md §0）。
 *
 * 这条测试不看行为，只看**源码里有没有出现被禁止的写法**：
 * - 任何地方都不再出现 `writePreserving`（原来的唯一写入口）；
 * - 访问 Pi 配置目录的模块里不允许出现写文件调用（含同步 API 与写模式 `open`）；
 * - 写文件只允许出现在「应用自己的存储」与「用户显式选择的目标」这几个模块；
 * - 不再有 `runtime:import` / `import-session.ts`（导入会写 Pi 的会话目录）；
 * - `pi` 子命令与 `execFile` 只允许白名单。
 *
 * 为什么用源码扫描而不是运行时断言：红线是**设计约束**，最容易在「以后顺手加一个
 * 保存按钮」时被破坏；这类回归用运行时测试很难覆盖，扫描源码却能立刻失败。
 *
 * 已知限制（刻意接受）：
 * - 只看 `src/main` 下的直接写法，无法识别动态拼接的函数名 / `Function` 构造；
 * - 白名单模块内部若真的写 Pi 配置，本测试不会发现 —— 它们在代码评审里单独把关。
 */

import { readFile, readdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/** 仓库根（用本文件位置推导，避免依赖 vitest 的 cwd）。 */
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
/** 主进程源码目录。 */
const MAIN_DIR = join(REPO_ROOT, "src", "main");

/**
 * 递归读取 `src/main` 下的全部 `.ts`（不含测试）。
 *
 * @param dir 目录。
 * @returns 相对路径 → 内容。
 */
async function readSources(dir = MAIN_DIR): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      for (const [name, text] of await readSources(full)) result.set(name, text);
      continue;
    }
    if (!entry.name.endsWith(".ts") || entry.name.endsWith(".test.ts")) continue;
    result.set(full.slice(MAIN_DIR.length + 1), await readFile(full, "utf-8"));
  }
  return result;
}

/**
 * 写文件的调用形态。
 *
 * 覆盖：异步 / 同步 API、写模式的 `open`、流式写入。读模式的 `open(path, "r")`
 * 不匹配（Pi 的会话扫描是只读的）。
 */
const WRITE_CALL =
  /\b(writeFile|appendFile|copyFile|cp|rename|chmod|chown|mkdir|rmdir|rm|unlink|truncate|writev|createWriteStream|writeFileSync|appendFileSync|copyFileSync|cpSync|renameSync|chmodSync|mkdirSync|rmSync|rmdirSync|unlinkSync|truncateSync|symlink|symlinkSync|link|linkSync|mkdtemp|mkdtempSync)\s*\(|\bopen(Sync)?\s*\([^)]*,\s*["'`](?:[wa]|r\+)/u;

/** 会访问 Pi 配置目录的模块：这些文件里**不允许**出现任何写调用。 */
const PI_CONFIG_MODULES = ["pi-agent-config.ts", "pi-skills.ts", "pi-mcp.ts", "pi-runtime-settings.ts"];

/** 允许出现写调用的模块（应用自己的存储 / 用户显式选择的目标）。 */
const WRITE_ALLOWED = new Set([
  "config-store.ts",
  "system-prompt.ts",
  "export-session.ts",
  "workspace.ts",
]);

describe("红线守卫（§0：不侵入 Pi）", () => {
  it("覆盖了所有预期的源文件（防止改名后守卫空转）", async () => {
    const sources = await readSources();
    for (const name of PI_CONFIG_MODULES) {
      const hits = [...sources.keys()].filter((key) => key.split("/").pop() === name);
      expect(hits.length, `缺少受保护模块 ${name}（改名了？同步更新本测试）`).toBe(1);
    }
    // 至少要扫到主进程的主要模块，避免路径算错导致「零文件、零违规」。
    expect(sources.size).toBeGreaterThan(15);
  });

  it("全仓不再出现 writePreserving（旧写入口已删除）", async () => {
    const offenders = [...(await readSources())]
      .filter(([, text]) => text.includes("writePreserving"))
      .map(([name]) => name);
    expect(offenders).toEqual([]);
  });

  it("访问 Pi 配置目录的模块里没有任何写文件调用", async () => {
    const sources = await readSources();
    const offenders = PI_CONFIG_MODULES.filter((name) => {
      const text = sources.get(name);
      return text !== undefined && WRITE_CALL.test(text);
    });
    expect(offenders).toEqual([]);
  });

  it("写文件只出现在允许的模块里", async () => {
    const offenders = [...(await readSources())]
      .filter(([name]) => !WRITE_ALLOWED.has(name))
      .filter(([, text]) => WRITE_CALL.test(text))
      .map(([name]) => name)
      .sort();
    expect(offenders).toEqual([]);
  });

  it("三个写入目标入口都调用了配置目录守卫（§0.2 第 1 条例外）", async () => {
    const sources = await readSources();
    /** 去掉注释与空行，避免「注释里写了函数名」就算通过。 */
    const code = (name: string): string =>
      (sources.get(name) ?? "")
        .replace(/\/\*[\s\S]*?\*\//gu, "")
        .replace(/^\s*\/\/.*$/gmu, "");

    // `--session-dir`、workspace（会被 mkdir）、导出目标：都必须先过守卫。
    expect(code("pi-service.ts")).toMatch(/checkWritableTargetReal\(\s*sessionDir/u);
    expect(code("pi-service.ts")).toContain("allowDefaultSessions: true");
    // 相对 sessionDir 必须先按 workspace 绝对化，否则守卫与 Pi 的基准不一致。
    expect(code("pi-service.ts")).toContain("resolveSessionDir(");
    expect(code("workspace.ts")).toMatch(/checkWritableTargetReal\(target\)/u);
    expect(code("index.ts")).toMatch(/checkWritableTargetReal\(target\)/u);
  });

  it("`node:fs` 的具名 import 不允许别名（否则写调用扫描会被绕过）", async () => {
    const sources = await readSources();
    const offenders: string[] = [];
    for (const [name, text] of sources) {
      for (const match of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']node:fs(?:\/promises)?["']/gu)) {
        if (/\bas\b/u.test(match[1] ?? "")) offenders.push(name);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("`node:child_process` 只允许出现在白名单模块", async () => {
    const sources = await readSources();
    const allowed = new Set(["probe.ts", "pi-cli.ts", "pi-transport.ts", "system-actions.ts"]);
    const offenders = [...sources]
      .filter(([name]) => !allowed.has(name))
      .filter(([, text]) => /from\s*["']node:child_process["']/u.test(text))
      .map(([name]) => name);
    expect(offenders).toEqual([]);
  });

  it("shared / preload 不碰文件系统与子进程", async () => {
    const roots = [join(REPO_ROOT, "src", "shared"), join(REPO_ROOT, "src", "preload")];
    const offenders: string[] = [];
    for (const root of roots) {
      for (const [name, text] of await readSources(root)) {
        if (/from\s*["']node:(fs|child_process)["']/u.test(text)) offenders.push(name);
        if (text.includes("runtime:import") || text.includes("importSession")) offenders.push(name);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("不再存在导入会话的通道与模块（/import 会写 Pi 的会话目录）", async () => {
    const sources = await readSources();
    expect(sources.has("import-session.ts")).toBe(false);
    const offender = [...sources].find(
      ([, text]) =>
        text.includes("runtime:import") ||
        text.includes("performImport") ||
        text.includes("importSession"),
    );
    expect(offender).toBeUndefined();
  });

  it("pi 子命令只允许 §0.2 第 5 条的白名单", async () => {
    const sources = await readSources();
    /** 允许的 `runPi([...])` 首元素 + 可选的第二元素。 */
    const allowed: Array<{ first: string; second?: string }> = [
      { first: "install" },
      { first: "remove" },
      { first: "mcp", second: "list" },
      { first: "mcp", second: "login" },
      { first: "mcp", second: "logout" },
    ];

    const offenders: string[] = [];
    for (const [name, text] of sources) {
      for (const match of text.matchAll(/runPi\(/gu)) {
        const at = match.index ?? 0;
        // 跳过函数定义本身（`function runPi(`）。
        if (/function\s+$/u.test(text.slice(Math.max(0, at - 20), at))) continue;

        const rest = text.slice(at + match[0].length);
        const trimmed = rest.trimStart();
        // 只接受字面量数组：`runPi(args)` / 拼接写法一律判失败（否则白名单可被绕开）。
        if (!trimmed.startsWith("[")) {
          offenders.push(`${name}: runPi(${trimmed.slice(0, 30)}…`);
          continue;
        }
        const close = trimmed.indexOf("]");
        const list = close === -1 ? "" : trimmed.slice(1, close);
        const tokens = [...list.matchAll(/"([^"]+)"/gu)].map((item) => item[1]);
        const [first, second] = tokens;
        const ok = allowed.some(
          (entry) => entry.first === first && (entry.second === undefined || entry.second === second),
        );
        if (!ok) offenders.push(`${name}: runPi([${list.slice(0, 40)}…`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("execFile 只用于 `pi --version` 探测", async () => {
    const sources = await readSources();
    const offenders: string[] = [];
    for (const [name, text] of sources) {
      for (const match of text.matchAll(/execFile\w*\(\s*[^,]+,\s*(\[[^\]]*\])/gu)) {
        const args = match[1] ?? "";
        if (!args.includes("--version")) offenders.push(`${name}: execFile(…, ${args})`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
