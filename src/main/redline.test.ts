/**
 * 红线守卫（AGENTS.md §0）。
 *
 * 这条测试不看行为，只看**源码里有没有出现被禁止的写法**：
 * - 任何地方都不再出现 `writePreserving`（原来的唯一写入口）；
 * - 访问 Pi 配置目录的模块（`pi-agent-config.ts` / `pi-skills.ts` / `pi-mcp.ts` /
 *   `pi-runtime-settings.ts`）里不允许出现写文件调用；
 * - 不再有 `runtime:import` 通道与 `import-session.ts`（导入会写 Pi 的会话目录）；
 * - `pi` 子命令只允许白名单（`install` / `remove` / `mcp list|login|logout`）。
 *
 * 为什么用源码扫描而不是运行时断言：红线是**设计约束**，最容易在「以后顺手加一个
 * 保存按钮」时被破坏；这类回归用运行时测试很难覆盖，扫描源码却能立刻失败。
 *
 * 限制：只匹配明显的写法（`writeFile(` 等），刻意混淆仍可绕过 —— 它挡的是疏忽，
 * 不是恶意。新增合法例外时请同步更新这里的白名单，并在 `AGENTS.md` §0 说明理由。
 */

import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** 源码根目录（相对仓库根）。 */
const MAIN_DIR = join(process.cwd(), "src", "main");

/**
 * 读取 `src/main` 下的全部 `.ts` 源文件（不含测试）。
 *
 * @returns 文件名 → 内容。
 */
async function readMainSources(): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  for (const name of await readdir(MAIN_DIR)) {
    if (!name.endsWith(".ts") || name.endsWith(".test.ts")) continue;
    result.set(name, await readFile(join(MAIN_DIR, name), "utf-8"));
  }
  return result;
}

/** 写文件的调用形态（覆盖 fs/promises 的常用 API 与旧的 writePreserving）。 */
const WRITE_CALL = /\b(writeFile|appendFile|copyFile|rename|chmod|mkdir|rm|unlink|writePreserving)\s*\(/u;

/** 会访问 Pi 配置目录的模块：这些文件里**不允许**出现任何写调用。 */
const PI_CONFIG_MODULES = ["pi-agent-config.ts", "pi-skills.ts", "pi-mcp.ts", "pi-runtime-settings.ts"];

describe("红线守卫（§0：不侵入 Pi）", () => {
  it("全仓不再出现 writePreserving（旧写入口已删除）", async () => {
    const sources = await readMainSources();
    const offenders = [...sources]
      .filter(([, text]) => text.includes("writePreserving"))
      .map(([name]) => name);
    expect(offenders).toEqual([]);
  });

  it("访问 Pi 配置目录的模块里没有任何写文件调用", async () => {
    const sources = await readMainSources();
    const offenders: string[] = [];
    for (const name of PI_CONFIG_MODULES) {
      const text = sources.get(name);
      if (text === undefined) continue;
      if (WRITE_CALL.test(text)) offenders.push(name);
    }
    expect(offenders).toEqual([]);
  });

  it("写文件只出现在允许的模块里（应用自己的存储 / 用户在对话框里选的路径）", async () => {
    const sources = await readMainSources();
    // 允许清单：应用 config.json、附加指令文件、导出目标、用户选的项目目录。
    const allowed = new Set([
      "config-store.ts",
      "system-prompt.ts",
      "export-session.ts",
      "workspace.ts",
    ]);
    const offenders = [...sources]
      .filter(([name]) => !allowed.has(name))
      .filter(([, text]) => WRITE_CALL.test(text))
      .map(([name]) => name)
      .sort();
    expect(offenders).toEqual([]);
  });

  it("不再存在导入会话的通道与模块（/import 会写 Pi 的会话目录）", async () => {
    const sources = await readMainSources();
    expect(sources.has("import-session.ts")).toBe(false);
    const offender = [...sources].find(
      ([, text]) => text.includes("runtime:import") || text.includes("performImport"),
    );
    expect(offender).toBeUndefined();
  });

  it("pi 子命令只允许 §0.2 第 5 条的白名单", async () => {
    const sources = await readMainSources();
    /** 允许的子命令前缀（install / remove / mcp list|login|logout）。 */
    const allowed = [
      'runPi(["install"',
      'runPi(["remove"',
      'runPi(["mcp", "list"',
      'runPi(["mcp", "login"',
      'runPi(["mcp", "logout"',
    ];
    const offenders: string[] = [];
    for (const [name, text] of sources) {
      for (const match of text.matchAll(/runPi\(\[([^\]]*)\]/gu)) {
        const call = `runPi([${match[1]}]`;
        if (!allowed.some((prefix) => call.startsWith(prefix))) offenders.push(`${name}: ${call}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
